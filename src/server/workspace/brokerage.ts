import Decimal from 'decimal.js';
import {z} from 'zod';
import type {CapitalView,CapitalPosition} from '@/server/read-model/finance-centers';

const Exact=Decimal.clone({precision:50,rounding:Decimal.ROUND_HALF_UP});
const minor=z.number().int().min(-1e12).max(1e12),hash=z.string().regex(/^[a-f0-9]{64}$/u);
export const brokerObservationSchema=z.object({
 date:z.iso.date(),precision:z.enum(['month','day']),source:z.enum(['statement','owner']),
 nav:minor,cash:minor,equities:minor,fixedIncome:minor,
 format:z.literal('flex').optional(),sourceSha256:hash.optional(),
}).superRefine((v,ctx)=>{
 if((v.format==='flex')!==Boolean(v.sourceSha256)||v.format==='flex'&&v.source!=='statement')ctx.addIssue({code:'custom',message:'BROKER_FLEX_PROVENANCE'});
 if(Math.abs(v.nav-v.cash-v.equities-v.fixedIncome)>2)ctx.addIssue({code:'custom',message:'BROKER_NAV_MISMATCH'});
 if(v.source==='owner'&&(v.nav!==v.cash||v.equities!==0||v.fixedIncome!==0))ctx.addIssue({code:'custom',message:'OWNER_CASH_ONLY'});
});
export const brokerageSchema=z.object({
 provider:z.literal('IBKR'),accountKey:z.string().min(1).max(100),currency:z.literal('USD'),
 sourceSha256:hash,start:z.iso.date(),end:z.iso.date(),
 observations:z.array(brokerObservationSchema).min(1).max(1200),
 cashFlows:z.array(z.object({date:z.iso.date(),amountMinor:minor})).max(10000).optional(),
 statistics:z.object({twr:z.number().finite(),drawdown:z.number().finite().nonnegative(),
  beginningNav:minor,endingNav:minor,mtm:minor,netDeposits:minor,dividends:minor,interest:minor,fees:minor,other:minor,
  annualReturns:z.array(z.object({year:z.number().int().min(1900).max(2200),twr:z.number().finite()})).max(100)}),
 fx:z.object({source:z.literal('ECB'),evidenceSha256:hash,rates:z.array(z.object({date:z.iso.date(),usdPerEur:z.string().regex(/^\d+(?:\.\d+)?$/u).refine(v=>new Exact(v).gt(0))})).max(40000)}),
}).superRefine((v,ctx)=>{
 if(v.start>v.end||v.observations.some((o,i)=>i>0&&o.date<=v.observations[i-1].date))ctx.addIssue({code:'custom',message:'BROKER_DATES_INVALID'});
 const s=v.statistics;
 if(v.cashFlows&&(v.cashFlows.some(f=>f.date<v.start||f.date>v.end)||Math.abs(v.cashFlows.reduce((n,f)=>n+f.amountMinor,0)-s.netDeposits)>2))ctx.addIssue({code:'custom',message:'BROKER_CASHFLOW_MISMATCH'});
 if(Math.abs(s.beginningNav+s.mtm+s.netDeposits+s.dividends+s.interest+s.fees+s.other-s.endingNav)>2)ctx.addIssue({code:'custom',message:'BROKER_BRIDGE_MISMATCH'});
 if(v.fx.rates.some((r,i)=>i>0&&r.date<=v.fx.rates[i-1].date))ctx.addIssue({code:'custom',message:'BROKER_FX_DATES_INVALID'});
});
export type Brokerage=z.infer<typeof brokerageSchema>;
export function brokeragePosition(data:Brokerage|undefined,asOf:string):CapitalPosition|null{
 if(!data)return null;
 const observation=data.observations.filter(o=>o.date<=asOf).at(-1);
 if(!observation)return null;
 const fx=data.fx.rates.filter(r=>r.date<=asOf).at(-1);
 const flows=(data.cashFlows??[]).filter(f=>f.date>observation.date&&f.date<=asOf).reduce((n,f)=>n+BigInt(f.amountMinor),0n);
 const nav=BigInt(observation.nav)+flows;
 return {id:`broker:${data.accountKey}`,name:'Interactive Brokers',provider:'Interactive Brokers',providerCode:'ibkr',scope:'PERSONAL',type:'brokerage',currency:'USD',
  nativeMinor:String(nav),reportMinor:fx?new Exact(nav.toString()).div(fx.usdPerEur).toFixed(0):null,
  observedAt:observation.date,source:observation.source==='owner'?'owner_cash_confirmation':observation.format==='flex'?'IBKR Flex':'IBKR PortfolioAnalyst',status:fx?'known':'missing_rate',
  carriedForward:observation.date<asOf,rate:fx?new Exact(1).div(fx.usdPerEur).toSignificantDigits(20).toString():null,
  rateSource:fx?'ECB':null,publicationDate:fx?.date??null,rateStale:!!fx&&Date.parse(asOf)-Date.parse(fx.date)>7*86400000,
  accountId:null,precision:observation.precision,manualEvidence:null};
}
export function addBrokerageToCapital(base:CapitalView,data:Brokerage|undefined):CapitalView{
 const p=brokeragePosition(data,base.asOf);if(!p)return base;
 if(base.positions.some(p=>p.providerCode==='ibkr'))throw new Error('DUPLICATE_BROKER_POSITION');
 const n=BigInt(p.reportMinor??0);
 return {...base,positions:[...base.positions,p],knownNetMinor:(BigInt(base.knownNetMinor)+n).toString(),
  knownAssetsMinor:(BigInt(base.knownAssetsMinor)+(n>0n?n:0n)).toString(),knownLiabilitiesMinor:(BigInt(base.knownLiabilitiesMinor)-(n<0n?n:0n)).toString(),
  unvaluedCount:base.unvaluedCount+(p.reportMinor===null?1:0),carriedForwardCount:base.carriedForwardCount+(p.carriedForward?1:0)};
}
