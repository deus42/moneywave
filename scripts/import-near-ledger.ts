import Decimal from 'decimal.js';
import {nearLedgerSchema,nearQuantities} from '../src/server/workspace/near-ledger';
import {readFile,realpath,mkdir,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {join,relative,resolve,dirname} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {z} from 'zod';
import {parseNearExports} from '../src/server/crypto/near-import';
import {mergeStakingObservations,parseStakingPages} from '../src/server/crypto/near-staking-import';
import {WorkspaceStore,ledgerFingerprint} from '../src/server/workspace/store';
import {getDatabase,getSecretStore} from '../src/server/runtime/services';
import {resolveMoneyWavePaths} from '../src/server/runtime/paths';
import {createVerifiedBackup} from '../src/server/db/backup';
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
async function local(path:string){const root=await realpath('data'),file=await realpath(resolve(path)),rel=relative(root,file);if(!rel||rel.startsWith('..'))throw new Error('LOCAL_DATA_PATH_REQUIRED');return {file,bytes:await readFile(file)};}
async function run(){
 const args=process.argv.slice(2);if(!args[0]||args.slice(1).some(a=>a!=='--commit'))throw new Error('NEAR_ARGUMENTS');
 const config=z.object({account:z.string(),capturedAt:z.iso.datetime(),through:z.iso.date(),csvs:z.array(z.object({kind:z.enum(['transaction','receipt','staking','token']),path:z.string()})).length(4),quoteManifest:z.string(),checkpoint:z.string(),systemCreditEvidence:z.array(z.string()),stakingPages:z.array(z.object({path:z.string(),timeZone:z.string()})).optional(),historicalCheckpoints:z.array(z.object({account:z.string(),pools:z.array(z.string()),block:z.string(),nearPrice:z.string(),eurPrice:z.string(),usdPrice:z.string(),quoteAt:z.iso.datetime()})).optional()}).parse(JSON.parse((await local(args[0])).bytes.toString()));
 if(config.through>new Date().toISOString().slice(0,10))throw new Error('NEAR_FUTURE_DATA');
 const artifacts:Array<{bytes:Buffer;kind:string}>=[];
 const csvs=await Promise.all(config.csvs.map(async c=>{const {bytes}=await local(c.path);artifacts.push({bytes,kind:'near_'+c.kind});return {kind:c.kind,bytes};}));
 const manifest=await local(config.quoteManifest),quotes=[];
 for(const entry of z.array(z.object({file:z.string(),url:z.url()})).parse(JSON.parse(manifest.bytes.toString()))){const {bytes}=await local(join(dirname(manifest.file),entry.file));quotes.push({bytes,url:entry.url});artifacts.push({bytes,kind:'near_daily_price'});}
 const systemCredits:string[]=[];
 for(const path of config.systemCreditEvidence){
  const {bytes}=await local(path),rpc=JSON.parse(bytes.toString()).result;artifacts.push({bytes,kind:'near_rpc_receipt'});
  // Only protocol-issued beneficiary payouts from a successful DeleteAccount are classified as credits.
  if(!rpc?.transaction?.actions?.some((a:{DeleteAccount?:{beneficiary_id:string}})=>a.DeleteAccount?.beneficiary_id===config.account)||!rpc.status||'Failure' in rpc.status)throw new Error('NEAR_SYSTEM_CREDIT_UNVERIFIED');
  for(const receipt of rpc.receipts??[])if(receipt.predecessor_id==='system'&&receipt.receiver_id===config.account)systemCredits.push(receipt.receipt_id);
 }
 const checkpoint=await local(config.checkpoint);artifacts.push({bytes:checkpoint.bytes,kind:'near_account_checkpoint'});
 const data=parseNearExports({...config,csvs,systemCredits,quotes,checkpoint:{bytes:checkpoint.bytes,observedAt:config.capturedAt}});
 const captures=[];
 for(const input of config.stakingPages??[]){
  const {bytes}=await local(input.path);captures.push(parseStakingPages(bytes,config.account,input.timeZone));
  data.sources.push({kind:'staking_epochs',sha256:sha(bytes),url:`https://near-staking.com/user/${config.account}`});
  artifacts.push({bytes,kind:'near_staking_epochs'});
 }
 // A refresh lists the earlier captures first and a capture of the recent period last; repeated epochs count once.
 if(captures.length)data.stakingHistory={precision:2,source:'near-staking.com',observations:mergeStakingObservations(captures)};
 const Exact=Decimal.clone({precision:80});
 for(const input of config.historicalCheckpoints??[]){
  const files=await Promise.all([input.block,input.account,...input.pools,input.nearPrice,input.eurPrice,input.usdPrice].map(local));
  const block=JSON.parse(files[0].bytes.toString()).result.header,account=JSON.parse(files[1].bytes.toString()).result;
  const at=new Date(Number(BigInt(block.timestamp_nanosec)/1000000n)).toISOString();
  if(Date.parse(input.quoteAt)-Date.parse(at)<0||Date.parse(input.quoteAt)-Date.parse(at)>5000||account.block_height!==block.height||account.locked!=='0')throw new Error('NEAR_ARCHIVE_BLOCK_MISMATCH');
  let staked=new Exact(0);
  for(const file of files.slice(2,2+input.pools.length)){const r=JSON.parse(file.bytes.toString()).result;if(r.block_height!==block.height)throw new Error('NEAR_ARCHIVE_BLOCK_MISMATCH');const q=JSON.parse(Buffer.from(r.result).toString());if(!/^\d+$/u.test(q))throw new Error('NEAR_ARCHIVE_QUANTITY_INVALID');staked=staked.add(q);}
  const timestamp=Date.parse(input.quoteAt),near=JSON.parse(files.at(-3)!.bytes.toString()).find((r:unknown[])=>r[0]===timestamp),eur=JSON.parse(files.at(-2)!.bytes.toString()).find((r:unknown[])=>r[0]===timestamp),usd=JSON.parse(files.at(-1)!.bytes.toString()).find((r:unknown[])=>Number(r[0])*1000===Math.floor(timestamp/86400000)*86400000);
  if(!near||!eur||!usd||data.events.some(e=>e.at.slice(0,10)===input.quoteAt.slice(0,10)))throw new Error('NEAR_PEAK_QUANTITY_TIMING_UNVERIFIED');
  const sourceUrl=`https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=5m&startTime=${timestamp}&limit=1`;
  (data.checkpoints??=[]).push({at,block:String(block.height),nativeQuantity:new Exact(account.amount).div(new Exact(10).pow(24)).toFixed(),stakingQuantity:staked.div(new Exact(10).pow(24)).toFixed(),wrappedQuantity:nearQuantities(data,input.quoteAt.slice(0,10)).wrapped,nearUsdt:String(near[2]),eurUsdt:String(eur[1]),usdPerUsdt:String(usd[3]),quoteAt:input.quoteAt,intervalMinutes:5,evidenceSha256:files.map(f=>sha(f.bytes)),sourceUrl});
  for(const [i,file] of files.entries()){artifacts.push({bytes:file.bytes,kind:'near_archival_peak'});const url=i===files.length-1?`https://api.exchange.coinbase.com/products/USDT-USD/candles?granularity=86400&start=${input.quoteAt.slice(0,10)}T00:00:00Z`:i>=files.length-3?sourceUrl.replace('NEARUSDT',i===files.length-2?'EURUSDT':'NEARUSDT'):'https://archival-rpc.mainnet.near.org';data.sources.push({kind:'archival_peak',sha256:sha(file.bytes),url});}
 }
 nearLedgerSchema.parse(data);
 const db=await getDatabase();try{
  const store=new WorkspaceStore(db),before=await store.read(),fingerprint=await ledgerFingerprint(db);
  if(before.report.ledgerDigest!==fingerprint)throw new Error('NEAR_REPORT_SOURCE_STALE');
  const rawBefore=(await db.get<{report:string;state:string}>(`SELECT r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`))!;
  const prior=before.report.nearLedger;
  if(prior&&prior.account!==data.account)throw new Error('NEAR_BINDING_CONFLICT');
  if(prior)for(const event of prior.events){const next=data.events.find(e=>e.kind===event.kind&&e.id===event.id);if(!next||!isDeepStrictEqual(next,event))throw new Error('NEAR_EVENT_CONFLICT');}
  if(prior?.stakingHistory&&!data.stakingHistory)data.stakingHistory=prior.stakingHistory;
  if(prior?.stakingHistory&&data.stakingHistory)for(const p of prior.stakingHistory.observations){const next=data.stakingHistory.observations.find(n=>n.pool===p.pool&&n.epoch===p.epoch);if(!next||!isDeepStrictEqual(next,p))throw new Error('NEAR_STAKING_CONFLICT');}
  for(const point of prior?.checkpoints??[]){const next=data.checkpoints?.find(p=>p.quoteAt===point.quoteAt);if(next&&!isDeepStrictEqual(next,point))throw new Error('NEAR_CHECKPOINT_CONFLICT');if(!next)(data.checkpoints??=[]).push(point);}
  for(const source of prior?.sources??[])if(!data.sources.some(s=>s.sha256===source.sha256))data.sources.push(source);

  nearLedgerSchema.parse(data);
  await mkdir('data/exports/near-ledger',{recursive:true,mode:0o700});
  await writeFile('data/exports/near-ledger/preview.json',JSON.stringify(data),{mode:0o600});
  console.log('NEAR_PREVIEW_PASS');if(!args.includes('--commit'))return;
  if(isDeepStrictEqual(prior,data)){console.log('NEAR_ALREADY_SAVED');return;}
  const key=await getSecretStore().get('database-key'),backup=join(resolveMoneyWavePaths().backupDirectory,`near-${randomUUID()}.backup`);
  try{await createVerifiedBackup({database:db,key,destinationPath:backup,reason:'manual'});}finally{key.fill(0);}
  const tables=['ledger_entries','source_records','balance_snapshots','movement_groups','movement_legs','category_assignments','cost_components','manual_position_facts','import_artifacts','workspace_reports','workspace_history'];
  const counts=async()=>Object.fromEntries(await Promise.all(tables.map(async t=>[t,(await db.get<{n:number}>(`SELECT count(*) AS n FROM ${t}`))!.n])));
  const countBefore=await counts();
  const protectedDigest=async()=>{const h=createHash('sha256');for(const t of tables.filter(t=>!['import_artifacts','workspace_reports','workspace_history'].includes(t)))for(const row of await db.all(`SELECT * FROM ${t} ORDER BY rowid`))h.update(JSON.stringify(row));return h.digest('hex');};
  const protectedBefore=await protectedDigest();
  await db.transaction(async()=>{
   const current=await store.read();if(current.revision!==before.revision||fingerprint!==await ledgerFingerprint(db))throw new Error('NEAR_CONCURRENT_CHANGE');
   for(const {bytes,kind} of artifacts){
    const digest=sha(bytes);await db.run('INSERT OR IGNORE INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES(?,?,?,?,?,?)',[`near:${digest}`,digest,bytes,bytes.length,kind,'1']);
    const saved=await db.get<{encrypted_bytes:Buffer}>('SELECT encrypted_bytes FROM import_artifacts WHERE sha256=?',[digest]);if(!saved||sha(saved.encrypted_bytes)!==digest)throw new Error('NEAR_SOURCE_READBACK_FAILED');
   }
   const report={...JSON.parse(rawBefore.report),nearLedger:data,ledgerDigest:await ledgerFingerprint(db)},payload=JSON.stringify(report),digest=sha(payload);
   await db.run('INSERT OR IGNORE INTO workspace_reports(digest,payload_json) VALUES(?,?)',[digest,payload]);
   const state=rawBefore.state;
   await db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[before.revision+1,'report_refresh',state,state]);
   await db.run('UPDATE workspace_state SET report_digest=?,revision=? WHERE id=1',[digest,before.revision+1]);
   if(protectedBefore!==await protectedDigest())throw new Error('NEAR_LEDGER_CHANGED');
   const after=await store.read();
   const rawAfter=(await db.get<{report:string;state:string}>(`SELECT r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`))!;
   if(rawAfter.state!==rawBefore.state||!isDeepStrictEqual({...JSON.parse(rawAfter.report),nearLedger:undefined,ledgerDigest:undefined},{...JSON.parse(rawBefore.report),nearLedger:undefined,ledgerDigest:undefined}))throw new Error('NEAR_RAW_PRESERVATION_FAILED');
   if(!isDeepStrictEqual(after.report.nearLedger,data)||!isDeepStrictEqual(after.state,before.state)||!isDeepStrictEqual({...after.report,nearLedger:undefined,ledgerDigest:undefined},{...before.report,nearLedger:undefined,ledgerDigest:undefined}))throw new Error('NEAR_PRESERVATION_FAILED');
  });
  const countAfter=await counts();
  await mkdir('data/exports/near-ledger',{recursive:true,mode:0o700});
  await writeFile('data/exports/near-ledger/import-audit.json',JSON.stringify({backup,before:countBefore,after:countAfter,events:data.events.length,prices:data.prices.length,reconciliation:data.reconciliation,verified:true}),{mode:0o600});
  console.log('NEAR_SAVED_VERIFIED');
 }finally{await db.close();}
}
run().catch(error=>{console.error(error instanceof Error&&/^[A-Z_]+$/u.test(error.message)?error.message:'NEAR_IMPORT_FAILED');process.exitCode=1;});
