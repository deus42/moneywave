import Decimal from 'decimal.js';
import type {CryptoCloses,CryptoQuotes} from '../../../scripts/crypto-market-quotes';
import {CRYPTO_CLOSE_SOURCE,validCloseQuotes,validCryptoQuotes} from '../../../scripts/crypto-market-quotes';
import type {CryptoPosition} from './crypto';
import {parseCryptoQuantity,type CryptoHistory} from './crypto-history';
const Exact=Decimal.clone({precision:50,rounding:Decimal.ROUND_HALF_UP});
type Asset='NEAR'|'ETH'|'USDT';

export function marketQuantity(value:string|null,asset:Asset):string|null {
 if(value===null||value.length>80)return null;
 // Explorer captures use English thousands separators; reject ambiguous decimal commas.
 const number='(?:\\d{1,20}|\\d{1,3}(?:,\\d{3}){1,6})(?:\\.\\d{1,24})?';
 if(asset==='NEAR'&&new RegExp(`^${number} NEAR \\+ ${number} storage$`,'u').test(value))return parseCryptoQuantity(value.replaceAll(',','').replace(' NEAR','').replace(' storage',''),'NEAR');
 const plain=value.replace(new RegExp(` ${asset}$`,'u'),'');
 if(plain.includes(','))return new RegExp(`^${number}$`,'u').test(plain)?parseCryptoQuantity(plain.replaceAll(',',''),asset):null;
 return parseCryptoQuantity(value,asset);
}

export function identifiedAsset(p:CryptoPosition,part:CryptoPosition['parts'][number],history:CryptoHistory|undefined):Asset|null {
 const explicit=/ (NEAR|ETH|USDT)$/u.exec(part.quantity??'')?.[1] as Asset|undefined;
 const holding=history?.holdings.find(h=>h.observation.chain===p.chain&&h.observation.account.toLowerCase()===p.account.toLowerCase());
 const matches=holding?.observation.parts.map((v,i)=>({label:v.label,asset:holding.assets[i]})).filter(v=>v.label===part.label)??[];
 const recorded=matches.length===1?matches[0].asset:null,asset=explicit??recorded;
 if(!asset||(explicit&&recorded&&explicit!==recorded)||(p.chain==='near'?asset!=='NEAR':asset==='NEAR'))return null;
 return asset;
}

/** Saved owner-refreshed evidence (or a saved daily close) eligible at the cutoff; carry forward its actual price time. */
export function currentCryptoQuotes(quotes:CryptoQuotes|null,asOf:string,now=new Date()):CryptoQuotes|null{
 return quotes&&asOf<=now.toISOString().slice(0,10)&&quotes.capturedAt.slice(0,10)<=asOf&&(validCryptoQuotes(quotes,now)||validCloseQuotes(quotes,now))?quotes:null;
}

/** Saved daily closes as dated quotes priced at the end of each UTC day; a later save of the same day wins. */
export function closeQuotes(saved:readonly CryptoCloses[]):CryptoQuotes[]{
 const days=new Map<string,CryptoQuotes>();
 for(const closes of [...saved].sort((a,b)=>a.capturedAt.localeCompare(b.capturedAt)))
  for(const day of closes.days)days.set(day.date,{capturedAt:`${day.date}T23:59:59.999Z`,sourceUrl:CRYPTO_CLOSE_SOURCE,evidenceSha256:closes.evidenceSha256,prices:day.prices});
 return [...days.values()];
}

export function savedCryptoQuotes(history:readonly CryptoQuotes[],asOf:string,now=new Date()):CryptoQuotes|null{
 return history.filter(q=>currentCryptoQuotes(q,asOf,now)).sort((a,b)=>b.capturedAt.localeCompare(a.capturedAt))[0]??null;
}

/** Dated estimates from saved quotes; captured wallet NAV and quantities remain immutable. */
export function withCryptoMarket(observed:CryptoPosition[],history:CryptoHistory|undefined,input:CryptoQuotes|null,asOf:string,now=new Date()):CryptoPosition[]{
 const quotes=currentCryptoQuotes(input,asOf,now);
 if(!quotes)return observed;
 return observed.map(p=>{
  if(p.observedAt>quotes.capturedAt)return p;
  let refreshed=0,retained=0,unpriced=0,sum=new Exact(0);
  const parts=p.parts.map(part=>{
   const asset=identifiedAsset(p,part,history),quantity=asset?marketQuantity(part.quantity,asset):null;
   const price=asset==='USDT'?'1':asset?quotes.prices[`${asset}USDT`]:null;
   let value:Decimal|null=null,status:'market'|'snapshot'|'unpriced'='unpriced';
   if(quantity!==null&&price){value=new Exact(quantity).mul(price).div(quotes.prices.EURUSDT).mul(100);refreshed++;status='market';}
   else if(part.usdMinor!==null&&p.fx){value=new Exact(part.usdMinor).mul(p.fx.rate);retained++;status='snapshot';}
   else unpriced++;
   const eurMinor=value?.toFixed(0)??null;if(eurMinor!==null)sum=sum.add(eurMinor);
   return {...part,asset,eurMinor,quoteStatus:status};
  });
  if(!refreshed)return p;
  return {...p,parts,eurMinor:sum.toFixed(0),market:{capturedAt:quotes.capturedAt,sourceUrl:quotes.sourceUrl,refreshed,retained,unpriced,observedEurMinor:p.eurMinor}};
 });
}
