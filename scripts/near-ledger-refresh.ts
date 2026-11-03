import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {EncryptedDatabase} from '../src/server/db/database';
import {fetchNearSupplement,mergeNearSupplement,type NearChainDeps} from '../src/server/crypto/near-chain';
import {WorkspaceStore} from '../src/server/workspace/store';

const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
const PROTECTED=['ledger_entries','source_records','balance_snapshots','movement_groups','movement_legs','category_assignments','cost_components','manual_position_facts'];
export interface NearRefreshResult {status:'none'|'current'|'updated';partial:boolean;revision:number;previousRevision:number;events:number;epochs:number}
export interface NearLedgerSource {refresh():Promise<NearRefreshResult>}

/** One owner click (MW-055). Runs on the macOS host on its own connection: reads public data outside any transaction, then
    appends in one transaction after a verified backup. Nothing changes unless the balance check passes. */
export async function refreshNearLedger(input:{database:EncryptedDatabase;backup:()=>Promise<void>;deps?:NearChainDeps}):Promise<NearRefreshResult>{
 const {database:db}=input,store=new WorkspaceStore(db,input.deps?.now),before=await store.read(),prior=before.report.nearLedger;
 if(!prior)return {status:'none',partial:false,revision:before.revision,previousRevision:before.revision,events:0,epochs:0};
 const supplement=await fetchNearSupplement(prior,input.deps);
 const {ledger,changed}=mergeNearSupplement(prior,supplement);
 const events=ledger.events.length-prior.events.length,epochs=(ledger.stakingHistory?.observations.length??0)-(prior.stakingHistory?.observations.length??0);
 if(!changed)return {status:'current',partial:supplement.partial,revision:before.revision,previousRevision:before.revision,events:0,epochs:0};
 await input.backup();
 const counts=async()=>Object.fromEntries(await Promise.all(PROTECTED.map(async t=>[t,(await db.get<{n:number}>(`SELECT count(*) AS n FROM ${t}`))!.n])));
 const rawRead=async()=>(await db.get<{digest:string;report:string;state:string}>('SELECT s.report_digest AS digest,r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1'))!;
 const revision=await db.transaction(async()=>{
  const raw=await rawRead(),current=await db.get<{revision:number}>('SELECT revision FROM workspace_state WHERE id=1');
  if(current?.revision!==before.revision||raw.digest!==before.digest)throw new Error('NEAR_CONCURRENT_CHANGE');
  const countBefore=await counts();
  for(const {bytes,kind} of supplement.artifacts){
   const digest=sha(bytes);
   await db.run('INSERT OR IGNORE INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES(?,?,?,?,?,?)',[`near:${digest}`,digest,bytes,bytes.length,kind,'1']);
   const saved=await db.get<{encrypted_bytes:Buffer}>('SELECT encrypted_bytes FROM import_artifacts WHERE sha256=?',[digest]);
   if(!saved||sha(saved.encrypted_bytes)!==digest)throw new Error('NEAR_SOURCE_READBACK_FAILED');
  }
  // The report keeps its source digest: this click answers for NEAR only, a stale bank report stays visibly stale.
  const payload=JSON.stringify({...JSON.parse(raw.report),nearLedger:ledger}),digest=sha(payload);
  await db.run('INSERT OR IGNORE INTO workspace_reports(digest,payload_json) VALUES(?,?)',[digest,payload]);
  await db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[before.revision+1,'report_refresh',raw.state,raw.state]);
  await db.run('UPDATE workspace_state SET report_digest=?,revision=? WHERE id=1',[digest,before.revision+1]);
  // One report per button result: a copy that only this button wrote is replaced, and the verified backup still holds it.
  if(prior.sources.some(s=>s.kind==='near_activity_list')&&raw.digest!==digest)await db.run('DELETE FROM workspace_reports WHERE digest=?',[raw.digest]);
  if(!isDeepStrictEqual(countBefore,await counts()))throw new Error('NEAR_LEDGER_CHANGED');
  const after=await store.read(),rawAfter=await rawRead();
  if(rawAfter.state!==raw.state||!isDeepStrictEqual(after.report.nearLedger,ledger)||!isDeepStrictEqual(after.state,before.state)||!isDeepStrictEqual({...after.report,nearLedger:undefined},{...before.report,nearLedger:undefined}))throw new Error('NEAR_PRESERVATION_FAILED');
  return before.revision+1;
 });
 return {status:'updated',partial:supplement.partial,revision,previousRevision:before.revision,events,epochs};
}
