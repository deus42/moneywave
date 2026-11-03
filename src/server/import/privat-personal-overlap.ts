import {randomUUID} from 'node:crypto';
import type {EncryptedDatabase} from '../db/database';
import {convertMinorUnits} from '../fx/valuation-service';
import type {NormalizationResult,NormalizedObservation} from './types';

/** SYN-10: one stored entry whose amount the bank's newer automatic statement reports differently. */
export interface PrivatSettlement {entryId:string;storedAmount:string;storedAt:string;observation:NormalizedObservation}
/** SYN-10: one stored entry of a charge-and-reversal set the bank's newer automatic statement omits; it stays unchanged. */
export interface PrivatNettedAbsence {entryId:string;amount:string;at:string;direction:string;entries:number}
export interface PrivatOverlapResolution {settlements:PrivatSettlement[];netted:PrivatNettedAbsence[]}

const unresolved=(reason:string)=>Object.assign(new Error('STATEMENT_SOURCE_OVERLAP_UNRESOLVED'),{reason});
const linked="SELECT (SELECT COUNT(*) FROM movement_legs WHERE ledger_entry_id=?)+(SELECT COUNT(*) FROM movement_candidates WHERE debit_entry_id=? OR credit_entry_id=?)+(SELECT COUNT(*) FROM reconciliation_conflicts WHERE ledger_entry_id=?) AS n";

/**
 * A changed amount with matching day/description is unresolved evidence, not a new payment.
 * With `settle` (automatic acquisition only), a failing group is paired again: identical amount and time, then the
 * unique row at the stored entry's exact time, then one remaining entry with one remaining row. Pairs whose amounts
 * differ become settlements. Unpaired stored entries are kept only as a netted absence: every received row paired at
 * its identical amount and at least two unlinked non-zero entries left that sum to zero. An equal amount at another
 * time, another direction or anything else unpaired still stops (counts only in the reason).
 */
export async function validatePrivatPersonalOverlap(database:EncryptedDatabase,observations:NormalizedObservation[],options:{settle?:boolean}={}):Promise<PrivatOverlapResolution>{
 const groups=new Map<string,NormalizedObservation[]>(),settlements:PrivatSettlement[]=[],netted:PrivatNettedAbsence[]=[];
 for(const observation of observations){
  const description=observation.description?.trim();if(!description)continue;
  const identity=JSON.stringify([observation.accountId,observation.occurredAt.slice(0,10),observation.currency,description]);
  const group=groups.get(identity)??[];group.push(observation);groups.set(identity,group);
 }
 for(const group of groups.values()){
  const first=group[0]!;
  const prior=await database.all<{id:string;amount:string;direction:string;at:string}>("SELECT id,CAST(amount_minor AS TEXT) AS amount,direction,occurred_at AS at FROM ledger_entries WHERE account_id=? AND substr(occurred_at,1,10)=? AND currency=? AND trim(private_description)=? ORDER BY rowid",[first.accountId,first.occurredAt.slice(0,10),first.currency,first.description!.trim()]);
  if(!prior.length)continue;
  const left=[...group],missing=prior.filter(entry=>{const index=left.findIndex(o=>o.amountMinor.toString()===entry.amount);if(index<0)return true;left.splice(index,1);return false;});
  if(!missing.length)continue;
  if(!options.settle)throw unresolved('changed');
  const stored=[...prior],received=[...group],pairs:[typeof prior[number],NormalizedObservation][]=[];
  const pair=(entry:typeof prior[number],observation:NormalizedObservation)=>{stored.splice(stored.indexOf(entry),1);received.splice(received.indexOf(observation),1);if(observation.amountMinor.toString()!==entry.amount)pairs.push([entry,observation]);};
  for(const entry of [...stored]){const o=received.find(o=>o.amountMinor.toString()===entry.amount&&o.occurredAt===entry.at);if(o)pair(entry,o);}
  let timed=0;
  for(const entry of [...stored]){const same=received.filter(o=>o.occurredAt===entry.at);if(same.length===1&&stored.filter(e=>e.at===entry.at).length===1){pair(entry,same[0]!);timed++;}}
  let shifted=0;
  // An equal amount at another time would import as a second payment, so it stops a settlement group.
  for(const entry of [...stored]){const o=received.find(o=>o.amountMinor.toString()===entry.amount);if(o){pair(entry,o);shifted++;}}
  if(stored.length===1&&received.length===1)pair(stored[0]!,received[0]!);
  const crossed=pairs.filter(([entry,observation])=>observation.direction!==entry.direction).length;
  if(stored.length>1&&!received.length&&!pairs.length&&!shifted&&stored.every(entry=>entry.amount!=='0')&&stored.reduce((sum,entry)=>sum+BigInt(entry.amount),0n)===0n){
   for(const entry of stored)if((await database.get<{n:number}>(linked,[entry.id,entry.id,entry.id,entry.id]))!.n)throw unresolved('netted-linked');
   netted.push(...stored.map(entry=>({entryId:entry.id,amount:entry.amount,at:entry.at,direction:entry.direction,entries:stored.length})));
   continue;
  }
  if(stored.length||shifted||crossed)throw unresolved(`settle-shape-s${prior.length}-r${group.length}-m${missing.length}-t${timed}-a${shifted}-x${crossed}`);
  for(const [entry,observation] of pairs){
   if((await database.get<{n:number}>(linked,[entry.id,entry.id,entry.id,entry.id]))!.n)throw unresolved('settle-linked');
   if(await database.get("SELECT id FROM ledger_entries WHERE account_id=? AND amount_minor=CAST(? AS INTEGER) AND currency=? AND direction=? AND occurred_at=? AND id<>?",[first.accountId,observation.amountMinor.toString(),first.currency,entry.direction,entry.at,entry.id]))throw unresolved('settle-identity');
   settlements.push({entryId:entry.id,storedAmount:entry.amount,storedAt:entry.at,observation});
  }
 }
 return {settlements,netted};
}

/** Keep the stored canonical time on each settled row; the provider's time stays in source metadata. */
export function alignPrivatSettlements(normalization:NormalizationResult,settlements:readonly PrivatSettlement[]){
 for(const settlement of settlements){
  const row=normalization.rows.find(r=>r.observations.includes(settlement.observation));if(!row)throw unresolved('settle-row');
  row.sourceMetadata={...row.sourceMetadata,settledAmount:'true'};
  if(settlement.observation.occurredAt!==settlement.storedAt){
   row.sourceMetadata={...row.sourceMetadata,providerOccurredAt:settlement.observation.occurredAt,overlapTimestampPreserved:'true'};
   settlement.observation.occurredAt=settlement.storedAt;
  }
 }
}

/** Inside the import transaction, after the verified backup: change only the settled amounts, revalue them and audit; audit kept netted absences. */
export async function applyPrivatSettlements(database:EncryptedDatabase,{settlements,netted}:PrivatOverlapResolution,sha256:string){
 for(const {entryId,storedAmount,storedAt,observation} of settlements){
  const amount=observation.amountMinor.toString();
  const current=await database.get<{currency:string}>("SELECT currency FROM ledger_entries WHERE id=? AND amount_minor=CAST(? AS INTEGER) AND occurred_at=? AND direction=?",[entryId,storedAmount,storedAt,observation.direction]);
  if(!current||current.currency!==observation.currency||(await database.get<{n:number}>(linked,[entryId,entryId,entryId,entryId]))!.n)throw unresolved('settle-changed');
  await database.run('UPDATE ledger_entries SET amount_minor=CAST(? AS INTEGER) WHERE id=?',[amount,entryId]);
  for(const valuation of await database.all<{target:string;source:string;rate:string}>('SELECT target_currency AS target,source_currency AS source,rate_text AS rate FROM ledger_entry_valuations WHERE ledger_entry_id=?',[entryId])){
   if(valuation.source!==current.currency)throw unresolved('settle-valuation');
   await database.run('UPDATE ledger_entry_valuations SET converted_amount_minor=CAST(? AS INTEGER) WHERE ledger_entry_id=? AND target_currency=?',[convertMinorUnits(amount,valuation.source,valuation.target,valuation.rate).toString(),entryId,valuation.target]);
  }
  await database.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'LEDGER_AMOUNT_SETTLED','ledger_entry',?,?)",[randomUUID(),entryId,JSON.stringify({reason:'privat_statement_settled_amount',previousAmountMinor:storedAmount,amountMinor:amount,sha256})]);
  if((await database.get<{amount:string}>('SELECT CAST(amount_minor AS TEXT) AS amount FROM ledger_entries WHERE id=?',[entryId]))?.amount!==amount)throw new Error('STATEMENT_PROCESSING_READBACK');
 }
 for(const {entryId,amount,at,direction,entries} of netted){
  if(!await database.get("SELECT id FROM ledger_entries WHERE id=? AND amount_minor=CAST(? AS INTEGER) AND occurred_at=? AND direction=?",[entryId,amount,at,direction])||(await database.get<{n:number}>(linked,[entryId,entryId,entryId,entryId]))!.n)throw unresolved('netted-changed');
  await database.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'LEDGER_ABSENCE_NETTED','ledger_entry',?,?)",[randomUUID(),entryId,JSON.stringify({reason:'privat_statement_netted_absence',entries,sha256})]);
 }
}
