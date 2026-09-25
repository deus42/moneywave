import {readFile,realpath,mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {join,relative,resolve} from 'node:path';
import {parse} from 'csv-parse/sync';
import {isDeepStrictEqual} from 'node:util';
import {z} from 'zod';
import {parsePortfolioAnalyst} from '../src/server/brokerage/portfolio-analyst';
import {brokerageSchema} from '../src/server/workspace/brokerage';
import {WorkspaceStore,ledgerFingerprint} from '../src/server/workspace/store';
import {getDatabase,getSecretStore} from '../src/server/runtime/services';
import {resolveMoneyWavePaths} from '../src/server/runtime/paths';
import {createVerifiedBackup} from '../src/server/db/backup';
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
async function local(path:string){const root=await realpath('data'),file=await realpath(resolve(path)),rel=relative(root,file);if(!rel||rel.startsWith('..'))throw new Error('LOCAL_DATA_PATH_REQUIRED');return {file,bytes:await readFile(file)};}
async function run(){
 const args=process.argv.slice(2);if(!args[0]||args.slice(1).some(a=>a!=='--commit'))throw new Error('BROKER_ARGUMENTS');
 const config=z.object({pdf:z.string(),fxCsv:z.string(),accountKey:z.string().min(1),confirmedAccount:z.string(),cash:z.object({date:z.iso.date(),minor:z.number().int().nonnegative()})}).parse(JSON.parse((await local(args[0])).bytes.toString()));
 const pdf=await local(config.pdf),fx=await local(config.fxCsv);
 if(!pdf.bytes.length||pdf.bytes.length>20_000_000||pdf.bytes.subarray(0,5).toString()!=='%PDF-')throw new Error('BROKER_PDF_INVALID');
 const source=parsePortfolioAnalyst(execFileSync('pdftotext',['-layout','-','-'],{input:pdf.bytes,maxBuffer:10_000_000,stdio:['pipe','pipe','ignore']}).toString());
 if(source.identity!==config.confirmedAccount)throw new Error('BROKER_IDENTITY_CONFLICT');
 const today=new Date().toISOString().slice(0,10);
 if(config.cash.date>today||source.end>today||config.cash.date<=source.end)throw new Error('BROKER_CONFIRMATION_DATE');
 const fxRows=parse(fx.bytes,{columns:true,skip_empty_lines:true,bom:true}) as Record<string,string>[];
 if(fxRows.some(r=>r.CURRENCY!=='USD'||r.CURRENCY_DENOM!=='EUR'||r.FREQ!=='D'))throw new Error('BROKER_FX_SOURCE_INVALID');
 const rates=fxRows.map(r=>({date:r.TIME_PERIOD,usdPerEur:r.OBS_VALUE})).sort((a,b)=>a.date.localeCompare(b.date));
 const data=brokerageSchema.parse({provider:'IBKR',accountKey:config.accountKey,currency:'USD',sourceSha256:sha(pdf.bytes),start:source.start,end:source.end,statistics:source.statistics,cashFlows:source.cashFlows,observations:[...source.observations,{date:config.cash.date,precision:'day',source:'owner',nav:config.cash.minor,cash:config.cash.minor,equities:0,fixedIncome:0}],fx:{source:'ECB',evidenceSha256:sha(fx.bytes),rates}});
 if(data.observations.some(o=>{const r=rates.filter(r=>r.date<=o.date).at(-1);return !r||Date.parse(o.date)-Date.parse(r.date)>7*86400000;}))throw new Error('BROKER_FX_COVERAGE');
 const db=await getDatabase();try{
  const store=new WorkspaceStore(db),before=await store.read(),fingerprint=await ledgerFingerprint(db);
  if(before.report.ledgerDigest!==fingerprint)throw new Error('BROKER_REPORT_SOURCE_STALE');
  const rawBefore=(await db.get<{report:string;state:string}>(`SELECT r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`))!;
  const prior=before.report.brokerage;
  if(prior){
   if(prior.accountKey!==data.accountKey)throw new Error('BROKER_BINDING_CONFLICT');
   if(prior.cashFlows&&!isDeepStrictEqual(prior.cashFlows,data.cashFlows))throw new Error('BROKER_CASHFLOW_CONFLICT');
   for(const o of prior.observations){const next=data.observations.find(n=>n.date===o.date);if(next&&!isDeepStrictEqual(next,o))throw new Error('BROKER_OBSERVATION_CONFLICT');if(!next)data.observations.push(o);}
   data.observations.sort((a,b)=>a.date.localeCompare(b.date));
  }
  console.log('BROKER_PREVIEW_PASS');if(!args.includes('--commit'))return;
  if(isDeepStrictEqual(prior,data)){console.log('BROKER_ALREADY_SAVED');return;}
  const key=await getSecretStore().get('database-key'),backup=join(resolveMoneyWavePaths().backupDirectory,`ibkr-${randomUUID()}.backup`);
  try{await createVerifiedBackup({database:db,key,destinationPath:backup,reason:'manual'});}finally{key.fill(0);}
  const tables=['ledger_entries','source_records','balance_snapshots','movement_groups','movement_legs','category_assignments','cost_components','manual_position_facts','import_artifacts','workspace_reports','workspace_history'];
  const counts=async()=>Object.fromEntries(await Promise.all(tables.map(async t=>[t,(await db.get<{n:number}>(`SELECT count(*) AS n FROM ${t}`))!.n])));
  const countBefore=await counts();
  const protectedDigest=async()=>{const h=createHash('sha256');for(const t of tables.filter(t=>!['import_artifacts','workspace_reports','workspace_history'].includes(t)))for(const row of await db.all(`SELECT * FROM ${t} ORDER BY rowid`))h.update(JSON.stringify(row));return h.digest('hex');};
  const protectedBefore=await protectedDigest();
  await db.transaction(async()=>{
   const current=await store.read();if(current.revision!==before.revision||fingerprint!==await ledgerFingerprint(db))throw new Error('BROKER_CONCURRENT_CHANGE');
   for(const [bytes,kind] of [[pdf.bytes,'ibkr_portfolio_analyst'],[fx.bytes,'ecb_broker_valuation']] as const){
    const digest=sha(bytes);await db.run('INSERT OR IGNORE INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES(?,?,?,?,?,?)',[`broker:${digest}`,digest,bytes,bytes.length,kind,'1']);
    const saved=await db.get<{encrypted_bytes:Buffer}>('SELECT encrypted_bytes FROM import_artifacts WHERE sha256=?',[digest]);if(!saved||sha(saved.encrypted_bytes)!==digest)throw new Error('BROKER_SOURCE_READBACK_FAILED');
   }
   const report={...JSON.parse(rawBefore.report),brokerage:data,ledgerDigest:await ledgerFingerprint(db)},payload=JSON.stringify(report),digest=sha(payload);
   await db.run('INSERT OR IGNORE INTO workspace_reports(digest,payload_json) VALUES(?,?)',[digest,payload]);
   const state=rawBefore.state;
   await db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[before.revision+1,'report_refresh',state,state]);
   await db.run('UPDATE workspace_state SET report_digest=?,revision=? WHERE id=1',[digest,before.revision+1]);
   if(protectedBefore!==await protectedDigest())throw new Error('BROKER_LEDGER_CHANGED');
   const after=await store.read();
   const rawAfter=(await db.get<{report:string;state:string}>(`SELECT r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`))!;
   if(rawAfter.state!==rawBefore.state||!isDeepStrictEqual({...JSON.parse(rawAfter.report),brokerage:undefined,ledgerDigest:undefined},{...JSON.parse(rawBefore.report),brokerage:undefined,ledgerDigest:undefined}))throw new Error('BROKER_RAW_PRESERVATION_FAILED');
   if(!isDeepStrictEqual(after.report.brokerage,data)||!isDeepStrictEqual(after.state,before.state)||!isDeepStrictEqual({...after.report,brokerage:undefined,ledgerDigest:undefined},{...before.report,brokerage:undefined,ledgerDigest:undefined}))throw new Error('BROKER_PRESERVATION_FAILED');
  });
  const countAfter=await counts();
  await mkdir('data/exports/ibkr',{recursive:true,mode:0o700});
  await writeFile('data/exports/ibkr/import-audit.json',JSON.stringify({backup,before:countBefore,after:countAfter,observations:data.observations.length,verified:true}),{mode:0o600});
  console.log('BROKER_SAVED_VERIFIED');
 }finally{await db.close();}
}
run().catch(error=>{console.error(error instanceof Error&&/^[A-Z_]+$/u.test(error.message)?error.message:'BROKER_IMPORT_FAILED');process.exitCode=1;});
