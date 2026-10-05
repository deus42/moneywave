import type {EncryptedDatabase} from '@/server/db/database';
import {monthEnd} from '@/server/manual/position-workbook';
import type {CashFacts} from './cash-ledger';

export interface CashMonthObservation {
 accountId:string|null;
 seriesId:string;
 name:string;
 currency:string;
 period:string;
 amountMinor:string|null;
 conflicting:boolean;
 sources:Array<{sheet:string;address:string}>;
 /** `workbook`: an imported table month; `owner`: a month-end balance entered in MoneyWave (CSH-03). */
 origin?:'workbook'|'owner';
 entryId?:string|null;
}
/** A month's change since the account's preceding eligible observation, split into recorded parts and a neutral
    remainder (CSH-04): change = in + out − recorded + unrecorded. Exact minor-unit strings; null at a series start. */
export interface CashMonthFlow {changeMinor:string|null;inMinor:string|null;outMinor:string|null;recordedMinor:string|null;unrecordedMinor:string|null}
export type CashMonthHistory=CashMonthObservation&CashMonthFlow;
const noFlow:CashMonthFlow={changeMinor:null,inMinor:null,outMinor:null,recordedMinor:null,unrecordedMinor:null};

/** Observations only: no carry-forward, formula values, valuation or inferred movements. */
export async function cashHistory(db:EncryptedDatabase,asOf:string,facts:CashFacts={outflows:[],balances:[]}):Promise<CashMonthHistory[]> {
 const rows=await db.all<{id:string;seriesId:string;accountId:string|null;name:string;currency:string;period:string;amountMinor:string;sheet:string|null;address:string|null}>(`
  SELECT f.id,s.id AS seriesId,s.account_id AS accountId,s.display_name AS name,s.currency,f.period,
   CAST(f.amount_minor AS TEXT) AS amountMinor,c.sheet_name AS sheet,c.cell_address AS address
  FROM manual_position_facts f JOIN manual_position_series s ON s.id=f.series_id
  LEFT JOIN manual_source_cells c ON c.fact_id=f.id
  WHERE s.position_kind='cash' AND f.period<=?
  ORDER BY f.period DESC,s.id,f.id,c.sheet_name,c.cell_address`,[asOf.slice(0,7)]);
 const groups=new Map<string,CashMonthHistory>();
 const observe=(key:string,value:CashMonthObservation)=>{
  const group=groups.get(key);
  if(!group){const created={...value,...noFlow};groups.set(key,created);return created;}
  if(group.amountMinor!==value.amountMinor||group.currency!==value.currency){group.amountMinor=null;group.conflicting=true;}
  return group;
 };
 for(const row of rows){
  if(monthEnd(row.period)>asOf)continue;
  const group=observe(JSON.stringify([row.accountId?`account:${row.accountId}`:`series:${row.seriesId}`,row.period]),{accountId:row.accountId,seriesId:row.seriesId,name:row.name,currency:row.currency,period:row.period,amountMinor:row.amountMinor,conflicting:false,sources:[],origin:'workbook',entryId:null});
  if(row.sheet&&row.address&&!group.sources.some(s=>s.sheet===row.sheet&&s.address===row.address))group.sources.push({sheet:row.sheet,address:row.address});
 }
 // An owner entry for a month the workbook also observes counts once when equal and is a conflict otherwise.
 const names=new Map((await db.all<{id:string;name:string}>(`SELECT id,display_name AS name FROM accounts WHERE account_type='cash'`)).map(a=>[a.id,a.name]));
 for(const balance of facts.balances){
  if(monthEnd(balance.period)>asOf)continue;
  observe(JSON.stringify([`account:${balance.accountId}`,balance.period]),{accountId:balance.accountId,seriesId:`owner:${balance.accountId}`,name:names.get(balance.accountId)??balance.currency,currency:balance.currency,period:balance.period,amountMinor:balance.amountMinor,conflicting:false,sources:[],origin:'owner',entryId:balance.id});
 }
 const observations=[...groups.values()];
 await addFlows(db,observations,facts);
 return observations;
}

/** Splits each change between consecutive eligible observations of an account (CSH-04). */
async function addFlows(db:EncryptedDatabase,observations:CashMonthHistory[],facts:CashFacts):Promise<void> {
 for(const accountId of new Set(observations.flatMap(o=>o.accountId?[o.accountId]:[]))){
  const eligible=observations.filter(o=>o.accountId===accountId&&!o.conflicting&&o.amountMinor!==null).sort((a,b)=>a.period.localeCompare(b.period));
  const currency=eligible[0]?.currency;
  if(!currency||eligible.some(o=>o.currency!==currency))continue;
  const opening=await db.get<{date:string}>(`SELECT opening_date AS date FROM cash_opening_balances WHERE account_id=? AND currency=?`,[accountId,currency]);
  const entries=await db.all<{amount:string;day:string}>(`SELECT CAST(amount_minor AS TEXT) AS amount,substr(occurred_at,1,10) AS day
   FROM ledger_entries WHERE account_id=? AND currency=?`,[accountId,currency]);
  const outflows=facts.outflows.filter(e=>e.accountId===accountId&&e.currency===currency);
  for(let index=1;index<eligible.length;index++){
   const previous=eligible[index-1]!,current=eligible[index]!,from=monthEnd(previous.period),to=monthEnd(current.period);
   // Movements before the asserted opening were never tracked, so such an interval starts a series instead.
   if(opening&&from<opening.date)continue;
   let inMinor=0n,outMinor=0n,recorded=0n;
   for(const e of entries)if(e.day>from&&e.day<=to){const amount=BigInt(e.amount);if(amount>0n)inMinor+=amount;else outMinor+=amount;}
   for(const e of outflows)if(e.date>from&&e.date<=to)recorded+=BigInt(e.amountMinor);
   const change=BigInt(current.amountMinor!)-BigInt(previous.amountMinor!);
   Object.assign(current,{changeMinor:change.toString(),inMinor:inMinor.toString(),outMinor:outMinor.toString(),recordedMinor:recorded.toString(),
    unrecordedMinor:(change-inMinor-outMinor+recorded).toString()});
  }
 }
}
