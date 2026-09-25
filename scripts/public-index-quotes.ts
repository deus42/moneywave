import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';

// Native Node 24 host module. Fixed public indices only; no financial store access.
export const MARKET_INDICES=[
 {symbol:'^GSPC',name:'S&P 500'},{symbol:'^NDX',name:'Nasdaq 100'},
 {symbol:'^DJI',name:'Dow Jones'},{symbol:'^GDAXI',name:'DAX'},
 {symbol:'^FTSE',name:'FTSE 100'},{symbol:'^N225',name:'Nikkei 225'},
] as const;
export type IndexSymbol=typeof MARKET_INDICES[number]['symbol'];
export interface IndexQuote {price:string;previousClose:string|null;asOf:string;capturedAt:string;sourceUrl:string;evidenceSha256:string}
export type IndexQuotes=Partial<Record<IndexSymbol,IndexQuote>>;
export interface IndexRefresh {updated:number;total:number}
export interface IndexQuoteSource {read():Promise<IndexQuotes|null>;refresh():Promise<IndexRefresh>}
export const indexQuoteUrl=(symbol:IndexSymbol)=>`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
const positive=(value:unknown):value is string=>typeof value==='string'&&/^\d{1,9}(?:\.\d{1,12})?$/u.test(value)&&Number(value)>0;
function timestamp(value:unknown):value is string{return typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;}
export function validIndexQuotes(value:unknown,now=new Date()):value is IndexQuotes{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.entries(value).every(([symbol,q])=>MARKET_INDICES.some(i=>i.symbol===symbol)&&q&&typeof q==='object'
  &&positive(q.price)&&(q.previousClose===null||positive(q.previousClose))&&timestamp(q.asOf)&&timestamp(q.capturedAt)
  &&q.asOf<=q.capturedAt&&Date.parse(q.capturedAt)<=now.getTime()&&q.sourceUrl===indexQuoteUrl(symbol as IndexSymbol)&&/^[a-f0-9]{64}$/u.test(q.evidenceSha256));
}
export class PublicIndexQuotes implements IndexQuoteSource{
 private pending:Promise<IndexRefresh>|null=null;
 private lastAttempt=0;
 private lastResult:IndexRefresh|null=null;
 private readonly path:string;
 private readonly request:typeof fetch;
 private readonly now:()=>Date;
 constructor(path:string,request:typeof fetch=fetch,now:()=>Date=()=>new Date()){this.path=path;this.request=request;this.now=now;}
 async read():Promise<IndexQuotes|null>{
  try{const raw=await readFile(this.path,'utf8');if(raw.length>16384)return null;const value:unknown=JSON.parse(raw);return validIndexQuotes(value,this.now())?value:null;}catch{return null;}
 }
 refresh():Promise<IndexRefresh>{
  if(!this.pending)this.pending=this.fetchQuotes().finally(()=>{this.pending=null;});
  return this.pending;
 }
 private async fetchQuotes():Promise<IndexRefresh>{
  const now=this.now(),capturedAt=now.toISOString();
  if(this.lastAttempt&&now.getTime()-this.lastAttempt<60_000){if(this.lastResult)return this.lastResult;throw new Error('INDEX_QUOTES_UNAVAILABLE');}
  this.lastAttempt=now.getTime();this.lastResult=null;
  const cached=await this.read()??{};
  const results=await Promise.allSettled(MARKET_INDICES.map(async({symbol})=>{
   const sourceUrl=indexQuoteUrl(symbol);
   const response=await this.request(sourceUrl,{signal:AbortSignal.timeout(6000),redirect:'error',credentials:'omit',headers:{Accept:'application/json'}});
   if(!response.ok||!response.body)throw new Error();
   const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
   try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>65536)throw new Error();chunks.push(value);}}finally{await reader.cancel().catch(()=>undefined);}
   const raw=Buffer.concat(chunks),data=JSON.parse(raw.toString('utf8')),rows=data?.chart?.result,m=rows?.[0]?.meta;
   if(data?.chart?.error||!Array.isArray(rows)||rows.length!==1||m?.symbol!==symbol||m.instrumentType!=='INDEX'||typeof m.regularMarketPrice!=='number'||!Number.isSafeInteger(m.regularMarketTime))throw new Error();
   const quote:IndexQuote={price:String(m.regularMarketPrice),previousClose:m.chartPreviousClose==null?null:typeof m.chartPreviousClose==='number'?String(m.chartPreviousClose):'',asOf:new Date(m.regularMarketTime*1000).toISOString(),capturedAt,sourceUrl,evidenceSha256:createHash('sha256').update(raw).digest('hex')};
   if(!validIndexQuotes({[symbol]:quote},now))throw new Error();
   return {symbol,quote};
  }));
  const quotes={...cached};let updated=0,temporary:string|undefined;
  for(const r of results)if(r.status==='fulfilled'){quotes[r.value.symbol]=r.value.quote;updated++;}
  if(!updated)throw new Error('INDEX_QUOTES_UNAVAILABLE');
  try{
   await mkdir(dirname(this.path),{recursive:true,mode:0o700});temporary=this.path+'.'+randomUUID()+'.tmp';
   await writeFile(temporary,JSON.stringify(quotes)+'\n',{mode:0o600,flag:'wx'});await rename(temporary,this.path);
   return this.lastResult={updated,total:MARKET_INDICES.length};
  }catch{throw new Error('INDEX_QUOTES_UNAVAILABLE');}
  finally{if(temporary)await rm(temporary,{force:true}).catch(()=>undefined);}
 }
}
