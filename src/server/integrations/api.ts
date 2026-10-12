import {setTimeout as delay} from 'node:timers/promises';
import {XMLParser,XMLValidator} from 'fast-xml-parser';

export const ACQUISITION_LIMIT=8*1024*1024;
export interface ApiAccount {iban:string;currency:string;from:string}
export interface ApiEnvelope {moneywaveAcquisition:1;provider:'monobank'|'privatbank';capturedAt:string;responses:Array<{operation:'accounts'|'transactions'|'balances';account?:string;from?:string;to?:string;body:string}>}
export interface ApiCredentials {token:string;queryId?:string}
export interface ApiTransport {fetch?:typeof fetch;wait?:(ms:number,signal:AbortSignal)=>Promise<void>;now?:()=>Date;onWait?:()=>void}
// ISO 4217 numeric codes for the processing core's already supported fiat currencies.
const currencies:Record<number,string>={36:'AUD',124:'CAD',203:'CZK',208:'DKK',348:'HUF',498:'MDL',578:'NOK',752:'SEK',756:'CHF',826:'GBP',840:'USD',946:'RON',978:'EUR',980:'UAH',985:'PLN'};
export const apiCurrency=(code:number)=>{const value=currencies[code];if(!value)throw new Error('INTEGRATION_CURRENCY_UNSUPPORTED');return value;};
export function parseXml(text:string):Record<string,unknown>{
 if(text.length>ACQUISITION_LIMIT||/<!DOCTYPE|<!ENTITY/iu.test(text)||XMLValidator.validate(text)!==true)throw new Error('INTEGRATION_RESPONSE_INVALID');
 return new XMLParser({ignoreAttributes:false,attributeNamePrefix:'',parseAttributeValue:false,parseTagValue:false,processEntities:false}).parse(text) as Record<string,unknown>;
}
export class StatementApi {
 private readonly transport:typeof fetch;private readonly wait:(ms:number,signal:AbortSignal)=>Promise<void>;private readonly now:()=>Date;private monoRequested=false;
 constructor(private readonly options:ApiTransport={}){this.transport=options.fetch??fetch;this.wait=options.wait??(async(ms,signal)=>{await delay(ms,undefined,{signal});});this.now=options.now??(()=>new Date());}
 private async get(url:URL,headers:Record<string,string>,signal:AbortSignal,mono=false):Promise<string>{
  const allowed=url.protocol==='https:'&&!url.username&&!url.password&&(
   url.hostname==='api.monobank.ua'&&/^\/personal\/(client-info|statement\/[^/]+\/\d+\/\d+)$/u.test(url.pathname)||
   url.hostname==='acp.privatbank.ua'&&/^\/api\/statements\/(balance|transactions)$/u.test(url.pathname)||
   url.hostname==='ndcdyn.interactivebrokers.com'&&/^\/AccountManagement\/FlexWebService\/(SendRequest|GetStatement)$/u.test(url.pathname));
  if(!allowed)throw new Error('INTEGRATION_ENDPOINT_DENIED');
  if(mono&&this.monoRequested){this.options.onWait?.();await this.wait(60_100,signal);}if(mono)this.monoRequested=true;
  for(let retry=0;retry<3;retry++){
   signal.throwIfAborted();let response:Response;
   try{response=await this.transport(url,{method:'GET',headers,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15_000)]),cache:'no-store'});}catch{signal.throwIfAborted();throw new Error('INTEGRATION_NETWORK_FAILED');}
   if(response.status===401||response.status===403){await response.body?.cancel();throw new Error('INTEGRATION_AUTH_REQUIRED');}
   if(response.status===429&&retry<2){await response.body?.cancel();this.options.onWait?.();await this.wait(60_100,signal);continue;}
   if(!response.ok){await response.body?.cancel();throw new Error('INTEGRATION_PROVIDER_FAILED');}
   if(Number(response.headers.get('content-length'))>ACQUISITION_LIMIT){await response.body?.cancel();throw new Error('INTEGRATION_RESPONSE_TOO_LARGE');}
   const chunks:Uint8Array[]=[];let size=0;const reader=response.body?.getReader();if(!reader)throw new Error('INTEGRATION_RESPONSE_INVALID');
   try{for(;;){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>ACQUISITION_LIMIT){await reader.cancel();throw new Error('INTEGRATION_RESPONSE_TOO_LARGE');}chunks.push(next.value);}
    const bytes=Buffer.concat(chunks);try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}finally{bytes.fill(0);}
   }catch(error){if(error instanceof Error&&error.message==='INTEGRATION_RESPONSE_TOO_LARGE')throw error;throw new Error('INTEGRATION_RESPONSE_INVALID');}
   finally{for(const chunk of chunks)chunk.fill(0);reader.releaseLock();}
  }
  throw new Error('INTEGRATION_RATE_LIMIT');
 }
 private encode(envelope:ApiEnvelope){const bytes=Buffer.from(JSON.stringify(envelope));if(bytes.length>ACQUISITION_LIMIT){bytes.fill(0);throw new Error('INTEGRATION_RESPONSE_TOO_LARGE');}return bytes;}
 async monobank(credentials:ApiCredentials,resolve:(iban:string,currency:string)=>Promise<string|null>,signal:AbortSignal):Promise<Buffer>{
  const headers={'X-Token':credentials.token,'Accept':'application/json'};
  const body=await this.get(new URL('https://api.monobank.ua/personal/client-info'),headers,signal,true);
  let data:{accounts?:Array<{id:string;iban:string;currencyCode:number}>};try{data=JSON.parse(body);}catch{throw new Error('INTEGRATION_RESPONSE_INVALID');}
  if(!Array.isArray(data.accounts)||data.accounts.length>100)throw new Error('INTEGRATION_RESPONSE_INVALID');
  const envelope:ApiEnvelope={moneywaveAcquisition:1,provider:'monobank',capturedAt:this.now().toISOString(),responses:[{operation:'accounts',body}]};let matched=0;
  const to=Math.floor(this.now().getTime()/1000);
  for(const account of data.accounts){
   if(typeof account.id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/u.test(account.id)||typeof account.iban!=='string'||!/^UA\d{27}$/u.test(account.iban))throw new Error('INTEGRATION_RESPONSE_INVALID');
   if(!currencies[account.currencyCode])continue;
   const currency=apiCurrency(account.currencyCode),fromDate=await resolve(account.iban,currency);if(!fromDate)continue;
   const from=Math.max(to-31*86400,Math.floor(Date.parse(fromDate+'T00:00:00Z')/1000));if(!Number.isFinite(from)||from>to)throw new Error('INTEGRATION_RANGE_INVALID');
   const transactions=await this.get(new URL(`https://api.monobank.ua/personal/statement/${account.id}/${from}/${to}`),headers,signal,true);
   let rows:unknown;try{rows=JSON.parse(transactions);}catch{throw new Error('INTEGRATION_RESPONSE_INVALID');}if(!Array.isArray(rows)||rows.length>100_000)throw new Error('INTEGRATION_RESPONSE_INVALID');
   envelope.responses.push({operation:'transactions',account:account.iban,from:new Date(from*1000).toISOString(),to:new Date(to*1000).toISOString(),body:transactions});matched++;
  }
  if(!matched)throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');return this.encode(envelope);
 }
 async privat(credentials:ApiCredentials,resolve:(iban:string,currency:string)=>Promise<string|null>,signal:AbortSignal):Promise<Buffer>{
  const to=this.now().toISOString().slice(0,10),from=new Date(this.now().getTime()-31*86400_000).toISOString().slice(0,10),format=(d:string)=>d.split('-').reverse().join('-');
  const headers={'token':credentials.token,'User-Agent':'MoneyWave/0.1','Content-Type':'application/json;charset=utf8','Accept':'application/json'};
  const envelope:ApiEnvelope={moneywaveAcquisition:1,provider:'privatbank',capturedAt:this.now().toISOString(),responses:[]};
  const pages=async(operation:'balances'|'transactions',account?:string,start=from)=>{
   let cursor:string|null=null;const seen=new Set<string>();const rows:Record<string,unknown>[]=[];
   for(let page=0;page<100;page++){
    const url=new URL(`https://acp.privatbank.ua/api/statements/${operation==='balances'?'balance':'transactions'}`);
    url.searchParams.set('startDate',format(start));url.searchParams.set('endDate',format(to));url.searchParams.set('limit','100');if(account)url.searchParams.set('acc',account);if(cursor)url.searchParams.set('followId',cursor);
    const body=await this.get(url,headers,signal);let data:Record<string,unknown>;try{data=JSON.parse(body);}catch{throw new Error('INTEGRATION_RESPONSE_INVALID');}
    if(data.status!=='SUCCESS'||!Array.isArray(data[operation])||typeof data.exist_next_page!=='boolean')throw new Error('INTEGRATION_RESPONSE_INVALID');
    envelope.responses.push({operation,account,from:start,to,body});rows.push(...data[operation] as Record<string,unknown>[]);
    if(Buffer.byteLength(JSON.stringify(envelope))>ACQUISITION_LIMIT)throw new Error('INTEGRATION_RESPONSE_TOO_LARGE');
    if(!data.exist_next_page)return rows;
    if(typeof data.next_page_id!=='string'||!data.next_page_id||data.next_page_id.length>200||seen.has(data.next_page_id))throw new Error('INTEGRATION_CURSOR_INVALID');
    seen.add(data.next_page_id);cursor=data.next_page_id;
   }throw new Error('INTEGRATION_PAGE_LIMIT');
  };
  const balances=await pages('balances'),accounts=new Map<string,string>();
  for(const balance of balances){if(typeof balance.acc!=='string'||!/^UA\d{27}$/u.test(balance.acc)||typeof balance.currency!=='string')throw new Error('INTEGRATION_RESPONSE_INVALID');
   const start=await resolve(balance.acc,balance.currency);if(start)accounts.set(balance.acc,start);
  }
  if(!accounts.size)throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');for(const [account,start] of accounts)await pages('transactions',account,start);return this.encode(envelope);
 }
 async ibkr(credentials:ApiCredentials,signal:AbortSignal):Promise<Buffer>{
  if(!/^\d{1,30}$/u.test(credentials.queryId??''))throw new Error('INTEGRATION_CONFIG_INVALID');
  const base='https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/';
  const url=new URL(base+'SendRequest');url.searchParams.set('t',credentials.token);url.searchParams.set('q',credentials.queryId!);url.searchParams.set('v','3');
  const result=parseXml(await this.get(url,{},signal)).FlexStatementResponse as Record<string,unknown>|undefined;
  if(result?.Status!=='Success'||typeof result.ReferenceCode!=='string'||!/^\d{1,80}$/u.test(result.ReferenceCode))throw new Error('INTEGRATION_FLEX_FAILED');
  // Never follow the URL supplied in a provider response.
  const report=new URL(base+'GetStatement');report.searchParams.set('t',credentials.token);report.searchParams.set('q',result.ReferenceCode);report.searchParams.set('v','3');
  for(let attempt=0;attempt<12;attempt++){
   this.options.onWait?.();await this.wait(5_000,signal);const body=await this.get(report,{},signal),xml=parseXml(body);
   if(xml.FlexQueryResponse)return Buffer.from(body);
   const error=xml.FlexStatementResponse as Record<string,unknown>|undefined;if(!['1019','1018'].includes(String(error?.ErrorCode)))throw new Error('INTEGRATION_FLEX_FAILED');
  }throw new Error('INTEGRATION_FLEX_TIMEOUT');
 }
}
