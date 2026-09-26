import {randomUUID} from 'node:crypto';
import {parseMinorUnits} from '@/domain/money';
import {parsePrivatFxDescription} from '@/domain/privat-fx-evidence';
import type {ParsedFopJournal} from '@/server/import/privat-fop';
import type {EncryptedDatabase} from '@/server/db/database';

/** Bank journal order/settlement adjacency plus exact account, currency and amount.
 * Repeated sale amounts are resolved only by a globally unique local assignment. */
export function matchPrivatFxOrders(rows:ParsedFopJournal['rows']){
 const orders=rows.filter(r=>!r.conductedAt&&r.status==='Сплачено'&&/^Продаж валюти$/iu.test(r.purpose.trim()));
 let candidates=orders.map(order=>({order,settlements:rows.filter(s=>{
  if(!s.conductedAt||Math.abs(s.sourceRowNumber-order.sourceRowNumber)!==1||s.recipientAccount!==order.recipientAccount||s.currency===order.currency)return false;
  const fx=parsePrivatFxDescription(s.purpose);
  return fx?.soldCurrency===order.currency&&fx.soldAmountMinor===parseMinorUnits(order.amount as string|number,order.currency);
 })}));
 const matches:Array<{order:typeof orders[number];settlement:typeof orders[number]}>=[];
 while(candidates.length){
  const singles=candidates.filter(c=>c.settlements.length===1);
  if(!singles.length)break;
  const counts=new Map<number,number>();for(const c of singles){const n=c.settlements[0]!.sourceRowNumber;counts.set(n,(counts.get(n)??0)+1);}
  // Competing singleton claims are not resolved by arbitrary iteration order.
  const safe=singles.filter(c=>counts.get(c.settlements[0]!.sourceRowNumber)===1);
  if(!safe.length)break;
  const used=new Set(safe.map(c=>c.settlements[0]!.sourceRowNumber));
  matches.push(...safe.map(c=>({order:c.order,settlement:c.settlements[0]!})));
  candidates=candidates.filter(c=>!safe.includes(c)).map(c=>({...c,settlements:c.settlements.filter(s=>!used.has(s.sourceRowNumber))}));
 }
 return {matches,unresolved:candidates.map(c=>c.order.sourceRowNumber)};
}
export interface PrivatFxOrderResolution {sourceId:string;proceedsId:string}
interface Observation {id:string;accountId:string;minor:string;currency:string;direction:string;ownHash:string|null;counterpartyHash:string|null;description:string|null}

/** Must run inside the caller's backed-up transaction. Original source bytes are immutable. */
export async function resolvePrivatFxOrder(db:EncryptedDatabase,resolution:PrivatFxOrderResolution){
 const {sourceId,proceedsId}=resolution;
 const source=await db.get<{state:string;batch:string;metadata:string}>("SELECT row_state AS state,batch_id AS batch,source_metadata_json AS metadata FROM source_records WHERE id=?",[sourceId]);
 if(source?.state!=='unresolved')throw new Error('FX_ORDER_NOT_PENDING');
 const observations=await db.all<Observation>("SELECT id,account_id AS accountId,CAST(amount_minor AS TEXT) AS minor,currency,direction,own_identifier_hmac AS ownHash,counterparty_identifier_hmac AS counterpartyHash,private_description AS description FROM unresolved_observations WHERE source_record_id=? AND status='pending'",[sourceId]);
 const debit=observations.find(o=>o.direction==='debit'),credit=observations.find(o=>o.direction==='credit');
 if(observations.length!==2||!debit||!credit||BigInt(debit.minor)!==-BigInt(credit.minor)||debit.currency!==credit.currency)throw new Error('FX_ORDER_SHAPE');
 const proceeds=await db.get<{account:string;date:string;currency:string;minor:string;groupId:string;soldMinor:string;soldCurrency:string}>(`SELECT e.account_id AS account,e.occurred_at AS date,e.currency,CAST(e.amount_minor AS TEXT) AS minor,g.id AS groupId,CAST(f.sold_amount_minor AS TEXT) AS soldMinor,f.sold_currency AS soldCurrency FROM ledger_entries e JOIN movement_legs l ON l.ledger_entry_id=e.id JOIN movement_groups g ON g.id=l.movement_group_id JOIN fx_conversions f ON f.movement_group_id=g.id WHERE e.id=? AND e.direction='credit' AND g.status IN ('confirmed','reconciled') AND g.evidence_kind='provider_fx_description'`,[proceedsId]);
 if(!proceeds||proceeds.account!==credit.accountId||proceeds.currency===debit.currency||proceeds.soldMinor!==credit.minor||proceeds.soldCurrency!==debit.currency)throw new Error('FX_ORDER_PROCEEDS_CONFLICT');
 if((await db.get<{currency:string}>('SELECT currency FROM accounts WHERE id=?',[debit.accountId]))?.currency!==debit.currency)throw new Error('FX_ORDER_ACCOUNT_CURRENCY');
 if((await db.all('SELECT id FROM movement_legs WHERE movement_group_id=?',[proceeds.groupId])).length!==1)throw new Error('FX_ORDER_ALREADY_COMPLETED');
 const originalRows=await db.all<{row:number;artifact:string}>(`SELECT s.source_row_number AS row,b.artifact_id AS artifact FROM source_records s JOIN import_batches b ON b.id=s.batch_id WHERE s.id=? OR s.id IN (SELECT source_record_id FROM transaction_evidence WHERE ledger_entry_id=?)`,[sourceId,proceedsId]);
 const original=await db.get<{row:number;artifact:string}>(`SELECT s.source_row_number AS row,b.artifact_id AS artifact FROM source_records s JOIN import_batches b ON b.id=s.batch_id WHERE s.id=?`,[sourceId]);
 if(!original||!originalRows.some(s=>s.artifact===original.artifact&&Math.abs(s.row-original.row)===1))throw new Error('FX_ORDER_SOURCE_ADJACENCY');
 const debitId=`privat-fx-order:${sourceId}`;
 await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind,reconciliation_status,private_description) VALUES(?,?,CAST(? AS INTEGER),?,'debit',?,'fx_sell','confirmed',?)",[debitId,debit.accountId,debit.minor,debit.currency,proceeds.date,debit.description]);
 await db.run("UPDATE movement_legs SET position=1 WHERE movement_group_id=?",[proceeds.groupId]);
 await db.run("INSERT INTO movement_legs(id,movement_group_id,ledger_entry_id,leg_kind,position) VALUES(?,?,?,'fx_sell',0)",[randomUUID(),proceeds.groupId,debitId]);
 for(const o of observations){
  const entryId=o.direction==='debit'?debitId:proceedsId;
  await db.run(`INSERT INTO transaction_evidence(id,ledger_entry_id,source_record_id,observed_amount_minor,observed_currency,observed_direction,own_identifier_hmac,counterparty_identifier_hmac,source_amount_minor,source_currency) VALUES(?,?,?,CAST(? AS INTEGER),?,?,?,?,CAST(? AS INTEGER),?)`,[randomUUID(),entryId,sourceId,o.minor,o.currency,o.direction,o.ownHash,o.counterpartyHash,credit.minor,credit.currency]);
  if((await db.run("UPDATE unresolved_observations SET status='resolved',resolved_ledger_entry_id=?,resolution_kind='statement_match',resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='pending'",[entryId,o.id])).changes!==1)throw new Error('FX_ORDER_STATE_CHANGED');
 }
 const metadata={...JSON.parse(source.metadata),waveDateEvidence:'adjacent_exact_fx_settlement',waveOriginalDateMissing:true,waveSettlementEntryId:proceedsId};
 await db.run("UPDATE source_records SET row_state='posted',reason_code='FX_ORDER_RESOLVED_FROM_SETTLEMENT',source_metadata_json=? WHERE id=?",[JSON.stringify(metadata),sourceId]);
 if((await db.run("UPDATE import_batches SET posted_count=posted_count+1,unresolved_count=unresolved_count-1 WHERE id=? AND unresolved_count>0",[source.batch])).changes!==1)throw new Error('FX_ORDER_BATCH_PARTITION');
 await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'FX_ORDER_LINKED_TO_SETTLEMENT','source_record',?,?)",[randomUUID(),sourceId,JSON.stringify({version:1,evidence:'adjacent_exact_fx_settlement',proceedsId,debitId})]);
 const check=await db.get<{minor:string;currency:string;account:string;date:string}>("SELECT CAST(amount_minor AS TEXT) AS minor,currency,account_id AS account,occurred_at AS date FROM ledger_entries WHERE id=?",[debitId]);
 if(check?.minor!==debit.minor||check.currency!==debit.currency||check.account!==debit.accountId||check.date!==proceeds.date||(await db.all("SELECT id FROM unresolved_observations WHERE source_record_id=? AND status='resolved'",[sourceId])).length!==2)throw new Error('FX_ORDER_READBACK');
 return debitId;
}
