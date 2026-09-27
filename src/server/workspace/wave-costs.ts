import Decimal from 'decimal.js';
import type {WaveEntry,WaveRoute} from './waves';
export interface WaveFxQuote {date:string;currency:string;rate:string;source:string;publicationDate:string}
const Exact=Decimal.clone({precision:60});
/** Dated reference-rate estimate only; confirmed native legs and explicit fees never change. */
export function projectWaveFxCost(route:WaveRoute,legs:WaveEntry[],quotes:WaveFxQuote[]){
 // Token integer units are not fiat cents. Their daily market values do not prove an execution spread.
 if(legs.some(e=>(e.assetDecimals??2)!==2))return;
 if(route.fx||route.status!=='confirmed'||['owner_refund','owner_loan_return'].includes(route.evidence??''))return;
 const ds=legs.filter(e=>e.direction==='debit'&&e.legKind!=='explicit_fee'),cs=legs.filter(e=>e.direction==='credit');
 if(ds.length!==1||cs.length!==1)return;
 const d=ds[0]!,c=cs[0]!;if(d.currency===c.currency||!d.date)return;
 route.fx={soldMinor:(-BigInt(d.amountMinor)).toString(),soldCurrency:d.currency,receivedMinor:c.amountMinor,receivedCurrency:c.currency};
 const quote=(currency:string)=>currency==='EUR'?{rate:'1',source:'identity',publicationDate:d.date!}:quotes.filter(q=>q.currency===currency&&q.date<=d.date!&&q.publicationDate<=d.date!&&Date.parse(d.date!)-Date.parse(q.publicationDate)<=7*86400000).sort((a,b)=>b.publicationDate.localeCompare(a.publicationDate)||b.date.localeCompare(a.date)||a.source.localeCompare(b.source))[0];
 const from=quote(d.currency),to=quote(c.currency);if(!from||!to)return;
 const fee=(currency:string)=>route.costs.filter(v=>v.method==='explicit_statement_fee'&&v.currency===currency).reduce((n,v)=>n+BigInt(v.minor),0n);
 const separateFee=(currency:string)=>legs.filter(e=>e.direction==='debit'&&e.legKind==='explicit_fee'&&e.currency===currency).reduce((n,e)=>n-BigInt(e.amountMinor),0n);
 const includedSourceFee=fee(d.currency)-separateFee(d.currency),receivedFee=fee(c.currency)-separateFee(c.currency);
 if(includedSourceFee<0n||receivedFee<0n)return;
 const rate=new Exact(from.rate).div(to.rate);if(!rate.isFinite()||!rate.gt(0))return;
 const estimate=BigInt(new Exact(-BigInt(d.amountMinor)-includedSourceFee).mul(rate).toFixed(0))-BigInt(c.amountMinor)-receivedFee;
 route.fxBenchmark={rate:rate.toFixed(),source:[from.source,to.source].filter(s=>s!=='identity').join('/'),publicationDate:[from.publicationDate,to.publicationDate].sort()[0]!,onDate:d.date};
 if(estimate!==0n)route.costs.push({method:'fx_spread_estimate',minor:estimate.toString(),currency:c.currency,date:d.date});
}
