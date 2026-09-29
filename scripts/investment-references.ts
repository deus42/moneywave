import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {dirname} from 'node:path';

// Fixed public history only. No database, private dates, holdings or credentials enter these requests.
export const REFERENCE_URLS={
 etf:'https://query1.finance.yahoo.com/v8/finance/chart/CSPX.L?interval=1d&period1=1272672000&period2=4102444800',
 fx:'https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?format=csvdata',
 hicp:'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_minr?lang=en&freq=M&unit=I25&geo=EA21&coicop18=TOTAL',
} as const;
export interface ReferencePoint {date:string;value:string}
export interface InvestmentReferences {version:1;capturedAt:string;etf:ReferencePoint[];fx:ReferencePoint[];hicp:ReferencePoint[];sources:Record<keyof typeof REFERENCE_URLS,{url:string;sha256:string}>;digest:string}
export interface InvestmentReferenceSource {read():Promise<InvestmentReferences|null>}
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const payload=(v:Omit<InvestmentReferences,'digest'>)=>JSON.stringify({version:v.version,capturedAt:v.capturedAt,etf:v.etf,fx:v.fx,hicp:v.hicp,sources:v.sources});
const positive=(v:unknown)=>typeof v==='string'&&/^\d+(?:\.\d+)?$/u.test(v)&&Number.isFinite(Number(v))&&Number(v)>0;
export function validReferences(v:InvestmentReferences,now=new Date()):boolean{
 if(!v||v.version!==1||!Number.isFinite(Date.parse(v.capturedAt))||Date.parse(v.capturedAt)>now.getTime()||v.digest!==sha(payload(v)))return false;
 return (['etf','fx','hicp'] as const).every(k=>Array.isArray(v[k])&&v[k].length>0&&v[k].length<(k==='hicp'?1500:20000)&&v[k].every((p,i)=>positive(p.value)&&new RegExp(k==='hicp'?'^\\d{4}-(0[1-9]|1[0-2])$':'^\\d{4}-\\d{2}-\\d{2}$','u').test(p.date)&&Number.isFinite(Date.parse(p.date))&&new Date(p.date).toISOString().startsWith(p.date)&&p.date<=v.capturedAt.slice(0,k==='hicp'?7:10)&&(!i||p.date>v[k][i-1]!.date))&&v.sources?.[k]?.url===REFERENCE_URLS[k]&&/^[a-f0-9]{64}$/u.test(v.sources[k].sha256));
}
export function parseEtf(raw:string,capturedAt:string):ReferencePoint[]{
 const v=JSON.parse(raw),r=v.chart?.result?.[0],m=r?.meta;
 if(v.chart?.error||v.chart?.result?.length!==1||m?.symbol!=='CSPX.L'||m.currency!=='USD'||m.instrumentType!=='ETF'||m.dataGranularity!=='1d')throw new Error('ETF_IDENTITY_INVALID');
 const prices=r.indicators?.adjclose?.[0]?.adjclose;if(!Array.isArray(prices)||prices.length!==r.timestamp?.length)throw new Error('ETF_HISTORY_INVALID');
 return r.timestamp.flatMap((t:number,i:number)=>{if(!Number.isSafeInteger(t))throw new Error('ETF_TIME_INVALID');const date=new Date(t*1000).toISOString().slice(0,10),value=prices[i];if(date>=capturedAt.slice(0,10)||value===null)return [];if(typeof value!=='number'||!positive(String(value)))throw new Error('ETF_PRICE_INVALID');return [{date,value:String(value)}];});
}
export function parseReferenceFx(raw:string):ReferencePoint[]{
 const lines=raw.trim().split(/\r?\n/u);if(!lines.shift()?.startsWith('KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,'))throw new Error('FX_HEADER_INVALID');
 return lines.flatMap(line=>{const c=line.split(',');if(c[0]!=='EXR.D.USD.EUR.SP00.A'||c[1]!=='D'||c[2]!=='USD'||c[3]!=='EUR'||c[4]!=='SP00'||c[5]!=='A')throw new Error('FX_IDENTITY_INVALID');if(c[7]==='')return [];if(!positive(c[7]))throw new Error('FX_RATE_INVALID');return {date:c[6]!,value:c[7]!};}).sort((a,b)=>a.date.localeCompare(b.date));
}
export function parseHicp(raw:string):ReferencePoint[]{
 const v=JSON.parse(raw);if(JSON.stringify(v.id)!==JSON.stringify(['freq','unit','coicop18','geo','time'])||JSON.stringify(v.size?.slice(0,4))!=='[1,1,1,1]')throw new Error('HICP_DIMENSIONS_INVALID');
 for(const [key,value] of Object.entries({freq:'M',unit:'I25',coicop18:'TOTAL',geo:'EA21'}))if(v.dimension?.[key]?.category?.index?.[value]!==0)throw new Error('HICP_IDENTITY_INVALID');
 return Object.entries(v.dimension.time.category.index as Record<string,number>).flatMap(([date,index])=>{const value=v.value[index];if(value==null||String(v.status?.[index]??'').includes('e'))return [];if(typeof value!=='number'||!positive(String(value)))throw new Error('HICP_VALUE_INVALID');return [{date,value:String(value)}];}).sort((a,b)=>a.date.localeCompare(b.date));
}
export class PublicInvestmentReferences implements InvestmentReferenceSource{
 private readonly path:string;private readonly request:typeof fetch;private readonly now:()=>Date;
 constructor(path:string,request:typeof fetch=fetch,now:()=>Date=()=>new Date()){this.path=path;this.request=request;this.now=now;}
 async read():Promise<InvestmentReferences|null>{try{const raw=await readFile(this.path,'utf8');if(raw.length>4e6)return null;const v=JSON.parse(raw);return validReferences(v,this.now())?v:null;}catch{return null;}}
 async refresh(){
  const capturedAt=this.now().toISOString(),sources={} as InvestmentReferences['sources'],raw={} as Record<keyof typeof REFERENCE_URLS,string>;
  for(const key of Object.keys(REFERENCE_URLS) as Array<keyof typeof REFERENCE_URLS>){
   const response=await this.request(REFERENCE_URLS[key],{signal:AbortSignal.timeout(30000),redirect:'error',credentials:'omit'});if(!response.ok||!response.body)throw new Error('REFERENCE_DOWNLOAD_FAILED');
   const reader=response.body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
   try{while(true){const r=await reader.read();if(r.done)break;bytes+=r.value.length;if(bytes>8e6)throw new Error('REFERENCE_TOO_LARGE');chunks.push(r.value);}}finally{await reader.cancel().catch(()=>undefined);}
   raw[key]=Buffer.concat(chunks).toString('utf8');sources[key]={url:REFERENCE_URLS[key],sha256:sha(raw[key])};
  }
  const body:Omit<InvestmentReferences,'digest'>={version:1,capturedAt,etf:parseEtf(raw.etf,capturedAt),fx:parseReferenceFx(raw.fx),hicp:parseHicp(raw.hicp),sources};
  const v={...body,digest:sha(payload(body))};if(!validReferences(v,this.now()))throw new Error('REFERENCE_HISTORY_INVALID');
  await mkdir(dirname(this.path),{recursive:true,mode:0o700});const tmp=this.path+'.'+randomUUID()+'.tmp';
  try{await writeFile(tmp,JSON.stringify(v),{mode:0o600,flag:'wx'});await rename(tmp,this.path);}finally{await rm(tmp,{force:true});}
  return {status:'INVESTMENT_REFERENCES_UPDATED',quotes:v.etf.length,months:v.hicp.length};
 }
}
