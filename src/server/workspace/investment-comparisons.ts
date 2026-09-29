import Decimal from 'decimal.js';
import type {InvestmentReferences,ReferencePoint} from '../../../scripts/investment-references';
import type {WorkspaceReport} from './model';
import type {nearPerformance} from './near-performance';
const Exact=Decimal.clone({precision:60,rounding:Decimal.ROUND_HALF_UP});
const dayMs=86400000;
const endMonth=(m:string)=>new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7)),0)).toISOString().slice(0,10);
const priorMonth=(m:string)=>new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7))-1,0)).toISOString().slice(0,7);
export interface CashHistoryPoint {asOf:string;bankMinor:string;bankAssetsMinor?:string|null;bankStaleRateCount?:number;bankValuedCount:number;bankMissingCount?:number;bankObservedAt?:string}
export interface AlternativeFlow {id:string;date:string;amountMinor:string;currency:'USD'|'EUR'}
function dated(rows:ReferencePoint[],date:string){const i=rows.findLastIndex(p=>p.date<=date);return i<0||Date.parse(date)-Date.parse(rows[i]!.date)>7*dayMs?null:rows[i]!;}
/** Counterfactual funded by external flows once. Prices already include accumulating distributions. */
export function alternativeCurve(flows:AlternativeFlow[],dates:string[],reference:Pick<InvestmentReferences,'etf'|'fx'>){
 const ordered=[...flows].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 if(!ordered.length||!dates.length)return {points:[],flows:[],issue:'no_flows' as string|null};
 const from=ordered[0]!.date,through=dates.at(-1)!,calendar=[...new Set([...dates,...ordered.map(f=>f.date),...reference.etf.map(p=>p.date)])].filter(d=>d>=from&&d<=through).sort();
 const target=new Set(dates),prices=new Map(reference.etf.map(p=>[p.date,p])),points:Array<{date:string;usdMinor:string|null;eurMinor:string|null}>=[],events:Array<AlternativeFlow&{executionDate:string|null}>=[];
 let units=new Exact(0),cash=new Exact(0),flowIndex=0,issue:string|null=null;
 for(const date of calendar){
  const quote=dated(reference.etf,date),fx=dated(reference.fx,date);
  while(flowIndex<ordered.length&&ordered[flowIndex]!.date<=date){
   const flow=ordered[flowIndex++]!,rate=flow.currency==='EUR'?dated(reference.fx,flow.date):null;
   if(flow.currency==='EUR'&&!rate)issue??='missing_flow_fx';
   if(!issue)cash=cash.add(new Exact(flow.amountMinor).div(100).mul(flow.currency==='EUR'?rate!.value:1));
   events.push({...flow,executionDate:null});
  }
  if(!issue&&prices.has(date)){
   const price=new Exact(prices.get(date)!.value),after=units.add(cash.div(price));
   if(after.lt(0))issue='withdrawal_exceeds_alternative';
   else {units=after;cash=new Exact(0);for(const e of events)if(e.executionDate===null)e.executionDate=date;}
  }
  const usd=issue||!quote?null:units.mul(quote.value).add(cash);
  if(usd?.lt(0))issue='withdrawal_exceeds_alternative';
  if(target.has(date))points.push({date,usdMinor:issue||usd===null?null:usd.mul(100).toFixed(0),eurMinor:issue||usd===null||!fx?null:usd.div(fx.value).mul(100).toFixed(0)});
 }
 return {points,flows:events,issue};
}
/** Sum monthly exposure losses; never discount today's entire balance back to inception. */
export function cashInflation(history:CashHistoryPoint[],hicp:ReferencePoint[],asOf:string){
 const levels=new Map(hicp.map(p=>[p.date,p.value])),balances=new Map(history.filter(p=>p.asOf===endMonth(p.asOf.slice(0,7))&&(!p.bankObservedAt||p.bankObservedAt===p.asOf)).map(p=>[p.asOf.slice(0,7),p]));
 const months:string[]=[];const last=hicp.at(-1)?.date;
 for(let month=hicp[0]?.date;month&&last&&month<=last;month=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,7))if(endMonth(month)<=asOf)months.push(month);
 const points=[];let cumulative=new Exact(0),started=false,partial=false,gap=false,staleRates=false;
 for(const month of months){
  const prior=priorMonth(month),opening=balances.get(prior),before=levels.get(prior),after=levels.get(month);
  if(!started&&!opening?.bankValuedCount)continue;
  started=true;
  const valid=!!opening?.bankValuedCount&&opening.bankAssetsMinor!=null&&new Exact(opening.bankAssetsMinor).gte(0)&&!!before&&!!after;
  if(opening?.bankMissingCount)partial=true;
  if(opening?.bankStaleRateCount)staleRates=true;
  if(!valid){partial=true;gap=true;}
  const loss=valid?new Exact(opening!.bankAssetsMinor!).mul(new Exact(1).minus(new Exact(before!).div(after!))):null;
  if(loss)cumulative=cumulative.add(loss);
  points.push({date:endMonth(month),openingCashMinor:valid?opening!.bankAssetsMinor:null,inflationPercent:before&&after?new Exact(after).div(before).minus(1).mul(100).toFixed(2):null,monthlyLossMinor:loss?.toFixed(0)??null,lossMinor:gap?null:cumulative.toFixed(0)});
 }
 return {points,through:points.at(-1)?.date??null,from:points[0]?.date??null,partial,staleRates,method:'monthly_positive_opening_cash',index:'HICP EA21 · 2025=100'};
}
export function investmentComparisons(report:WorkspaceReport,near:ReturnType<typeof nearPerformance>,history:CashHistoryPoint[],reference:InvestmentReferences|null,asOf:string){
 if(!reference)return {available:false,cash:null,broker:null,near:null};
 const b=report.brokerage,brokerEnd=b?[asOf,b.end].sort()[0]!:null;
 const brokerDates=b?.observations.filter(o=>o.source==='statement'&&o.date<=brokerEnd!).map(o=>o.date)??[];
 const brokerFlows:AlternativeFlow[]=(b?.cashFlows??[]).filter(f=>f.date<=brokerEnd!).map((f,i)=>({id:`broker-${i}`,date:f.date,amountMinor:String(f.amountMinor),currency:'USD'}));
 // Nonzero opening NAV is not silently invented as a deposit.
 const broker=b&&b.statistics.beginningNav===0?alternativeCurve(brokerFlows,brokerDates,reference):null;
 const nearFlows:AlternativeFlow[]=[];let previous:string|null='0';
 for(const p of near?.points??[]){
  if(p.netCostMinor===null){previous=null;break;}
  const delta=(BigInt(p.netCostMinor)-BigInt(previous!)).toString();previous=p.netCostMinor;
  if(delta!=='0')nearFlows.push({id:`near-${p.date}`,date:p.date,amountMinor:delta,currency:'EUR'});
 }
 const nearAlternative=near&&previous!==null?alternativeCurve(nearFlows,near.points.map(p=>p.date),reference):null;
 return {available:true,capturedAt:reference.capturedAt,quoteThrough:reference.etf.at(-1)?.date??null,cash:cashInflation(history,reference.hicp,asOf),
  broker:broker?{...broker,from:brokerFlows[0]?.date??null,through:brokerEnd,points:broker.points.map(p=>({...p,actualMinor:String(b!.observations.find(o=>o.date===p.date&&o.source==='statement')!.nav)}))}:null,
  near:nearAlternative?{...nearAlternative,points:nearAlternative.points.map(p=>{const actual=near!.points.find(n=>n.date===p.date)!;const eurUsdt=report.nearLedger?.prices.find(q=>q.date===p.date)?.eurCloseUsdt;return {...p,actualMinor:actual.valueMinor,usdtMinor:p.eurMinor!==null&&eurUsdt?new Exact(p.eurMinor).mul(eurUsdt).toFixed(0):null};})}:null};
}
