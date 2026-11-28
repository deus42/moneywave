import {randomUUID} from 'node:crypto';
import type {EncryptedDatabase} from '../db/database';

/** CAP-08: the balance a bank page displays, e.g. «9.611,34 EUR», «EUR 9,611.34» or «−12,30 €»; exactly two decimals, otherwise null. */
export function parseDisplayedBalance(text:unknown):bigint|null{
 if(typeof text!=='string'||text.length>40)return null;
 const value=text.replace(/[  ]/gu,' ').trim().replace(/^(?:EUR|€)\s*/u,'').replace(/\s*(?:EUR|€)$/u,'').trim();
 const match=/^([−-]?)\s?(\d{1,3}(?:([.,' ])\d{3})*|\d+)([.,])(\d{2})$/u.exec(value);
 if(!match||match[3]&&(match[3]===match[4]||match[2]!.split(match[3]).some((group,index)=>index>0&&group.length!==3)))return null;
 const minor=BigInt(match[2]!.replace(/[.,' ]/gu,''))*100n+BigInt(match[5]!);
 return match[1]?-minor:minor;
}

/** CAP-08: one bank-page balance as the bank's own observation; an equal repeat is a no-op, a different one is refused. */
export async function recordBankPageBalance(database:EncryptedDatabase,input:{accountId:string;currency:string;amountMinor:bigint;observedAt:string;provider:string}):Promise<boolean>{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/u.test(input.observedAt))throw new Error('BANK_BALANCE_INVALID');
 return database.transaction(async()=>{
  const existing=await database.all<{amount:string}>('SELECT CAST(balance_minor AS TEXT) AS amount FROM balance_snapshots WHERE account_id=? AND observed_at=? AND currency=?',[input.accountId,input.observedAt,input.currency]);
  if(existing.some(row=>row.amount!==input.amountMinor.toString()))throw new Error('BANK_BALANCE_CONFLICT');
  if(existing.length)return false;
  const id=randomUUID();
  await database.run("INSERT INTO balance_snapshots(id,account_id,balance_minor,currency,observed_at,evidence_kind,source_record_id) VALUES(?,?,CAST(? AS INTEGER),?,?,'api',NULL)",[id,input.accountId,input.amountMinor.toString(),input.currency,input.observedAt]);
  await database.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,'BANK_PAGE_BALANCE_OBSERVED','balance_snapshot',?,?)",[randomUUID(),id,JSON.stringify({provider:input.provider})]);
  return true;
 });
}

/** Host local wall time without a zone, like the other observed balances. */
export const localStamp=(at:Date)=>new Date(at.getTime()-at.getTimezoneOffset()*60_000).toISOString().slice(0,19);

/** CAP-08: what one finished Erste run may store: a parsed displayed balance for exactly one covered account, else nothing. */
export function pageBalanceToStore(displayed:{text:string;at:Date}|undefined,covered:ReadonlySet<string>):{accountId:string;amountMinor:bigint;observedAt:string}|null{
 const amountMinor=parseDisplayedBalance(displayed?.text);
 return amountMinor===null||covered.size!==1?null:{accountId:[...covered][0]!,amountMinor,observedAt:localStamp(displayed!.at)};
}
