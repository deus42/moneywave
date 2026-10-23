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

// Complete UTC daily candles of the same pairs: three fixed requests without caller input. An owner refresh saves the closes
// of days that no refresh or NEAR ledger price covers, so capital history keeps one point per day (owner, 2026-10-23).
export const CRYPTO_CLOSE_LIMIT=400;
export const cryptoCloseUrl=(pair:CryptoPair)=>`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=1d&limit=${CRYPTO_CLOSE_LIMIT}`;
/** Source of a valuation at a saved daily close; such a quote is priced at the end of its UTC day. */
export const CRYPTO_CLOSE_SOURCE='https://data-api.binance.vision/api/v3/klines?interval=1d';
export interface CryptoCloses {capturedAt:string;evidenceSha256:string;sources:Array<{pair:CryptoPair;url:string;sha256:string}>;days:Array<{date:string;prices:Record<CryptoPair,string>}>}
export interface CryptoCloseSource {refresh():Promise<CryptoCloses>}
const validPrice=(value:unknown)=>typeof value==='string'&&/^\d{1,12}(?:\.\d{1,18})?$/u.test(value)&&Number(value)>0;
const validTime=(value:unknown,now:Date)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value)&&Number.isFinite(Date.parse(value))&&Date.parse(value)<=now.getTime();

export function validCryptoCloses(value:unknown,now=new Date()):value is CryptoCloses {
 if(!value||typeof value!=='object')return false;
 const v=value as CryptoCloses;
 if(!validTime(v.capturedAt,now)||!/^[a-f0-9]{64}$/u.test(v.evidenceSha256??'')||!Array.isArray(v.sources)||v.sources.length!==CRYPTO_PAIRS.length)return false;
 if(!v.sources.every((s,i)=>s?.pair===CRYPTO_PAIRS[i]&&s.url===cryptoCloseUrl(s.pair)&&/^[a-f0-9]{64}$/u.test(s.sha256??'')))return false;
 if(!Array.isArray(v.days)||!v.days.length||v.days.length>CRYPTO_CLOSE_LIMIT)return false;
 // Strictly ascending complete days: each day ended before the capture.
 return v.days.every((d,i)=>typeof d?.date==='string'&&/^\d{4}-\d{2}-\d{2}$/u.test(d.date)&&new Date(d.date+'T00:00:00.000Z').toISOString().slice(0,10)===d.date&&(i===0||v.days[i-1]!.date<d.date)
  &&Date.parse(d.date+'T23:59:59.999Z')<Date.parse(v.capturedAt)&&!!d.prices&&Object.keys(d.prices).length===CRYPTO_PAIRS.length&&CRYPTO_PAIRS.every(pair=>validPrice(d.prices[pair])));
}

/** A saved daily close in quote form (see CRYPTO_CLOSE_SOURCE): stamped at the last millisecond of its day. */
export function validCloseQuotes(value:unknown,now=new Date()):value is CryptoQuotes {
 if(!value||typeof value!=='object')return false;
 const v=value as CryptoQuotes;
 return v.sourceUrl===CRYPTO_CLOSE_SOURCE&&typeof v.capturedAt==='string'&&v.capturedAt.endsWith('T23:59:59.999Z')&&validCryptoQuotes({...v,sourceUrl:CRYPTO_QUOTE_URL},now);
}

/** Public market data only: fixed daily-candle reads on an explicit owner refresh, never on a read. */
export class PublicCryptoCloses implements CryptoCloseSource {
 private pending:Promise<CryptoCloses>|null=null;
 private readonly request:typeof fetch;
 private readonly now:()=>Date;
 constructor(request:typeof fetch=fetch,now=()=>new Date()){this.request=request;this.now=now;}
 refresh():Promise<CryptoCloses>{
  if(!this.pending)this.pending=this.fetchCloses().finally(()=>{this.pending=null;});
  return this.pending;
 }
 private async fetchCloses():Promise<CryptoCloses>{
  try{
   const now=this.now(),day=86_400_000;
   const responses=await Promise.all(CRYPTO_PAIRS.map(async pair=>{
    const response=await this.request(cryptoCloseUrl(pair),{signal:AbortSignal.timeout(6000),redirect:'error',credentials:'omit',headers:{Accept:'application/json'}});
    if(!response.ok||!response.body)throw new Error();
    const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
    try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>160_000)throw new Error();chunks.push(value);}}finally{await reader.cancel().catch(()=>undefined);}
    const raw=Buffer.concat(chunks),rows:unknown=JSON.parse(raw.toString('utf8')),closes=new Map<string,string>();
    if(!Array.isArray(rows)||rows.length>CRYPTO_CLOSE_LIMIT)throw new Error();
    for(const row of rows){
     // [open time, open, high, low, close, volume, close time, …]; only whole UTC days that have ended.
     if(!Array.isArray(row)||!Number.isSafeInteger(row[0])||row[0]%day!==0||row[6]!==row[0]+day-1||!validPrice(row[4]))throw new Error();
     if(row[6]<now.getTime())closes.set(new Date(row[0]).toISOString().slice(0,10),row[4]);
    }
    return {pair,raw,closes};
   }));
   const dates=[...responses[0]!.closes.keys()].filter(date=>responses.every(r=>r.closes.has(date))).sort();
   const closes={capturedAt:now.toISOString(),evidenceSha256:createHash('sha256').update(Buffer.concat(responses.map(r=>r.raw))).digest('hex'),
    sources:responses.map(r=>({pair:r.pair,url:cryptoCloseUrl(r.pair),sha256:createHash('sha256').update(r.raw).digest('hex')})),
    days:dates.map(date=>({date,prices:Object.fromEntries(responses.map(r=>[r.pair,r.closes.get(date)!])) as Record<CryptoPair,string>}))};
   if(!validCryptoCloses(closes,now))throw new Error();
   return closes;
  }catch{throw new Error('CRYPTO_CLOSES_UNAVAILABLE');}
 }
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
