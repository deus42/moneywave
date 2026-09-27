import Decimal from 'decimal.js';
import {z} from 'zod';
import type {WaveAccount,WaveEntry,WaveRoute} from './waves';
import {buildWaveLineage,type WaveLineage,type WaveOpening,type WaveAllocation} from './wave-lineage';
import type {WaveFxQuote} from './wave-costs';

const positive=z.string().regex(/^\d+$/u).refine(s=>BigInt(s)>0n);
const policySchema=z.object({estimatedLineage:z.boolean().optional(),estimatedProceeds:z.record(z.string(),z.object({minor:positive,currency:z.literal('EUR'),provenance:z.literal('owner_estimate')})).default({})});
export interface CashEstimate {
 entryId:string;receiptId:string;accountId:string;currency:'EUR';minor:string;conditionalDate:string;
 provenance:'owner_estimate'|'reference_fx_estimate';rate?:string;rateSource?:string;publicationDate?:string;requestedDate?:string;
}
export interface EstimatedCashLineage {
 flow:WaveLineage;entries:WaveEntry[];routes:WaveRoute[];estimates:CashEstimate[];
 missing:Array<{entryId:string;reason:string}>;
 coverage:Array<{rootId:string;entryId:string;currency:string;canonicalGapMinor:string;estimatedMinor:string;remainingGapMinor:string}>;
}
const tag='estimated-root:',untag=(id:string)=>id.startsWith(tag)?id.slice(tag.length):id;
function mergeAllocations(values:WaveAllocation[]):WaveAllocation[]{
 const map=new Map<string,{minor:bigint;estimated:bigint}>();
 for(const a of values){const id=untag(a.rootId),v=map.get(id)??{minor:0n,estimated:0n};v.minor+=BigInt(a.minor);if(a.rootId.startsWith(tag))v.estimated+=BigInt(a.minor);map.set(id,v);}
 return [...map].map(([rootId,v])=>({rootId,minor:v.minor.toString(),...(v.estimated?{estimatedMinor:v.estimated.toString()}:{})}));
}

/** This second calculation never mutates canonical entries, allocations or cash balances. */
export function estimateCashLineage(entries:WaveEntry[],accounts:WaveAccount[],routes:WaveRoute[],canonical:WaveLineage,range:{from:string;to:string},openings:WaveOpening[],quotes:WaveFxQuote[],values:unknown):EstimatedCashLineage|undefined{
 const policy=policySchema.parse(values??{});if(!policy.estimatedLineage)return undefined;
 const es=structuredClone(entries),rs=structuredClone(routes),estimates:CashEstimate[]=[],missing:EstimatedCashLineage['missing']=[];
 const cash=accounts.filter(a=>a.type==='cash'&&a.currency==='EUR');
 const candidates=es.filter(e=>e.direction==='debit'&&!e.groupId&&e.date&&e.declaredDestination==='cash'&&e.purpose==='cash_fx'&&e.provenance?.startsWith('owner_'));
 for(const e of candidates){
  if(cash.length!==1){missing.push({entryId:e.id,reason:'cash_account_not_unique'});continue;}
  const owner=policy.estimatedProceeds[e.id];
  const quote=quotes.filter(r=>r.currency===e.currency&&r.date<=e.date!&&r.publicationDate<=e.date!&&Date.parse(e.date!)-Date.parse(r.publicationDate)<=7*86400000&&Date.parse(e.date!)-Date.parse(r.date)<=7*86400000).sort((a,b)=>b.date.localeCompare(a.date)||b.publicationDate.localeCompare(a.publicationDate))[0];
  const amount=owner?.minor??(e.currency==='EUR'?(-BigInt(e.amountMinor)).toString():quote&&new Decimal(quote.rate).isPositive()?new Decimal(e.amountMinor).abs().mul(quote.rate).toFixed(0):null);
  if(amount===null||BigInt(amount)<=0n){missing.push({entryId:e.id,reason:'cash_estimate_rate_missing'});continue;}
  const receiptId=`estimated-cash:${e.id}`,groupId=`estimated-cash-group:${e.id}`;
  const estimate:CashEstimate={entryId:e.id,receiptId,accountId:cash[0]!.id,currency:'EUR',minor:amount,conditionalDate:e.date!,provenance:owner?'owner_estimate':'reference_fx_estimate',...(!owner&&quote?{rate:quote.rate,rateSource:quote.source,publicationDate:quote.publicationDate,requestedDate:quote.date}:{})};
  estimates.push(estimate);
  e.groupId=groupId;e.groupStatus='confirmed';e.evidence='estimated_cash_proceeds';e.legKind='fx_sell';
  const receipt:WaveEntry={...e,id:receiptId,accountId:cash[0]!.id,currency:'EUR',amountMinor:amount,reportMinor:amount,direction:'credit',date:e.date,occurredAt:e.date!,kind:'fx_buy',legKind:'fx_buy',sources:[{parser:'Estimated cash proceeds',row:0,reference:e.id}],description:'≈ Готівка: умовна сума й дата отримання',provenance:estimate.provenance,purpose:'own_transfer',intermediary:undefined,counterpartyProvider:undefined,declaredDestination:undefined,sourceMoney:null,sourceConflict:false,explicitFee:undefined,financing:undefined,financingEvidence:undefined,ownerMoney:undefined,ownerDate:undefined,creditKind:null};
  es.push(receipt);
  const route:WaveRoute={id:`group:${groupId}`,status:'confirmed',entryIds:[e.id,receiptId],evidence:'estimated_cash_proceeds',via:'cash',intermediaries:e.intermediary?[e.intermediary]:[],reasons:['owner_authorized_cash_estimate'],days:0,differenceMinor:null,comparisonCurrency:null,estimated:true,costs:[],fx:null};
  const old=rs.findIndex(r=>r.id===`entry:${e.id}`);if(old>=0)rs.splice(old,1);rs.push(route);
 }
 if(!estimates.length)return {flow:canonical,entries:[],routes:[],estimates,missing,coverage:[]};
 const flow=buildWaveLineage(es,accounts,rs,range,openings,true);
 const roots=new Map<string,WaveLineage['roots'][number]>();
 for(const r of flow.roots){const id=untag(r.id);if(!roots.has(id)||!r.id.startsWith(tag))roots.set(id,{...r,id});}
 flow.roots=[...roots.values()];
 for(const [id,a] of Object.entries(flow.allocations))flow.allocations[id]=mergeAllocations(a);
 for(const repayment of flow.repayments??[])repayment.allocations=mergeAllocations(repayment.allocations);
 for(const link of flow.links){
  const estimated=link.allocations.some(a=>a.rootId.startsWith(tag));
  const merged=new Map<string,{minor:bigint;unvalued:boolean}>();
  for(const a of link.allocations){const id=untag(a.rootId),p=merged.get(id)??{minor:0n,unvalued:false};p.minor+=BigInt(a.eurMinor??0);p.unvalued ||= a.eurMinor===null;merged.set(id,p);}
  link.allocations=[...merged].map(([rootId,p])=>({rootId,eurMinor:p.unvalued?null:p.minor.toString()}));
  if(estimated)link.status='owner_estimate';
 }
 // Reaggregate marked links; never expose a second independent copy of income or fees.
 const aggregate=new Map<string,WaveLineage['routes'][number]>();
 for(const l of flow.links.filter(l=>l.inPeriod)){
  const key=JSON.stringify([l.from,l.to,l.status]),a=aggregate.get(key)??{id:`estimate-aggregate:${key}`,from:l.from,to:l.to,status:l.status,linkIds:[],entryIds:[],eurMinor:'0',unvalued:0,allocations:[]};
  a.linkIds.push(l.id);a.entryIds=[...new Set([...a.entryIds,...l.entryIds])];a.eurMinor=(BigInt(a.eurMinor)+BigInt(l.eurMinor??0)).toString();if(l.eurMinor===null)a.unvalued++;
  for(const s of l.allocations){const p=a.allocations.find(x=>x.rootId===s.rootId);if(p)p.eurMinor=(BigInt(p.eurMinor)+BigInt(s.eurMinor??0)).toString();else a.allocations.push({rootId:s.rootId,eurMinor:s.eurMinor??'0'});}aggregate.set(key,a);
 }
 flow.routes=[...aggregate.values()];flow.totals=structuredClone(canonical.totals);
 const coverage:EstimatedCashLineage['coverage']=[];
 for(const r of canonical.roots.filter(r=>r.id.startsWith('gap:')&&cash.some(a=>a.id===r.accountId)))for(const entryId of r.entryIds){
  const after=flow.allocations[entryId]??[],estimatedMinor=after.reduce((n,a)=>n+BigInt(a.estimatedMinor??0),0n),remaining=after.filter(a=>roots.get(a.rootId)?.id.startsWith('gap:')&&!a.estimatedMinor).reduce((n,a)=>n+BigInt(a.minor),0n);
  coverage.push({rootId:r.id,entryId,currency:r.currency,canonicalGapMinor:r.amountMinor,estimatedMinor:estimatedMinor.toString(),remainingGapMinor:remaining.toString()});
 }
 return {flow,entries:es.filter(e=>e.id.startsWith('estimated-cash:')),routes:rs.filter(r=>r.evidence==='estimated_cash_proceeds'),estimates,missing,coverage};
}
