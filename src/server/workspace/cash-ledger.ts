import {z} from 'zod';
import type {EncryptedDatabase} from '@/server/db/database';
import {monthEnd} from '@/server/manual/position-workbook';
import {cashAccounts,type CashExpense} from './cash-expenses';

/* Cash ledger (CSH-02/03): regular cash expenses and owner month-end balances.
   Both live in the encrypted revisioned overlay beside the one-off cash expenses. */
const month=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u);
export const cashRecurringInputSchema=z.object({
  id:z.string().min(1).max(120),accountId:z.string().min(1).max(180),amountMinor:z.number().int().positive().max(1e12),
  category:z.string().trim().min(1).max(240),description:z.string().trim().max(240).default(''),
  startDate:z.iso.date(),endMonth:month.nullable().default(null),
});
export const cashRecurringSchema=cashRecurringInputSchema.extend({currency:z.literal('EUR')});
export type CashRecurring=z.infer<typeof cashRecurringSchema>;
export const cashBalanceInputSchema=z.object({
  id:z.string().min(1).max(120),accountId:z.string().min(1).max(180),period:month,
  amountMinor:z.string().regex(/^\d{1,13}$/u).refine(v=>BigInt(v)<=10n**12n,'CASH_BALANCE_RANGE'),
});
export const cashBalanceSchema=cashBalanceInputSchema.extend({currency:z.enum(['EUR','USD','UAH'])});
export type CashBalance=z.infer<typeof cashBalanceSchema>;

/** The cash-holding parts of the overlay; each is restored independently from the cash action journal (CSH-06). */
export const CASH_FIELDS=['cashExpenses','cashRecurring','cashBalances'] as const;
export const CASH_ACTIONS=['cashExpense','deleteCashExpense','cashRecurring','deleteCashRecurring','cashBalance','deleteCashBalance'];

/** A dated native cash outflow: a one-off expense or one month's regular occurrence. */
export interface CashOutflowRecord {id:string;accountId:string;currency:string;date:string;amountMinor:number;eur:number;category:string;description:string;recurringId:string|null}
/** Owner month-end observation in the shape the capital and history projections read. */
export interface CashBalanceFact {id:string;accountId:string;currency:string;period:string;amountMinor:string}
export interface CashFacts {outflows:CashOutflowRecord[];balances:CashBalanceFact[]}
interface CashState {cashExpenses:CashExpense[];cashRecurring?:CashRecurring[];cashBalances?:CashBalance[]}

const shiftMonth=(value:string,by:number)=>{const n=Number(value.slice(0,4))*12+Number(value.slice(5,7))-1+by;return `${String(Math.floor(n/12)).padStart(4,'0')}-${String(n%12+1).padStart(2,'0')}`;};
/** One occurrence per month from the first payment through the last month, on the first payment's day
    clamped to the month's end; only dates on or before today exist. */
export function recurringOccurrences(recurring:CashRecurring,today:string):CashOutflowRecord[]{
  const result:CashOutflowRecord[]=[],day=recurring.startDate.slice(8,10),last=[recurring.endMonth??today.slice(0,7),today.slice(0,7)].sort()[0]!;
  for(let period=recurring.startDate.slice(0,7);period<=last;period=shiftMonth(period,1)){
    const end=monthEnd(period),date=`${period}-${day}`<=end?`${period}-${day}`:end;
    if(date>today)break;
    result.push({id:`cash-recurring:${recurring.id}:${period}`,accountId:recurring.accountId,currency:recurring.currency,date,amountMinor:recurring.amountMinor,eur:recurring.amountMinor,
      category:recurring.category,description:recurring.description||recurring.category,recurringId:recurring.id});
  }
  return result;
}
/** Every recorded cash outflow up to today: one-off expenses and regular occurrences. */
export function cashOutflows(state:CashState,today:string):CashOutflowRecord[]{
  return [...state.cashExpenses.filter(e=>e.date<=today).map(e=>({id:`cash:${e.id}`,accountId:e.accountId,currency:e.currency,date:e.date,amountMinor:e.amountMinor,eur:e.eur,category:e.category,description:e.description||e.category,recurringId:null})),
    ...(state.cashRecurring??[]).flatMap(r=>recurringOccurrences(r,today))].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
}
export function cashFacts(state:CashState,today:string):CashFacts{
  return {outflows:cashOutflows(state,today),balances:(state.cashBalances??[]).filter(b=>monthEnd(b.period)<=today).map(b=>({id:b.id,accountId:b.accountId,currency:b.currency,period:b.period,amountMinor:b.amountMinor}))};
}

async function openingOf(db:EncryptedDatabase,accountId:string){
  return (await cashAccounts(db)).find(a=>a.id===accountId);
}
export async function prepareCashRecurring(db:EncryptedDatabase,input:z.input<typeof cashRecurringInputSchema>):Promise<CashRecurring>{
  const value=cashRecurringInputSchema.parse(input),account=await openingOf(db,value.accountId);
  if(!account)throw new Error('CASH_ACCOUNT_INVALID');
  if(account.currency!=='EUR')throw new Error('CASH_RECURRING_EUR_ONLY');
  if(account.openingDate&&value.startDate<account.openingDate)throw new Error('CASH_BEFORE_OPENING');
  if(value.endMonth&&value.endMonth<value.startDate.slice(0,7))throw new Error('CASH_RECURRING_END_INVALID');
  if(['__proto__','constructor','prototype'].includes(value.category))throw new Error('CATEGORY_INVALID');
  return cashRecurringSchema.parse({...value,currency:'EUR'});
}
export async function prepareCashBalance(db:EncryptedDatabase,input:z.input<typeof cashBalanceInputSchema>,today:string,others:readonly CashBalance[]):Promise<CashBalance>{
  const value=cashBalanceInputSchema.parse(input),account=await openingOf(db,value.accountId);
  if(!account)throw new Error('CASH_ACCOUNT_INVALID');
  if(monthEnd(value.period)>today)throw new Error('CASH_BALANCE_FUTURE');
  if(account.openingDate&&monthEnd(value.period)<account.openingDate)throw new Error('CASH_BEFORE_OPENING');
  if(others.some(b=>b.id!==value.id&&b.accountId===value.accountId&&b.period===value.period))throw new Error('CASH_BALANCE_EXISTS');
  const workbook=await db.get<{n:number}>(`SELECT COUNT(*) AS n FROM manual_position_facts f JOIN manual_position_series s ON s.id=f.series_id
    WHERE s.position_kind='cash' AND s.account_id=? AND f.period=?`,[value.accountId,value.period]);
  if(workbook&&workbook.n>0)throw new Error('CASH_BALANCE_FROM_WORKBOOK');
  // One canonical spelling, so an equal workbook month compares equal.
  return cashBalanceSchema.parse({...value,amountMinor:BigInt(value.amountMinor).toString(),currency:account.currency});
}
