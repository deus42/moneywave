import {createServer,type Server} from 'node:http';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {BRAVE_BRIDGE_PORT,BRAVE_CAPABILITY_ACCOUNT,BRAVE_EXTENSION_ID} from './brave-extension-id';
import {ACQUISITION_LIMIT} from './api';
import {openNativeUrl} from './setup';
import {type IntegrationId} from './types';
import type {SecretStore} from '../secrets/keychain-store';
import {downloadPrivatMailExport} from './privat-mail-download';
import {downloadRevolutExport} from './revolut-export-download';

type BrowserId=Extract<IntegrationId,'erste'|'privat-personal'|'wise'|'revolut'|'zen'>;
export const PRIVAT_MAIL_RECIPIENT_ACCOUNT='privat-personal-export-recipient';
interface ExportJob {id:string;provider:BrowserId;from:string;to:string;recipient?:string;signal:AbortSignal;consume:(name:string,bytes:Buffer)=>Promise<void>;state:(value:'login'|'mail_login'|'exporting'|'preparing')=>void;detail?:(value:string)=>void;balance?:(text:string)=>void;balanceSeen?:boolean;finish:(error?:Error)=>void;handling:boolean;files:number}
/** SYN-10: a stop's version, reason, recipe step and visible control identifiers, for diagnosing a changed bank page; null for anything else. */
export function layoutDetail(value:{step?:unknown;nodes?:unknown}):string|null{
 return typeof value.step==='string'&&/^[a-z0-9.:-]{1,60}$/u.test(value.step)&&Array.isArray(value.nodes)&&value.nodes.length<=80&&value.nodes.every(node=>typeof node==='string'&&/^[\w-]{1,40}:[a-z0-9-]{1,20}$/u.test(node))?`${value.step} ${value.nodes.join(',')}`:null;
}
/** CAP-08: the one balance text an Erste job may send; anything else is refused. */
export function balanceMessage(job:{provider:string;balanceSeen?:boolean},value:unknown):string{
 if(job.provider!=='erste'||job.balanceSeen||!value||typeof value!=='object'||Object.keys(value).length!==1)throw new Error('INTEGRATION_INPUT_INVALID');
 const amount=(value as {amount?:unknown}).amount;
 if(typeof amount!=='string'||!amount.length||amount.length>40)throw new Error('INTEGRATION_INPUT_INVALID');
 return amount;
}
/** Only fixed export jobs and bounded source bytes; no arbitrary URL/path/JS interface. */
export class BraveExportBridge {
 private server?:Server;private starting?:Promise<void>;private capability?:Buffer;private heartbeat=0;
 private readonly jobs=new Map<string,ExportJob>();
 constructor(private readonly secrets:SecretStore){}
 private async listen(){
  if(this.server?.listening)return;
  if(this.starting)return this.starting;
  this.starting=(async()=>{
   if(!await this.secrets.has(BRAVE_CAPABILITY_ACCOUNT))throw new Error('INTEGRATION_BROWSER_SETUP_REQUIRED');
   this.capability=await this.secrets.get(BRAVE_CAPABILITY_ACCOUNT);if(this.capability.length!==32){this.capability.fill(0);this.capability=undefined;throw new Error('INTEGRATION_BROWSER_SETUP_REQUIRED');}
   const origin='chrome-extension://'+BRAVE_EXTENSION_ID;
   const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    if(req.headers.host!==`127.0.0.1:${BRAVE_BRIDGE_PORT}`||req.headers.origin!==origin)return send(403,{error:'INTEGRATION_BRIDGE_DENIED'});
    res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
    if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','POST');res.setHeader('Access-Control-Allow-Headers','Content-Type,X-Moneywave-Capability,X-Moneywave-Job');res.writeHead(204);return res.end();}
    const credential=req.headers['x-moneywave-capability'];
    if(req.method!=='POST'||typeof credential!=='string'||!/^[a-f0-9]{64}$/u.test(credential)||!this.capability||!timingSafeEqual(Buffer.from(credential,'hex'),this.capability))return send(403,{error:'INTEGRATION_BRIDGE_DENIED'});
    const chunks:Buffer[]=[];let length=0,bytes:Buffer|undefined;
    try{
     const file=req.url==='/file',bankFile=req.url==='/bank-file',limit=file?ACQUISITION_LIMIT:bankFile?8192:4096;
     for await(const chunk of req){const part=Buffer.from(chunk);length+=part.length;if(length>limit){part.fill(0);throw new Error('INTEGRATION_INPUT_TOO_LARGE');}chunks.push(part);}bytes=Buffer.concat(chunks);
     if(req.url==='/jobs'){
      if(bytes.length)throw new Error('INTEGRATION_INPUT_INVALID');this.heartbeat=Date.now();
      return send(200,{jobs:[...this.jobs.values()].filter(j=>!j.signal.aborted).map(j=>({id:j.id,provider:j.provider,from:j.from,to:j.to,...(j.recipient?{recipient:j.recipient}:{})}))});
     }
     const job=typeof req.headers['x-moneywave-job']==='string'?this.jobs.get(req.headers['x-moneywave-job']):undefined;
     if(!job||job.signal.aborted||job.handling)return send(409,{error:'INTEGRATION_JOB_EXPIRED'});
     if(bankFile){
      if(!['privat-personal','revolut'].includes(job.provider)||req.headers['content-type']!=='application/json'||job.files>=20)throw new Error('INTEGRATION_INPUT_INVALID');
      const value=JSON.parse(bytes.toString()) as {url?:unknown};if(Object.keys(value).length!==1)throw new Error('INTEGRATION_INPUT_INVALID');
      job.handling=true;let source:Buffer|undefined;
      try{const received=await (job.provider==='revolut'?downloadRevolutExport:downloadPrivatMailExport)(value.url,job.signal);source=received.bytes;job.signal.throwIfAborted();await job.consume(received.filename,source);job.files++;}
      catch(error){job.finish(error instanceof Error&&/^(?:INTEGRATION|STATEMENT)_[A-Z_]+$/u.test(error.message)?error:new Error('INTEGRATION_EXPORT_FAILED'));throw error;}
      finally{source?.fill(0);job.handling=false;if(job.signal.aborted)job.finish(new Error('INTEGRATION_CANCELLED'));}
     }else if(file){
      if(!bytes.length||req.headers['content-type']!=='application/octet-stream'||job.files>=20)throw new Error('INTEGRATION_INPUT_INVALID');
      job.handling=true;
      try{await job.consume(`${job.provider}-export.csv`,bytes);job.files++;}
      catch(error){job.finish(error instanceof Error&&/^(?:INTEGRATION|STATEMENT)_[A-Z_]+$/u.test(error.message)?error:new Error('INTEGRATION_EXPORT_FAILED'));throw error;}
      finally{job.handling=false;if(job.signal.aborted)job.finish(new Error('INTEGRATION_CANCELLED'));}
     }else{
      if(req.headers['content-type']!=='application/json')throw new Error('INTEGRATION_INPUT_INVALID');
      const value=JSON.parse(bytes.toString()) as {state?:string;step?:unknown;nodes?:unknown};
      // CAP-08: the balance George displays, once per Erste job; the host parses and stores it only after a verified import.
      if(req.url==='/balance'){const amount=balanceMessage(job,value);job.balanceSeen=true;job.balance?.(amount);}
      else if(req.url==='/state'&&(value.state==='login'||value.state==='mail_login'||value.state==='exporting'||value.state==='preparing'&&job.provider==='zen'))job.state(value.state as 'login'|'mail_login'|'exporting'|'preparing');
      else if(req.url==='/done'&&value.state==='complete'&&job.files)job.finish();
      else if(req.url==='/done'&&(value.state==='layout'||value.state==='failed')&&layoutDetail(value)){job.detail?.(layoutDetail(value)!);job.finish(new Error(value.state==='layout'?'INTEGRATION_EXPORT_LAYOUT_CHANGED':'INTEGRATION_EXPORT_FAILED'));}
      else if(req.url==='/done'&&['layout','download','failed','cancelled','mail_access','zen_access'].includes(value.state??''))job.finish(new Error(value.state==='zen_access'?'INTEGRATION_ZEN_ACCESS_REQUIRED':value.state==='mail_access'?'INTEGRATION_MAIL_ACCESS_REQUIRED':value.state==='layout'?'INTEGRATION_EXPORT_LAYOUT_CHANGED':value.state==='download'?'INTEGRATION_NO_FILES':value.state==='cancelled'?'INTEGRATION_CANCELLED':'INTEGRATION_EXPORT_FAILED'));
      else throw new Error('INTEGRATION_INPUT_INVALID');
     }
     send(200,{ok:true});
    }catch(error){const code=error instanceof Error&&/^(INTEGRATION|STATEMENT)_[A-Z_]+$/u.test(error.message)?error.message:'INTEGRATION_EXPORT_FAILED';send(400,{error:code});}
    finally{bytes?.fill(0);for(const part of chunks)part.fill(0);}
   });
   server.requestTimeout=60_000;server.headersTimeout=10_000;
   try{await new Promise<void>((resolve,reject)=>{server.once('error',()=>reject(new Error('INTEGRATION_BRIDGE_BUSY')));server.listen(BRAVE_BRIDGE_PORT,'127.0.0.1',resolve);});this.server=server;}
   catch(error){this.capability?.fill(0);this.capability=undefined;server.close();throw error;}
  })().finally(()=>{this.starting=undefined;});return this.starting;
 }
 async acquire(input:{id:BrowserId;from:string;to:string;signal:AbortSignal;consume:ExportJob['consume'];state:ExportJob['state'];detail?:ExportJob['detail'];balance?:ExportJob['balance']}){
  await this.listen();input.signal.throwIfAborted();
  let recipient:string|undefined;
  if(input.id==='privat-personal'){
   if(!await this.secrets.has(PRIVAT_MAIL_RECIPIENT_ACCOUNT))throw new Error('INTEGRATION_MAIL_SETUP_REQUIRED');
   const saved=await this.secrets.get(PRIVAT_MAIL_RECIPIENT_ACCOUNT);try{recipient=saved.toString('utf8');if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(recipient)||recipient.length>254)throw new Error('INTEGRATION_MAIL_SETUP_REQUIRED');}finally{saved.fill(0);}
  }
  const id=randomUUID();
  const completed=new Promise<void>((resolve,reject)=>{
   const job:ExportJob={id,provider:input.id,from:input.from,to:input.to,recipient,signal:input.signal,consume:input.consume,state:input.state,detail:input.detail,balance:input.balance,handling:false,files:0,finish:error=>{this.jobs.delete(id);input.signal.removeEventListener('abort',stop);if(error)reject(error);else resolve();}};
   const stop=()=>{if(!job.handling)job.finish(new Error('INTEGRATION_CANCELLED'));};input.signal.addEventListener('abort',stop,{once:true});this.jobs.set(id,job);
  });
  // Observe rejection while opening/awaiting the extension; no unhandled promise on cancellation.
  void completed.catch(()=>undefined);
  try{
   await openNativeUrl();
   const until=Date.now()+10_000;while(this.heartbeat<Date.now()-20_000&&Date.now()<until){input.signal.throwIfAborted();await delay(300,undefined,{signal:input.signal});}
   if(this.heartbeat<Date.now()-20_000)throw new Error('INTEGRATION_BROWSER_SETUP_REQUIRED');
   await completed;
  }catch(error){this.jobs.get(id)?.finish(error instanceof Error?error:new Error('INTEGRATION_BROWSER_FAILED'));throw error;}
 }
 async close(){for(const job of this.jobs.values())job.finish(new Error('INTEGRATION_CANCELLED'));this.capability?.fill(0);this.capability=undefined;if(this.server){const server=this.server;this.server=undefined;await new Promise<void>(resolve=>server.close(()=>resolve()));}}
}
