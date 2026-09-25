import Decimal from 'decimal.js';
import {MARKET_INDICES,validIndexQuotes,type IndexQuotes} from '../../../scripts/public-index-quotes';
import {validCryptoQuotes,type CryptoQuotes} from '../../../scripts/crypto-market-quotes';
import {validFxQuotes,type FxQuotes} from '../../../scripts/public-fx-quotes';

/** Informational public prices; never a source for ledger/report FX valuation. */
export function marketRates(fx:FxQuotes|null,crypto:CryptoQuotes|null,now=new Date(),indices:IndexQuotes|null=null){
 const today=now.toISOString().slice(0,10),rates=fx&&validFxQuotes(fx,now)?fx:null,quotes=crypto&&validCryptoQuotes(crypto,now)?crypto:null;
 const fiat=(currency:'USD'|'EUR')=>{
  const r=rates?.rates[currency];return {base:currency,quote:'UAH',rate:r?.rate??null,source:'НБУ',sourceUrl:r?.sourceUrl??null,asOf:r?.publicationDate??null,stale:!!r&&r.publicationDate!==today};
 };
 const matchingFx=!!rates&&rates.rates.EUR.publicationDate===rates.rates.USD.publicationDate;
 const eurUsd={base:'EUR',quote:'USD',rate:matchingFx?new Decimal(rates.rates.EUR.rate).div(rates.rates.USD.rate).toSignificantDigits(12).toString():null,source:'НБУ · крос-курс',sourceUrl:matchingFx?rates.rates.EUR.sourceUrl:null,asOf:matchingFx?rates.rates.EUR.publicationDate:null,stale:matchingFx&&rates.rates.EUR.publicationDate!==today};
 const near=(quote:'EUR'|'USDT')=>({base:'NEAR',quote,rate:quotes?(quote==='USDT'?quotes.prices.NEARUSDT:new Decimal(quotes.prices.NEARUSDT).div(quotes.prices.EURUSDT).toSignificantDigits(12).toString()):null,source:'Binance',sourceUrl:quotes?.sourceUrl??null,asOf:quotes?.capturedAt??null,stale:!!quotes&&(quotes.capturedAt.slice(0,10)!==today||now.getTime()-Date.parse(quotes.capturedAt)>15*60_000)});
 const indexData=indices&&validIndexQuotes(indices,now)?indices:null;
 const indexItems=MARKET_INDICES.map(({symbol,name})=>{
  const q=indexData?.[symbol];return {base:name,quote:null,rate:q?.price??null,source:'Yahoo Finance',sourceUrl:q?.sourceUrl??null,asOf:q?.asOf??null,delayed:true,changePercent:q?.previousClose?new Decimal(q.price).div(q.previousClose).minus(1).times(100).toDecimalPlaces(4).toString():null,stale:!!q&&(q.asOf.slice(0,10)!==today||now.getTime()-Date.parse(q.capturedAt)>15*60_000)};
 });
 return {today,items:[fiat('USD'),fiat('EUR'),eurUsd,near('EUR'),near('USDT'),...indexItems]};
}
