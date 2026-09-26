import {createHash,randomUUID} from 'node:crypto';
import {readFile,readdir,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {z} from 'zod';
import {openEncryptedDatabase} from '../src/server/db/database';
import type {EncryptedDatabase} from '../src/server/db/database';
import {createVerifiedBackup} from '../src/server/db/backup';
import {getSecretStore} from '../src/server/runtime/services';
import {resolveMoneyWavePaths} from '../src/server/runtime/paths';
import {deriveIdentifierHmacKey} from '../src/server/secrets/key-derivation';
import {ZenStatementAdapter} from '../src/server/import/zen';
import {ErsteStatementAdapter} from '../src/server/import/erste';
import {hmacIdentifier} from '../src/domain/privacy';
import {WiseStatementAdapter} from '../src/server/import/wise';
import {PrivatFopJournalAdapter} from '../src/server/import/privat-fop';
import {matchPrivatFxOrders} from '../src/server/reconciliation/privat-fx-orders';
import {PrivatPersonalStatementAdapter} from '../src/server/import/privat-personal';
import {ImportRepository} from '../src/server/import/repository';
import {parseMinorUnits} from '../src/domain/money';
import {foreignStatementCategory} from '../src/domain/foreign-statement-semantics';
import {applyHistoryPlan,emptyHistoryPlan,normalizedBankTimestamp,uniqueBalanceBridge,uniqueFeePairs,uniqueRepeatedRoutePairs,type HistoryPair} from '../src/server/reconciliation/history-mapping';
import type {OwnershipTarget} from '../src/server/import/types';

const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const privateSchema=z.object({
 superseded:z.array(z.object({groupId:z.string(),entryIds:z.array(z.string()).min(2),reason:z.string().min(1)})).default([]),
 pairs:z.array(z.object({debitIds:z.array(z.string()).min(1),creditIds:z.array(z.string()).min(1),evidence:z.enum(['owner_exchange','owner_loan_return','source_account_exact','source_account_gap','source_fee_exact','confirmed_route_pattern']),fee:z.object({minor:z.string().regex(/^\d+$/u),currency:z.string()}).optional()})).default([]),
 annotations:z.array(z.object({entryId:z.string(),values:z.record(z.string().regex(/^wave[A-Z]/u),z.string().max(2000))})).default([]),
 sourcePolicies:z.array(z.object({id:z.enum(['near','zen','intermediaries','accounts','cash','dispositions']),values:z.record(z.string(),z.unknown())})).default([]),
});
async function buildPlan(db:EncryptedDatabase,identifierKey:Buffer,owner:z.infer<typeof privateSchema>){
 const plan=emptyHistoryPlan();
 for(const policy of owner.sourcePolicies){const existing=await db.get<{payload:string}>("SELECT safe_details_json AS payload FROM audit_events WHERE event_code='WAVE_OWNER_SOURCE_POLICY' AND entity_id=? ORDER BY rowid DESC LIMIT 1",[policy.id]);if(existing?.payload!==JSON.stringify({version:1,provenance:'owner_confirmed',...policy.values}))plan.sourcePolicies.push(policy);}
 const accounts=await db.all<{id:string;hash:string;scope:'PERSONAL'|'SOLE_PROPRIETOR';provider:string;currency:string}>(`SELECT a.id,a.identifier_hmac AS hash,a.owner_scope AS scope,p.code AS provider,a.currency FROM accounts a JOIN providers p ON p.id=a.provider_id`);
 const instruments=await db.all<{id:string;hash:string;accountId:string}>('SELECT id,identifier_hmac AS hash,account_id AS accountId FROM account_instruments');
 const ownership=new Map<string,OwnershipTarget>();
 for(const a of accounts)if(a.hash)ownership.set(a.hash,{accountId:a.id,ownerScope:a.scope});
 for(const i of instruments)ownership.set(i.hash,{accountId:i.accountId,instrumentId:i.id,ownerScope:accounts.find(a=>a.id===i.accountId)!.scope});
 const entries=await db.all<{id:string;accountId:string;date:string;currency:string;minor:string;direction:string;description:string;groupId:string|null;groupEvidence:string|null}>(`SELECT e.id,e.account_id AS accountId,e.occurred_at AS date,e.currency,CAST(e.amount_minor AS TEXT) AS minor,e.direction,COALESCE(e.private_description,'') AS description,(SELECT l.movement_group_id FROM movement_legs l JOIN movement_groups g ON g.id=l.movement_group_id WHERE l.ledger_entry_id=e.id AND g.status IN ('confirmed','reconciled')) AS groupId,(SELECT g.evidence_kind FROM movement_legs l JOIN movement_groups g ON g.id=l.movement_group_id WHERE l.ledger_entry_id=e.id AND g.status IN ('confirmed','reconciled')) AS groupEvidence FROM ledger_entries e`);
 for(const e of entries){const after=normalizedBankTimestamp(e.date);if(after!==e.date)plan.dates.push({id:e.id,before:e.date,after});e.date=after;}
 for(const correction of owner.superseded){
  const status=await db.get<{status:string}>('SELECT status FROM movement_groups WHERE id=?',[correction.groupId]);
  if(status?.status==='unlinked'){
   if(!await db.get("SELECT 1 FROM audit_events WHERE event_code='WAVE_MAPPING_SUPERSEDED' AND entity_id=?",[correction.groupId]))throw new Error('OWNER_SUPERSESSION_UNAUDITED');
   continue;
  }
  const members=entries.filter(e=>e.groupId===correction.groupId);
  if(JSON.stringify(members.map(e=>e.id).sort())!==JSON.stringify([...correction.entryIds].sort()))throw new Error('OWNER_SUPERSESSION_CHANGED');
  plan.superseded.push(correction);for(const e of members)e.groupId=null;
 }
 const sources=await db.all<{id:string;artifact:string;row:number;metadata:string;state:string;reason:string|null}>('SELECT s.id,b.artifact_id AS artifact,s.source_row_number AS row,s.source_metadata_json AS metadata,s.row_state AS state,s.reason_code AS reason FROM source_records s JOIN import_batches b ON b.id=s.batch_id');
 const evidence=await db.all<{sourceId:string;entryId:string;counterparty:string|null}>('SELECT source_record_id AS sourceId,ledger_entry_id AS entryId,counterparty_identifier_hmac AS counterparty FROM transaction_evidence');
 const entryById=new Map(entries.map(e=>[e.id,e])),evidenceBySource=new Map<string,typeof evidence>(),evidenceByEntry=new Map<string,typeof evidence>();
 for(const e of evidence){evidenceBySource.set(e.sourceId,[...(evidenceBySource.get(e.sourceId)??[]),e]);evidenceByEntry.set(e.entryId,[...(evidenceByEntry.get(e.entryId)??[]),e]);}
 const metadata=new Map(sources.map(s=>[s.id,JSON.parse(s.metadata) as Record<string,string|null>]));
 const taken=new Set(entries.filter(e=>e.groupId).map(e=>e.id));
 const addPair=(pair:HistoryPair)=>{if([...pair.debitIds,...pair.creditIds].some(id=>taken.has(id)))return false;plan.pairs.push(pair);for(const id of [...pair.debitIds,...pair.creditIds])taken.add(id);return true;};
 for(const p of owner.pairs){
  const existing=[...p.debitIds,...p.creditIds].map(id=>entries.find(e=>e.id===id));if(existing.some(e=>!e))throw new Error('OWNER_ENTRY_MISSING');
  if(existing.every(e=>e!.groupId&&e!.groupId===existing[0]!.groupId))continue;
  if(!addPair(p))throw new Error('OWNER_PAIR_CONFLICT');
 }
 const artifacts=await db.all<{id:string;kind:string;bytes:Buffer;sha:string}>('SELECT id,parser_kind AS kind,encrypted_bytes AS bytes,sha256 AS sha FROM import_artifacts');
 for(const artifact of artifacts){
  if(sha(artifact.bytes)!==artifact.sha)throw new Error('HISTORY_ARTIFACT_HASH');
  const src=sources.filter(s=>s.artifact===artifact.id);
  if(artifact.kind==='erste_personal'){
   const parsed=new ErsteStatementAdapter({identifierKey}).parse(artifact.bytes);
   for(const row of parsed.rows){const s=src.find(s=>s.row===row.line),counterparty=row.values[4]?.trim();if(s&&counterparty&&/^\w{10,34}$/u.test(counterparty))metadata.get(s.id)!.counterpartyAccountHmac=hmacIdentifier(counterparty,identifierKey);}
  }
  if(artifact.kind==='wise_personal'){
   const adapter=new WiseStatementAdapter({identifierKey,accountIdentifier:'metadata-only-existing-source'}),parsed=adapter.parse(artifact.bytes),id=adapter.discoverAccounts(parsed)[0]!.identifierHash;
   const normalized=adapter.normalize(parsed,{mappingComplete:true,ownership:new Map([[id,{accountId:'metadata-only'}]])});
   for(const r of normalized.rows){const s=src.find(s=>s.row===r.sourceRowNumber);if(s)Object.assign(metadata.get(s.id)!,r.sourceMetadata);}
  }
  if(artifact.kind==='privat_fop_journal'){
   const adapter=new PrivatFopJournalAdapter({identifierKey}),parsed=adapter.parse(artifact.bytes),normalized=adapter.normalize(parsed,{mappingComplete:true,ownership});
   for(const {order,settlement} of matchPrivatFxOrders(parsed.rows).matches){
    const source=src.find(s=>s.row===order.sourceRowNumber),proceeds=src.find(s=>s.row===settlement.sourceRowNumber);
    if(!source||!proceeds)throw new Error('FX_ORDER_SOURCE_MISSING');
    if(source.state!=='unresolved')continue;
    const matches=(evidenceBySource.get(proceeds.id)??[]).map(e=>entryById.get(e.entryId)!).filter(e=>e.direction==='credit'&&e.currency===settlement.currency&&e.minor===parseMinorUnits(settlement.amount as string|number,settlement.currency).toString());
    if(matches.length!==1)throw new Error('FX_ORDER_LEDGER_AMBIGUOUS');
    plan.fxOrders.push({sourceId:source.id,proceedsId:matches[0]!.id});
   }
   for(const r of normalized.rows){
    if(r.state!=='posted'||r.observations.length!==2)continue;
    const s=src.find(s=>s.row===r.sourceRowNumber);if(!s)throw new Error('HISTORY_SOURCE_MISSING');
    const mapped:Array<{entryId:string;direction:string}>=[];
    for(const o of r.observations){
     const attached=evidence.filter(e=>e.sourceId===s.id).map(e=>entries.find(x=>x.id===e.entryId)!).filter(e=>e.accountId===o.accountId&&e.minor===o.amountMinor.toString());
     const candidates=attached.length?attached:entries.filter(e=>e.accountId===o.accountId&&e.currency===o.currency&&e.minor===o.amountMinor.toString()&&Math.abs(Date.parse(e.date)-Date.parse(o.occurredAt))<=2*86400000);
     if(candidates.length!==1)continue;
     const e=candidates[0]!;mapped.push({entryId:e.id,direction:o.direction});
     if(!attached.length)plan.attachments.push({sourceId:s.id,entryId:e.id,observation:o});
    }
    if(mapped.length===2)addPair({debitIds:mapped.filter(m=>m.direction==='debit').map(m=>m.entryId),creditIds:mapped.filter(m=>m.direction==='credit').map(m=>m.entryId),evidence:'source_account_exact'});
   }
  }
  if(artifact.kind==='privat_personal'){
   const adapter=new PrivatPersonalStatementAdapter({identifierKey}),parsed=adapter.parse(artifact.bytes),normalized=adapter.normalize(parsed,{mappingComplete:true,ownership});
   const grouped=new Map<string,Array<{row:number;o:typeof normalized.rows[number]['observations'][number]}>>();
   for(const r of normalized.rows)for(const o of r.observations){const k=o.accountId;grouped.set(k,[...(grouped.get(k)??[]),{row:r.sourceRowNumber,o}]);}
   const gaps:Array<{accountId:string;from:string;to:string;minor:bigint;instrument:string}>=[];
   for(const [accountId,list] of grouped){list.sort((a,b)=>a.o.occurredAt.localeCompare(b.o.occurredAt)||b.row-a.row);for(let i=1;i<list.length;i++){const a=list[i-1]!.o,b=list[i]!.o;if(a.resultingBalanceMinor===undefined||b.resultingBalanceMinor===undefined)continue;const gap=b.resultingBalanceMinor-a.resultingBalanceMinor-b.amountMinor;if(gap)gaps.push({accountId,from:a.occurredAt,to:b.occurredAt,minor:gap,instrument:parsed.rows.find(r=>r.sourceRowNumber===list[i]!.row)!.instrument});}}
   for(const r of parsed.rows){
    const s=src.find(s=>s.row===r.sourceRowNumber);
    if(!s||s.state!=='rejected'||s.reason!=='INSTRUMENT_MISSING'||r.instrument||!r.occurredAt||!/відсот|процент|interest/iu.test(r.description+' '+r.category))continue;
    const minor=parseMinorUnits(r.cardAmount as string|number,r.cardCurrency);if(minor>=0n)continue;
    const fit=uniqueBalanceBridge(gaps.filter(g=>accounts.find(a=>a.id===g.accountId)?.currency===r.cardCurrency),r.occurredAt,minor);if(!fit)continue;
    const recovered=adapter.normalize({rows:[{...r,instrument:fit.instrument}]},{mappingComplete:true,ownership}).rows[0]!.observations[0];
    if(!recovered)throw new Error('HISTORY_RECOVERY_NORMALIZE');plan.recovered.push({sourceId:s.id,observation:recovered});
   }
  }
  artifact.bytes.fill(0);
 }
 for(const s of sources){
  const m=metadata.get(s.id)!;
  if(m.valueDate)m.valueDate=normalizedBankTimestamp(m.valueDate);
  const e=entryById.get(evidenceBySource.get(s.id)?.[0]?.entryId??'');
  if(e){const a=accounts.find(a=>a.id===e.accountId)!;const category=foreignStatementCategory(a.provider,m,e.direction,e.description);if(category)m.statementCategory=category;}
  const after=JSON.stringify(m);if(after!==s.metadata)plan.metadata.push({id:s.id,before:s.metadata,after});
 }
 const fees=await db.all<{id:string;minor:string}>('SELECT t.ledger_entry_id AS id,CAST(f.amount_minor AS TEXT) AS minor FROM provider_fee_evidence f JOIN transaction_evidence t ON t.id=f.transaction_evidence_id');
 const signature=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\d+/gu,'#').trim();
 const candidates=entries.map(e=>{
  const a=accounts.find(a=>a.id===e.accountId)!,ms=evidence.filter(t=>t.entryId===e.id).map(t=>metadata.get(t.sourceId)!);
  const targets=new Set(evidence.filter(t=>t.entryId===e.id&&t.counterparty).flatMap(t=>accounts.filter(a=>a.hash===t.counterparty).map(a=>a.id)));
  for(const m of ms)for(const b of accounts)if(b.hash&&b.hash===m.counterpartyAccountHmac)targets.add(b.id);
  for(const b of accounts)if(b.id!==a.id&&new RegExp(`\\b${b.provider}\\b`,'iu').test(e.description))targets.add(b.id);
  // A previously corroborated payee fingerprint is additional provider identity evidence.
  const samePayees=entries.filter(d=>d.direction===e.direction&&d.accountId===e.accountId&&d.groupId&&signature(d.description)===signature(e.description));
  for(const d of samePayees)for(const c of entries.filter(c=>c.groupId===d.groupId&&c.direction!==d.direction))targets.add(c.accountId);
  const transferShape=targets.size>0||ms.some(m=>m.mcc==='4829'||m.statementCategory==='transfer'||['CARD','CARD_CREDIT'].includes(m.detailsType??m.providerType??''));
  return {...e,fee:fees.find(f=>f.id===e.id)?.minor??'0',targets:[...targets],eligible:!taken.has(e.id)&&transferShape};
 });
 for(const p of uniqueFeePairs(candidates.filter(e=>e.direction==='debit'),candidates.filter(e=>e.direction==='credit')))addPair({debitIds:[p.debit.id],creditIds:[p.credit.id],evidence:BigInt(p.debit.fee)>0n?'source_fee_exact':'source_account_exact',...(BigInt(p.debit.fee)>0n?{fee:{minor:p.debit.fee,currency:p.debit.currency}}:{})});
 for(const p of uniqueRepeatedRoutePairs(entries,taken))addPair({debitIds:[p.debit.id],creditIds:[p.credit.id],evidence:'confirmed_route_pattern'});
 for(const a of owner.annotations){const ms=evidence.filter(e=>e.entryId===a.entryId).map(e=>metadata.get(e.sourceId)!);if(!ms.length)throw new Error('OWNER_SOURCE_MISSING');if(ms.some(m=>Object.entries(a.values).some(([k,v])=>m[k]!==v)))plan.annotations.push(a);}
 const cash=await db.all<{id:string;currency:string}>("SELECT id,currency FROM accounts WHERE account_type='cash'");
 for(const e of entries){if(taken.has(e.id)||e.direction!=='credit'||accounts.find(a=>a.id===e.accountId)?.provider!=='erste')continue;const ms=(evidenceByEntry.get(e.id)??[]).map(t=>metadata.get(t.sourceId)!);if(!ms.some(m=>m.statementCategory==='cash deposit'))continue;const matches=cash.filter(c=>c.currency===e.currency);if(matches.length===1)plan.cashLegs.push({bankId:e.id,accountId:matches[0]!.id,currency:e.currency,minor:(-BigInt(e.minor)).toString(),date:e.date});}
 for(const e of entries){if(taken.has(e.id)||e.direction!=='debit'||accounts.find(a=>a.id===e.accountId)?.provider==='cash')continue;const ms=(evidenceByEntry.get(e.id)??[]).map(t=>metadata.get(t.sourceId)!);if(!ms.some(m=>m.statementCategory==='cash withdrawal'||m.providerType==='ATM'))continue;const matches=cash.filter(c=>c.currency===e.currency);if(matches.length===1)plan.cashLegs.push({bankId:e.id,accountId:matches[0]!.id,currency:e.currency,minor:(-BigInt(e.minor)).toString(),date:e.date,kind:'withdrawal'});}
 // Include every annotation in both the preview and commit plans.
 for(const e of entries){
  if(accounts.find(a=>a.id===e.accountId)?.provider!=='zen'||e.direction!=='credit'||plan.annotations.some(a=>a.entryId===e.id&&a.values.waveOrigin))continue;
  const ms=(evidenceByEntry.get(e.id)??[]).map(t=>metadata.get(t.sourceId)!);
  if(ms.some(m=>m.providerType==='Incoming transfer')&&!ms.some(m=>m.waveOrigin))plan.annotations.push({entryId:e.id,values:{waveOrigin:'Binance',waveProvenance:'owner_confirmed',waveMissing:'Немає виписки Binance для цієї ланки'}});
 }
 return plan;
}
async function main(){
 const args=process.argv.slice(2),commit=args.includes('--commit'),ownerArg=args.find(a=>a.startsWith('--owner='));
 if(args.some(a=>a!=='--commit'&&!a.startsWith('--owner=')))throw new Error('HISTORY_ARGUMENTS');
 let owner=privateSchema.parse({});
 if(ownerArg){const path=resolve(ownerArg.slice(8));if(!path.startsWith(resolve('data')+'/'))throw new Error('OWNER_PATH_OUTSIDE_PRIVATE_DATA');const info=await stat(path);if(info.mode&0o077)throw new Error('OWNER_FILE_PERMISSIONS');owner=privateSchema.parse(JSON.parse(await readFile(path,'utf8')));}
 const paths=resolveMoneyWavePaths(),key=await getSecretStore().get('database-key'),identifierKey=deriveIdentifierHmacKey(key),db=await openEncryptedDatabase(paths.databasePath,key);
 const buffers:Buffer[]=[];
 try{
  if(!commit)await db.exec('PRAGMA query_only=ON');
  const series=await db.all<{id:string;account:string|null}>("SELECT id,account_id AS account FROM manual_position_series WHERE provider_code='zen' AND currency='EUR' AND position_kind='bank'");
  if(series.length!==1)throw new Error('ZEN_ACCOUNT_BINDING_AMBIGUOUS');
  const zen=new ZenStatementAdapter({identifierKey}),imports=[];
  for(const name of (await readdir('data/zen')).filter(n=>n.endsWith('.csv')).sort()){
   const path=join('data/zen',name),bytes=await readFile(path);buffers.push(bytes);const parsed=zen.parse(bytes),identity=zen.discoverAccounts(parsed)[0]!;
   const known=await db.get<{id:string}>('SELECT id FROM accounts WHERE identifier_hmac=?',[identity.identifierHash]);const accountId=known?.id??`zen-account-${identity.identifierHash.slice(0,24)}`;
   if(series[0]!.account&&series[0]!.account!==accountId)throw new Error('ZEN_ACCOUNT_BINDING_CONFLICT');
   const normalization=zen.normalize(parsed,{mappingComplete:true,ownership:new Map([[identity.identifierHash,{accountId,ownerScope:'PERSONAL'}]])}),check=zen.reconcile(normalization);
   if(check.stateCounts.posted!==check.rowCount||check.issues.length||(!check.rowCount&&(parsed.opening!==parsed.closing||parsed.income!==0n||parsed.outcome!==0n)))throw new Error('ZEN_PREFLIGHT_FAILED');
   const hash=sha(bytes),exists=await db.get('SELECT 1 FROM import_artifacts WHERE sha256=?',[hash]);
   imports.push({path,bytes,normalization,identity,accountId,hash,exists});
  }
  if(new Set(imports.map(p=>p.accountId)).size!==1)throw new Error('ZEN_MULTIPLE_IDENTITIES');
  const preview=await buildPlan(db,identifierKey,owner);
  process.stdout.write(`history_preview ${JSON.stringify({zenArtifacts:imports.filter(p=>!p.exists).length,zenRows:imports.filter(p=>!p.exists).reduce((n,p)=>n+p.normalization.rows.length,0),superseded:preview.superseded.length,metadata:preview.metadata.length,dates:preview.dates.length,recovered:preview.recovered.length,attachments:preview.attachments.length,pairs:preview.pairs.length,annotations:preview.annotations.length,cashLegs:preview.cashLegs.length,fxOrders:preview.fxOrders.length,sourcePolicies:preview.sourcePolicies.length})}\n`);
  if(!commit)return;
  const backup=await createVerifiedBackup({database:db,key,destinationPath:join(paths.backupDirectory,`before-wave-history-${randomUUID()}.backup`),reason:'manual'});
  if(!backup.sizeBytes||backup.integrity!=='ok')throw new Error('HISTORY_BACKUP_FAILED');process.stdout.write('history_backup PASS\n');
  const original=await db.all<{id:string;hash:string;bytes:Buffer}>('SELECT id,sha256 AS hash,encrypted_bytes AS bytes FROM import_artifacts');
  const originalLedger=await db.all<{id:string;value:string}>('SELECT id,json_array(account_id,CAST(amount_minor AS TEXT),currency,direction,private_description) AS value FROM ledger_entries');
  for(const p of imports){
   if(sha(await readFile(p.path))!==p.hash)throw new Error('ZEN_SOURCE_CHANGED');
   if(!p.exists){const result=await new ImportRepository(db).commitImport({artifact:{bytes:p.bytes,sha256:p.hash,parserKind:'zen_personal',parserVersion:'zen-personal@1'},normalization:p.normalization,provider:{code:'zen',displayName:'ZEN'},registrations:[{accountId:p.accountId,displayName:'ZEN EUR',ownerScope:'PERSONAL',accountType:'bank',currency:'EUR',identifierHash:p.identity.identifierHash,identifierKind:'account',maskedDisplay:p.identity.display,manualPositionSeriesId:series[0]!.id}]});if(result.conflictsCreated||result.postedCount!==p.normalization.rows.length)throw new Error('ZEN_IMPORT_READBACK');}
   const readback=await db.all<{row:number;minor:string;date:string}>(`SELECT s.source_row_number AS row,CAST(e.amount_minor AS TEXT) AS minor,e.occurred_at AS date FROM import_artifacts a JOIN import_batches b ON b.artifact_id=a.id JOIN source_records s ON s.batch_id=b.id JOIN transaction_evidence t ON t.source_record_id=s.id JOIN ledger_entries e ON e.id=t.ledger_entry_id WHERE a.sha256=? ORDER BY s.source_row_number`,[p.hash]);
   const expected=p.normalization.rows.map(r=>({row:r.sourceRowNumber,minor:r.observations[0]!.amountMinor.toString(),date:r.observations[0]!.occurredAt}));if(JSON.stringify(readback)!==JSON.stringify(expected))throw new Error('ZEN_ROW_READBACK');
  }
  const plan=await buildPlan(db,identifierKey,owner);
  process.stdout.write(`history_apply_preview ${JSON.stringify({superseded:plan.superseded.length,metadata:plan.metadata.length,dates:plan.dates.length,recovered:plan.recovered.length,attachments:plan.attachments.length,pairs:plan.pairs.length,annotations:plan.annotations.length,cashLegs:plan.cashLegs.length,fxOrders:plan.fxOrders.length,sourcePolicies:plan.sourcePolicies.length})}\n`);
  process.stdout.write(`history_readback ${JSON.stringify(await applyHistoryPlan(db,plan))}\n`);
  for(const e of originalLedger)if((await db.get<{value:string}>('SELECT json_array(account_id,CAST(amount_minor AS TEXT),currency,direction,private_description) AS value FROM ledger_entries WHERE id=?',[e.id]))?.value!==e.value)throw new Error('HISTORY_EXISTING_MONEY_CHANGED');
  for(const a of original){const b=await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE id=?',[a.id]);if(!b||sha(b.bytes)!==a.hash||sha(a.bytes)!==a.hash)throw new Error('HISTORY_SOURCE_CHANGED');a.bytes.fill(0);b.bytes.fill(0);}
  if((await db.get<{integrity_check:string}>('PRAGMA integrity_check'))?.integrity_check!=='ok')throw new Error('HISTORY_INTEGRITY');
  await createVerifiedBackup({database:db,key,destinationPath:join(paths.backupDirectory,`after-wave-history-${randomUUID()}.backup`),reason:'after_import'});
  const again=await buildPlan(db,identifierKey,owner);if(again.superseded.length||again.dates.length||again.recovered.length||again.attachments.length||again.pairs.length||again.metadata.length||again.annotations.length||again.cashLegs.length||again.fxOrders.length||again.sourcePolicies.length)throw new Error('HISTORY_NOT_IDEMPOTENT');
  process.stdout.write('history_idempotence PASS\n');
 }finally{for(const b of buffers)b.fill(0);identifierKey.fill(0);key.fill(0);await db.close();}
}
main().catch((e:unknown)=>{const code=e instanceof Error&&/^[A-Z][A-Z0-9_]{2,80}$/u.test(e.message)?e.message:'HISTORY_FAILED';process.stdout.write(`history FAIL ${code}\n`);process.exitCode=1;});
