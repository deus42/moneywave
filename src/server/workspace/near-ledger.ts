import Decimal from 'decimal.js';
import {z} from 'zod';
import type {CryptoQuotes} from '../../../scripts/crypto-market-quotes';
import type {CryptoPosition} from './crypto';
import type {CapitalCryptoPosition,CryptoHistory} from './crypto-history';
import {identifiedAsset,marketQuantity} from './crypto-market';

const Exact=Decimal.clone({precision:80});
const quantity=z.string().regex(/^-?\d+(?:\.\d{1,24})?$/u).max(100);
const hash=z.string().min(10).max(100);
const digest=z.string().regex(/^[a-f0-9]{64}$/u);
const account=z.string().min(2).max(100);
const event=z.object({id:hash,transaction:hash,at:z.iso.datetime(),block:z.string().regex(/^\d+$/u),status:z.enum(['success','failed']),method:z.string().max(100),from:account,to:account,quantity,fee:quantity.optional(),kind:z.enum(['transaction','receipt','staking','token']),asset:z.string().max(100).default('NEAR'),direction:z.enum(['in','out','self','system']).optional(),systemCredit:z.boolean().optional()});
const checkpoint=z.object({at:z.iso.datetime(),block:z.string().regex(/^\d+$/u),nativeQuantity:quantity,stakingQuantity:quantity,wrappedQuantity:quantity,nearUsdt:quantity,eurUsdt:quantity,usdPerUsdt:quantity,quoteAt:z.iso.datetime(),intervalMinutes:z.literal(5),evidenceSha256:z.array(digest).min(3),sourceUrl:z.url()});
const quote=z.object({date:z.iso.date(),nearUsdt:quantity,eurUsdt:quantity,nearCloseUsdt:quantity.optional(),eurCloseUsdt:quantity.optional(),sourceUrl:z.url(),evidenceSha256:digest});
const poolObservation=z.object({pool:account,epoch:z.string().regex(/^\d+$/u),endBlock:z.string().regex(/^\d+$/u),at:z.iso.datetime(),staked:quantity,unstaked:quantity,reward:quantity,evidenceSha256:digest});
export const nearLedgerSchema=z.object({
 version:z.literal(1),account,capturedAt:z.iso.datetime(),from:z.iso.date(),through:z.iso.date(),precision:z.literal('nearblocks_export'),
 sources:z.array(z.object({kind:z.string().max(100),sha256:digest,url:z.url()})).min(1),
 events:z.array(event).max(30000),prices:z.array(quote).max(10000),checkpoints:z.array(checkpoint).max(500).optional(),
 stakingHistory:z.object({precision:z.literal(2),source:z.enum(['near-staking.com','near-staking.com+archival-rpc']),observations:z.array(poolObservation).max(30000)}).optional(),
 reconciliation:z.object({observedAt:z.iso.datetime(),nativeQuantity:quantity,reconstructedQuantity:quantity,residual:quantity,status:z.enum(['matched','difference']),evidenceSha256:digest}),
}).superRefine((v,ctx)=>{
 const ids=new Set<string>();
 for(const e of v.events){if(new Exact(e.quantity).lt(0)||new Exact(e.fee??0).lt(0))ctx.addIssue({code:'custom',message:'NEAR_NEGATIVE_SOURCE_AMOUNT'});const key=e.kind+':'+e.id;if(ids.has(key)||e.at.slice(0,10)<v.from||e.at.slice(0,10)>v.through)ctx.addIssue({code:'custom',message:'NEAR_EVENT_CONFLICT'});ids.add(key);}
 const dates=new Set<string>();
 for(const p of v.prices){const u=new URL(p.sourceUrl);if(dates.has(p.date)||new Exact(p.nearUsdt).lte(0)||new Exact(p.eurUsdt).lte(0)||(p.nearCloseUsdt===undefined)!==(p.eurCloseUsdt===undefined)||(p.nearCloseUsdt!==undefined&&(new Exact(p.nearCloseUsdt).lte(0)||new Exact(p.eurCloseUsdt!).lte(0)))||u.protocol!=='https:'||u.hostname!=='data-api.binance.vision'||u.pathname!=='/api/v3/klines'||u.searchParams.get('interval')!=='1d')ctx.addIssue({code:'custom',message:'NEAR_PRICE_INVALID'});dates.add(p.date);}
 const checkpointDays=new Set<string>();
 const poolIds=new Set<string>();
 for(const p of v.stakingHistory?.observations??[]){
  const key=p.pool+':'+p.epoch;
  if(poolIds.has(key)||BigInt(p.endBlock)<=BigInt(p.epoch)||new Exact(p.staked).lt(0)||new Exact(p.unstaked).lt(0)||p.at.slice(0,10)>v.through||!v.sources.some(s=>s.sha256===p.evidenceSha256))ctx.addIssue({code:'custom',message:'NEAR_STAKING_OBSERVATION_INVALID'});
  poolIds.add(key);
 }
 for(const p of v.checkpoints??[]){
  const day=p.quoteAt.slice(0,10),url=new URL(p.sourceUrl),delta=Date.parse(p.quoteAt)-Date.parse(p.at);
  if(checkpointDays.has(day)||day<v.from||day>v.through||delta<0||delta>5000||[p.nativeQuantity,p.stakingQuantity,p.wrappedQuantity].some(q=>new Exact(q).lt(0))||[p.nearUsdt,p.eurUsdt,p.usdPerUsdt].some(q=>new Exact(q).lte(0))||url.hostname!=='data-api.binance.vision'||url.protocol!=='https:'||url.searchParams.get('interval')!=='5m')ctx.addIssue({code:'custom',message:'NEAR_CHECKPOINT_INVALID'});
  checkpointDays.add(day);
 }
 const r=v.reconciliation,delta=new Exact(r.nativeQuantity).minus(r.reconstructedQuantity);
 if(!delta.eq(r.residual)||(r.status==='matched')!==delta.isZero())ctx.addIssue({code:'custom',message:'NEAR_RECONCILIATION_INVALID'});
});
export type NearLedger=z.infer<typeof nearLedgerSchema>;
export type NearEvent=NearLedger['events'][number];
export function nearQuantities(ledger:Pick<NearLedger,'account'|'events'>,asOf:string){
 let native=new Exact(0),wrapped=new Exact(0);const pools=new Map<string,Decimal>();
 for(const e of ledger.events){
  if(e.at.slice(0,10)>asOf)continue;
  const q=new Exact(e.quantity);
  if(e.kind==='transaction'&&e.from===ledger.account)native=native.minus(e.fee??0);
  if(e.status!=='success')continue;
  if(e.kind==='receipt'){
   if(e.from==='system'){if(e.systemCredit&&e.to===ledger.account)native=native.add(q);}
   else if(e.from!==e.to){if(e.to===ledger.account)native=native.add(q);if(e.from===ledger.account)native=native.minus(q);}
  }
  if(e.kind==='staking'&&['DEPOSIT','WITHDRAW'].includes(e.method)){
   const old=pools.get(e.to)??new Exact(0);pools.set(e.to,Exact.max(0,e.method==='DEPOSIT'?old.add(q):old.minus(q)));
  }
  if(e.kind==='token'&&e.asset==='wrap.near')wrapped=wrapped.add(e.direction==='in'?q:e.direction==='out'?q.neg():0);
 }
 return {native:native.toFixed(),staking:[...pools.values()].reduce((n,v)=>n.add(v),new Exact(0)).toFixed(),wrapped:wrapped.toFixed()};
}
/** Latest epoch evidence plus subsequent principal movements; never synthesize an APR. */
export function nearStakingAt(ledger:NearLedger,asOf:string){
 const end=asOf.length===10?asOf+'T23:59:59.999Z':asOf;
 const pools=new Set(ledger.events.filter(e=>e.kind==='staking'&&e.status==='success'&&e.at<=end).map(e=>e.to));
 let total=new Exact(0),complete=true;const observations=[];
 for(const pool of pools){
  const point=ledger.stakingHistory?.observations.filter(p=>p.pool===pool&&p.at<=end).sort((a,b)=>a.at.localeCompare(b.at)).at(-1);
  let balance=point?new Exact(point.staked).add(point.unstaked):new Exact(0);
  for(const e of ledger.events){
   if(e.kind!=='staking'||e.to!==pool||e.status!=='success'||e.at>end||(point&&BigInt(e.block)<=BigInt(point.endBlock)))continue;
   if(e.method==='DEPOSIT')balance=balance.add(e.quantity);
   if(e.method==='WITHDRAW')balance=balance.minus(e.quantity);
  }
  // A rounded source snapshot can leave a sub-cent residue on a full withdrawal.
  if(point&&balance.abs().lt('0.01'))balance=new Exact(0);
  if(balance.lt(0))complete=false;
  if(!point&&!balance.isZero())complete=false;
  if(point&&!balance.isZero()&&Date.parse(end)-Date.parse(point.at)>36*3600000)complete=false;
  if(point)observations.push({pool,at:point.at,endBlock:point.endBlock});
  total=total.add(Exact.max(0,balance));
 }
 return {quantity:total.toFixed(),complete,observations};
}
export function nearMarketValue(ledger:NearLedger,date:string,quantity:string){
 const p=ledger.prices.find(p=>p.date===date);return p?{price:p.nearUsdt,eurMinor:new Exact(quantity).mul(p.nearUsdt).div(p.eurUsdt).mul(100).toFixed(0),quote:p}:null;
}
/** An explorer capture keeps what the ledger does not cover (LP, other tokens and their captured values). Once the ledger
    was captured no earlier than the explorer, NEAR in the wallet, staking and wrapped NEAR come from the ledger instead:
    that day's quantity at that day's close (its open while the day is incomplete) or, today, the latest ledger
    quantity at the owner-refreshed quote. Without a dated price, or with a staking gap, the capture stays as it is. */
function withLedgerNear(p:CryptoPosition,ledger:NearLedger,asOf:string,live:CryptoQuotes|null,history:CryptoHistory|undefined):CryptoPosition{
 if(live&&(live.capturedAt<p.observedAt||live.capturedAt<ledger.capturedAt))live=null;
 if(p.observedAt>ledger.capturedAt||asOf<ledger.from||(!live&&asOf>ledger.through))return p;
 const isNear=(part:CryptoPosition['parts'][number])=>(part.asset??identifiedAsset(p,part,history))==='NEAR'||(/\bNEAR\b/u.test(part.quantity??'')&&marketQuantity(part.quantity,'NEAR')!==null);
 if(!p.parts.some(isNear))return p;
 const daily=ledger.prices.find(q=>q.date===asOf),day=[asOf,ledger.through].sort()[0]!;
 const price=live?{nearUsdt:live.prices.NEARUSDT,eurUsdt:live.prices.EURUSDT,at:live.capturedAt}:daily?{nearUsdt:daily.nearCloseUsdt??daily.nearUsdt,eurUsdt:daily.eurCloseUsdt??daily.eurUsdt,at:daily.date}:null;
 const staking=ledger.stakingHistory?nearStakingAt(ledger,day):null;
 const quantities={...nearQuantities(ledger,day),...(staking?{staking:staking.quantity}:{})};
 if(!price||staking?.complete===false||Object.values(quantities).some(q=>new Exact(q).lt(0)))return p;
 const near=Object.entries(quantities).map(([kind,quantity])=>({label:kind==='native'?'NEAR у гаманці':kind==='staking'?'NEAR у стейкінгу':'Wrapped NEAR',quantity,usdMinor:null,asset:'NEAR',
  eurMinor:new Exact(quantity).mul(price.nearUsdt).div(price.eurUsdt).mul(100).toFixed(0),quoteStatus:live?'market' as const:'ledger' as const}));
 const kept=p.parts.filter(part=>!isNear(part)).map(part=>({...part,eurMinor:part.eurMinor!==undefined?part.eurMinor:part.usdMinor!==null&&p.fx?new Exact(part.usdMinor).mul(p.fx.rate).toFixed(0):null}));
 const parts=[...near,...kept],unpriced=kept.filter(part=>part.eurMinor===null).length;
 return {...p,parts,eurMinor:parts.reduce((n,part)=>n.add(part.eurMinor??0),new Exact(0)).toFixed(0),ledgerNear:{day,priceAt:price.at},unpricedCount:unpriced,
  ...(p.market?{market:{...p.market,refreshed:near.length,retained:kept.length-unpriced,unpriced}}:{})};
}

/** A reconstructed lower coverage estimate replaces the former constant balance; an explorer capture keeps its
    uncovered parts (see withLedgerNear). */
export function withNearLedger(positions:CapitalCryptoPosition[],ledger:NearLedger|undefined,asOf:string,{live=null,history}:{live?:CryptoQuotes|null;history?:CryptoHistory}={}):CapitalCryptoPosition[]{
 if(!ledger)return positions;
 const same=(p:CapitalCryptoPosition)=>p.chain==='near'&&p.account===ledger.account;
 const result=positions.filter(p=>!same(p)||!('historical' in p));
 if(result.some(same))return result.map(p=>same(p)&&!('historical' in p)?withLedgerNear(p,ledger,asOf,live,history):p);
 if(asOf<ledger.from)return result;
 const point=ledger.checkpoints?.find(p=>p.quoteAt.slice(0,10)===asOf);
 const staking=ledger.stakingHistory?nearStakingAt(ledger,asOf):null;
 const quantities=point?{native:point.nativeQuantity,staking:point.stakingQuantity,wrapped:point.wrappedQuantity}:{...nearQuantities(ledger,asOf),...(staking?{staking:staking.quantity}:{})},q=Object.values(quantities).reduce((n,q)=>n.add(q),new Exact(0));
 const daily=ledger.prices.find(p=>p.date===asOf);
 const price=point?{nearUsdt:point.nearUsdt,eurUsdt:point.eurUsdt}:daily?{nearUsdt:daily.nearCloseUsdt??daily.nearUsdt,eurUsdt:daily.eurCloseUsdt??daily.eurUsdt}:undefined;
 const value=(quantity:string)=>price?new Exact(quantity).mul(price.nearUsdt).div(price.eurUsdt).mul(100).toFixed(0):null;
 const market=price?{price:price.nearUsdt,eurMinor:value(q.toFixed()),quote:price}:null;
 const parts=Object.entries(quantities).map(([kind,quantity])=>({label:kind==='native'?'NEAR у гаманці':kind==='staking'?(point||staking?'NEAR у стейкінгу':'NEAR у стейкінгу · внесений залишок'):'Wrapped NEAR',quantity,usdMinor:null,asset:'NEAR',priceUsdt:market?.price??null,usdt:market?new Exact(quantity).mul(market.price).toFixed():null,eurMinor:value(quantity)}));
 const valid=Object.values(quantities).every(q=>new Exact(q).gte(0));
 result.push({chain:'near',account:ledger.account,observedAt:asOf+'T00:00:00.000Z',source:'NearBlocks',sourceUrl:`https://nearblocks.io/address/${ledger.account}`,evidenceSha256:ledger.sources[0].sha256,usdMinor:null,eurMinor:valid?market?.eurMinor??null:null,fx:null,parts,unpricedCount:1,
  note:staking?'Стейкінг із винагородами за останньою епохою; точність джерела 0.01 NEAR. LP та інші токени не оцінені.':'Кількість відновлена з операцій. Винагороди стейкінгу, LP та інші токени не оцінені.',
  historical:{month:asOf.slice(0,7),priceDate:asOf,eurUsdt:market?.quote.eurUsdt??null,quantityBasis:point?'ledger_checkpoint':staking?'ledger_staking':'ledger',...(staking?{stakingComplete:staking.complete,stakingObservations:staking.observations}:{}),...(point?{quoteAt:point.quoteAt}:{}),holdingSince:ledger.from.slice(0,7),sources:[]}});
 return result;
}

/** Decimal valuation on the server; the browser only formats integer minor units. */
export function presentNearLedger(ledger:NearLedger|undefined){
 if(!ledger)return undefined;
 return {...ledger,stakingRewards:(ledger.stakingHistory?.observations??[]).filter(p=>!new Exact(p.reward).isZero()).map(p=>{
  const value=nearMarketValue(ledger,p.at.slice(0,10),p.reward);
  return {kind:'reward',at:p.at,quantity:p.reward,asset:'NEAR',from:p.pool,to:ledger.account,direction:'in',status:'success',method:'Винагорода',sourceUrl:`https://near-staking.com/user/${ledger.account}`,marketEurMinor:value?.eurMinor??null,priceUsdt:value?.price??null};
 }),events:ledger.events.map(e=>{
  const fee=e.kind==='transaction'&&e.from===ledger.account;
  const signed=new Exact(fee?e.fee??0:e.quantity).mul(fee||e.direction==='out'?-1:1);
  const value=(e.asset==='NEAR'||e.asset==='wrap.near')&&(e.status==='success'||fee)?nearMarketValue(ledger,e.at.slice(0,10),signed.toFixed()):null;
  return {...e,marketEurMinor:value?.eurMinor??null,priceUsdt:value?.price??null};
 })};
}
