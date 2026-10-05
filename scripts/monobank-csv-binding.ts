import type {EncryptedDatabase} from '../src/server/db/database';
import {parseMonobankCsv,type MonobankCsvIdentity} from '../src/server/import/monobank';
import {parseMinorUnits} from '../src/domain/money';

/** A mobile CSV has no owner identifier. Only exact existing bank evidence may bind it. */
export async function monobankCsvBinding(db:EncryptedDatabase,bytes:Buffer):Promise<{status:'unsupported'|'unmatched'|'ambiguous'|'matched';accountId?:string;identity?:MonobankCsvIdentity}>{
 let parsed;try{parsed=parseMonobankCsv(bytes);}catch{return {status:'unsupported'};}
 const anchors=new Map<string,{accountId:string;identity:MonobankCsvIdentity}>();
 for(const row of parsed.rows){
  if(row.hasFormula||!row.occurredAt)return {status:'unsupported'};
  let amount:bigint,source:bigint,balance:bigint;
  try{amount=parseMinorUnits(row.cardAmount as string,row.cardCurrency);source=parseMinorUnits(row.transactionAmount as string,row.transactionCurrency);balance=parseMinorUnits(row.resultingBalance as string,row.cardCurrency);}catch{return {status:'unsupported'};}
  const matches=await db.all<{accountId:string;identifierHash:string;instrumentIdentifierHash:string}>(`SELECT DISTINCT a.id AS accountId,a.identifier_hmac AS identifierHash,i.identifier_hmac AS instrumentIdentifierHash
   FROM ledger_entries e JOIN accounts a ON a.id=e.account_id JOIN providers p ON p.id=a.provider_id
   JOIN transaction_evidence t ON t.ledger_entry_id=e.id JOIN account_instruments i ON i.id=t.instrument_id AND i.account_id=a.id
   JOIN source_records s ON s.id=t.source_record_id JOIN balance_snapshots b ON b.source_record_id=s.id AND b.account_id=a.id
   WHERE p.code='monobank' AND a.currency=? AND t.observed_currency=? AND e.occurred_at=? AND t.observed_amount_minor=CAST(? AS INTEGER)
   AND t.observed_direction=? AND t.source_amount_minor=CAST(? AS INTEGER) AND t.source_currency=? AND b.balance_minor=CAST(? AS INTEGER)
   AND b.currency=? AND b.observed_at=e.occurred_at AND json_extract(s.source_metadata_json,'$.mcc')=? AND a.identifier_hmac=t.own_identifier_hmac`,
   [row.cardCurrency,row.cardCurrency,row.occurredAt,amount.toString(),amount<0n?'debit':'credit',source.toString(),row.transactionCurrency,balance.toString(),row.cardCurrency,row.mcc]);
  for(const match of matches)anchors.set(`${match.accountId}:${match.instrumentIdentifierHash}`,{accountId:match.accountId,identity:{identifierHash:match.identifierHash,instrumentIdentifierHash:match.instrumentIdentifierHash}});
  if(anchors.size>1)return {status:'ambiguous'};
 }
 const binding=[...anchors.values()][0];return binding?{status:'matched',...binding}:{status:'unmatched'};
}
