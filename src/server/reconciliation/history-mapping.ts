import {randomUUID} from 'node:crypto';
import type {EncryptedDatabase} from '@/server/db/database';
import type {NormalizedObservation} from '@/server/import/types';
import {resolvePrivatFxOrder,type PrivatFxOrderResolution} from './privat-fx-orders';

export interface HistoryPair {debitIds:string[];creditIds:string[];evidence:'source_account_exact'|'source_account_gap'|'source_fee_exact'|'confirmed_route_pattern'|'owner_exchange'|'owner_loan_return';fee?:{minor:string;currency:string};note?:string}
export interface HistoryAnnotation {entryId:string;values:Record<string,string>}
export interface HistorySourcePolicy {id:string;values:Record<string,unknown>}
export interface HistoryPlan {
 superseded:Array<{groupId:string;entryIds:string[];reason:string}>;
 dates:Array<{id:string;before:string;after:string}>;
 metadata:Array<{id:string;before:string;after:string}>;
 recovered:Array<{sourceId:string;observation:NormalizedObservation}>;
 attachments:Array<{sourceId:string;entryId:string;observation:NormalizedObservation}>;
 pairs:HistoryPair[];
 annotations:HistoryAnnotation[];
 cashLegs:Array<{bankId:string;accountId:string;currency:string;minor:string;date:string;kind?:'deposit'|'withdrawal'}>;
 fxOrders:PrivatFxOrderResolution[];
 sourcePolicies:HistorySourcePolicy[];
}
export const emptyHistoryPlan=():HistoryPlan=>({superseded:[],dates:[],metadata:[],recovered:[],attachments:[],pairs:[],annotations:[],cashLegs:[],fxOrders:[],sourcePolicies:[]});
export function normalizedBankTimestamp(value:string){return /^\d{4}-\d{2}-\d{2}T\d{2}:0:0$/u.test(value)?value.replace(/:0:0$/u,':00:00'):value;}
const abs=(n:bigint)=>n<0n?-n:n;
export function uniqueFeePairs<T extends {id:string;accountId:string;currency:string;date:string;minor:string;fee:string;eligible:boolean;targets:string[]}>(debits:T[],credits:T[]):Array<{debit:T;credit:T}>{
 const edges=debits.flatMap(d=>d.eligible?credits.filter(c=>c.eligible&&d.accountId!==c.accountId&&d.currency===c.currency&&BigInt(c.minor)>0n&&abs(BigInt(d.minor))-BigInt(d.fee)===BigInt(c.minor)&&Math.abs(Date.parse(d.date)-Date.parse(c.date))<=7*86400000&&(d.targets.includes(c.accountId)||c.targets.includes(d.accountId))).map(c=>({debit:d,credit:c})):[]);
 return edges.filter(e=>edges.filter(x=>x.debit.id===e.debit.id).length===1&&edges.filter(x=>x.credit.id===e.credit.id).length===1);
}
/** Resolve identical top-up amounts only when the exact card route has repeated confirmed history. */
export function uniqueRepeatedRoutePairs<T extends {id:string;accountId:string;currency:string;date:string;minor:string;direction:string;description:string;groupId:string|null;groupEvidence:string|null}>(entries:T[],taken:Set<string>):Array<{debit:T;credit:T}>{
 const groups=new Map<string,T[]>();
 for(const entry of entries)if(entry.groupId){const list=groups.get(entry.groupId)??[];list.push(entry);groups.set(entry.groupId,list);}
 const signature=(debit:T,credit:T)=>JSON.stringify([debit.accountId,debit.description,debit.currency,credit.accountId,credit.description]);
 const history=new Map<string,Set<string>>();
 for(const legs of groups.values()){
  if(legs.length!==2)continue;
  const debit=legs.find(e=>e.direction==='debit'),credit=legs.find(e=>e.direction==='credit');
  if(!debit||!credit||!['automatic_exact','source_account_exact','confirmed_route_pattern'].includes(debit.groupEvidence??'')||debit.groupEvidence!==credit.groupEvidence||debit.accountId===credit.accountId||!debit.description||!credit.description||debit.currency!==credit.currency||debit.date.slice(0,10)!==credit.date.slice(0,10)||-BigInt(debit.minor)!==BigInt(credit.minor))continue;
  const key=signature(debit,credit),dates=history.get(key)??new Set<string>();dates.add(debit.date.slice(0,10));history.set(key,dates);
 }
 const available=entries.filter(e=>!e.groupId&&!taken.has(e.id));
 const edges=[] as Array<{debit:T;credit:T}>;
 for(const debit of available.filter(e=>e.direction==='debit'&&BigInt(e.minor)<0n))for(const credit of available.filter(e=>e.direction==='credit'&&BigInt(e.minor)>0n)){
  if(debit.accountId===credit.accountId||debit.currency!==credit.currency||-BigInt(debit.minor)!==BigInt(credit.minor)||debit.date.slice(0,10)!==credit.date.slice(0,10))continue;
  if([...(history.get(signature(debit,credit))??[])].filter(day=>day<debit.date.slice(0,10)).length<2)continue;
  edges.push({debit,credit});
 }
 return edges.filter(edge=>edges.filter(e=>e.debit.id===edge.debit.id).length===1&&edges.filter(e=>e.credit.id===edge.credit.id).length===1);
}
export function uniqueBalanceBridge<T extends {accountId:string;from:string;to:string;minor:bigint}>(gaps:T[],date:string,minor:bigint){const fits=gaps.filter(g=>g.from<=date&&date<=g.to&&g.minor===minor);return fits.length===1?fits[0]:null;}
async function evidence(db:EncryptedDatabase,sourceId:string,entryId:string,o:NormalizedObservation){
 const exists=await db.get<{id:string}>('SELECT id FROM transaction_evidence WHERE ledger_entry_id=? AND source_record_id=?',[entryId,sourceId]);
 if(exists)return;
 await db.run(`INSERT INTO transaction_evidence(id,ledger_entry_id,source_record_id,observed_amount_minor,observed_currency,observed_direction,own_identifier_hmac,counterparty_identifier_hmac,provider_reference,source_amount_minor,source_currency,instrument_id) VALUES(?,?,?,CAST(? AS INTEGER),?,?,?,?,?,CAST(? AS INTEGER),?,?)`,[randomUUID(),entryId,sourceId,o.amountMinor.toString(),o.currency,o.direction,o.ownIdentifierHash,o.counterpartyIdentifierHash??null,o.providerReference??null,o.sourceAmountMinor?.toString()??null,o.sourceCurrency??null,o.instrumentId??null]);
}
/** Caller owns the verified backup. The plan uses optimistic checks and one transaction. */
export async function applyHistoryPlan(db:EncryptedDatabase,plan:HistoryPlan){
 return db.transaction(async()=>{
  for(const correction of plan.superseded){
   const group=await db.get<{status:string}>('SELECT status FROM movement_groups WHERE id=?',[correction.groupId]);
   const legs=await db.all<{id:string}>('SELECT ledger_entry_id AS id FROM movement_legs WHERE movement_group_id=? ORDER BY ledger_entry_id',[correction.groupId]);
   if(!group||!['confirmed','reconciled'].includes(group.status)||JSON.stringify(legs.map(l=>l.id))!==JSON.stringify([...new Set(correction.entryIds)].sort()))throw new Error('HISTORY_SUPERSESSION_CHANGED');
   const replacements=plan.pairs.flatMap(p=>[...p.debitIds,...p.creditIds]);
   if(!correction.reason.trim()||legs.some(l=>replacements.filter(id=>id===l.id).length!==1))throw new Error('HISTORY_SUPERSESSION_UNCOVERED');
   const archivedLegs=await db.all('SELECT * FROM movement_legs WHERE movement_group_id=? ORDER BY position,id',[correction.groupId]);
   await db.run("UPDATE movement_groups SET status='unlinked' WHERE id=?",[correction.groupId]);
   await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'WAVE_MAPPING_SUPERSEDED','movement_group',?,?)",[randomUUID(),correction.groupId,JSON.stringify({version:1,previousStatus:group.status,entryIds:correction.entryIds,legs:archivedLegs,reason:correction.reason})]);
   // The schema enforces one movement leg per ledger entry, including inactive groups.
   // Preserve the exact old legs in the encrypted correction audit before replacement.
   await db.run('DELETE FROM movement_legs WHERE movement_group_id=?',[correction.groupId]);
  }
  for(const order of plan.fxOrders)await resolvePrivatFxOrder(db,order);
  for(const policy of plan.sourcePolicies){
   const payload=JSON.stringify({version:1,provenance:'owner_confirmed',...policy.values});
   const before=await db.get<{payload:string}>("SELECT safe_details_json AS payload FROM audit_events WHERE event_code='WAVE_OWNER_SOURCE_POLICY' AND entity_id=? ORDER BY rowid DESC LIMIT 1",[policy.id]);
   if(before?.payload===payload)continue;
   const id=randomUUID();await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'WAVE_OWNER_SOURCE_POLICY','wave_source_policy',?,?)",[id,policy.id,payload]);
   if((await db.get<{payload:string}>('SELECT safe_details_json AS payload FROM audit_events WHERE id=?',[id]))?.payload!==payload)throw new Error('HISTORY_POLICY_READBACK');
  }
  for(const d of plan.dates){
   if(normalizedBankTimestamp(d.before)!==d.after)throw new Error('HISTORY_DATE_NOT_NORMALIZATION');
   const r=await db.run('UPDATE ledger_entries SET occurred_at=? WHERE id=? AND occurred_at=?',[d.after,d.id,d.before]);if(r.changes!==1)throw new Error('HISTORY_DATE_CHANGED');
   await db.run('UPDATE balance_snapshots SET observed_at=? WHERE observed_at=? AND source_record_id IN (SELECT source_record_id FROM transaction_evidence WHERE ledger_entry_id=?)',[d.after,d.before,d.id]);
  }
  for(const m of plan.metadata){if((await db.run('UPDATE source_records SET source_metadata_json=? WHERE id=? AND source_metadata_json=?',[m.after,m.id,m.before])).changes!==1)throw new Error('HISTORY_METADATA_CHANGED');}
  for(const r of plan.recovered){
   const s=await db.get<{state:string;reason:string}>('SELECT row_state AS state,reason_code AS reason FROM source_records WHERE id=?',[r.sourceId]);
   if(s?.state!=='rejected'||s.reason!=='INSTRUMENT_MISSING')throw new Error('HISTORY_RECOVERY_STATE');
   const o=r.observation,id=randomUUID();
   if(o.direction!=='debit'||o.amountMinor>=0n)throw new Error('HISTORY_RECOVERY_DIRECTION');
   await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind,private_description) VALUES(?,?,CAST(? AS INTEGER),?,? ,?,'explicit_fee',?)",[id,o.accountId,o.amountMinor.toString(),o.currency,o.direction,o.occurredAt,o.description??null]);
   await evidence(db,r.sourceId,id,o);
   // The original blank instrument remains in the immutable artifact.
   await db.run("UPDATE source_records SET row_state='posted',reason_code=NULL,source_metadata_json=json_set(source_metadata_json,'$.normalizationEvidence','unique_balance_bridge') WHERE id=?",[r.sourceId]);
   await db.run('UPDATE import_batches SET posted_count=posted_count+1,rejected_count=rejected_count-1 WHERE id=(SELECT batch_id FROM source_records WHERE id=?)',[r.sourceId]);
  }
  for(const a of plan.attachments){const row=await db.get<{account:string;minor:string;currency:string;date:string}>('SELECT account_id AS account,CAST(amount_minor AS TEXT) AS minor,currency,occurred_at AS date FROM ledger_entries WHERE id=?',[a.entryId]);if(!row||row.account!==a.observation.accountId||row.minor!==a.observation.amountMinor.toString()||row.currency!==a.observation.currency||Math.abs(Date.parse(row.date)-Date.parse(a.observation.occurredAt))>2*86400000)throw new Error('HISTORY_ATTACHMENT_CONFLICT');await evidence(db,a.sourceId,a.entryId,a.observation);}
  for(const p of plan.pairs){
   const ids=[...p.debitIds,...p.creditIds];if(!p.debitIds.length||!p.creditIds.length||new Set(ids).size!==ids.length)throw new Error('HISTORY_PAIR_INVALID');
   const entries=[];
   for(const id of ids){
    const row=await db.get<{id:string;amount:string;currency:string;direction:string;date:string}>(`SELECT id,CAST(amount_minor AS TEXT) AS amount,currency,direction,occurred_at AS date FROM ledger_entries WHERE id=?`,[id]);
    if(!row||row.direction!==(p.debitIds.includes(id)?'debit':'credit'))throw new Error('HISTORY_PAIR_LEG_INVALID');
    if(await db.get(`SELECT 1 FROM movement_legs l JOIN movement_groups g ON g.id=l.movement_group_id WHERE l.ledger_entry_id=? AND g.status IN ('confirmed','reconciled')`,[id]))throw new Error('HISTORY_PAIR_ALREADY_LINKED');
    entries.push(row);
   }
   let unexplainedGap:bigint|null=null;
   if(p.evidence==='source_account_gap'){
    if(p.fee||p.debitIds.length!==1||p.creditIds.length!==1||entries[0]!.currency!==entries[1]!.currency||Math.abs(Date.parse(entries[0]!.date)-Date.parse(entries[1]!.date))>2*86400000)throw new Error('HISTORY_GAP_PAIR_INVALID');
    const sent=-BigInt(entries[0]!.amount),received=BigInt(entries[1]!.amount);
    if(sent<=received||received<=0n||100n*(sent-received)>5n*received)throw new Error('HISTORY_GAP_AMOUNT_INVALID');
    unexplainedGap=sent-received;
   }
   const groupId=randomUUID();
   await db.run("INSERT INTO movement_groups(id,status,evidence_kind,confirmed_at) VALUES(?,'confirmed',?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))",[groupId,p.evidence]);
   for(const [i,e] of entries.entries()){
    const kind=e.direction==='debit'?'transfer_out':'transfer_in';
    await db.run('INSERT INTO movement_legs(id,movement_group_id,ledger_entry_id,leg_kind,position) VALUES(?,?,?,?,?)',[randomUUID(),groupId,e.id,kind,i]);
    await db.run("UPDATE ledger_entries SET reconciliation_status='confirmed',entry_kind=? WHERE id=?",[kind,e.id]);
    await db.run("DELETE FROM category_assignments WHERE ledger_entry_id=? AND method NOT IN ('manual','user_rule')",[e.id]);
   }
   if(p.fee){
    if(BigInt(p.fee.minor)<=0n)throw new Error('HISTORY_FEE_INVALID');
    await db.run("INSERT INTO cost_components(id,movement_group_id,method,amount_minor,currency,estimated,audit_evidence_json) VALUES(?,?,'explicit_statement_fee',CAST(? AS INTEGER),?,0,?)",[randomUUID(),groupId,p.fee.minor,p.fee.currency,JSON.stringify({version:'waves-history@1',debitIds:p.debitIds})]);
   }
   if(unexplainedGap!==null)await db.run("INSERT INTO cost_components(id,movement_group_id,method,amount_minor,currency,estimated,audit_evidence_json) VALUES(?,?,'unexplained_gap',CAST(? AS INTEGER),?,0,?)",[randomUUID(),groupId,unexplainedGap.toString(),entries[0]!.currency,JSON.stringify({version:'waves-history@1',debitIds:p.debitIds,creditIds:p.creditIds})]);
   await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'WAVES_MAPPING_CONFIRMED','movement_group',?,?)",[randomUUID(),groupId,JSON.stringify({evidence:p.evidence,version:1})]);
  }
  for(const a of plan.annotations){
   const records=await db.all<{id:string;metadata:string}>('SELECT s.id,s.source_metadata_json AS metadata FROM source_records s JOIN transaction_evidence t ON t.source_record_id=s.id WHERE t.ledger_entry_id=?',[a.entryId]);
   if(!records.length)throw new Error('HISTORY_ANNOTATION_SOURCE_MISSING');
   for(const r of records){
    const before=JSON.parse(r.metadata),after={...before,...a.values};
    await db.run('UPDATE source_records SET source_metadata_json=? WHERE id=?',[JSON.stringify(after),r.id]);
    await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'WAVE_OWNER_ANNOTATION','source_record',?,?)",[randomUUID(),r.id,JSON.stringify({version:1,entryId:a.entryId,before:Object.fromEntries(Object.keys(a.values).map(k=>[k,before[k]??null])),after:a.values})]);
   }
  }
  for(const c of plan.cashLegs){
   const bank=await db.get<{amount:string;currency:string;date:string;direction:string}>("SELECT CAST(amount_minor AS TEXT) AS amount,currency,occurred_at AS date,direction FROM ledger_entries WHERE id=?",[c.bankId]);
   const withdrawal=c.kind==='withdrawal',bankDirection=withdrawal?'debit':'credit',cashDirection=withdrawal?'credit':'debit';
   if(!bank||bank.direction!==bankDirection||bank.currency!==c.currency||bank.amount!==(-BigInt(c.minor)).toString()||bank.date!==c.date||!await db.get("SELECT 1 FROM accounts WHERE id=? AND account_type='cash' AND currency=?",[c.accountId,c.currency]))throw new Error('HISTORY_CASH_CONFLICT');
   if(await db.get("SELECT 1 FROM movement_legs l JOIN movement_groups g ON g.id=l.movement_group_id WHERE l.ledger_entry_id=? AND g.status IN ('confirmed','reconciled')",[c.bankId]))throw new Error('HISTORY_CASH_ALREADY_LINKED');
   const id=`wave-cash:${c.bankId}`,groupId=`wave-cash-group:${c.bankId}`;
   const evidenceKind=withdrawal?'cash_withdrawal_description':'cash_deposit_description';
   await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind,reconciliation_status,private_description) VALUES(?,?,CAST(? AS INTEGER),?,?,?,?, 'confirmed',?)",[id,c.accountId,c.minor,c.currency,cashDirection,c.date,withdrawal?'transfer_in':'transfer_out',withdrawal?'Зняття готівки за банківською випискою':'Внесення готівки за банківською випискою']);
   await db.run("INSERT INTO movement_groups(id,status,evidence_kind) VALUES(?,'confirmed',?)",[groupId,evidenceKind]);
   const legs=withdrawal?[[0,c.bankId,'transfer_out'],[1,id,'transfer_in']]:[[0,id,'transfer_out'],[1,c.bankId,'transfer_in']];
   for(const [position,entryId,kind] of legs)await db.run('INSERT INTO movement_legs(id,movement_group_id,ledger_entry_id,leg_kind,position) VALUES(?,?,?,?,?)',[randomUUID(),groupId,entryId,kind,position]);
   await db.run('UPDATE ledger_entries SET entry_kind=?,reconciliation_status=\'confirmed\' WHERE id=?',[withdrawal?'transfer_out':'transfer_in',c.bankId]);
   await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'CASH_MOVEMENT_DERIVED','movement_group',?,?)",[randomUUID(),groupId,JSON.stringify({evidenceKind,version:'waves-history@1'})]);
   const check=await db.get<{minor:string}>('SELECT CAST(amount_minor AS TEXT) AS minor FROM ledger_entries WHERE id=?',[id]);if(check?.minor!==c.minor)throw new Error('HISTORY_CASH_READBACK');
  }
  // Read every changed date, recovered observation, attachment, group and annotation.
  for(const correction of plan.superseded)if((await db.get<{status:string}>('SELECT status FROM movement_groups WHERE id=?',[correction.groupId]))?.status!=='unlinked')throw new Error('HISTORY_SUPERSESSION_READBACK');
  for(const d of plan.dates)if((await db.get<{date:string}>('SELECT occurred_at AS date FROM ledger_entries WHERE id=?',[d.id]))?.date!==d.after)throw new Error('HISTORY_DATE_READBACK');
  for(const r of plan.recovered){const row=await db.get<{minor:string;account:string}>('SELECT CAST(e.amount_minor AS TEXT) AS minor,e.account_id AS account FROM ledger_entries e JOIN transaction_evidence t ON t.ledger_entry_id=e.id WHERE t.source_record_id=?',[r.sourceId]);if(row?.minor!==r.observation.amountMinor.toString()||row.account!==r.observation.accountId)throw new Error('HISTORY_RECOVERY_READBACK');}
  for(const a of plan.attachments)if(!await db.get('SELECT 1 FROM transaction_evidence WHERE source_record_id=? AND ledger_entry_id=?',[a.sourceId,a.entryId]))throw new Error('HISTORY_ATTACHMENT_READBACK');
  for(const p of plan.pairs){const groups=new Set<string>();for(const id of [...p.debitIds,...p.creditIds]){const r=await db.all<{groupId:string}>("SELECT l.movement_group_id AS groupId FROM movement_legs l JOIN movement_groups g ON g.id=l.movement_group_id WHERE l.ledger_entry_id=? AND g.status='confirmed'",[id]);if(r.length!==1)throw new Error('HISTORY_PAIR_READBACK');groups.add(r[0]!.groupId);}if(groups.size!==1)throw new Error('HISTORY_PAIR_READBACK');}
  for(const a of plan.annotations){const r=await db.get<{metadata:string}>('SELECT s.source_metadata_json AS metadata FROM source_records s JOIN transaction_evidence t ON t.source_record_id=s.id WHERE t.ledger_entry_id=?',[a.entryId]);const meta=JSON.parse(r!.metadata);if(Object.entries(a.values).some(([k,v])=>meta[k]!==v))throw new Error('HISTORY_ANNOTATION_READBACK');}
  if((await db.all('PRAGMA foreign_key_check')).length)throw new Error('HISTORY_FOREIGN_KEY');
  return {superseded:plan.superseded.length,dates:plan.dates.length,recovered:plan.recovered.length,attachments:plan.attachments.length,pairs:plan.pairs.length,annotations:plan.annotations.length,cashLegs:plan.cashLegs.length,fxOrders:plan.fxOrders.length,sourcePolicies:plan.sourcePolicies.length};
 });
}
