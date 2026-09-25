import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';

// Native Node 24 host module: public market evidence only, no database dependency.
export const FX_CURRENCIES=['USD','EUR'] as const;
type FxCurrency=typeof FX_CURRENCIES[number];
export interface FxQuote {rate:string;publicationDate:string;sourceUrl:string}
export interface FxQuotes {capturedAt:string;evidenceSha256:string;rates:Record<FxCurrency,FxQuote>}
export interface FxQuoteSource {read():Promise<FxQuotes|null>;refresh():Promise<FxQuotes>}
export const fxQuoteUrl=(currency:FxCurrency,date:string)=>`https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=${currency}&date=${date.replaceAll('-','')}&json`;
function validDate(date:unknown):date is string{return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/u.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;}
export function validFxQuotes(value:unknown,now=new Date()):value is FxQuotes {
 if(!value||typeof value!=='object')return false;
 const v=value as FxQuotes;
 if(typeof v.capturedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(v.capturedAt)||!Number.isFinite(Date.parse(v.capturedAt))||Date.parse(v.capturedAt)>now.getTime()||!validDate(v.capturedAt.slice(0,10))||!/^[a-f0-9]{64}$/u.test(v.evidenceSha256)||!v.rates||Object.keys(v.rates).length!==2)return false;
 return FX_CURRENCIES.every(currency=>{
  const r=v.rates[currency];return r&&typeof r.rate==='string'&&/^\d{1,8}(?:\.\d{1,12})?$/u.test(r.rate)&&Number(r.rate)>0&&validDate(r.publicationDate)&&r.publicationDate<=v.capturedAt.slice(0,10)&&r.sourceUrl===fxQuoteUrl(currency,v.capturedAt.slice(0,10));
 });
}

export class PublicFxQuotes implements FxQuoteSource {
 private pending:Promise<FxQuotes>|null=null;
 private readonly path:string;
 private readonly request:typeof fetch;
 private readonly now:()=>Date;
 constructor(path:string,request:typeof fetch=fetch,now:()=>Date=()=>new Date()){this.path=path;this.request=request;this.now=now;}
 async read():Promise<FxQuotes|null>{
  try{const raw=await readFile(this.path,'utf8');if(raw.length>8192)return null;const value:unknown=JSON.parse(raw);return validFxQuotes(value,this.now())?value:null;}catch{return null;}
 }
 refresh():Promise<FxQuotes>{
  if(!this.pending)this.pending=this.fetchQuotes().finally(()=>{this.pending=null;});
  return this.pending;
 }
 private async fetchQuotes():Promise<FxQuotes>{
  const capturedAt=this.now().toISOString(),today=capturedAt.slice(0,10),cached=await this.read();
  if(cached&&cached.capturedAt.slice(0,10)===today&&Date.parse(capturedAt)-Date.parse(cached.capturedAt)<30_000)return cached;
  let temporary:string|undefined;
  try{
   const results=await Promise.all(FX_CURRENCIES.map(async currency=>{
    const sourceUrl=fxQuoteUrl(currency,today);
    const response=await this.request(sourceUrl,{signal:AbortSignal.timeout(6000),redirect:'error',credentials:'omit',headers:{Accept:'application/json'}});
    if(!response.ok||!response.body)throw new Error();
    const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
    try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>8192)throw new Error();chunks.push(value);}}finally{await reader.cancel().catch(()=>undefined);}
    const raw=Buffer.concat(chunks),rows:unknown=JSON.parse(raw.toString('utf8'));
    if(!Array.isArray(rows)||rows.length!==1||rows[0]?.cc!==currency||typeof rows[0].rate!=='number'||typeof rows[0].exchangedate!=='string')throw new Error();
    const row=rows[0],publicationDate=row.exchangedate.split('.').reverse().join('-');
    return {currency,raw,quote:{rate:String(row.rate),publicationDate,sourceUrl}};
   }));
   const quotes:FxQuotes={capturedAt,evidenceSha256:createHash('sha256').update(Buffer.concat(results.map(r=>r.raw))).digest('hex'),rates:Object.fromEntries(results.map(r=>[r.currency,r.quote])) as FxQuotes['rates']};
   if(!validFxQuotes(quotes,this.now()))throw new Error();
   await mkdir(dirname(this.path),{recursive:true,mode:0o700});temporary=this.path+'.'+randomUUID()+'.tmp';
   await writeFile(temporary,JSON.stringify(quotes)+'\n',{mode:0o600,flag:'wx'});await rename(temporary,this.path);return quotes;
  }catch{throw new Error('FX_QUOTES_UNAVAILABLE');}
  finally{if(temporary)await rm(temporary,{force:true}).catch(()=>undefined);}
 }
}
