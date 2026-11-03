import type {StatementProgress} from './statement-processing';
import {createHash,randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {chmod,copyFile,lstat,mkdir,mkdtemp,open,rm,stat,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,extname,isAbsolute,join,parse,resolve} from 'node:path';
import type {EncryptedDatabase} from '../src/server/db/database';

export const STATEMENT_LIMIT=8*1024*1024;
export interface StatementInput {accountId?:string;filename:string;through?:string;revision:number}
export interface StatementReceipt {artifactId:string;accountId:string;accountIds?:string[];filename:string;extension:string;sha256:string;size:number;uploadedAt:string;through:string|null;detectionBasis?:StatementDetection['basis'];currencies?:string[]}
export interface StatementDetection {status:'matched'|'ambiguous'|'unmatched'|'unsupported';accountId:string|null;accountIds?:string[];basis:'imported_file'|'identifier'|'existing_binding'|null;currencies?:string[]}
export interface AccountUpdate {id:string;name:string;provider:string;currency:string;kind:string;scope:string;dataThrough:string|null;precision:'day'|'month'|null;source:string|null;lastImportedAt:string|null;upload: (StatementReceipt&{status:'saved'|'processed'})|null}
export interface AccountStatementSource {process?(artifactId:string,onProgress:(progress:StatementProgress)=>void):Promise<StatementProgress>;processing?():Promise<StatementProgress|null>;read():Promise<{revision:number;accounts:AccountUpdate[]}>;detect(input:{filename:string},bytes:Buffer):Promise<StatementDetection>;save(input:StatementInput,bytes:Buffer):Promise<{duplicate:boolean;receipt:StatementReceipt}>}
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
/** Legacy receipts have one account; new receipts may cover several known accounts. */
export const statementAccountIds=(receipt:{accountId:string;accountIds?:string[]})=>[...new Set(receipt.accountIds??[receipt.accountId])].sort();

/** Shared native-host backup gate; the key never crosses the container pipe. */
type BackupInput={database:EncryptedDatabase;directory:string;key:Buffer;openDatabase:(path:string,key:Buffer)=>Promise<EncryptedDatabase>};
export async function backupBeforeStatement(input:BackupInput){await verifiedBackup(input);}
/** The same gate, returning the verified copy's path (the report refresh rehearses on it). */
export async function verifiedBackup(input:BackupInput&{name?:string}):Promise<string>{
 if(input.key.length!==32)throw new Error('STATEMENT_BACKUP_FAILED');
 await mkdir(input.directory,{recursive:true,mode:0o700});
 const path=join(input.directory,`${input.name??'before-statement'}-${randomUUID()}.backup`);
 let attached=false,created=false,phase='SCHEMA';const temporary=await mkdtemp(join(tmpdir(),'moneywave-statement-restore-'));
 try{
  const required=(await input.database.all<{name:string}>("SELECT name FROM sqlite_master WHERE type='table'")).map(t=>t.name);
  // The stage opens an existing database without OPEN_CREATE; ATTACH inherits
  // those flags. Reserve the owner-only destination before attaching it.
  phase='CREATE';const destination=await open(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);created=true;await destination.close();
  phase='ATTACH';await input.database.run(`ATTACH DATABASE ? AS statement_backup KEY "x'${input.key.toString('hex')}'"`,[path]);attached=true;
  phase='EXPORT';await input.database.get("SELECT sqlcipher_export('statement_backup') AS exported");
  const version=await input.database.get<{user_version:number}>('PRAGMA user_version');
  phase='VERSION';await input.database.exec(`PRAGMA statement_backup.user_version=${version?.user_version??0}`);
  phase='DETACH';await input.database.exec('DETACH DATABASE statement_backup');attached=false;
  await chmod(path,0o600);if((await stat(path)).size<=0)throw new Error('STATEMENT_BACKUP_FAILED');
  phase='COPY';const restored=join(temporary,'restore.db');await copyFile(path,restored);await chmod(restored,0o600);
  phase='OPEN';const check=await input.openDatabase(restored,input.key);
  try{
   phase='VERIFY';const integrity=await check.get<{integrity_check:string}>('PRAGMA integrity_check'),tables=await check.all<{name:string}>("SELECT name FROM sqlite_master WHERE type='table'");
   if(integrity?.integrity_check!=='ok'||!required.every(t=>tables.some(row=>row.name===t)))throw new Error('STATEMENT_BACKUP_FAILED');
  }finally{await check.close();}
  return path;
 }catch{if(attached)await input.database.exec('DETACH DATABASE statement_backup').catch(()=>undefined);if(created)await rm(path,{force:true}).catch(()=>undefined);throw new Error(`STATEMENT_BACKUP_FAILED_${phase}`);}
 finally{await rm(temporary,{recursive:true,force:true});}
}

export function validateStatement(input:StatementInput,bytes:Buffer,today:string){
 if(!input||typeof input.filename!=='string'||!input.filename.trim()||input.filename.length>240||/[\x00-\x1f\x7f/\\]/u.test(input.filename)||!Number.isSafeInteger(input.revision)||input.revision<0)throw new Error('STATEMENT_INPUT_INVALID');
 const extension=extname(input.filename).toLowerCase();
 if(!['.csv','.xls','.xlsx','.pdf','.json'].includes(extension))throw new Error('STATEMENT_FORMAT_UNSUPPORTED');
 if(!Buffer.isBuffer(bytes)||!bytes.length)throw new Error('STATEMENT_EMPTY');
 if(bytes.length>STATEMENT_LIMIT)throw new Error('STATEMENT_TOO_LARGE');
 if(input.through!==undefined&&(typeof input.through!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(input.through)||!Number.isFinite(Date.parse(input.through))||new Date(input.through).toISOString().slice(0,10)!==input.through||input.through>today))throw new Error('STATEMENT_DATE_INVALID');
 const legacyXls=bytes.subarray(0,8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]))||/^<(?:!doctype\s+html|html|table|\?xml)\b/iu.test(bytes.subarray(0,512).toString('utf8').trimStart());
 const utf16Encoding=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':null;
 let utf16Csv=false;if(extension==='.csv'&&utf16Encoding&&bytes.length%2===0){try{const text=new TextDecoder(utf16Encoding,{fatal:true}).decode(bytes);utf16Csv=!text.includes('\u0000');}catch{/* Reject malformed UTF-16. */}}
 if(extension==='.pdf'&&!bytes.subarray(0,5).equals(Buffer.from('%PDF-'))||extension==='.xlsx'&&!bytes.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04]))||extension==='.xls'&&!legacyXls||extension==='.csv'&&bytes.includes(0)&&!utf16Csv||extension==='.json'&&!bytes.subarray(0,100).toString('utf8').startsWith('{"moneywaveAcquisition":1,'))throw new Error('STATEMENT_FORMAT_UNSUPPORTED');
 return extension;
}

/** Server-selected paths only. Refuse symlink traversal, including parent directories. */
async function privateDirectory(directory:string){
 if(!isAbsolute(directory))throw new Error('STATEMENT_STORAGE_UNSAFE');
 let current=parse(directory).root;
 for(const part of resolve(directory).slice(current.length).split('/')){
  current=join(current,part);
  try{await mkdir(current,{mode:0o700});}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
  const info=await lstat(current);
  if(info.isSymbolicLink()||!info.isDirectory())throw new Error('STATEMENT_STORAGE_UNSAFE');
 }
 await chmod(directory,0o700);
}
async function verifyCopy(path:string,expected:string,size:number){
 const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const info=await file.stat();if(!info.isFile()||info.size!==size||info.nlink!==1)throw new Error('STATEMENT_COPY_CONFLICT');
  const bytes=await file.readFile();try{if(hash(bytes)!==expected)throw new Error('STATEMENT_COPY_CONFLICT');}finally{bytes.fill(0);}
  await file.chmod(0o600);
 }finally{await file.close();}
}
async function ensureCopy(path:string,bytes:Buffer,sha256:string){
 await privateDirectory(dirname(path));
 try{await verifyCopy(path,sha256,bytes.length);return false;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
 const file=await open(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{await file.writeFile(bytes);await file.sync();}catch(error){await file.close();await unlink(path).catch(()=>undefined);throw error;}
 await file.close();
 try{await verifyCopy(path,sha256,bytes.length);return true;}catch(error){await unlink(path).catch(()=>undefined);throw error;}
}

/** No schema or financial writes: immutable bytes + an encrypted append-only receipt. */
export class AccountStatements implements AccountStatementSource {
 readonly db:EncryptedDatabase;readonly directory:string;readonly backup:()=>Promise<void>;readonly now:()=>Date;readonly identify?: (bytes:Buffer)=>Promise<StatementDetection>;
 constructor(input:{database:EncryptedDatabase;copyDirectory:string;backup:()=>Promise<void>;now?:()=>Date;identify?:(bytes:Buffer)=>Promise<StatementDetection>}){this.db=input.database;this.directory=resolve(input.copyDirectory);this.backup=input.backup;this.now=input.now??(()=>new Date());this.identify=input.identify;}
 async detect(input:{filename:string},bytes:Buffer):Promise<StatementDetection>{
  validateStatement({accountId:'detection',filename:input?.filename,revision:0},bytes,this.now().toISOString().slice(0,10));
  const current=await this.read(),sha256=hash(bytes);
  const known=await this.db.all<{id:string}>(`SELECT DISTINCT e.account_id AS id FROM import_artifacts a JOIN import_batches b ON b.artifact_id=a.id JOIN source_records s ON s.batch_id=b.id JOIN transaction_evidence t ON t.source_record_id=s.id JOIN ledger_entries e ON e.id=t.ledger_entry_id WHERE a.sha256=? UNION SELECT DISTINCT n.account_id AS id FROM import_artifacts a JOIN import_batches b ON b.artifact_id=a.id JOIN source_records s ON s.batch_id=b.id JOIN balance_snapshots n ON n.source_record_id=s.id WHERE a.sha256=?`,[sha256,sha256]);
  const bound=known.filter(a=>current.accounts.some(c=>c.id===a.id));
  if(bound.length!==known.length)return {status:'ambiguous',accountId:null,basis:null};
  if(bound.length){const accountIds=bound.map(a=>a.id).sort();return {status:'matched',accountId:accountIds[0],...(accountIds.length>1?{accountIds}:{}),basis:'imported_file'} as StatementDetection;}
  const broker=await this.db.get<{report:string}>(`SELECT r.payload_json AS report FROM workspace_reports r JOIN workspace_state s ON s.report_digest=r.digest WHERE s.id=1`),data=broker?JSON.parse(broker.report).brokerage:null;
  if(data?.sourceSha256===sha256)return {status:'matched',accountId:`broker:${data.accountKey}`,basis:'imported_file'};
  return this.identify?this.identify(bytes):{status:'unsupported',accountId:null,basis:null};
 }
 async receipts(){
  const rows=await this.db.all<{receipt:string;parser:string}>(`SELECT h.after_json AS receipt,a.parser_kind AS parser FROM workspace_history h JOIN import_artifacts a ON a.id=json_extract(h.after_json,'$.artifactId') WHERE h.action='statementUpload' ORDER BY h.revision DESC`);
  const seen=new Set<string>();
  return rows.map(row=>({...JSON.parse(row.receipt) as StatementReceipt,status:row.parser==='statement_upload'?'saved' as const:'processed' as const})).filter(r=>{if(seen.has(r.artifactId))return false;seen.add(r.artifactId);return true;});
 }
 async read(){
  const current=await this.db.get<{revision:number;report:string}>(`SELECT s.revision,r.payload_json AS report FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`);
  if(!current)throw new Error('WORKSPACE_NOT_INITIALIZED');
  const today=this.now().toISOString().slice(0,10),accounts=await this.db.all<AccountUpdate&{transactionDate:string|null;balanceDate:string|null;manualMonth:string|null}>(`SELECT a.id,a.display_name AS name,p.code AS provider,a.currency,a.account_type AS kind,a.owner_scope AS scope,
    (SELECT MAX(substr(e.occurred_at,1,10)) FROM ledger_entries e WHERE e.account_id=a.id AND substr(e.occurred_at,1,10)<=?) AS transactionDate,
    (SELECT MAX(substr(b.observed_at,1,10)) FROM balance_snapshots b WHERE b.account_id=a.id AND substr(b.observed_at,1,10)<=?) AS balanceDate,
    (SELECT MAX(f.period) FROM manual_position_series m JOIN manual_position_facts f ON f.series_id=m.id WHERE m.account_id=a.id AND date(f.period||'-01','+1 month','-1 day')<=?) AS manualMonth,
    (SELECT MAX(i.imported_at) FROM transaction_evidence t JOIN ledger_entries e ON e.id=t.ledger_entry_id JOIN source_records r ON r.id=t.source_record_id JOIN import_batches b ON b.id=r.batch_id JOIN import_artifacts i ON i.id=b.artifact_id WHERE e.account_id=a.id) AS lastImportedAt
    FROM accounts a JOIN providers p ON p.id=a.provider_id ORDER BY p.code,a.display_name,a.currency`,[today,today,today]);
  const result:AccountUpdate[]=accounts.map(({transactionDate,balanceDate,manualMonth,...account})=>{
   const day=[transactionDate,balanceDate].filter((v):v is string=>Boolean(v)).sort().at(-1)??null;
   const monthBoundary=manualMonth?new Date(Date.UTC(Number(manualMonth.slice(0,4)),Number(manualMonth.slice(5,7)),0)).toISOString().slice(0,10):null;
   const manualLater=manualMonth&&(!day||monthBoundary!>day);
   return {...account,dataThrough:manualLater?manualMonth:day,precision:manualLater?'month':day?'day':null,source:manualLater?'manual':day?'statement':null,upload:null};
  });
  const manual=await this.db.all<{id:string;name:string;provider:string;currency:string;kind:string;month:string|null}>(`SELECT m.id,m.display_name AS name,m.provider_code AS provider,m.currency,m.position_kind AS kind,MAX(CASE WHEN date(f.period||'-01','+1 month','-1 day')<=? THEN f.period END) AS month FROM manual_position_series m LEFT JOIN manual_position_facts f ON f.series_id=m.id WHERE m.account_id IS NULL GROUP BY m.id ORDER BY m.display_name,m.currency`,[today]);
  for(const m of manual)result.push({id:`manual:${m.id}`,name:m.name,provider:m.provider,currency:m.currency,kind:m.kind,scope:'PERSONAL',dataThrough:m.month,precision:m.month?'month':null,source:m.month?'manual':null,lastImportedAt:null,upload:null});
  const wallets=await this.db.all<{id:string;date:string;payload:string}>(`SELECT wallet_key AS id,MAX(observed_at) AS date,payload_json AS payload FROM crypto_observations WHERE substr(observed_at,1,10)<=? GROUP BY wallet_key`,[today]);
  for(const wallet of wallets){const p=JSON.parse(wallet.payload);result.push({id:`crypto:${wallet.id}`,name:p.account??p.wallet?.account??wallet.id,provider:p.chain??p.wallet?.chain??'crypto',currency:'USD',kind:'wallet',scope:'PERSONAL',dataThrough:wallet.date.slice(0,10),precision:'day',source:'observation',lastImportedAt:null,upload:null});}
  const report=JSON.parse(current.report),broker=report.brokerage;
  if(broker){const latest=broker.observations.filter((o:{date:string})=>o.date<=today).sort((a:{date:string},b:{date:string})=>a.date.localeCompare(b.date)).at(-1);result.push({id:`broker:${broker.accountKey}`,name:'IBKR',provider:'ibkr',currency:'USD',kind:'brokerage',scope:'PERSONAL',dataThrough:latest?(latest.precision==='month'?latest.date.slice(0,7):latest.date):null,precision:latest?.precision??null,source:latest?.source??null,lastImportedAt:null,upload:null});}
  for(const receipt of await this.receipts())for(const id of statementAccountIds(receipt)){const account=result.find(a=>a.id===id);if(account&&!account.upload)account.upload=receipt;}
  return {revision:current.revision,accounts:result};
 }
 async save(input:StatementInput,bytes:Buffer){
  const extension=validateStatement(input,bytes,this.now().toISOString().slice(0,10));
  const detected=await this.detect({filename:input.filename},bytes);
  if(detected.status!=='matched'||!detected.accountId)throw new Error(detected.status==='ambiguous'?'STATEMENT_ACCOUNT_AMBIGUOUS':'STATEMENT_ACCOUNT_UNRECOGNIZED');
  const accountIds=statementAccountIds({accountId:detected.accountId,accountIds:detected.accountIds}),accountId=accountIds[0];
  const current=await this.read();if(!accountIds.length||!accountIds.includes(detected.accountId)||!accountIds.every(id=>current.accounts.some(a=>a.id===id)))throw new Error('STATEMENT_ACCOUNT_INVALID');
  const sha256=hash(bytes),receipts=await this.receipts(),existing=receipts.find(r=>r.sha256===sha256);
  if(existing&&JSON.stringify(statementAccountIds(existing))===JSON.stringify(accountIds)&&(detected.basis==='imported_file'||existing.detectionBasis===detected.basis&&JSON.stringify(existing.currencies??[])===JSON.stringify(detected.currencies??[]))){await this.verifyArtifact(existing);await ensureCopy(join(this.directory,sha256+existing.extension),bytes,sha256);return {duplicate:true,receipt:existing};}
  if(input.revision!==current.revision)throw new Error('REVISION_CONFLICT');
  await this.backup();
  const path=join(this.directory,sha256+extension);let created=false;
  try{
   created=await ensureCopy(path,bytes,sha256);
   const receipt=await this.db.transaction(async()=>{
    const state=await this.db.get<{revision:number}>('SELECT revision FROM workspace_state WHERE id=1');
    if(state?.revision!==input.revision)throw new Error('REVISION_CONFLICT');
    const known=await this.db.get<{id:string;kind:string}>('SELECT id,parser_kind AS kind FROM import_artifacts WHERE sha256=?',[sha256]);
    if(known&&known.kind!=='statement_upload')for(const target of accountIds){
      const bound=await this.db.get<{present:number}>(`SELECT 1 AS present FROM import_batches b JOIN source_records s ON s.batch_id=b.id WHERE b.artifact_id=? AND (EXISTS(SELECT 1 FROM transaction_evidence t JOIN ledger_entries e ON e.id=t.ledger_entry_id WHERE t.source_record_id=s.id AND e.account_id=?) OR EXISTS(SELECT 1 FROM balance_snapshots n WHERE n.source_record_id=s.id AND n.account_id=?)) LIMIT 1`,[known.id,target,target]);
      const sourceAccount=current.accounts.find(a=>a.id===target);
      const report=current.accounts.some(a=>a.id===target&&a.kind==='brokerage')?await this.db.get<{report:string}>(`SELECT r.payload_json AS report FROM workspace_reports r JOIN workspace_state s ON s.report_digest=r.digest WHERE s.id=1`):null;
      const brokerBound=sourceAccount?.kind==='brokerage'&&report&&JSON.parse(report.report).brokerage?.sourceSha256===sha256;
      if(!bound&&!brokerBound)throw new Error('STATEMENT_ACCOUNT_CONFLICT');
    }
    const receipt:StatementReceipt={artifactId:known?.id??randomUUID(),accountId,...(accountIds.length>1?{accountIds}:{}),filename:input.filename,extension,sha256,size:bytes.length,uploadedAt:existing?.uploadedAt??this.now().toISOString(),through:existing?.through??input.through??null,detectionBasis:detected.basis,...(detected.currencies?{currencies:detected.currencies}:{})};
    if(!known)await this.db.run(`INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES(?,?,?,?,'statement_upload','statement-upload@1')`,[receipt.artifactId,sha256,bytes,bytes.length]);
    await this.verifyArtifact(receipt);
    // Overlay bytes are unchanged; this action cannot be undone as a financial edit.
    await this.db.run(`INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,'statementUpload',?,?)`,[state.revision+1,JSON.stringify(existing??{}),JSON.stringify(receipt)]);
    await this.db.run('UPDATE workspace_state SET revision=? WHERE id=1',[state.revision+1]);
    return receipt;
   });
   return {duplicate:false,receipt};
  }catch(error){if(created)await unlink(path).catch(()=>undefined);throw error;}
 }
 async verifyArtifact(receipt:StatementReceipt){
  const artifact=await this.db.get<{bytes:Buffer;size:number;sha256:string}>('SELECT encrypted_bytes AS bytes,size_bytes AS size,sha256 FROM import_artifacts WHERE id=?',[receipt.artifactId]);
  try{if(!artifact||artifact.size!==receipt.size||artifact.bytes.length!==receipt.size||artifact.sha256!==receipt.sha256||hash(artifact.bytes)!==receipt.sha256)throw new Error('STATEMENT_SECURE_COPY_CONFLICT');}finally{artifact?.bytes.fill(0);}
 }
}
