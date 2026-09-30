import Decimal from 'decimal.js';
import {z} from 'zod';
import type {WorkspaceReport} from './model';

const Exact=Decimal.clone({precision:60});
const text=z.string().trim().min(1).max(1600),short=z.string().trim().min(1).max(160);
const minor=z.number().int().min(-1e12).max(1e12);
export const investmentAttributionSchema=z.object({
 sourceSha256:z.string().regex(/^[a-f0-9]{64}$/u),start:z.iso.date(),end:z.iso.date(),
 realized:minor,unrealized:minor,
 instruments:z.array(z.object({symbol:short,name:short,assetClass:z.enum(['Stocks','ETFs','Options']),realized:minor,unrealized:minor,open:z.boolean()})).min(1).max(1000),
}).superRefine((v,ctx)=>{
 const ids=v.instruments.map(p=>p.assetClass+':'+p.symbol);
 if(v.start>v.end||new Set(ids).size!==ids.length)ctx.addIssue({code:'custom',message:'INVESTMENT_ATTRIBUTION_INVALID'});
 for(const field of ['realized','unrealized'] as const)if(v.instruments.reduce((n,p)=>n+BigInt(p[field]),0n)!==BigInt(v[field]))ctx.addIssue({code:'custom',message:'INVESTMENT_ATTRIBUTION_MISMATCH'});
});
export const investmentJournalSchema=z.object({
 version:z.literal(1),recordedAt:z.iso.date(),style:short,approach:text,
 strategy:z.object({trigger:text,core:short,coreNote:text,horizonMinYears:z.number().int().min(1).max(100),horizonMaxYears:z.number().int().min(1).max(100),satellite:short,satelliteNote:text}).refine(v=>v.horizonMaxYears>=v.horizonMinYears,'INVESTMENT_HORIZON_INVALID'),
 convictions:z.array(z.object({symbol:short,role:short,thesis:text})).max(20),
 cases:z.array(z.object({id:z.string().regex(/^[a-z0-9-]+$/u).max(60),name:short,symbol:short,status:z.enum(['active','closed','planned']),period:short,summary:text,originalThesis:text,currentThesis:text.optional(),outcome:text,source:z.literal('owner')})).max(30),
 insights:z.array(z.object({kind:z.enum(['strength','lesson']),title:short,body:text})).max(20),
 incomePlan:z.object({symbol:z.literal('NEAR'),annualPercent:z.string().regex(/^\d{1,3}(?:\.\d{1,2})?$/u).refine(v=>new Exact(v).gt(0)&&new Exact(v).lte(100)),withdrawal:z.literal('monthly_rewards'),principal:z.literal('keep_token_quantity'),note:text}).optional(),
 goals:z.array(z.object({id:z.string().regex(/^[a-z0-9-]+$/u).max(60),title:short,targetMonth:z.string().regex(/^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/u),currency:z.literal('EUR'),targetMinor:minor.positive(),monthlyMinor:minor.positive().optional(),note:short})).max(8).refine(goals=>new Set(goals.map(goal=>goal.id)).size===goals.length,'INVESTMENT_GOAL_DUPLICATE').optional(),
 attribution:investmentAttributionSchema.optional(),
});
export type InvestmentJournal=z.infer<typeof investmentJournalSchema>;

export function validateInvestmentBinding(report:Pick<WorkspaceReport,'brokerage'>,journal:InvestmentJournal){
 const a=journal.attribution,b=report.brokerage;
 if(a&&(!b||a.sourceSha256!==b.sourceSha256||a.start!==b.start||a.end!==b.end))throw new Error('INVESTMENT_SOURCE_MISMATCH');
}

/** Existing source-period results, never an inferred return on the complete portfolio. */
export function investmentSummary(report:WorkspaceReport,asOf:string){
 const stored=report.investments;
 if(stored)validateInvestmentBinding(report,stored);
 const b=report.brokerage,eligible=b&&b.end<=asOf;
 const attribution=eligible?stored?.attribution:null;
 const broker=eligible?{
  start:b.start,end:b.end,currency:b.currency,sourceSha256:b.sourceSha256,
  profitMinor:(BigInt(b.statistics.endingNav)-BigInt(b.statistics.beginningNav)-BigInt(b.statistics.netDeposits)).toString(),
  depositsMinor:b.cashFlows?.filter(f=>f.amountMinor>0).reduce((n,f)=>n+BigInt(f.amountMinor),0n).toString()??null,
  withdrawalsMinor:b.cashFlows?.filter(f=>f.amountMinor<0).reduce((n,f)=>n-BigInt(f.amountMinor),0n).toString()??null,
  costsMinor:(-BigInt(b.statistics.fees)-BigInt(b.statistics.interest)).toString(),
  twr:b.statistics.twr,drawdown:b.statistics.drawdown,annualReturns:b.statistics.annualReturns,
  attribution:attribution?{...attribution,instruments:[...attribution.instruments].sort((a,b)=>b.realized-a.realized)}:null,
 }:null;
 const ledger=report.nearLedger,through=ledger?[asOf,ledger.through].sort()[0]:null;
 const observations=ledger?.stakingHistory?.observations.filter(p=>p.at.slice(0,10)<=asOf)??[];
 const peak=ledger?.checkpoints?.filter(p=>p.quoteAt.slice(0,10)<=asOf).map(p=>{
  const quantity=new Exact(p.nativeQuantity).add(p.stakingQuantity).add(p.wrappedQuantity),value=quantity.mul(p.nearUsdt);
  return {at:p.quoteAt,quantity:quantity.toFixed(),usdMinor:value.mul(p.usdPerUsdt).mul(100).toFixed(0),eurMinor:value.div(p.eurUsdt).mul(100).toFixed(0)};
 }).sort((a,b)=>new Exact(b.eurMinor).cmp(a.eurMinor))[0]??null;
 // The journal describes the owner's current plan. Future financial evidence is omitted at a past cutoff.
 const journal=stored?{...stored,attribution:undefined}:null;
 return {asOf,journal,broker,brokerSourceEnd:b?.end??null,
  near:ledger&&through&&through>=ledger.from?{from:ledger.from,through,rewards:ledger.stakingHistory?observations.reduce((n,p)=>n.add(p.reward),new Exact(0)).toFixed(2):null,
   rewardPrecision:ledger.stakingHistory?.precision??null,checkpoint:peak,nativeResidual:ledger.reconciliation.observedAt.slice(0,10)<=asOf?ledger.reconciliation.residual:null,costBasisKnown:false}:null,
 };
}
