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
/** The last statement date on which the same flows in CSPX still existed, with IBKR's lead over them (USD minor units). */
function brokerLead<T extends {points:Array<{date:string;usdMinor:string|null;actualMinor:string}>}>(comparison:T){
 const last=comparison.points.findLast(p=>p.usdMinor!==null);
 return {...comparison,lead:last?{date:last.date,actualMinor:last.actualMinor,alternativeMinor:last.usdMinor!,differenceMinor:(BigInt(last.actualMinor)-BigInt(last.usdMinor!)).toString()}:null};
}
function cashComparison(history:CashHistoryPoint[],reference:InvestmentReferences,goals:Array<{id:string;targetMonth:string;targetMinor:number|string}>,asOf:string){
 const inflation=cashInflation(history,reference.hicp,asOf);
 return {...inflation,alternatives:cashAlternatives(history,inflation,reference,asOf),projection:cashProjection(history,goals,asOf)};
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
const observedMonthEnds=(history:CashHistoryPoint[])=>history.filter(p=>p.bankValuedCount>0&&p.asOf===endMonth(p.asOf.slice(0,7))&&(!p.bankObservedAt||p.bankObservedAt===p.asOf));
const monthIndex=(date:string)=>Number(date.slice(0,4))*12+Number(date.slice(5,7))-1;
/** The cash chart's comparisons on every valued cash date (IPF-10/11), both applied to the displayed net cash:
    `spxMinor` = cash + (the stored euros in CSPX − the same euros), funded by the first observed month-end balance and each
    month's change in positive balances (debts excluded, as for inflation); `realMinor` = cash − the cumulative
    purchasing-power estimate through the last published month. */
export function cashAlternatives(history:CashHistoryPoint[],inflation:ReturnType<typeof cashInflation>,reference:Pick<InvestmentReferences,'etf'|'fx'>,asOf:string){
 const valued=history.filter(p=>p.bankValuedCount>0&&p.asOf<=asOf),ends=observedMonthEnds(valued).filter(p=>p.bankAssetsMinor!=null&&BigInt(p.bankAssetsMinor)>=0n);
 const flows:AlternativeFlow[]=ends.map((p,i)=>({id:`cash-${p.asOf}`,date:p.asOf,amountMinor:(BigInt(p.bankAssetsMinor!)-(i?BigInt(ends[i-1]!.bankAssetsMinor!):0n)).toString(),currency:'EUR' as const})).filter(f=>f.amountMinor!=='0');
 const first=ends[0]?.asOf,days=first?valued.filter(p=>p.asOf>=first):[];
 const alternative=flows.length&&days.length?alternativeCurve(flows,days.map(p=>p.asOf),reference):{points:[],flows:[],issue:'no_flows' as string|null};
 const invested=new Map(alternative.points.map(p=>[p.date,p.eurMinor])),losses=inflation.points;
 let stored:bigint|null=null,end=0,loss=0;
 const points=days.map(p=>{
  while(end<ends.length&&ends[end]!.asOf<=p.asOf)stored=BigInt(ends[end++]!.bankAssetsMinor!);
  while(loss<losses.length&&losses[loss]!.date<=p.asOf)loss++;
  const value=invested.get(p.asOf),lost=loss?losses[loss-1]!.lossMinor:null;
  return {date:p.asOf,spxMinor:value!=null&&stored!==null?(BigInt(p.bankMinor)+BigInt(value)-stored).toString():null,realMinor:lost!==null?(BigInt(p.bankMinor)-BigInt(lost)).toString():null};
 });
 const last=points.findLast(p=>p.spxMinor!==null),bank=last?days.find(d=>d.asOf===last.date)!.bankMinor:null;
 return {points,issue:alternative.issue,from:first??null,latest:last?{date:last.date,gainMinor:(BigInt(last.spxMinor!)-BigInt(bank!)).toString()}:null};
}
/** Per goal: the monthly saving that reaches 100% of the target by its deadline month — the remaining amount spread
    over the whole months after the current one, rounded up to whole euros. The projection line to the latest deadline
    follows that goal's planned monthly saving (the latest balance plus the plan at each following month end) or, without
    a plan and with at least six observed month-end net balances, their twelve-month linear trend from the latest balance. */
export function cashProjection(history:CashHistoryPoint[],goals:Array<{id:string;targetMonth:string;targetMinor:number|string;monthlyMinor?:number|string}>,asOf:string){
 const valued=history.filter(p=>p.bankValuedCount>0&&p.asOf<=asOf),latest=valued.at(-1),ends=observedMonthEnds(valued).slice(-12),deadline=goals.map(g=>g.targetMonth).sort().at(-1);
 if(!latest||!deadline||deadline<latest.asOf.slice(0,7))return null;
 const plan=goals.filter(g=>g.targetMonth===deadline).find(g=>g.monthlyMinor!=null)?.monthlyMinor,trend=plan==null&&ends.length>=6,points:Array<{date:string;minor:string}>=[];let slope:Decimal|null=null;
 if(plan!=null)for(let m=monthIndex(latest.asOf)+1;m<=monthIndex(deadline+'-01');m++)points.push({date:endMonth(`${Math.floor(m/12)}-${String(m%12+1).padStart(2,'0')}`),minor:(BigInt(latest.bankMinor)+BigInt(plan)*BigInt(m-monthIndex(latest.asOf))).toString()});
 if(trend){
  const xs=ends.map(p=>monthIndex(p.asOf)),ys=ends.map(p=>new Exact(p.bankMinor)),xMean=new Exact(xs.reduce((a,b)=>a+b,0)).div(xs.length),yMean=ys.reduce((a,b)=>a.add(b),new Exact(0)).div(ys.length);
  slope=xs.reduce((a,x,i)=>a.add(new Exact(x).minus(xMean).mul(ys[i]!.minus(yMean))),new Exact(0)).div(xs.reduce((a,x)=>a.add(new Exact(x).minus(xMean).pow(2)),new Exact(0)));
  for(let m=monthIndex(latest.asOf);m<=monthIndex(deadline+'-01');m++){
   const date=endMonth(`${Math.floor(m/12)}-${String(m%12+1).padStart(2,'0')}`);if(date<=latest.asOf)continue;
   points.push({date,minor:new Exact(latest.bankMinor).add(slope.mul(new Exact(Date.parse(date)-Date.parse(latest.asOf)).div(dayMs).div('30.4375'))).toFixed(0)});
  }
 }
 const current=BigInt(latest.bankMinor);
 return {method:plan!=null?'monthly_plan':'linear_12_month_ends',planMinor:plan!=null?String(plan):null,from:trend?ends[0]!.asOf:null,through:trend?ends.at(-1)!.asOf:null,months:ends.length,monthlyMinor:slope?.toFixed(0)??null,anchor:{date:latest.asOf,minor:latest.bankMinor},points,
  goals:goals.map(g=>{
   const left=BigInt(g.targetMinor)-current,months=monthIndex(g.targetMonth+'-01')-monthIndex(latest.asOf),perMonth=left<=0n?0n:months>0?(left+BigInt(months)-1n)/BigInt(months):left;
   return {id:g.id,reachDate:current>=BigInt(g.targetMinor)?latest.asOf:points.find(p=>BigInt(p.minor)>=BigInt(g.targetMinor))?.date??null,atDeadlineMinor:points.find(p=>p.date===endMonth(g.targetMonth))?.minor??null,
    months:Math.max(0,months),requiredMonthlyMinor:((perMonth+99n)/100n*100n).toString(),monthlyMinor:g.monthlyMinor!=null?String(g.monthlyMinor):null};
  })};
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
 return {available:true,capturedAt:reference.capturedAt,quoteThrough:reference.etf.at(-1)?.date??null,cash:cashComparison(history,reference,report.investments?.goals??[],asOf),
  broker:broker?brokerLead({...broker,from:brokerFlows[0]?.date??null,through:brokerEnd,points:broker.points.map(p=>({...p,actualMinor:String(b!.observations.find(o=>o.date===p.date&&o.source==='statement')!.nav)}))}):null,
  near:nearAlternative?nearParity(near!.points,nearAlternative,report.nearLedger?.prices??[]):null};
}
type NearDay={date:string;quantity:string;valueMinor:string|null;flowCount:number};
/** Adds the USDT value of the same-flow CSPX alternative, the NEAR/USDT price at which the NEAR estimate would equal it,
    and the days the two crossed. Crossings follow the break-even rules: an exact sample or a sign change between
    consecutive days without a flow, dated at the later day; no intraday time is invented. */
export function nearParity(days:NearDay[],alternative:ReturnType<typeof alternativeCurve>,prices:Array<{date:string;eurCloseUsdt?:string|null}>){
 const byDate=new Map(days.map(d=>[d.date,d])),rates=new Map(prices.map(q=>[q.date,q.eurCloseUsdt??null]));
 const crossings:Array<{from:string;to:string;kind:'sample'|'interval';priceQuote:string|null}>=[];
 let prior:{date:string;diff:bigint|null}|null=null;
 const points=alternative.points.map(p=>{
  const actual=byDate.get(p.date)!,eurUsdt=rates.get(p.date),usdt=p.eurMinor!==null&&eurUsdt?new Exact(p.eurMinor).mul(eurUsdt):null;
  const quantity=new Exact(actual.quantity),parityQuote=usdt&&quantity.gt(0)?usdt.div(100).div(quantity).toFixed(8):null;
  const diff=actual.valueMinor===null||p.eurMinor===null?null:BigInt(actual.valueMinor)-BigInt(p.eurMinor);
  if(diff===0n&&prior?.diff!==0n)crossings.push({from:p.date,to:p.date,kind:'sample',priceQuote:parityQuote});
  else if(diff!==null&&prior?.diff!=null&&prior.diff*diff<0n&&actual.flowCount===0&&Date.parse(p.date)-Date.parse(prior.date)===dayMs)crossings.push({from:prior.date,to:p.date,kind:'interval',priceQuote:parityQuote});
  prior={date:p.date,diff};
  return {...p,actualMinor:actual.valueMinor,usdtMinor:usdt?.toFixed(0)??null,parityQuote};
 });
 return {...alternative,points,crossings};
}
