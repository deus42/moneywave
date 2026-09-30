import {createHash} from 'node:crypto';
import Decimal from 'decimal.js';
import type {EncryptedDatabase} from '../db/database';
import {nearQuantities,nearStakingAt,type NearLedger} from './near-ledger';
import {investmentWaveEvidence} from './wave-investments';
import type {WorkspaceReport} from './model';

const Exact=Decimal.clone({precision:80});
export type NearDailyAverage={date:string;nearUsdt:string;eurUsdt:string|null;eurPerNear:string|null};
type QuoteArtifact={source:NearLedger['sources'][number];bytes:Buffer};

type Candle=[number,string,string,string,string,string,number,string,number,...unknown[]];
/** A later capture of the same UTC candle, taken after an earlier capture that was still open: the same open time and
    open price, more trades, and at least the volume and high and at most the low of the earlier one. */
const supersedes=(later:Candle,earlier:Candle)=>later[0]===earlier[0]&&later[1]===earlier[1]&&later[8]>earlier[8]
 &&new Exact(later[5]).gte(earlier[5])&&new Exact(later[7]).gte(earlier[7])&&new Exact(later[2]).gte(earlier[2])&&new Exact(later[3]).lte(earlier[3]);
/** Reuse immutable daily source bytes. Invalid evidence becomes a gap, never a fallback quote; a refreshed capture of a
    day replaces a capture taken while that day was still open. */
export function nearDailyAverages(ledger:NearLedger,artifacts:QuoteArtifact[]):Map<string,NearDailyAverage>{
 const pairs=new Map<string,Map<string,{price:string;row:Candle}|null>>();
 for(const {source,bytes} of artifacts){
  if(!['NEARUSDT','EURUSDT'].includes(source.kind)||!ledger.sources.some(s=>s.sha256===source.sha256&&s.url===source.url&&s.kind===source.kind))continue;
  const url=new URL(source.url);
  if(url.protocol!=='https:'||url.hostname!=='data-api.binance.vision'||url.pathname!=='/api/v3/klines'||url.searchParams.get('symbol')!==source.kind||url.searchParams.get('interval')!=='1d'||!['0',null].includes(url.searchParams.get('timeZone')))continue;
  if(bytes.length>2_000_000||createHash('sha256').update(bytes).digest('hex')!==source.sha256)continue;
  let rows:unknown;try{rows=JSON.parse(bytes.toString());}catch{continue;}
  if(!Array.isArray(rows)||rows.length>1000)continue;
  const prices=pairs.get(source.kind)??new Map<string,{price:string;row:Candle}|null>();pairs.set(source.kind,prices);
  for(const row of rows){
   if(!Array.isArray(row)||row.length!==12||!Number.isSafeInteger(row[0])||row[0]%86400000!==0||row[6]!==row[0]+86400000-1||row[6]>=Date.parse(ledger.capturedAt))continue;
   const date=new Date(row[0]).toISOString().slice(0,10);
   if(date<ledger.from||date>ledger.through)continue;
   if(![row[1],row[2],row[3],row[5],row[7]].every(v=>typeof v==='string'&&/^\d+(?:\.\d+)?$/u.test(v))||!Number.isSafeInteger(row[8])||![row[5],row[7]].every(v=>new Exact(v).gt(0)))continue;
   const candle=row as Candle,price=new Exact(candle[7]).div(candle[5]).toFixed(),prior=prices.get(date);
   prices.set(date,prior===undefined?{price,row:candle}:prior===null||prior.price===price?prior:supersedes(candle,prior.row)?{price,row:candle}:supersedes(prior.row,candle)?prior:null);
  }
 }
 const result=new Map<string,NearDailyAverage>();
 for(const [date,near] of pairs.get('NEARUSDT')??[]){
  const eur=pairs.get('EURUSDT')?.get(date)?.price;
  if(near)result.set(date,{date,nearUsdt:near.price,eurUsdt:eur??null,eurPerNear:eur?new Exact(near.price).div(eur).toFixed():null});
 }
 return result;
}

/** Public price artifacts and an already accepted owner policy; no financial writes or provider calls. */
export async function readNearPerformanceEvidence(db:EncryptedDatabase,ledger:NearLedger){
 const artifacts:QuoteArtifact[]=[];
 for(const source of ledger.sources.filter(s=>['NEARUSDT','EURUSDT'].includes(s.kind))){
  const row=await db.get<{encrypted_bytes:Buffer}>('SELECT encrypted_bytes FROM import_artifacts WHERE sha256=?',[source.sha256]);
  if(row)artifacts.push({source,bytes:row.encrypted_bytes});
 }
 const row=await db.get<{payload:string}>("SELECT safe_details_json AS payload FROM audit_events WHERE event_code='WAVE_OWNER_SOURCE_POLICY' AND entity_id='near' ORDER BY rowid DESC LIMIT 1");
 return {averages:nearDailyAverages(ledger,artifacts),policy:row?JSON.parse(row.payload) as Record<string,unknown>:{}};
}

const minor=(value:Decimal)=>value.mul(100).toFixed(0);
export function nearPerformance(report:WorkspaceReport,asOf:string,evidence:{averages:Map<string,NearDailyAverage>;policy:Record<string,unknown>},currency:'EUR'|'USDT'='EUR'){
 const ledger=report.nearLedger;if(!ledger||asOf<ledger.from)return null;
 const through=[asOf,ledger.through].sort()[0];
 const wave=investmentWaveEvidence({...report,brokerage:undefined},{from:ledger.from,to:through},through,evidence.policy);
 const purchases=new Set(wave.entries.filter(e=>e.direction==='credit'&&e.sources[0]?.parser==='NearBlocks receipt'&&(e.purpose==='investment_contribution'||e.counterpartyProvider)).map(e=>e.sources[0]!.id));
 const pools=new Set([...ledger.events.filter(e=>e.kind==='staking').map(e=>e.to),...(ledger.stakingHistory?.observations??[]).map(e=>e.pool)]);
 const flows=ledger.events.filter(e=>{
  if(e.status!=='success'||e.at.slice(0,10)>through||e.from===e.to||new Exact(e.quantity).isZero())return false;
  if(e.kind==='token')return e.asset==='wrap.near'&&e.method.toUpperCase()==='TRANSFER'&&['in','out'].includes(e.direction??'');
  return e.kind==='receipt'&&(e.from===ledger.account||e.to===ledger.account)&&!pools.has(e.from)&&!pools.has(e.to)&&e.from!=='wrap.near'&&e.to!=='wrap.near'&&(e.from!=='system'||e.systemCredit===true);
 }).sort((a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
 const rewards=(ledger.stakingHistory?.observations??[]).filter(p=>p.at.slice(0,10)<=through).sort((a,b)=>a.at.localeCompare(b.at));
 const eligibleEvents=ledger.events.filter(e=>e.at.slice(0,10)<=through);
 const days=new Set([...ledger.prices.filter(p=>p.date<=through).map(p=>p.date),...eligibleEvents.map(e=>e.at.slice(0,10)),...rewards.map(p=>p.at.slice(0,10))]);
 const eventsByDay=new Map<string,typeof ledger.events>();
 for(const event of eligibleEvents){const day=event.at.slice(0,10);const bucket=eventsByDay.get(day)??[];bucket.push(event);eventsByDay.set(day,bucket);}
 const stakingEvents=eligibleEvents.filter(e=>e.kind==='staking');
 const latestPools=new Map<string,typeof rewards[number]>();
 let nativeQuantity=new Exact(0),wrappedQuantity=new Exact(0);
 const prices=new Map(ledger.prices.map(p=>[p.date,p]));
 const purchaseRows:Array<{id:string;at:string;quantity:string;priceEur:string|null;priceQuote:string|null;costMinor:string|null}>=[];
 let incoming=new Exact(0),outgoing=new Exact(0),bought=new Exact(0),boughtQuantity=new Exact(0),earned=new Exact(0),earnedValue=new Exact(0);
 let flowIndex=0,rewardIndex=0,missingFlows=0,missingPurchases=0,missingRewards=0,unclassifiedInflows=0;
 const points=[];
 for(const date of [...days].sort()){
  // Neither an incomplete candle nor later source evidence supplies today's close.
  if(Date.parse(date+'T23:59:59.999Z')>=Date.parse(ledger.capturedAt))continue;
  let flowCount=0;
  while(flowIndex<flows.length&&flows[flowIndex]!.at.slice(0,10)<=date){
   const event=flows[flowIndex++]!,day=event.at.slice(0,10),quote=evidence.averages.get(day),q=new Exact(event.quantity);
   const credit=event.kind==='token'?event.direction==='in':event.to===ledger.account;
   const rate=currency==='USDT'?quote?.nearUsdt:quote?.eurPerNear,value=rate?q.mul(rate):null;
   flowCount++;
   if(value){if(credit)incoming=incoming.add(value);else outgoing=outgoing.add(value);}else missingFlows++;
   if(purchases.has(event.id)){
    boughtQuantity=boughtQuantity.add(q);if(value)bought=bought.add(value);else missingPurchases++;
    purchaseRows.push({id:event.id,at:event.at,quantity:event.quantity,priceEur:quote?.eurPerNear??null,priceQuote:quote?(currency==='USDT'?quote.nearUsdt:quote.eurPerNear):null,costMinor:value?minor(value):null});
   }else if(credit&&event.kind==='receipt'&&wave.details.some(d=>d.event.id===event.id&&d.role==='external_transfer'))unclassifiedInflows++;
  }
  while(rewardIndex<rewards.length&&rewards[rewardIndex]!.at.slice(0,10)<=date){
   const reward=rewards[rewardIndex++]!,q=new Exact(reward.reward),quote=evidence.averages.get(reward.at.slice(0,10));
   latestPools.set(reward.pool,reward);
   const rate=currency==='USDT'?quote?.nearUsdt:quote?.eurPerNear;
   earned=earned.add(q);if(rate)earnedValue=earnedValue.add(q.mul(rate));else if(!q.isZero())missingRewards++;
  }
  // Native/wrapped deltas are additive. Visit each raw event once, while retaining
  // the established pool projection over only the latest eligible epoch per pool.
  const delta=nearQuantities({account:ledger.account,events:eventsByDay.get(date)??[]},date);
  nativeQuantity=nativeQuantity.add(delta.native);wrappedQuantity=wrappedQuantity.add(delta.wrapped);
  const quantity={native:nativeQuantity.toFixed(),wrapped:wrappedQuantity.toFixed()};
  const stake=nearStakingAt({...ledger,events:stakingEvents,stakingHistory:ledger.stakingHistory?{...ledger.stakingHistory,observations:[...latestPools.values()]}:undefined},date),price=prices.get(date);
  const units=new Exact(quantity.native).add(quantity.wrapped).add(stake.quantity);
  const valid=new Exact(quantity.native).gte(0)&&new Exact(quantity.wrapped).gte(0)&&units.gte(0);
  const close=price?.nearCloseUsdt&&(currency==='USDT'||price.eurCloseUsdt)?new Exact(price.nearCloseUsdt).div(currency==='USDT'?'1':price.eurCloseUsdt!):null;
  const value=valid&&close?minor(units.mul(close)):null;
  const net=missingFlows?null:minor(incoming.minus(outgoing));
  const profit=value===null||net===null?null:(BigInt(value)-BigInt(net)).toString();
  points.push({date,quantity:units.toFixed(),priceEur:currency==='EUR'?close?.toFixed()??null:null,priceQuote:close?.toFixed()??null,valueMinor:value,netCostMinor:net,profitMinor:profit,
   purchaseCostMinor:missingPurchases?null:minor(bought),purchasedQuantity:boughtQuantity.toFixed(),inflowMinor:missingFlows?null:minor(incoming),outflowMinor:missingFlows?null:minor(outgoing),
   rewardQuantity:ledger.stakingHistory?earned.toFixed(2):null,rewardValueMinor:!ledger.stakingHistory||missingRewards?null:minor(earnedValue),
   breakEvenEur:currency==='EUR'&&net!==null&&valid&&units.gt(0)?Exact.max(0,incoming.minus(outgoing)).div(units).toFixed():null,
   breakEvenQuote:net!==null&&valid&&units.gt(0)?Exact.max(0,incoming.minus(outgoing)).div(units).toFixed():null,
   recovered:net!==null&&new Exact(net).lte(0)&&purchaseRows.length>0,stakingComplete:stake.complete,flowCount});
 }
 const crossings:Array<{from:string;to:string;kind:'sample'|'interval';valueMinor:string}>=[];
 for(let i=0;i<points.length;i++){
  const p=points[i]!,prior=points[i-1];
  if(p.profitMinor===null||p.netCostMinor===null||BigInt(p.netCostMinor)<=0)continue;
  if(p.profitMinor==='0'&&prior?.profitMinor!=='0')crossings.push({from:p.date,to:p.date,kind:'sample',valueMinor:p.netCostMinor});
  else if(prior?.profitMinor&&BigInt(prior.profitMinor)*BigInt(p.profitMinor)<0n&&p.flowCount===0&&prior.netCostMinor===p.netCostMinor&&Date.parse(p.date)-Date.parse(prior.date)===86400000)crossings.push({from:prior.date,to:p.date,kind:'interval',valueMinor:p.netCostMinor});
 }
 return {currency,basis:'daily_vwap_estimate',from:ledger.from,through:points.at(-1)?.date??null,requestedAsOf:asOf,
  latest:points.at(-1)??null,points,purchases:purchaseRows,crossings,
  coverage:{missingFlows,missingPurchases,missingRewards,unclassifiedInflows,nativeReconciled:ledger.reconciliation.status==='matched',
   nativeResidual:ledger.reconciliation.observedAt.slice(0,10)<=through?ledger.reconciliation.residual:null,rewardPrecision:ledger.stakingHistory?.precision??null,scope:'native_staked_wrapped_near'}};
}
