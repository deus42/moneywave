import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {openEncryptedDatabase} from '../src/server/db/database';
import {createVerifiedBackup} from '../src/server/db/backup';
import {resolveMoneyWavePaths} from '../src/server/runtime/paths';
import {getSecretStore} from '../src/server/runtime/services';
import {ValuationService} from '../src/server/fx/valuation-service';
import {WorkspaceStore,ledgerFingerprint} from '../src/server/workspace/store';
import {reportSchema,stateSchema,isCashflowRow} from '../src/server/workspace/model';
import Decimal from 'decimal.js';

/** Reconcile the saved spending projection with explicit history corrections; retain edits/IDs. */
async function main(){
 if(process.argv.slice(2).some(a=>a!=='--commit'))throw new Error('WAVE_FINALIZE_ARGUMENTS');
 const commit=process.argv.includes('--commit'),paths=resolveMoneyWavePaths(),key=await getSecretStore().get('database-key'),db=await openEncryptedDatabase(paths.databasePath,key);
 try{
  if(!commit)await db.exec('PRAGMA query_only=ON');
  const store=new WorkspaceStore(db),before=await store.read(),report=structuredClone(before.report),state=structuredClone(before.state);
  const entries=await db.all<{id:string;date:string;minor:string;currency:string;direction:string;eur:string|null;kind:string;provider:string;description:string;groupId:string|null;evidence:string|null;sourceId:string;sourceType:string;sourceRow:number;parser:string;parserVersion:string;refundReportRowId:string|null}>(`SELECT e.id,substr(e.occurred_at,1,10) AS date,CAST(e.amount_minor AS TEXT) AS minor,e.currency,e.direction,CAST(v.converted_amount_minor AS TEXT) AS eur,e.entry_kind AS kind,p.code AS provider,COALESCE(e.private_description,'') AS description,
   (SELECT l.movement_group_id FROM movement_legs l JOIN movement_groups g ON g.id=l.movement_group_id WHERE l.ledger_entry_id=e.id AND g.status IN ('confirmed','reconciled')) AS groupId,
   (SELECT g.evidence_kind FROM movement_legs l JOIN movement_groups g ON g.id=l.movement_group_id WHERE l.ledger_entry_id=e.id AND g.status IN ('confirmed','reconciled')) AS evidence,
   s.id AS sourceId,COALESCE(json_extract(s.source_metadata_json,'$.providerType'),'') AS sourceType,s.source_row_number AS sourceRow,a.parser_kind AS parser,a.parser_version AS parserVersion,json_extract(s.source_metadata_json,'$.waveRefundReportRowId') AS refundReportRowId
   FROM ledger_entries e JOIN accounts ac ON ac.id=e.account_id JOIN providers p ON p.id=ac.provider_id LEFT JOIN ledger_entry_valuations v ON v.ledger_entry_id=e.id AND v.target_currency='EUR' LEFT JOIN transaction_evidence t ON t.ledger_entry_id=e.id LEFT JOIN source_records s ON s.id=t.source_record_id LEFT JOIN import_batches b ON b.id=s.batch_id LEFT JOIN import_artifacts a ON a.id=b.artifact_id`);
  const canonical=[...new Map(entries.map(e=>[e.id,e])).values()],byId=new Map(canonical.map(e=>[e.id,e])),zen=canonical.filter(e=>e.provider==='zen'&&['Card payment','Card refund'].includes(e.sourceType));
  const latestRevolut=canonical.filter(e=>e.parserVersion==='revolut-consolidated@1').map(e=>e.date).sort().at(-1);
  if(latestRevolut&&latestRevolut>report.coverage.end)report.coverage.end=latestRevolut;
  const claimed=new Set<string>();let bound=0,added=0,excluded=0,reimbursements=0,revolutExpenses=0;
  for(const row of report.rows.filter(r=>r.source==='zen_statement')){
   const already=row.sourceRefs.find(r=>typeof r.ledgerEntryId==='string');
   if(already){if(!byId.has(String(already.ledgerEntryId)))throw new Error('ZEN_REPORT_BOUND_ENTRY_MISSING');claimed.add(String(already.ledgerEntryId));continue;}
   const candidates=zen.filter(e=>e.date===row.date&&BigInt(e.minor)===BigInt(-row.eur));
   if(candidates.length!==1)throw new Error('ZEN_REPORT_MATCH_AMBIGUOUS');
   const e=candidates[0]!;if(claimed.has(e.id))throw new Error('ZEN_REPORT_DUPLICATE');claimed.add(e.id);
   row.sourceRefs.push({source:'canonical_statement',ledgerEntryId:e.id,sourceRecordId:e.sourceId,parser:e.parser,row:e.sourceRow});bound++;
  }
  for(const e of zen){if(claimed.has(e.id)||report.rows.some(r=>r.id===e.id)||e.date<report.coverage.start||e.date>report.coverage.end)continue;report.rows.push({id:e.id,date:e.date,eur:-Number(e.minor),group:'Інше',description:e.description,provider:'zen',source:'ledger',sourceRefs:[{sourceRecordId:e.sourceId,parser:e.parser,row:e.sourceRow}],nativeMinor:e.minor,nativeEur:Number(e.minor),currency:'EUR',excluded:false,unresolved:true});added++;}
  for(const e of canonical){
   if(!e.refundReportRowId||report.rows.some(r=>r.id===e.id))continue;
   const purchase=report.rows.filter(r=>r.id===e.refundReportRowId);
   if(purchase.length!==1||purchase[0]!.eur<=0||e.provider!=='revolut'||BigInt(e.minor)<=0n||e.currency!=='EUR'||e.date<report.coverage.start||e.date>report.coverage.end)throw new Error('WAVE_REIMBURSEMENT_LINK_INVALID');
   report.rows.push({id:e.id,date:e.date,eur:-Number(e.minor),group:purchase[0]!.group,description:'Компенсація спільної витрати',provider:'revolut',source:'ledger',sourceRefs:[{source:'canonical_statement',ledgerEntryId:e.id,sourceRecordId:e.sourceId,parser:e.parser,row:e.sourceRow}],nativeMinor:e.minor,nativeEur:Number(e.minor),currency:'EUR',purchaseId:purchase[0]!.id,excluded:false,unresolved:false});
   reimbursements++;
  }
  for(const e of canonical){
   if(e.parserVersion!=='revolut-consolidated@1'||e.date<'2026-09-01'||e.direction!=='debit'||e.groupId||BigInt(e.minor)>=0n||e.currency!=='EUR'||report.rows.some(r=>r.id===e.id)||e.date<report.coverage.start||e.date>report.coverage.end)continue;
   report.rows.push({id:e.id,date:e.date,eur:-Number(e.minor),group:'Інше',description:e.description,provider:'revolut',source:'ledger',sourceRefs:[{source:'canonical_statement',ledgerEntryId:e.id,sourceRecordId:e.sourceId,parser:e.parser,row:e.sourceRow}],nativeMinor:e.minor,nativeEur:Number(e.minor),currency:'EUR',excluded:false,unresolved:true});
   revolutExpenses++;
  }
  for(const row of report.rows){const e=byId.get(row.id);if(!e?.groupId||!e.evidence||!['source_account_exact','source_account_gap','source_fee_exact','owner_exchange','owner_loan_return','cash_deposit_description'].includes(e.evidence))continue;if(!row.excluded){row.excluded=true;excluded++;}const edit=state.overrides[row.id];if(edit&&!edit.excluded)state.overrides[row.id]={...edit,excluded:true,operationType:'excluded'};}
  for(const m of report.months){const previous=before.report.months.find(p=>p.month===m.month)!;const delta=report.rows.filter(r=>r.date.startsWith(m.month)&&isCashflowRow(r)).reduce((n,r)=>n+r.eur,0)-previous.grossSpending;m.grossSpending+=delta;m.netSpending+=delta;}
  const missing=canonical.filter(e=>e.eur===null),snapshots=await db.all<{id:string}>('SELECT b.id FROM balance_snapshots b LEFT JOIN balance_snapshot_valuations v ON v.balance_snapshot_id=b.id AND v.target_currency=\'EUR\' WHERE v.balance_snapshot_id IS NULL');
  const raw=await db.get<{report:string;state:string}>('SELECT r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1');
  if(!raw)throw new Error('WORKSPACE_NOT_INITIALIZED');
  reportSchema.parse(report);stateSchema.parse(state);
  const changed=JSON.stringify(report.rows)!==JSON.stringify(before.report.rows)||JSON.stringify(state)!==JSON.stringify(before.state)||report.coverage.end!==before.report.coverage.end||report.ledgerDigest!==await ledgerFingerprint(db);
  process.stdout.write(`wave_finalize_preview ${JSON.stringify({zenBound:bound,zenAdded:added,reimbursements,revolutExpenses,transferRowsExcluded:excluded,missingEntryValuations:missing.length,missingBalanceValuations:snapshots.length,reportChanged:changed})}\n`);
  if(!commit)return;
  await createVerifiedBackup({database:db,key,destinationPath:join(paths.backupDirectory,`before-wave-projection-${randomUUID()}.backup`),reason:'manual'});
  const rates=await db.all<{currency:string;date:string;rate:string;publicationDate:string;source:'ECB'|'NBU'}>("SELECT DISTINCT source_currency AS currency,requested_date AS date,rate_text AS rate,publication_date AS publicationDate,source FROM ledger_entry_valuations WHERE target_currency='EUR' AND source_currency<>'EUR'");
  const resolver={resolve:(base:string,quote:string,date:string)=>{if(base===quote)return {rate:'1',source:'identity' as const,publicationDate:date};const found=rates.filter(r=>r.currency===base&&r.date<=date&&r.publicationDate<=date&&Date.parse(date)-Date.parse(r.date)<=7*86400000).sort((a,b)=>b.date.localeCompare(a.date))[0];if(found)return {rate:found.rate,source:found.source,publicationDate:found.publicationDate};const broker=base==='USD'&&quote==='EUR'?report.brokerage?.fx.rates.filter(r=>r.date<=date&&Date.parse(date)-Date.parse(r.date)<=7*86400000).sort((a,b)=>b.date.localeCompare(a.date))[0]:undefined;return broker?{rate:new Decimal(1).div(broker.usdPerEur).toSignificantDigits(24).toString(),source:'ECB' as const,publicationDate:broker.date}:null;}};
  const valuations=await new ValuationService(db,resolver).materialize({fromDate:'1900-01-01',toDate:new Date().toISOString().slice(0,10),targetCurrencies:['EUR'],scope:{ledgerEntryIds:missing.map(e=>e.id),balanceSnapshotIds:snapshots.map(s=>s.id)}});
  if(valuations.missingRates.length)throw new Error('WAVE_MISSING_OFFICIAL_RATE');
  report.ledgerDigest=await ledgerFingerprint(db);
  if(changed){
   const payload=JSON.stringify({...JSON.parse(raw.report),...report}),digest=createHash('sha256').update(payload).digest('hex'),statePayload=JSON.stringify({...JSON.parse(raw.state),...state});
   await db.transaction(async()=>{const revision=(await db.get<{revision:number}>('SELECT revision FROM workspace_state WHERE id=1'))!.revision;if(revision!==before.revision)throw new Error('REVISION_CONFLICT');await db.run('INSERT OR IGNORE INTO workspace_reports(digest,payload_json) VALUES(?,?)',[digest,payload]);await db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[revision+1,'wave_history_projection',raw.state,statePayload]);await db.run('UPDATE workspace_state SET revision=?,report_digest=?,payload_json=? WHERE id=1',[revision+1,digest,statePayload]);});
  }
  const after=await store.read();if(after.report.ledgerDigest!==await ledgerFingerprint(db))throw new Error('WAVE_PROJECTION_STALE');
  for(const e of zen.filter(e=>claimed.has(e.id)||e.date>=report.coverage.start&&e.date<=report.coverage.end)){const rows=after.report.rows.filter(r=>r.id===e.id||r.sourceRefs.some(s=>s.ledgerEntryId===e.id));if(rows.length!==1||rows[0]!.eur!==-Number(e.minor))throw new Error('ZEN_PROJECTION_READBACK');}
  for(const e of canonical.filter(e=>e.refundReportRowId||e.parserVersion==='revolut-consolidated@1'&&e.date>='2026-09-01'&&BigInt(e.minor)<0n&&e.currency==='EUR')){
   const row=after.report.rows.find(r=>r.id===e.id);
   if(!row||row.eur!==-Number(e.minor)||e.refundReportRowId&&row.purchaseId!==e.refundReportRowId)throw new Error('REVOLUT_PROJECTION_READBACK');
  }
  if(JSON.stringify(after.state.collections)!==JSON.stringify(before.state.collections)||JSON.stringify(after.state.budgets)!==JSON.stringify(before.state.budgets)||JSON.stringify(after.report.brokerage)!==JSON.stringify(before.report.brokerage)||JSON.stringify(after.report.nearLedger)!==JSON.stringify(before.report.nearLedger))throw new Error('WAVE_PROJECTION_SCOPE');
  process.stdout.write('wave_finalize_readback PASS\n');
 }finally{key.fill(0);await db.close();}
}
main().catch((e:unknown)=>{process.stdout.write(`wave_finalize FAIL ${e instanceof Error&&/^[A-Z][A-Z0-9_]{2,80}$/u.test(e.message)?e.message:'FINALIZE_FAILED'}\n`);process.exitCode=1;});
