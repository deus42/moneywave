import {monobankCsvBinding} from './monobank-csv-binding';
import {createHash,randomUUID} from 'node:crypto';
import type {EncryptedDatabase} from '../src/server/db/database';
import {deriveIdentifierHmacKey} from '../src/server/secrets/key-derivation';
import {createStatementImportAdapter,type ImportAdapter} from '../src/server/import/adapter';
import {ImportRepository,type ImportAccountRegistration} from '../src/server/import/repository';
import {PrivatPersonalStatementAdapter} from '../src/server/import/privat-personal';
import {PrivatFopJournalAdapter} from '../src/server/import/privat-fop';
import {MonobankStatementAdapter} from '../src/server/import/monobank';
import {ErsteStatementAdapter} from '../src/server/import/erste';
import {ZenStatementAdapter} from '../src/server/import/zen';
import {WiseStatementAdapter} from '../src/server/import/wise';
import {RevolutStatementAdapter} from '../src/server/import/revolut';
import {RevolutConsolidatedAdapter,alignConsolidatedOverlaps} from '../src/server/import/revolut-consolidated';
import type {OwnerScope} from '../src/server/import/types';
import {statementAccountIds,type StatementReceipt} from './account-statements';
import {detectStatementAccount} from './statement-account-detection';

export interface StatementProgress {id:string;artifactId:string;status:'running'|'complete'|'failed'|'interrupted';phase:'checking'|'backup'|'importing'|'verifying'|'complete';completed:number;total:number|null;created:number;warnings:number;error?:string}
export const validArtifactId=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(value);
export async function readStatementProgress(database:EncryptedDatabase):Promise<StatementProgress|null>{
 const receipt=await database.get<{artifactId:string}>("SELECT json_extract(after_json,'$.artifactId') AS artifactId FROM workspace_history WHERE action IN ('statementUpload','statementProcess') ORDER BY revision DESC LIMIT 1");
 if(!receipt?.artifactId)return null;
 const row=await database.get<{payload:string}>("SELECT safe_details_json AS payload FROM audit_events WHERE event_code='STATEMENT_PROCESSING' AND entity_id=? ORDER BY rowid DESC LIMIT 1",[receipt.artifactId]);
 if(!row){
  const artifact=await database.get<{kind:string}>('SELECT parser_kind AS kind FROM import_artifacts WHERE id=?',[receipt.artifactId]);
  return artifact?.kind==='statement_upload'?{id:receipt.artifactId,artifactId:receipt.artifactId,status:'interrupted',phase:'checking',completed:0,total:null,created:0,warnings:0,error:'STATEMENT_PROCESSING_INTERRUPTED'}:null;
 }
 const progress=JSON.parse(row.payload) as StatementProgress;
 return progress.status==='running'?{...progress,status:'interrupted',error:'STATEMENT_PROCESSING_INTERRUPTED'}:progress;
}

async function adaptersFor(db:EncryptedDatabase,key:Buffer,bytes:Buffer):Promise<ImportAdapter[]>{
 const csv=await monobankCsvBinding(db,bytes);
 const options={identifierKey:key},personal=new PrivatPersonalStatementAdapter(options),fop=new PrivatFopJournalAdapter(options),mono=new MonobankStatementAdapter({...options,csvIdentity:csv.identity}),erste=new ErsteStatementAdapter(options),zen=new ZenStatementAdapter(options);
 const adapters:ImportAdapter[]=[
  createStatementImportAdapter({providerCode:'erste',providerDisplayName:'Erste',parserKind:'erste_personal',parserVersion:'erste-personal@1',ownershipPolicy:'all_discovered',statement:erste,discover:p=>erste.discoverAccounts(p),identifierKind:'account'}),
  createStatementImportAdapter({providerCode:'zen',providerDisplayName:'ZEN',parserKind:'zen_personal',parserVersion:'zen-personal@1',ownershipPolicy:'all_discovered',statement:zen,discover:p=>zen.discoverAccounts(p),identifierKind:'account'}),
  createStatementImportAdapter({providerCode:'monobank',providerDisplayName:'Monobank',parserKind:'monobank_personal',parserVersion:'monobank-personal@1',ownershipPolicy:'all_discovered',statement:mono,discover:p=>mono.discoverAccounts(p),identifierKind:'account'}),
  createStatementImportAdapter({providerCode:'privatbank',providerDisplayName:'PrivatBank',parserKind:'privat_personal',parserVersion:'privat-personal@1',ownershipPolicy:'all_discovered',statement:personal,discover:p=>personal.discoverInstruments(p),identifierKind:'instrument'}),
  createStatementImportAdapter({providerCode:'privatbank',providerDisplayName:'PrivatBank',parserKind:'privat_fop_journal',parserVersion:'privat-fop-journal@1',ownershipPolicy:'at_least_one',statement:fop,discover:p=>fop.discoverAccounts(p),identifierKind:'account'}),
 ];
 for(const provider of ['wise','revolut'] as const){
  const bindings=await db.all<{id:string}>("SELECT m.id FROM manual_position_series m JOIN accounts a ON a.id=m.account_id JOIN providers p ON p.id=a.provider_id WHERE m.provider_code=? AND p.code=? AND m.currency='EUR' AND a.currency='EUR' AND m.position_kind='bank'",[provider,provider]);
  if(bindings.length!==1)continue;
  const bound={identifierKey:key,accountIdentifier:`${provider}-local-user-binding:${bindings[0]!.id}`};
  if(provider==='wise'){const statement=new WiseStatementAdapter(bound);adapters.push(createStatementImportAdapter({providerCode:provider,providerDisplayName:'Wise',parserKind:'wise_personal',parserVersion:'wise-personal@1',ownershipPolicy:'all_discovered',statement,discover:p=>statement.discoverAccounts(p),identifierKind:'account'}));}
  else{
   const statement=new RevolutStatementAdapter(bound);adapters.push(createStatementImportAdapter({providerCode:provider,providerDisplayName:'Revolut',parserKind:'revolut_personal',parserVersion:'revolut-personal@1',ownershipPolicy:'all_discovered',statement,discover:p=>statement.discoverAccounts(p),identifierKind:'account'}));
   const consolidated=new RevolutConsolidatedAdapter(bound);
   adapters.push({providerCode:provider,providerDisplayName:'Revolut',parserKind:'revolut_personal',parserVersion:'revolut-consolidated@1',ownershipPolicy:'all_discovered',probe:bytes=>({matched:bytes.subarray(0,40).toString().startsWith('Current Accounts Summaries')}),inspect:bytes=>({rowCount:consolidated.parse(bytes).rows.length,identifiers:[{...consolidated.discoverAccount(),identifierKind:'account'}]}),normalize:(bytes,context)=>consolidated.normalize(consolidated.parse(bytes),context),reconcile:value=>consolidated.reconcile(value)});
  }
 }
 return adapters;
}

/** Fixed, local, existing-identity-only processing. Caller supplies no mapping or path. */
export async function processStatement(input:{database:EncryptedDatabase;key:Buffer;artifactId:string;backup:()=>Promise<void>;onProgress:(progress:StatementProgress)=>void}):Promise<StatementProgress>{
 const {database:db,artifactId}=input;
 if(!validArtifactId(artifactId))throw new Error('STATEMENT_INPUT_INVALID');
 const state:StatementProgress={id:randomUUID(),artifactId,status:'running',phase:'checking',completed:0,total:null,created:0,warnings:0};
 const publish=(patch:Partial<StatementProgress>)=>{Object.assign(state,patch);input.onProgress({...state});};
 let bytes:Buffer|undefined,identifierKey:Buffer|undefined,journaled=false;
 const persist=()=>db.run("UPDATE audit_events SET safe_details_json=? WHERE id=?",[JSON.stringify(state),state.id]);
 try{
  publish({});
  const row=await db.get<{receipt:string}>("SELECT after_json AS receipt FROM workspace_history WHERE action='statementUpload' AND json_extract(after_json,'$.artifactId')=? ORDER BY revision DESC LIMIT 1",[artifactId]);
  if(!row)throw new Error('STATEMENT_ACCOUNT_INVALID');
  const receipt=JSON.parse(row.receipt) as StatementReceipt;
  const artifact=await db.get<{bytes:Buffer;sha256:string;kind:string;size:number}>("SELECT encrypted_bytes AS bytes,sha256,parser_kind AS kind,size_bytes AS size FROM import_artifacts WHERE id=?",[artifactId]);
  bytes=artifact?.bytes;
  if(!artifact||!bytes||bytes.length!==receipt.size||artifact.size!==receipt.size||artifact.sha256!==receipt.sha256||createHash('sha256').update(bytes).digest('hex')!==receipt.sha256)throw new Error('STATEMENT_SECURE_COPY_CONFLICT');
  if(artifact.kind!=='statement_upload'){
   const batch=await db.get<{total:number;warnings:number}>("SELECT row_count AS total,unresolved_count+rejected_count AS warnings FROM import_batches WHERE artifact_id=? AND status='committed'",[artifactId]);
   publish({status:'complete',phase:'complete',completed:batch?.total??0,total:batch?.total??0,warnings:batch?.warnings??0});return state;
  }
  const detection=await detectStatementAccount(db,bytes,input.key);
  if(detection.status!=='matched'||!detection.accountId||JSON.stringify(statementAccountIds({accountId:detection.accountId,accountIds:detection.accountIds}))!==JSON.stringify(statementAccountIds(receipt)))throw new Error('STATEMENT_ACCOUNT_CONFLICT');
  identifierKey=deriveIdentifierHmacKey(input.key);
  const adapter=(await adaptersFor(db,identifierKey,bytes)).find(a=>a.probe(bytes!).matched);
  if(!adapter)throw new Error('STATEMENT_PROCESSING_UNSUPPORTED');
  const discovered=adapter.inspect(bytes),registrations:ImportAccountRegistration[]=[];
  if(!discovered.rowCount)throw new Error('STATEMENT_PROCESSING_EMPTY');
  for(const identity of discovered.identifiers){
   if(identity.currencies.length!==1)throw new Error('STATEMENT_ACCOUNT_CONFLICT');
   const instrument=identity.identifierKind==='instrument';
   const matches=await db.all<{id:string;name:string;scope:OwnerScope;kind:string;currency:string;instrumentId?:string}>(`SELECT a.id,a.display_name AS name,a.owner_scope AS scope,a.account_type AS kind,a.currency,${instrument?'i.id':'NULL'} AS instrumentId FROM accounts a JOIN providers p ON p.id=a.provider_id ${instrument?'JOIN account_instruments i ON i.account_id=a.id':''} WHERE p.code=? AND ${instrument?'i.identifier_hmac':'a.identifier_hmac'}=? AND a.currency=?`,[adapter.providerCode,identity.identifierHash,identity.currencies[0]!]);
   const matched=matches.filter(a=>statementAccountIds(receipt).includes(a.id));
   if(!matched.length&&adapter.ownershipPolicy==='at_least_one')continue;
   if(matched.length!==1)throw new Error('STATEMENT_ACCOUNT_CONFLICT');
   const account=matched[0]!;let instrumentId=account.instrumentId,instrumentDisplay=identity.instrumentDisplay;
   if(identity.instrumentIdentifierHash){const card=await db.get<{id:string;accountId:string;display:string}>('SELECT id,account_id AS accountId,masked_display AS display FROM account_instruments WHERE identifier_hmac=?',[identity.instrumentIdentifierHash]);if(!card||card.accountId!==account.id)throw new Error('STATEMENT_ACCOUNT_CONFLICT');instrumentId=card.id;instrumentDisplay=card.display;}
   registrations.push({accountId:account.id,displayName:account.name,ownerScope:account.scope,accountType:account.kind,currency:account.currency,identifierHash:identity.identifierHash,identifierKind:identity.identifierKind,instrumentId,instrumentIdentifierHash:identity.instrumentIdentifierHash,instrumentMaskedDisplay:instrumentDisplay,maskedDisplay:identity.display});
  }
  if(JSON.stringify([...new Set(registrations.map(r=>r.accountId))].sort())!==JSON.stringify(statementAccountIds(receipt)))throw new Error('STATEMENT_ACCOUNT_CONFLICT');
  const ownership=new Map(registrations.map(r=>[r.identifierHash,{accountId:r.accountId,ownerScope:r.ownerScope,instrumentId:r.instrumentId,instrumentIdentifierHash:r.instrumentIdentifierHash??(r.identifierKind==='instrument'?r.identifierHash:undefined)}]));
  const normalization=adapter.normalize(bytes,{ownership,mappingComplete:true}),check=adapter.reconcile(normalization);
  if(check.rowCount!==discovered.rowCount||check.coveredRowCount!==discovered.rowCount||check.silentlySkippedRowCount)throw new Error('STATEMENT_PROCESSING_COVERAGE');
  if(normalization.rows.some(r=>r.observations.some(o=>!statementAccountIds(receipt).includes(o.accountId))))throw new Error('STATEMENT_ACCOUNT_CONFLICT');
  if(adapter.parserVersion==='revolut-consolidated@1'){
   if(check.issues.length)throw new Error('STATEMENT_PROCESSING_CONFLICT');
   const candidates=await db.all<{id:string;occurredAt:string;amountMinor:string;balanceMinor:string}>(`SELECT DISTINCT e.id,e.occurred_at AS occurredAt,CAST(e.amount_minor AS TEXT) AS amountMinor,json_extract(s.source_metadata_json,'$.balanceMinor') AS balanceMinor FROM ledger_entries e JOIN transaction_evidence t ON t.ledger_entry_id=e.id JOIN source_records s ON s.id=t.source_record_id JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts a ON a.id=b.artifact_id WHERE e.account_id=? AND a.parser_kind='revolut_personal' AND a.parser_version='revolut-personal@1' AND json_extract(s.source_metadata_json,'$.balanceMinor') IS NOT NULL`,[receipt.accountId]);
   alignConsolidatedOverlaps(normalization,candidates);
  }
  publish({phase:'backup',total:check.rowCount});await input.backup();
  await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'STATEMENT_PROCESSING','import_artifact',?,?)",[state.id,artifactId,JSON.stringify(state)]);journaled=true;
  const provider=await db.get<{code:string;displayName:string}>('SELECT code,display_name AS displayName FROM providers WHERE code=?',[adapter.providerCode]);
  if(!provider)throw new Error('STATEMENT_ACCOUNT_CONFLICT');
  publish({phase:'importing'});
  const result=await new ImportRepository(db).commitImport({artifact:{bytes,sha256:receipt.sha256,parserKind:adapter.parserKind,parserVersion:adapter.parserVersion},provider,registrations,normalization,reconciliationIssueCodes:check.issues,onProgress:(completed,total)=>publish({phase:'importing',completed,total}),afterWrite:async result=>{
   publish({phase:'verifying'});
   const rows=await db.all<{line:number;state:string;count:number;undated:number}>(`SELECT s.source_row_number AS line,s.row_state AS state,(SELECT COUNT(*) FROM transaction_evidence t WHERE t.source_record_id=s.id) AS count,(SELECT COUNT(*) FROM unresolved_observations u WHERE u.source_record_id=s.id) AS undated FROM source_records s WHERE s.batch_id=? ORDER BY s.source_row_number`,[result.batchId]);
   const expected=[...normalization.rows].sort((a,b)=>a.sourceRowNumber-b.sourceRowNumber);
   if(result.conflictsCreated||rows.length!==expected.length||rows.some((r,i)=>r.line!==expected[i]!.sourceRowNumber||r.state!==expected[i]!.state||r.count!==expected[i]!.observations.length||r.undated!==(expected[i]!.undatedObservations?.length??0)))throw new Error('STATEMENT_PROCESSING_READBACK');
   const actual=await db.all<{line:number;account:string;amount:string;currency:string;date:string}>(`SELECT s.source_row_number AS line,e.account_id AS account,CAST(t.observed_amount_minor AS TEXT) AS amount,t.observed_currency AS currency,e.occurred_at AS date FROM source_records s JOIN transaction_evidence t ON t.source_record_id=s.id JOIN ledger_entries e ON e.id=t.ledger_entry_id WHERE s.batch_id=?`,[result.batchId]);
   const desired=expected.flatMap(r=>r.observations.map(o=>({line:r.sourceRowNumber,account:o.accountId,amount:o.amountMinor.toString(),currency:o.currency,date:o.occurredAt})));
   if(JSON.stringify(actual.map(r=>JSON.stringify(r)).sort())!==JSON.stringify(desired.map(r=>JSON.stringify(r)).sort()))throw new Error('STATEMENT_PROCESSING_READBACK');
   const balances=await db.all<{line:number;account:string;amount:string;currency:string;date:string}>(`SELECT s.source_row_number AS line,b.account_id AS account,CAST(b.balance_minor AS TEXT) AS amount,b.currency,b.observed_at AS date FROM balance_snapshots b JOIN source_records s ON s.id=b.source_record_id WHERE s.batch_id=?`,[result.batchId]);
   const expectedBalances=expected.flatMap(r=>r.observations.filter(o=>o.resultingBalanceMinor!==undefined&&o.resultingBalanceCurrency).map(o=>({line:r.sourceRowNumber,account:o.accountId,amount:o.resultingBalanceMinor!.toString(),currency:o.resultingBalanceCurrency,date:o.occurredAt})));
   if(JSON.stringify(balances.map(r=>JSON.stringify(r)).sort())!==JSON.stringify(expectedBalances.map(r=>JSON.stringify(r)).sort()))throw new Error('STATEMENT_PROCESSING_READBACK');
   if((await db.all('PRAGMA foreign_key_check')).length)throw new Error('STATEMENT_PROCESSING_READBACK');
   const revision=await db.get<{revision:number}>('SELECT revision FROM workspace_state WHERE id=1');if(!revision)throw new Error('WORKSPACE_NOT_INITIALIZED');
   const done={...state,status:'complete',phase:'complete',created:result.canonicalEntriesCreated,warnings:result.unresolvedCount+result.rejectedCount+check.issues.length};
   await db.run("INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,'statementProcess','{}',?)",[revision.revision+1,JSON.stringify(done)]);
   await db.run('UPDATE workspace_state SET revision=? WHERE id=1',[revision.revision+1]);
   await db.run('UPDATE audit_events SET safe_details_json=? WHERE id=?',[JSON.stringify(done),state.id]);
  }});
  publish({status:'complete',phase:'complete',created:result.canonicalEntriesCreated,warnings:result.unresolvedCount+result.rejectedCount+check.issues.length});return state;
 }catch(error){
  const code=error instanceof Error&&/^STATEMENT_[A-Z_]+$/u.test(error.message)?error.message:'STATEMENT_PROCESSING_FAILED';
  publish({status:'failed',error:code});if(journaled)await persist().catch(()=>undefined);return state;
 }finally{bytes?.fill(0);identifierKey?.fill(0);}
}
