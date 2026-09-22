import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';

// Shared with the native Node 24 host supervisor: no wallet or database dependency.
export const CRYPTO_PAIRS=['NEARUSDT','ETHUSDT','EURUSDT'] as const;
export type CryptoPair=typeof CRYPTO_PAIRS[number];
export const CRYPTO_QUOTE_URL='https://data-api.binance.vision/api/v3/ticker/price?symbols='+encodeURIComponent(JSON.stringify(CRYPTO_PAIRS));
export interface CryptoQuotes {capturedAt:string;sourceUrl:string;evidenceSha256:string;prices:Record<CryptoPair,string>}
export interface CryptoQuoteSource {read():Promise<CryptoQuotes|null>;refresh():Promise<CryptoQuotes>}

export function validCryptoQuotes(value:unknown,now=new Date()):value is CryptoQuotes {
 if(!value||typeof value!=='object')return false;
 const v=value as CryptoQuotes;
 return typeof v.capturedAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(v.capturedAt)&&Number.isFinite(Date.parse(v.capturedAt))&&Date.parse(v.capturedAt)<=now.getTime()
  &&v.sourceUrl===CRYPTO_QUOTE_URL&&/^[a-f0-9]{64}$/u.test(v.evidenceSha256)&&!!v.prices&&Object.keys(v.prices).length===CRYPTO_PAIRS.length
  &&CRYPTO_PAIRS.every(pair=>typeof v.prices[pair]==='string'&&/^\d{1,12}(?:\.\d{1,18})?$/u.test(v.prices[pair])&&Number(v.prices[pair])>0);
}

/** Public market data only. Reads are offline and a failed refresh preserves the previous file. */
export class PublicCryptoQuotes implements CryptoQuoteSource {
 private pending:Promise<CryptoQuotes>|null=null;
 private readonly path:string;
 private readonly request:typeof fetch;
 private readonly now:()=>Date;
 constructor(path:string,request:typeof fetch=fetch,now=()=>new Date()){this.path=path;this.request=request;this.now=now;}
 async read():Promise<CryptoQuotes|null>{
  try{const raw=await readFile(this.path,'utf8');if(raw.length>8192)return null;const value:unknown=JSON.parse(raw);return validCryptoQuotes(value,this.now())?value:null;}catch{return null;}
 }
 refresh():Promise<CryptoQuotes>{
  if(!this.pending)this.pending=this.fetchQuotes().finally(()=>{this.pending=null;});
  return this.pending;
 }
 private async fetchQuotes():Promise<CryptoQuotes>{
  const cached=await this.read();if(cached&&this.now().getTime()-Date.parse(cached.capturedAt)<30_000)return cached;
  let temporary:string|undefined;
  try{
   const response=await this.request(CRYPTO_QUOTE_URL,{signal:AbortSignal.timeout(6000),redirect:'error',credentials:'omit',headers:{Accept:'application/json'}});
   if(!response.ok||!response.body)throw new Error();
   const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
   try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>8192)throw new Error();chunks.push(value);}}finally{await reader.cancel().catch(()=>undefined);}
   const raw=Buffer.concat(chunks),rows:unknown=JSON.parse(raw.toString('utf8'));
   if(!Array.isArray(rows)||rows.length!==CRYPTO_PAIRS.length||new Set(rows.map(r=>r?.symbol)).size!==CRYPTO_PAIRS.length)throw new Error();
   const prices=Object.fromEntries(rows.map(r=>[r?.symbol,r?.price])) as CryptoQuotes['prices'];
   const quotes={capturedAt:this.now().toISOString(),sourceUrl:CRYPTO_QUOTE_URL,evidenceSha256:createHash('sha256').update(raw).digest('hex'),prices};
   if(!validCryptoQuotes(quotes,this.now()))throw new Error();
   await mkdir(dirname(this.path),{recursive:true,mode:0o700});temporary=this.path+'.'+randomUUID()+'.tmp';
   await writeFile(temporary,JSON.stringify(quotes)+'\n',{mode:0o600,flag:'wx'});await rename(temporary,this.path);
   return quotes;
  }catch{throw new Error('CRYPTO_QUOTES_UNAVAILABLE');}
  finally{if(temporary)await rm(temporary,{force:true}).catch(()=>undefined);}
 }
}
