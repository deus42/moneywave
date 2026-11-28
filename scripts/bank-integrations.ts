import {hmacIdentifier} from '../src/domain/privacy';
import {randomUUID} from 'node:crypto';
import {deriveIdentifierHmacKey} from '../src/server/secrets/key-derivation';
import type {EncryptedDatabase} from '../src/server/db/database';
import type {SecretStore} from '../src/server/secrets/keychain-store';
import {StatementApi,type ApiTransport} from '../src/server/integrations/api';
import {credentialAccount,localIntegrationSetup,validateCredentials} from '../src/server/integrations/setup';
import {integrationIds,isIntegrationId,providers,type IntegrationId,type IntegrationSource,type IntegrationStatus} from '../src/server/integrations/types';
import {AccountStatements,backupBeforeStatement,type AccountStatementSource} from './account-statements';
import {processStatement} from './statement-processing';
import {detectStatementAccount} from './statement-account-detection';
import {dirname,join} from 'node:path';
import {importFlexStatement} from './ibkr-flex';
import {BraveExportBridge} from '../src/server/integrations/brave-bridge';
import {pageBalanceToStore,recordBankPageBalance} from '../src/server/integrations/bank-page-balance';
import {ErsteGeorgeStatementAdapter} from '../src/server/import/erste-george';
import {PrivatPersonalStatementAdapter} from '../src/server/import/privat-personal';
import {validatePrivatPersonalOverlap} from '../src/server/import/privat-personal-overlap';
import {WiseStatementAdapter} from '../src/server/import/wise';
import {RevolutStatementAdapter} from '../src/server/import/revolut';
import {ZenStatementAdapter} from '../src/server/import/zen';
import {alignConsolidatedOverlaps} from '../src/server/import/revolut-consolidated';
import {alignWiseReferenceTimes,wiseReferenceCandidates} from '../src/server/import/wise-overlap';
import {bindCoListedPrivatCards} from '../src/server/import/privat-card-binding';
import type {OwnershipTarget} from '../src/server/import/types';

export interface BankIntegrationOptions {
 database:EncryptedDatabase;secrets:SecretStore;statements:AccountStatementSource;directory:string;
 busy?:()=>boolean;serialize?:<T>(operation:()=>Promise<T>)=>Promise<T>;
 importFlex?:(bytes:Buffer)=>Promise<void>;transport?:ApiTransport;
 setup?:typeof localIntegrationSetup;
 recordVerified?:(id:IntegrationId,at:string,signal:AbortSignal)=>Promise<void>;
 withStatements?:<T>(operation:(statements:IntegrationStatements)=>Promise<T>)=>Promise<T>;
}
/** SYN-10: the host worker can attach reissued Privat cards co-listed with one known personal account. */
type IntegrationStatements=AccountStatementSource&{bindPrivatCards?:(bytes:Buffer)=>Promise<number>};
async function recordSuccessfulCheck(db:EncryptedDatabase,id:IntegrationId,at:string,signal:AbortSignal){
 await db.transaction(async()=>{
  signal.throwIfAborted();
  const event=randomUUID();
  await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,occurred_at) VALUES(?,'INTEGRATION_UPDATE_VERIFIED','integration',?,?)",[event,id,at]);
  const saved=await db.get<{id:string;at:string}>('SELECT entity_id AS id,occurred_at AS at FROM audit_events WHERE id=?',[event]);
  if(saved?.id!==id||saved.at!==at)throw new Error('INTEGRATION_CHECK_READBACK_FAILED');
  signal.throwIfAborted();
 });
}
/** SYN-10: Privat24 exports preset periods, so a statement may begin before the requested start: at most 13 months back, never after today. Known entries are checked from its first day. */
export function privatStatementWindow(window:{from:string;to:string},days:readonly string[]){
 const oldest=new Date(Date.parse(`${window.to}T00:00:00Z`)-397*86_400_000).toISOString().slice(0,10);
 return {accepted:days.every(day=>day>=oldest&&day<=window.to),from:days.reduce((first,day)=>day<first?day:first,window.from)};
}
/** Native host owns credentials, browser processes and financial writes. The web API only sends fixed IDs. */
export class BankIntegrations implements IntegrationSource {
 private readonly statuses=new Map<IntegrationId,IntegrationStatus>(integrationIds.map(id=>[id,{id,mode:providers[id].mode,state:providers[id].mode==='api'?'disconnected':'ready',verified:false,files:0,report:'unchanged'}]));
 private readonly active=new Map<IntegrationId,{controller:AbortController;job:Promise<void>}>();
 private writeTail:Promise<void>=Promise.resolve();
 private writing=false;
 readonly api:StatementApi;
 private readonly browser:BraveExportBridge;
 constructor(private readonly options:BankIntegrationOptions){this.api=new StatementApi(options.transport);this.browser=new BraveExportBridge(options.secrets);}
 get busy(){return this.writing;}
 /** Provider jobs still waiting or running; they may import later. */
 get jobs(){return this.active.size;}
 async read(){
  const checked=await this.options.database.all<{id:string;at:string}>("SELECT entity_id AS id,MAX(occurred_at) AS at FROM audit_events WHERE event_code='INTEGRATION_UPDATE_VERIFIED' AND entity_type='integration' GROUP BY entity_id");
  for(const row of checked)if(isIntegrationId(row.id))this.statuses.get(row.id)!.lastSuccessfulAt=row.at;
  for(const id of integrationIds){const status=this.statuses.get(id)!;if(status.state==='disconnected'&&await this.options.secrets.has(credentialAccount(id)))status.state='ready';}
  return [...this.statuses.values()].map(s=>({...s,...(s.progress?{progress:{...s.progress}}:{})}));
 }
 private begin(id:IntegrationId,operation:(signal:AbortSignal)=>Promise<void>){
  if(this.active.has(id)||this.options.busy?.())throw new Error('INTEGRATION_BUSY');
  const controller=new AbortController(),status=this.statuses.get(id)!;
  const timer=setTimeout(()=>controller.abort(new Error('INTEGRATION_TIMEOUT')),(id==='zen'?45:15)*60_000);timer.unref();
  Object.assign(status,{state:'waiting',code:undefined,detail:undefined,balanceObserved:undefined,files:0,verified:false,progress:undefined});
  // Defer work until the job ownership is installed; errors never include provider payloads.
  const job=Promise.resolve().then(()=>operation(controller.signal)).then(async()=>{
   if(!controller.signal.aborted&&status.files&&status.verified&&status.mode!=='file'){
    const at=(this.options.transport?.now?.()??new Date()).toISOString();
    await this.write(()=>(this.options.recordVerified??((provider,time,signal)=>recordSuccessfulCheck(this.options.database,provider,time,signal)))(id,at,controller.signal),controller.signal);
    status.lastSuccessfulAt=at;
   }
   status.state=controller.signal.aborted?'cancelled':status.files?'complete':'ready';
  }).catch(error=>{
   status.state=controller.signal.aborted?'cancelled':'failed';status.verified=false;status.code=error instanceof Error&&/^(INTEGRATION|STATEMENT)_[A-Z_]+$/u.test(error.message)?error.message:'INTEGRATION_FAILED';
  }).finally(()=>{clearTimeout(timer);if(controller.signal.aborted)status.verified=false;if(controller.signal.reason instanceof Error&&controller.signal.reason.message==='INTEGRATION_TIMEOUT'){status.state='failed';status.code='INTEGRATION_TIMEOUT';}this.active.delete(id);});
  this.active.set(id,{controller,job});
 }
 async connect(id:IntegrationId){
  if(providers[id].mode!=='api')return this.start(id);
  this.begin(id,signal=>(this.options.setup??localIntegrationSetup)({id,secrets:this.options.secrets,signal}));
 }
 async cancel(id:IntegrationId){this.active.get(id)?.controller.abort();}
 /** A successful report refresh (RRF-07) answers every import's «Звіт потребує перерахунку». */
 reportRefreshed(){for(const status of this.statuses.values())status.report='unchanged';}
 async close(){const jobs=[...this.active.values()];for(const job of jobs)job.controller.abort();await Promise.allSettled(jobs.map(job=>job.job));await this.browser.close();}
 async start(id:IntegrationId){
  if(providers[id].mode==='api'&&!await this.options.secrets.has(credentialAccount(id)))throw new Error('INTEGRATION_AUTH_REQUIRED');
  this.begin(id,async signal=>{
   const status=this.statuses.get(id)!,consume=async(filename:string,bytes:Buffer)=>{await this.accept(id,filename,bytes,signal);};
   if(['erste','privat-personal','wise','revolut','zen'].includes(id)&&!this.options.setup){
    const today=(this.options.transport?.now?.()??new Date()).toISOString().slice(0,10);
    const coverage=await this.options.database.all<{id:string;day:string|null;month:string|null}>(`SELECT a.id,COALESCE((SELECT MAX(substr(e.occurred_at,1,10)) FROM ledger_entries e WHERE e.account_id=a.id AND substr(e.occurred_at,1,10)<=? AND (?<>'erste' OR EXISTS(SELECT 1 FROM transaction_evidence t JOIN source_records s ON s.id=t.source_record_id JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts i ON i.id=b.artifact_id WHERE t.ledger_entry_id=e.id AND i.parser_kind='erste_personal' AND i.parser_version='erste-personal@1'))),(SELECT MAX(substr(b.observed_at,1,10)) FROM balance_snapshots b WHERE b.account_id=a.id AND substr(b.observed_at,1,10)<=?),(SELECT MIN(substr(e.occurred_at,1,10)) FROM ledger_entries e WHERE e.account_id=a.id AND substr(e.occurred_at,1,10)<=?)) AS day,(SELECT MAX(f.period) FROM manual_position_series m JOIN manual_position_facts f ON f.series_id=m.id WHERE m.account_id=a.id AND f.period<=substr(?,1,7)) AS month FROM accounts a JOIN providers p ON p.id=a.provider_id WHERE p.code=? AND a.owner_scope='PERSONAL'`,[today,id,today,today,today,providers[id].provider]);
    if(!coverage.length||coverage.some(c=>!c.day&&!c.month))throw new Error('INTEGRATION_HISTORY_REQUIRED');
    if(id==='zen'){
     const currencies=await this.options.database.all<{currency:string}>("SELECT a.currency FROM accounts a JOIN providers p ON p.id=a.provider_id WHERE p.code='zen' AND a.owner_scope='PERSONAL'");
     if(coverage.length!==1||currencies.length!==1||currencies[0]!.currency!=='EUR')throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');
    }
    const overlapFrom=coverage.map(c=>c.day?new Date(Date.parse(c.day)-7*86400_000).toISOString().slice(0,10):c.month+'-01').sort()[0]!;
    const from=id==='revolut'?overlapFrom.slice(0,7)+'-01':overlapFrom;
    status.progress={phase:'opening',completed:0,total:null};
    const covered=new Set<string>();let displayed:{text:string;at:Date}|undefined;
    await this.browser.acquire({id:id as 'erste'|'privat-personal'|'wise'|'revolut'|'zen',from,to:today,signal,...(id==='erste'?{balance:(text:string)=>{displayed??={text,at:this.options.transport?.now?.()??new Date()};}}:{}),consume:async(filename,bytes)=>{for(const account of await this.accept(id,filename,bytes,signal,{from,to:today}))covered.add(account);},state:state=>{status.state=state==='exporting'||state==='preparing'?'running':'waiting';status.code=state==='mail_login'?'INTEGRATION_MAIL_AUTH_REQUIRED':state==='preparing'?'INTEGRATION_ZEN_PREPARING':undefined;status.progress={phase:state==='exporting'||state==='preparing'?'exporting':'authenticating',completed:0,total:null};},detail:value=>{status.detail=value;}});
    if(coverage.some(account=>!covered.has(account.id)))throw new Error('INTEGRATION_ACCOUNT_COVERAGE_INCOMPLETE');
    if(id==='erste'){
     // CAP-08: the balance George displayed, stored only after this run's verified import and only for one covered account.
     const observed=pageBalanceToStore(displayed,covered);status.balanceObserved=observed!==null;
     if(observed)await this.write(()=>recordBankPageBalance(this.options.database,{...observed,currency:'EUR',provider:'erste'}),signal);
    }
   }else if(providers[id].mode!=='api')await (this.options.setup??localIntegrationSetup)({id,secrets:this.options.secrets,signal,consume});
   else{
   status.state='running';status.progress={phase:'acquiring',completed:0,total:null};const secret=await this.options.secrets.get(credentialAccount(id));let bytes:Buffer|undefined;
    try{
     const credentials=validateCredentials(id,JSON.parse(secret.toString('utf8')));
     if(id==='ibkr'){bytes=await this.api.ibkr(credentials,signal);signal.throwIfAborted();await this.write(async()=>{await (this.options.importFlex??(async()=>{throw new Error('INTEGRATION_FLEX_UNAVAILABLE');}))(bytes!);},signal);status.files++;status.verified=true;}
     else{const resolve=(iban:string,currency:string)=>this.resolve(id,iban,currency);bytes=id==='monobank'?await this.api.monobank(credentials,resolve,signal):await this.api.privat(credentials,resolve,signal);await consume('acquisition.json',bytes);}
    }finally{secret.fill(0);bytes?.fill(0);}
   }
   if(!status.files&&!signal.aborted)throw new Error('INTEGRATION_NO_FILES');
  });
 }
 private write<T>(operation:()=>Promise<T>,signal:AbortSignal){
  const job=this.writeTail.then(async()=>{
   signal.throwIfAborted();if(this.options.busy?.())throw new Error('INTEGRATION_BUSY');this.writing=true;
   try{return await (this.options.serialize??(async fn=>fn()))(()=>{signal.throwIfAborted();return operation();});}finally{this.writing=false;}
  });
  this.writeTail=job.then(()=>undefined,()=>undefined);return job;
 }
 private async resolve(id:IntegrationId,iban:string,currency:string){
  const key=await this.options.secrets.get('database-key'),identifierKey=deriveIdentifierHmacKey(key);
  try{
   const accounts=await this.options.database.all<{id:string;date:string|null}>(`SELECT a.id,(SELECT MAX(substr(e.occurred_at,1,10)) FROM ledger_entries e WHERE e.account_id=a.id) AS date FROM accounts a JOIN providers p ON p.id=a.provider_id WHERE p.code=? AND a.identifier_hmac=? AND a.currency=? AND a.owner_scope=?`,[providers[id].provider,hmacIdentifier(iban,identifierKey),currency,id==='privat-fop'?'SOLE_PROPRIETOR':'PERSONAL']);
   if(accounts.length>1)throw new Error('INTEGRATION_ACCOUNT_AMBIGUOUS');if(!accounts.length)return null;
   const today=this.options.transport?.now?.()??new Date(),earliest=new Date(today.getTime()-30*86400_000).toISOString().slice(0,10);
   if(!accounts[0]!.date||accounts[0]!.date!<earliest)this.statuses.get(id)!.code='INTEGRATION_WINDOW_ONLY';
   const overlap=accounts[0]!.date?new Date(Date.parse(accounts[0]!.date!)-7*86400_000).toISOString().slice(0,10):earliest;
   return [earliest,overlap].sort().at(-1)!;
  }finally{key.fill(0);identifierKey.fill(0);}
 }
 private async validateErsteWindow(bytes:Buffer,ids:string[],window:{from:string;to:string}){
  const key=await this.options.secrets.get('database-key'),identifierKey=deriveIdentifierHmacKey(key);
  try{
   const adapter=new ErsteGeorgeStatementAdapter({identifierKey}),parsed=adapter.parse(bytes),ownership=new Map<string,OwnershipTarget>();
   for(const identity of adapter.discoverAccounts(parsed)){
    const found=await this.options.database.all<{id:string}>("SELECT a.id FROM accounts a JOIN providers p ON p.id=a.provider_id WHERE p.code='erste' AND a.owner_scope='PERSONAL' AND a.currency='EUR' AND a.identifier_hmac=?",[identity.identifierHash]);
    if(found.length!==1||!ids.includes(found[0]!.id))throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');
    ownership.set(identity.identifierHash,{accountId:found[0]!.id,ownerScope:'PERSONAL'});
   }
   const rows=adapter.normalize(parsed,{ownership,mappingComplete:true}).rows;
   if(rows.some(r=>r.state!=='posted'))throw new Error('INTEGRATION_EXPORT_COVERAGE_INCOMPLETE');
   const observed=new Map<string,number>(),signature=(account:string,day:string,amount:string,currency:string)=>JSON.stringify([account,day,amount,currency]);
   for(const row of rows)for(const o of row.observations){
    const day=o.occurredAt.slice(0,10);if(day<window.from||day>window.to)throw new Error('INTEGRATION_EXPORT_COVERAGE_INCOMPLETE');
    const k=signature(o.accountId,day,o.amountMinor.toString(),o.currency);observed.set(k,(observed.get(k)??0)+1);
   }
   for(const account of ids){
    const prior=await this.options.database.all<{day:string;amount:string;currency:string}>("SELECT substr(occurred_at,1,10) AS day,CAST(amount_minor AS TEXT) AS amount,currency FROM ledger_entries WHERE account_id=? AND substr(occurred_at,1,10) BETWEEN ? AND ?",[account,window.from,window.to]);
    for(const p of prior){const k=signature(account,p.day,p.amount,p.currency),remaining=observed.get(k)??0;if(!remaining)throw new Error('INTEGRATION_EXPORT_COVERAGE_INCOMPLETE');observed.set(k,remaining-1);}
   }
  }finally{key.fill(0);identifierKey.fill(0);}
 }
 /** SYN-10: counts only — cards in a rejected personal-Privat file and how many are known personal cards. */
 private async privatCards(bytes:Buffer){
  const key=await this.options.secrets.get('database-key'),identifierKey=deriveIdentifierHmacKey(key);
  try{
   const adapter=new PrivatPersonalStatementAdapter({identifierKey}),cards=adapter.discoverInstruments(adapter.parse(bytes));let known=0;
   for(const card of cards)if((await this.options.database.all("SELECT i.id FROM account_instruments i JOIN accounts a ON a.id=i.account_id JOIN providers p ON p.id=a.provider_id WHERE p.code='privatbank' AND a.owner_scope='PERSONAL' AND i.identifier_hmac=?",[card.identifierHash])).length===1)known++;
   return `cards-${cards.length}-known-${known}`;
  }catch{return 'cards-unreadable';}finally{key.fill(0);identifierKey.fill(0);}
 }
 /** SYN-10: counts only — why stored entries of a day/description group are missing from a received personal-Privat source. */
 private async privatOverlapShape(observations:{accountId:string;occurredAt:string;currency:string;description?:string;amountMinor:bigint}[]){
  const day=(value:string,shift:number)=>new Date(Date.parse(`${value.slice(0,10)}T00:00:00Z`)+shift*86_400_000).toISOString().slice(0,10);
  const counts={missing:0,adjacent:0,otherText:0,amountOnly:0,absent:0,nearMidnight:0,duplicateStored:0};
  for(const accountId of new Set(observations.map(o=>o.accountId))){
   const own=observations.filter(o=>o.accountId===accountId),days=[...new Set(own.map(o=>o.occurredAt.slice(0,10)))].sort();if(!days.length)continue;
   const prior=await this.options.database.all<{id:string;at:string;amount:string;currency:string;text:string|null}>("SELECT id,occurred_at AS at,CAST(amount_minor AS TEXT) AS amount,currency,trim(private_description) AS text FROM ledger_entries WHERE account_id=? AND substr(occurred_at,1,10) BETWEEN ? AND ?",[accountId,days[0]!,days.at(-1)!]);
   const groups=new Map<string,typeof prior>();for(const entry of prior){if(!entry.text)continue;const k=JSON.stringify([entry.at.slice(0,10),entry.currency,entry.text]);groups.set(k,[...(groups.get(k)??[]),entry]);}
   for(const [k,entries] of groups){
    const [d,currency,text]=JSON.parse(k) as [string,string,string],group=own.filter(o=>o.occurredAt.slice(0,10)===d&&o.currency===currency&&o.description?.trim()===text);if(!group.length)continue;
    const left=new Map<string,number>();for(const o of group)left.set(o.amountMinor.toString(),(left.get(o.amountMinor.toString())??0)+1);
    for(const entry of entries){const n=left.get(entry.amount)??0;if(n){left.set(entry.amount,n-1);continue;}
     counts.missing++;if(entries.filter(e=>e.amount===entry.amount).length>1)counts.duplicateStored++;
     const hour=Number(entry.at.slice(11,13));if(entry.at.length>=13&&(hour<2||hour>=22))counts.nearMidnight++;
     const same=(o:typeof own[number])=>o.amountMinor.toString()===entry.amount&&o.currency===currency;
     if(own.some(o=>same(o)&&o.description?.trim()===text&&[day(d,-1),day(d,1)].includes(o.occurredAt.slice(0,10))))counts.adjacent++;
     else if(own.some(o=>same(o)&&o.occurredAt.slice(0,10)===d))counts.otherText++;
     else if(group.length)counts.amountOnly++;
     else counts.absent++;
    }
   }
  }
  return `overlap:${Object.entries(counts).map(([name,value])=>`${name}-${value}`).join(':')}`;
 }
 private async validatePrivatWindow(bytes:Buffer,ids:string[],window?:{from:string;to:string}){
  const key=await this.options.secrets.get('database-key'),identifierKey=deriveIdentifierHmacKey(key);
  try{
   const adapter=new PrivatPersonalStatementAdapter({identifierKey}),parsed=adapter.parse(bytes),ownership=new Map<string,OwnershipTarget>();
   for(const identity of adapter.discoverInstruments(parsed)){
    const found=await this.options.database.all<{accountId:string;instrumentId:string}>("SELECT a.id AS accountId,i.id AS instrumentId FROM account_instruments i JOIN accounts a ON a.id=i.account_id JOIN providers p ON p.id=a.provider_id WHERE p.code='privatbank' AND a.owner_scope='PERSONAL' AND i.identifier_hmac=?",[identity.identifierHash]);
    if(found.length!==1||!ids.includes(found[0]!.accountId)){this.statuses.get('privat-personal')!.detail=`window:${await this.privatCards(bytes)}`;throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');}
    ownership.set(identity.identifierHash,{...found[0]!,ownerScope:'PERSONAL'});
   }
   const rows=adapter.normalize(parsed,{ownership,mappingComplete:true}).rows,observations=rows.flatMap(row=>row.observations);
   const bounds=window&&privatStatementWindow(window,observations.map(o=>o.occurredAt.slice(0,10)));
   if(rows.some(row=>row.state!=='posted')||bounds&&!bounds.accepted)throw new Error('INTEGRATION_EXPORT_COVERAGE_INCOMPLETE');
   let settled=new Map<string,string>(),netted=new Set<string>();
   try{const overlap=await validatePrivatPersonalOverlap(this.options.database,observations,{settle:true});settled=new Map(overlap.settlements.map(s=>[s.entryId,s.observation.amountMinor.toString()]));netted=new Set(overlap.netted.map(n=>n.entryId));}catch(error){if(error instanceof Error&&error.message==='STATEMENT_SOURCE_OVERLAP_UNRESOLVED')this.statuses.get('privat-personal')!.detail=`${await this.privatOverlapShape(observations)}:${String((error as {reason?:unknown}).reason??'unknown')}`;throw error;}
   if(window)for(const accountId of ids){
    const signature=(day:string,amount:string,currency:string)=>JSON.stringify([day,amount,currency]),counts=new Map<string,number>();
    for(const observation of observations.filter(o=>o.accountId===accountId)){const k=signature(observation.occurredAt.slice(0,10),observation.amountMinor.toString(),observation.currency);counts.set(k,(counts.get(k)??0)+1);}
    const prior=await this.options.database.all<{id:string;day:string;amount:string;currency:string}>("SELECT id,substr(occurred_at,1,10) AS day,CAST(amount_minor AS TEXT) AS amount,currency FROM ledger_entries WHERE account_id=? AND substr(occurred_at,1,10) BETWEEN ? AND ?",[accountId,bounds!.from,window.to]);
    for(const row of prior){if(netted.has(row.id))continue;const k=signature(row.day,settled.get(row.id)??row.amount,row.currency),n=counts.get(k)??0;if(!n)throw new Error('INTEGRATION_EXPORT_COVERAGE_INCOMPLETE');counts.set(k,n-1);}
   }
  }finally{identifierKey.fill(0);key.fill(0);}
 }
 private async validateBoundWindow(provider:'wise'|'revolut',bytes:Buffer,ids:string[],window:{from:string;to:string}){
  const key=await this.options.secrets.get('database-key'),identifierKey=deriveIdentifierHmacKey(key);
  try{
   const bindings=await this.options.database.all<{id:string;accountId:string;identifier:string}>("SELECT m.id,a.id AS accountId,a.identifier_hmac AS identifier FROM manual_position_series m JOIN accounts a ON a.id=m.account_id JOIN providers p ON p.id=a.provider_id WHERE m.provider_code=? AND p.code=? AND m.currency='EUR' AND a.currency='EUR' AND m.position_kind='bank' AND a.owner_scope='PERSONAL'",[provider,provider]);
   if(bindings.length!==1||ids.length!==1||ids[0]!==bindings[0]!.accountId)throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');
   const binding=bindings[0]!,options={identifierKey,accountIdentifier:`${provider}-local-user-binding:${binding.id}`};
   if(hmacIdentifier(options.accountIdentifier,identifierKey)!==binding.identifier)throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');
   const adapter=provider==='wise'?new WiseStatementAdapter(options):new RevolutStatementAdapter(options);
   const result=adapter.normalize(adapter.parse(bytes) as never,{ownership:new Map([[binding.identifier,{accountId:binding.accountId,ownerScope:'PERSONAL'}]]),mappingComplete:true}),check=adapter.reconcile(result);
   const observations=result.rows.flatMap(row=>row.observations);
   if(!observations.length||result.rows.some(row=>row.state==='rejected'||row.state==='unresolved')||check.issues.length||observations.some(o=>o.currency!=='EUR'||o.occurredAt.slice(0,10)<window.from||o.occurredAt.slice(0,10)>window.to))throw new Error('INTEGRATION_EXPORT_COVERAGE_INCOMPLETE');
   if(provider==='revolut'){
    const candidates=await this.options.database.all<{id:string;occurredAt:string;amountMinor:string;balanceMinor:string}>(`SELECT DISTINCT e.id,e.occurred_at AS occurredAt,CAST(e.amount_minor AS TEXT) AS amountMinor,json_extract(s.source_metadata_json,'$.balanceMinor') AS balanceMinor FROM ledger_entries e JOIN transaction_evidence t ON t.ledger_entry_id=e.id JOIN source_records s ON s.id=t.source_record_id JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts a ON a.id=b.artifact_id WHERE e.account_id=? AND a.parser_kind='revolut_personal' AND a.parser_version IN ('revolut-personal@1','revolut-consolidated@1') AND json_extract(s.source_metadata_json,'$.balanceMinor') IS NOT NULL`,[binding.accountId]);
    try{alignConsolidatedOverlaps(result,candidates);}catch(error){throw new Error(error instanceof Error&&error.message==='REVOLUT_CONSOLIDATED_OVERLAP_UNRESOLVED'?'STATEMENT_SOURCE_OVERLAP_UNRESOLVED':'STATEMENT_PROCESSING_CONFLICT');}
   }else try{alignWiseReferenceTimes(result,await wiseReferenceCandidates(this.options.database,binding.accountId));}catch{throw new Error('STATEMENT_PROCESSING_CONFLICT');}
   const signature=(day:string,amount:string,currency:string)=>JSON.stringify([day,amount,currency]),counts=new Map<string,number>();
   for(const observation of observations){const identity=signature(observation.occurredAt.slice(0,10),observation.amountMinor.toString(),observation.currency);counts.set(identity,(counts.get(identity)??0)+1);}
   const prior=await this.options.database.all<{day:string;amount:string;currency:string}>("SELECT substr(occurred_at,1,10) AS day,CAST(amount_minor AS TEXT) AS amount,currency FROM ledger_entries WHERE account_id=? AND substr(occurred_at,1,10) BETWEEN ? AND ?",[binding.accountId,window.from,window.to]);
   for(const row of prior){const identity=signature(row.day,row.amount,row.currency),remaining=counts.get(identity)??0;if(!remaining)throw new Error('INTEGRATION_EXPORT_COVERAGE_INCOMPLETE');counts.set(identity,remaining-1);}
  }finally{identifierKey.fill(0);key.fill(0);}
 }
 private async validateZenWindow(bytes:Buffer,ids:string[],window:{from:string;to:string}){
  const key=await this.options.secrets.get('database-key'),identifierKey=deriveIdentifierHmacKey(key);
  try{
   const adapter=new ZenStatementAdapter({identifierKey}),parsed=adapter.parse(bytes),identity=adapter.discoverAccounts(parsed)[0]!;
   const found=await this.options.database.all<{id:string}>("SELECT a.id FROM accounts a JOIN providers p ON p.id=a.provider_id WHERE p.code='zen' AND a.owner_scope='PERSONAL' AND a.currency='EUR' AND a.identifier_hmac=?",[identity.identifierHash]);
   if(found.length!==1||ids.length!==1||ids[0]!==found[0]!.id)throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');
   const account=found[0]!.id,result=adapter.normalize(parsed,{ownership:new Map([[identity.identifierHash,{accountId:account,ownerScope:'PERSONAL'}]]),mappingComplete:true}),check=adapter.reconcile(result);
   if(parsed.from.slice(0,10)!==window.from||parsed.to.slice(0,10)!==window.to||result.rows.some(row=>row.state!=='posted')||check.issues.length||!result.rows.length&&(parsed.opening!==parsed.closing||parsed.income!==0n||parsed.outcome!==0n))throw new Error('INTEGRATION_EXPORT_COVERAGE_INCOMPLETE');
   const signature=(day:string,amount:string,currency:string)=>JSON.stringify([day,amount,currency]),descriptions=new Map<string,string[]>();
   for(const row of result.rows)for(const observation of row.observations){const k=signature(observation.occurredAt.slice(0,10),observation.amountMinor.toString(),observation.currency),list=descriptions.get(k)??[];list.push(observation.description??'');descriptions.set(k,list);}
   const prior=await this.options.database.all<{day:string;amount:string;currency:string;description:string|null}>("SELECT substr(occurred_at,1,10) AS day,CAST(amount_minor AS TEXT) AS amount,currency,private_description AS description FROM ledger_entries WHERE account_id=? AND substr(occurred_at,1,10) BETWEEN ? AND ? ORDER BY rowid",[account,window.from,window.to]);
   for(const row of prior){
    const k=signature(row.day,row.amount,row.currency),list=descriptions.get(k);if(!list?.length)throw new Error('INTEGRATION_EXPORT_COVERAGE_INCOMPLETE');
    // The reference-free repository consumes equal observations in this order.
    if(list.shift()!==(row.description??''))throw new Error('STATEMENT_SOURCE_OVERLAP_UNRESOLVED');
   }
  }finally{identifierKey.fill(0);key.fill(0);}
 }
 private async accept(id:IntegrationId,filename:string,bytes:Buffer,signal:AbortSignal,window?:{from:string;to:string}){
  const status=this.statuses.get(id)!;signal.throwIfAborted();status.state='running';status.progress={phase:'queued',completed:0,total:null};
  const ids=await this.write(()=>(this.options.withStatements??(async fn=>fn(this.options.statements)))(async statements=>{
   status.progress={phase:'checking',completed:0,total:null};
   const current=await statements.read();let detected=await statements.detect({filename},bytes);
   if(id==='privat-personal'&&window&&detected.status==='ambiguous'&&await statements.bindPrivatCards?.(bytes))detected=await statements.detect({filename},bytes);
   const ids=detected.accountIds??(detected.accountId?[detected.accountId]:[]);
   if(detected.status!=='matched'||!ids.length||ids.some(accountId=>{const a=current.accounts.find(a=>a.id===accountId);return !a||a.provider!==providers[id].provider||a.scope!==(id==='privat-fop'?'SOLE_PROPRIETOR':'PERSONAL');})){if(id==='privat-personal')status.detail=`detect-${detected.status}:${await this.privatCards(bytes)}`;throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');}
   if(id==='erste'&&window)await this.validateErsteWindow(bytes,ids,window);
   if(id==='privat-personal')await this.validatePrivatWindow(bytes,ids,window);
   if((id==='wise'||id==='revolut')&&window)await this.validateBoundWindow(id,bytes,ids,window);
   if(id==='zen'&&window)await this.validateZenWindow(bytes,ids,window);
   signal.throwIfAborted();const saved=await statements.save({filename,revision:current.revision},bytes);
   if(!statements.process)throw new Error('STATEMENT_PROCESSING_UNSUPPORTED');
   // Once the verified import starts, cancellation waits for its atomic commit/rollback.
   const result=await statements.process(saved.receipt.artifactId,progress=>{if(progress.phase!=='complete')status.progress={phase:progress.phase,completed:progress.completed,total:progress.total};});
   if(result.status!=='complete')throw new Error(result.error??'STATEMENT_PROCESSING_FAILED');
   status.files++;status.verified=(status.files===1||status.verified)&&result.warnings===0&&status.code!=='INTEGRATION_WINDOW_ONLY';
   if(result.created)status.report='refresh_required';if(result.warnings)status.code='INTEGRATION_IMPORT_WARNINGS';
   return ids;
  }),signal);
  const automatic=providers[id].mode==='browser'&&!this.options.setup;
  status.state=automatic?'running':'waiting';status.progress=automatic?{phase:'exporting',completed:0,total:null}:undefined;return ids;
 }
}
export {importFlexStatement};
export function createHostIntegrations(input:{database:EncryptedDatabase;secrets:SecretStore;statements:AccountStatementSource;directory:string;copyDirectory:string;openDatabase:(path:string,key:Buffer)=>Promise<EncryptedDatabase>;busy?:()=>boolean;serialize?:BankIntegrationOptions['serialize']}){
 const worker=async<T>(operation:(db:EncryptedDatabase,key:Buffer,backup:()=>Promise<void>)=>Promise<T>)=>{
  const key=await input.secrets.get('database-key');let db:EncryptedDatabase|undefined;
  try{db=await input.openDatabase(input.database.path,key);const connection=db;return await operation(db,key,()=>backupBeforeStatement({database:connection,directory:join(dirname(connection.path),'backups'),key,openDatabase:input.openDatabase}));}
  finally{key.fill(0);await db?.close();}
 };
 return new BankIntegrations({...input,withStatements:operation=>worker(async(db,key,backup)=>{
  const statements=Object.assign(new AccountStatements({database:db,copyDirectory:input.copyDirectory,backup,identify:bytes=>detectStatementAccount(db,bytes,key)}),{process:(artifactId:string,onProgress:Parameters<typeof processStatement>[0]['onProgress'])=>processStatement({database:db,key,artifactId,backup,onProgress,settleAmounts:true}),bindPrivatCards:async(bytes:Buffer)=>{const identifierKey=deriveIdentifierHmacKey(key);try{return await bindCoListedPrivatCards({database:db,bytes,identifierKey,backup});}finally{identifierKey.fill(0);}}});
  return operation(statements);
 }),recordVerified:(id,at,signal)=>worker(async(database,_key,backup)=>{await backup();await recordSuccessfulCheck(database,id,at,signal);}),importFlex:bytes=>worker((database,_key,backup)=>importFlexStatement({database,bytes,backup}))});
}

export {MacKeychainStore} from '../src/server/secrets/keychain-store';
