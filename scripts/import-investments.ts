import {readFile,realpath,mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {join,relative,resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {z} from 'zod';
import {investmentJournalSchema,validateInvestmentBinding} from '../src/server/workspace/investments';
import {parseInvestmentAttribution} from '../src/server/brokerage/investment-attribution';
import {WorkspaceStore,ledgerFingerprint} from '../src/server/workspace/store';
import {getDatabase,getSecretStore} from '../src/server/runtime/services';
import {resolveMoneyWavePaths} from '../src/server/runtime/paths';
import {createVerifiedBackup} from '../src/server/db/backup';

const hash=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
async function local(path:string){
 const root=await realpath('data'),file=await realpath(resolve(path)),rel=relative(root,file);
 if(!rel||rel.startsWith('..'))throw new Error('LOCAL_DATA_PATH_REQUIRED');
 return readFile(file);
}
async function run(){
 const args=process.argv.slice(2);if(!args[0]||args.slice(1).some(a=>a!=='--commit'))throw new Error('INVESTMENT_ARGUMENTS');
 const config=z.object({journal:investmentJournalSchema.omit({attribution:true}),pdf:z.string().optional()}).parse(JSON.parse((await local(args[0])).toString()));
 if(config.journal.recordedAt>new Date().toISOString().slice(0,10))throw new Error('INVESTMENT_FUTURE_NOTE');
 const db=await getDatabase();
 try{
  const store=new WorkspaceStore(db),before=await store.read();
  const raw=await db.get<{report:string;state:string}>('SELECT r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1');
  if(!raw)throw new Error('WORKSPACE_NOT_INITIALIZED');
  const journal=investmentJournalSchema.parse(config.journal);
  if(config.pdf){
   const pdf=await local(config.pdf),broker=before.report.brokerage;
   if(!broker||hash(pdf)!==broker.sourceSha256)throw new Error('INVESTMENT_SOURCE_MISMATCH');
   const saved=await db.get<{encrypted_bytes:Buffer}>('SELECT encrypted_bytes FROM import_artifacts WHERE sha256=?',[broker.sourceSha256]);
   if(!saved||hash(saved.encrypted_bytes)!==broker.sourceSha256)throw new Error('INVESTMENT_SOURCE_MISSING');
   const text=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,maxBuffer:10_000_000,stdio:['pipe','pipe','ignore']}).toString();
   journal.attribution=parseInvestmentAttribution(text,{sourceSha256:broker.sourceSha256,start:broker.start,end:broker.end});
  }else journal.attribution=before.report.investments?.attribution;
  validateInvestmentBinding(before.report,journal);
  console.log('INVESTMENT_PREVIEW_PASS');
  if(!args.includes('--commit'))return;
  if(isDeepStrictEqual(before.report.investments,journal)){console.log('INVESTMENT_ALREADY_SAVED');return;}
  const fingerprint=await ledgerFingerprint(db),key=await getSecretStore().get('database-key');
  const backup=join(resolveMoneyWavePaths().backupDirectory,`investments-${randomUUID()}.backup`);
  try{await createVerifiedBackup({database:db,key,destinationPath:backup,reason:'manual'});}finally{key.fill(0);}
  const tables=['ledger_entries','source_records','import_artifacts','balance_snapshots','category_assignments','movement_groups','movement_legs','cost_components','manual_position_facts','crypto_observations','workspace_reports','workspace_history'];
  const counts=async()=>Object.fromEntries(await Promise.all(tables.map(async t=>[t,(await db.get<{n:number}>(`SELECT count(*) AS n FROM ${t}`))!.n])));
  const countsBefore=await counts();
  const cryptoBefore=hash(JSON.stringify(await db.all('SELECT * FROM crypto_observations ORDER BY digest')));
  await db.transaction(async()=>{
   const current=await store.read();
   if(current.revision!==before.revision||current.digest!==before.digest||await ledgerFingerprint(db)!==fingerprint)throw new Error('INVESTMENT_CONCURRENT_CHANGE');
   const next={...JSON.parse(raw.report),investments:journal},payload=JSON.stringify(next),digest=hash(payload);
   await db.run('INSERT OR IGNORE INTO workspace_reports(digest,payload_json) VALUES(?,?)',[digest,payload]);
   await db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[before.revision+1,'report_refresh',raw.state,raw.state]);
   await db.run('UPDATE workspace_state SET report_digest=?,revision=? WHERE id=1',[digest,before.revision+1]);
   const after=await store.read();
   const readback=await db.get<{report:string;state:string}>('SELECT r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1');
   if(!readback||readback.state!==raw.state||!isDeepStrictEqual(after.report.investments,journal)||!isDeepStrictEqual({...JSON.parse(readback.report),investments:undefined},{...JSON.parse(raw.report),investments:undefined}))throw new Error('INVESTMENT_READBACK_FAILED');
   if(await ledgerFingerprint(db)!==fingerprint||hash(JSON.stringify(await db.all('SELECT * FROM crypto_observations ORDER BY digest')))!==cryptoBefore)throw new Error('INVESTMENT_PROTECTED_DATA_CHANGED');
  });
  await mkdir('data/exports/investments',{recursive:true,mode:0o700});
  await writeFile('data/exports/investments/import-audit.json',JSON.stringify({backup,before:countsBefore,after:await counts(),verified:true}),{mode:0o600});
  console.log('INVESTMENT_SAVED_VERIFIED');
 }finally{await db.close();}
}
run().catch(error=>{console.error(error instanceof Error&&/^[A-Z_]+$/u.test(error.message)?error.message:'INVESTMENT_IMPORT_FAILED');process.exitCode=1;});
