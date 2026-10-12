import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {StatementApi,ACQUISITION_LIMIT,type ApiEnvelope} from '@/server/integrations/api';
import {localIntegrationSetup} from '@/server/integrations/setup';
import {providers,type IntegrationId} from '@/server/integrations/types';
import type {SecretStore} from '@/server/secrets/keychain-store';
import {apiStatementAdapter} from '@/server/import/api-statement';
import {hmacIdentifier} from '@/domain/privacy';
import {deriveIdentifierHmacKey} from '@/server/secrets/key-derivation';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {createWorkspaceServer} from '@/server/workspace/http';
import {AccountStatements,backupBeforeStatement,type AccountStatementSource} from '../../scripts/account-statements';
import {detectStatementAccount} from '../../scripts/statement-account-detection';
import {processStatement} from '../../scripts/statement-processing';
import {BankIntegrations} from '../../scripts/bank-integrations';
import {parseFlexNav,importFlexStatement} from '../../scripts/ibkr-flex';
import {brokerageSchema} from '@/server/workspace/brokerage';
import {createHash} from 'node:crypto';
const key=Buffer.alloc(32,67),idKey=deriveIdentifierHmacKey(key),iban='UA003052990000000000000000001',other='UA003052990000000000000000002';
const now=()=>new Date('2090-01-10T10:00:00.000Z');
const monoInfo=()=>({accounts:[{id:'SYNTHETIC',iban,currencyCode:980,balance:1200},{id:'SYNTHETIC-UNKNOWN',iban:other,currencyCode:980,balance:0}]});
const monoRow=(id='SYNTHETIC-1',time=Date.parse('2090-01-09T10:00:00Z')/1000,amount=1200)=>({id,time,amount,operationAmount:amount,currencyCode:980,balance:1200,mcc:4829,description:'SYNTHETIC',hold:false,commissionRate:0,cashbackAmount:0});
const response=(value:unknown)=>new Response(JSON.stringify(value));
const secretStore=():SecretStore=>{const map=new Map<string,Buffer>();return {set:async(a,b)=>{map.set(a,Buffer.from(b));},get:async a=>{const b=map.get(a);if(!b)throw new Error('KEYCHAIN_ITEM_NOT_FOUND');return Buffer.from(b);},has:async a=>map.has(a),delete:async a=>{map.get(a)?.fill(0);map.delete(a);}};};
const envelope=(rows:unknown[]=[],capturedAt=now().toISOString()):ApiEnvelope=>({moneywaveAcquisition:1,provider:'monobank',capturedAt,responses:[{operation:'accounts',body:JSON.stringify(monoInfo())},{operation:'transactions',account:iban,body:JSON.stringify(rows)}]});
describe('bounded official statement APIs',()=>{
 it('requests only a uniquely accepted account, preserves raw bodies and paces monobank',async()=>{
  const fetch=vi.fn(async(url:URL|RequestInfo)=>String(url).endsWith('client-info')?response(monoInfo()):response([monoRow()])),wait=vi.fn(async()=>{});
  const bytes=await new StatementApi({fetch:fetch as typeof globalThis.fetch,wait,now}).monobank({token:'SYNTHETIC-TOKEN'},async a=>a===iban?'2090-01-01':null,new AbortController().signal);
  const data=JSON.parse(bytes.toString()) as ApiEnvelope;expect(data.responses).toHaveLength(2);expect(JSON.parse(data.responses[1]!.body)).toEqual([monoRow()]);expect(wait).toHaveBeenCalledWith(60100,expect.any(AbortSignal));expect(fetch).toHaveBeenCalledTimes(2);expect(fetch.mock.calls.every(c=>String(c[0]).startsWith('https://api.monobank.ua/personal/'))).toBe(true);expect(bytes.toString()).not.toContain('SYNTHETIC-TOKEN');
 });
 it('bounds authentication, response size and retry work',async()=>{
  const resolve=async()=> '2090-01-01',signal=new AbortController().signal;
  await expect(new StatementApi({fetch:vi.fn(async()=>new Response('',{status:401}))}).monobank({token:'SYNTHETIC'},resolve,signal)).rejects.toThrow('INTEGRATION_AUTH_REQUIRED');
  await expect(new StatementApi({fetch:vi.fn(async()=>new Response('{}',{headers:{'Content-Length':String(ACQUISITION_LIMIT+1)}}))}).monobank({token:'SYNTHETIC'},resolve,signal)).rejects.toThrow('INTEGRATION_RESPONSE_TOO_LARGE');
  const fetch=vi.fn(async()=>new Response('',{status:429})),wait=vi.fn(async()=>{});await expect(new StatementApi({fetch,wait}).monobank({token:'SYNTHETIC'},resolve,signal)).rejects.toThrow('INTEGRATION_PROVIDER_FAILED');expect(fetch).toHaveBeenCalledTimes(3);expect(wait).toHaveBeenCalledTimes(2);
 });
 it('paginates Privat with a bounded opaque cursor and refuses loops',async()=>{
  const fetch=vi.fn(async(url:URL|RequestInfo)=>{const u=new URL(String(url));if(u.pathname.endsWith('balance'))return response({status:'SUCCESS',balances:[{acc:iban,currency:'UAH'}],exist_next_page:false});return response({status:'SUCCESS',transactions:[],exist_next_page:!u.searchParams.has('followId'),next_page_id:'SYNTHETIC-CURSOR'});});
  const api=new StatementApi({fetch:fetch as typeof globalThis.fetch,now});const bytes=await api.privat({token:'SYNTHETIC-TOKEN'},async a=>a===iban?'2090-01-01':null,new AbortController().signal);expect(JSON.parse(bytes.toString()).responses).toHaveLength(3);expect(fetch.mock.calls[2]![0].toString()).toContain('followId=SYNTHETIC-CURSOR');
  const loop=new StatementApi({fetch:vi.fn(async()=>response({status:'SUCCESS',balances:[],exist_next_page:true,next_page_id:'SAME'})),now});await expect(loop.privat({token:'SYNTHETIC'},async()=>null,new AbortController().signal)).rejects.toThrow('INTEGRATION_CURSOR_INVALID');
 });
 it('ignores provider-supplied Flex URLs and polls only the fixed endpoint',async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(new Response('<FlexStatementResponse><Status>Success</Status><ReferenceCode>123</ReferenceCode><Url>https://synthetic.invalid/steal</Url></FlexStatementResponse>')).mockResolvedValueOnce(new Response('<FlexStatementResponse><ErrorCode>1019</ErrorCode></FlexStatementResponse>')).mockResolvedValueOnce(new Response('<FlexQueryResponse><FlexStatements/></FlexQueryResponse>'));
  const bytes=await new StatementApi({fetch,wait:async()=>{}}).ibkr({token:'SYNTHETIC-TOKEN',queryId:'456'},new AbortController().signal);expect(bytes.toString()).toContain('FlexQueryResponse');expect(fetch.mock.calls.every(c=>new URL(String(c[0])).hostname==='ndcdyn.interactivebrokers.com')).toBe(true);
 });
});
describe('versioned API normalization',()=>{
 it('keeps Kyiv clock alignment, excludes holds and retains explicit balance evidence',()=>{
  const adapter=apiStatementAdapter('monobank',idKey),bytes=Buffer.from(JSON.stringify(envelope([monoRow(),{...monoRow('SYNTHETIC-HOLD'),hold:true}])));
  const result=adapter.normalize(bytes,{ownership:new Map([[hmacIdentifier(iban,idKey),{accountId:'SYNTHETIC',ownerScope:'PERSONAL'}]]),mappingComplete:true});
  expect(result.rows.map(r=>r.state)).toEqual(['posted','non_posted','non_posted']);expect(result.rows[0]!.observations[0]).toMatchObject({amountMinor:1200n,occurredAt:'2090-01-09T12:00:00',providerReference:'SYNTHETIC-1'});expect(result.rows[2]!.balances?.[0]).toMatchObject({amountMinor:1200n,observedAt:'2090-01-10T12:00:00'});
  expect(adapter.normalize(Buffer.from(JSON.stringify(envelope())),{ownership:new Map(),mappingComplete:false}).rows).toHaveLength(1);
  const foreign=adapter.normalize(Buffer.from(JSON.stringify(envelope([{...monoRow(),currencyCode:203,operationAmount:2345}]))),{ownership:new Map([[hmacIdentifier(iban,idKey),{accountId:'SYNTHETIC'}]]),mappingComplete:true});expect(foreign.rows[0]!.observations[0]).toMatchObject({currency:'UAH',sourceCurrency:'CZK',sourceAmountMinor:2345n});
 });
 it('accepts legacy Privat account numbers only with matching MFO and the full IBAN account component',()=>{
  const data={moneywaveAcquisition:1,provider:'privatbank',capturedAt:now().toISOString(),responses:[{operation:'balances',body:JSON.stringify({balances:[{acc:iban,currency:'UAH'}]})},{operation:'transactions',account:iban,body:JSON.stringify({transactions:[{AUT_MY_ACC:'1',AUT_MY_MFO:'305299',CCY:'UAH',TRANTYPE:'D',FL_REAL:'r',PR_PR:'r',SUM:'10.00',DATE_TIME_DAT_OD_TIM_P:'09.01.2090 12:00:00',REF:'SYNTHETIC',REFN:'1',OSND:'SYNTHETIC'}]})}]};
  const adapter=apiStatementAdapter('privatbank',idKey),context={ownership:new Map([[hmacIdentifier(iban,idKey),{accountId:'SYNTHETIC'}]]),mappingComplete:true};expect(adapter.normalize(Buffer.from(JSON.stringify(data)),context).rows[0]!.observations[0]!.amountMinor).toBe(-1000n);
  data.responses[1]!.body=data.responses[1]!.body.replace('305299','999999');expect(()=>adapter.normalize(Buffer.from(JSON.stringify(data)),context)).toThrow('STATEMENT_API_ACCOUNT_INVALID');
 });
 it('requires complete source-proven Flex asset buckets and rejects unknown ownership or nonzero unsupported assets',()=>{
  const fields='cash="2.00" stock="3.00" bonds="4.00" total="9.00" options="0" commodities="0" notes="0" interestAccruals="0" softDollars="0" dividendAccruals="0" slbCashCollateral="0" slbDirectSecuritiesBorrowed="0" slbDirectSecuritiesLent="0"';
  const xml=`<FlexQueryResponse><FlexStatements><FlexStatement accountId="U000000"><AccountInformation accountId="U000000" currency="USD"/><EquitySummaryInBase><EquitySummaryByReportDateInBase accountId="U000000" reportDate="20900109" ${fields}/></EquitySummaryInBase></FlexStatement></FlexStatements></FlexQueryResponse>`;
  expect(parseFlexNav(Buffer.from(xml),'U000000','2090-01-10')[0]).toMatchObject({nav:900,format:'flex'});expect(()=>parseFlexNav(Buffer.from(xml),'U999999','2090-01-10')).toThrow('INTEGRATION_ACCOUNT_UNRECOGNIZED');expect(()=>parseFlexNav(Buffer.from(xml.replace('options="0"','options="1"')),'U000000','2090-01-10')).toThrow('INTEGRATION_FLEX_ASSETS_UNSUPPORTED');
 });
});
describe('protected native setup and selected exports',()=>{
 it('keeps parallel native forms valid in one browser cookie jar',async()=>{
  const controller=new AbortController(),opened:string[]=[],consume=vi.fn(async()=>{});let ready!:()=>void;
  const waiting=new Promise<void>(r=>{ready=r;}),jobs=['erste','wise'].map(id=>localIntegrationSetup({id:id as IntegrationId,secrets:secretStore(),signal:controller.signal,consume,open:async url=>{opened.push(url);if(opened.length===2)ready();}}));
  try{
   await waiting;const pages=await Promise.all(opened.map(async url=>{const page=await fetch(url);return {origin:new URL(url).origin,cookie:page.headers.getSetCookie()[0]!.split(';')[0]!,csrf:/'X-Moneywave-Csrf':'([a-f0-9]+)'/u.exec(await page.text())![1]!};}));
   expect(pages[0]!.cookie.split('=')[0]).not.toBe(pages[1]!.cookie.split('=')[0]);const cookie=pages.map(p=>p.cookie).join('; ');
   for(const page of pages){const headers={Cookie:cookie,Origin:page.origin,'X-Moneywave-Csrf':page.csrf,'Content-Type':'application/octet-stream','X-Moneywave-Filename':'SYNTHETIC.csv'};expect((await fetch(page.origin+'/file',{method:'POST',headers,body:'SYNTHETIC'})).status).toBe(200);expect((await fetch(page.origin+'/finish',{method:'POST',headers})).status).toBe(200);}
   await Promise.all(jobs);expect(consume).toHaveBeenCalledTimes(2);
  }finally{controller.abort();await Promise.allSettled(jobs);}
 });
 it('requires a local session, exact Origin and CSRF; credentials enter only SecretStore',async()=>{
  const secrets=secretStore(),set=vi.spyOn(secrets,'set'),controller=new AbortController();let opened!:string;let ready!:()=>void;const waiting=new Promise<void>(r=>{ready=r;});
  const job=localIntegrationSetup({id:'monobank',secrets,signal:controller.signal,open:async url=>{opened=url;ready();}});await waiting;
  const origin=new URL(opened).origin,page=await fetch(opened),html=await page.text(),cookie=page.headers.getSetCookie()[0]!.split(';')[0]!,csrf=/name="csrf" value="([a-f0-9]+)"/u.exec(html)![1]!;
  expect(page.headers.get('referrer-policy')).toBe('same-origin');
  const request=(headers:Record<string,string>,body:string)=>fetch(origin+'/credentials',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...headers},body});
  expect((await request({Origin:'https://synthetic.invalid',Cookie:cookie},'')).status).toBe(403);expect((await request({Origin:'null',Cookie:cookie},new URLSearchParams({csrf,token:'SYNTHETIC-TOKEN'}).toString())).status).toBe(403);expect((await request({Origin:origin,Cookie:cookie},'csrf=é&token=SYNTHETIC-TOKEN')).status).toBe(400);expect(set).not.toHaveBeenCalled();
  const result=await request({Origin:origin,Cookie:cookie},new URLSearchParams({csrf,token:'SYNTHETIC-TOKEN'}).toString());expect(result.status).toBe(200);expect(await result.text()).not.toContain('SYNTHETIC-TOKEN');await job;expect(set.mock.calls[0]![0]).toBe('integration:monobank');expect((await secrets.get('integration:monobank')).toString()).toContain('SYNTHETIC-TOKEN');
 });
 it.each(['erste','privat-personal','wise','revolut','zen'] as IntegrationId[])('accepts only selected protected export files for %s and waits for batch completion',async id=>{
  const controller=new AbortController(),secrets=secretStore(),consume=vi.fn(async()=>{});let opened!:string,ready!:()=>void;const waiting=new Promise<void>(r=>{ready=r;});let completed=false;
  const job=localIntegrationSetup({id,secrets,signal:controller.signal,consume,open:async url=>{opened=url;ready();}}).then(()=>{completed=true;});await waiting;
  const page=await fetch(opened),html=await page.text(),cookie=page.headers.getSetCookie()[0]!.split(';')[0]!,origin=new URL(opened).origin,csrf=/'X-Moneywave-Csrf':'([a-f0-9]+)'/u.exec(html)![1]!;
  expect(html).toContain('Обрати виписки');expect(html).not.toContain('name="token"');expect(html.includes(providers[id].url)).toBe(id!=='zen');
  const headers={Cookie:cookie,Origin:origin,'X-Moneywave-Csrf':csrf,'X-Moneywave-Filename':'SYNTHETIC.csv','Content-Type':'application/octet-stream'};
  const upload=(overrides:Record<string,string>={},body='SYNTHETIC')=>fetch(origin+'/file',{method:'POST',headers:{...headers,...overrides},body});
  expect((await fetch(origin+'/finish',{method:'POST',headers})).status).toBe(400);
  expect((await upload({Origin:'https://synthetic.invalid'})).status).toBe(403);expect((await upload({Cookie:''})).status).toBe(403);expect((await upload({'X-Moneywave-Csrf':'WRONG'})).status).toBe(400);expect(consume).not.toHaveBeenCalled();
  expect((await upload({'X-Moneywave-Filename':'SYNTHETIC.exe'})).status).toBe(400);expect((await upload({'X-Moneywave-Filename':'..%2FSYNTHETIC.csv'})).status).toBe(400);expect((await upload({},'')).status).toBe(400);
  expect((await upload()).status).toBe(200);expect((await upload({'X-Moneywave-Filename':'SYNTHETIC-2.xlsx'})).status).toBe(200);expect(consume).toHaveBeenCalledTimes(2);expect(completed).toBe(false);
  expect((await fetch(origin+'/finish',{method:'POST',headers:{...headers,'X-Moneywave-Csrf':'WRONG'}})).status).toBe(400);expect(completed).toBe(false);
  expect((await fetch(origin+'/finish',{method:'POST',headers})).status).toBe(200);await job;expect(completed).toBe(true);expect(await secrets.has('integration:'+id)).toBe(false);
 });
 it('retains the job until an in-flight import completes when cancelled and rejects competing uploads',async()=>{
  const controller=new AbortController();let opened!:string,ready!:()=>void,release!:()=>void,entered!:()=>void;const waiting=new Promise<void>(r=>{ready=r;}),blocked=new Promise<void>(r=>{release=r;}),importStarted=new Promise<void>(r=>{entered=r;});
  const consume=vi.fn(async()=>{entered();await blocked;});let completed=false;
  const job=localIntegrationSetup({id:'erste',secrets:secretStore(),signal:controller.signal,consume,open:async url=>{opened=url;ready();}}).catch(error=>{completed=true;expect(error.message).toBe('INTEGRATION_CANCELLED');});await waiting;
  const page=await fetch(opened),html=await page.text(),cookie=page.headers.getSetCookie()[0]!.split(';')[0]!,origin=new URL(opened).origin,csrf=/'X-Moneywave-Csrf':'([a-f0-9]+)'/u.exec(html)![1]!;
  const headers={Cookie:cookie,Origin:origin,'X-Moneywave-Csrf':csrf,'X-Moneywave-Filename':'SYNTHETIC.csv','Content-Type':'application/octet-stream'};
  const uploading=fetch(origin+'/file',{method:'POST',headers,body:'SYNTHETIC'});await importStarted;
  expect((await fetch(origin+'/file',{method:'POST',headers,body:'SYNTHETIC'})).status).toBe(409);controller.abort();await Promise.resolve();expect(completed).toBe(false);
  release();expect((await uploading).status).toBe(200);await job;expect(consume).toHaveBeenCalledTimes(1);
 });
});
describe('existing-account integration and protected web actions',()=>{
 let directory:string,db:EncryptedDatabase,store:WorkspaceStore,archive:AccountStatements,secrets:SecretStore;
 beforeEach(async()=>{
  directory=await mkdtemp(join(await realpath(tmpdir()),'moneywave-integrations-'));db=await openEncryptedDatabase(join(directory,'synthetic.db'),key);await applyMigrations(db);
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-monobank','monobank','SYNTHETIC')");await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('SYNTHETIC','provider-monobank','PERSONAL','current','UAH','SYNTHETIC',?)",[hmacIdentifier(iban,idKey)]);
  store=new WorkspaceStore(db);await store.seed(reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-01-01',generatedAt:now().toISOString()},ledgerDigest:'synthetic',sources:[],rows:[],months:[{month:'2090-01',income:0,tax:0,bank:0,fx:0,grossSpending:0,netSpending:0,partial:false}],plan:{},collections:[]}));
  const backup=()=>backupBeforeStatement({database:db,directory:join(directory,'backups'),key,openDatabase:openEncryptedDatabase});archive=Object.assign(new AccountStatements({database:db,copyDirectory:join(directory,'uploads'),now,backup,identify:bytes=>detectStatementAccount(db,bytes,key)}),{process:(artifactId:string,onProgress:Parameters<typeof processStatement>[0]['onProgress'])=>processStatement({database:db,key,artifactId,backup,onProgress})});
  secrets=secretStore();await secrets.set('database-key',key);await secrets.set('integration:monobank',Buffer.from(JSON.stringify({token:'SYNTHETIC-TOKEN'})));
 });
 afterEach(async()=>{await db.close();await rm(directory,{recursive:true,force:true});});
 it('lets providers wait concurrently, rejects a duplicate job and cancels only the selected provider',async()=>{
  const setup=vi.fn(({signal}:Parameters<typeof localIntegrationSetup>[0])=>new Promise<void>((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('INTEGRATION_CANCELLED')),{once:true}))),integrations=new BankIntegrations({database:db,secrets,statements:archive,directory,setup});
  try{
   await Promise.all([integrations.start('erste'),integrations.start('wise'),integrations.connect('monobank')]);
   await vi.waitFor(()=>expect(setup).toHaveBeenCalledTimes(3));expect((await integrations.read()).filter(s=>s.state==='waiting').map(s=>s.id).sort()).toEqual(['erste','monobank','wise']);
   await expect(integrations.start('erste')).rejects.toThrow('INTEGRATION_BUSY');await integrations.cancel('erste');
   await vi.waitFor(async()=>expect((await integrations.read()).find(s=>s.id==='erste')!.state).toBe('cancelled'));
   expect((await integrations.read()).filter(s=>s.state==='waiting').map(s=>s.id).sort()).toEqual(['monobank','wise']);
  }finally{await integrations.close();}
  expect((await integrations.read()).filter(s=>s.state==='cancelled')).toHaveLength(3);expect(await db.all('SELECT id FROM import_artifacts')).toHaveLength(0);
 });
 it.each([false,true])('serializes concurrent imports and skips cancelled queued work: %s',async cancelQueued=>{
  const current=await archive.read(),calls:string[]=[];let release!:()=>void;
  const blocked=new Promise<void>(r=>{release=r;}),save=vi.fn(async({filename}:{filename:string})=>{calls.push(filename);return {receipt:{artifactId:filename}};}),process=vi.fn(async()=>{await blocked;return {status:'complete',warnings:0,created:0};});
  const statements={read:async()=>({...current,accounts:['wise','revolut'].map(provider=>({...current.accounts[0]!,id:provider,provider}))}),detect:async({filename}:{filename:string})=>({status:'matched',accountId:filename.split('.')[0]}),save,process} as unknown as AccountStatementSource;
  const setup=vi.fn(async({id,consume}:Parameters<typeof localIntegrationSetup>[0])=>{await consume!(id+'.csv',Buffer.from('SYNTHETIC'));}),integrations=new BankIntegrations({database:db,secrets,statements,directory,setup});
  try{
   await integrations.start('wise');await vi.waitFor(()=>expect(process).toHaveBeenCalledTimes(1));expect(integrations.busy).toBe(true);
   await integrations.start('revolut');await vi.waitFor(()=>expect(setup).toHaveBeenCalledTimes(2));expect(calls).toEqual(['wise.csv']);
   if(cancelQueued)await integrations.cancel('revolut');release();
   await vi.waitFor(async()=>expect((await integrations.read()).find(s=>s.id==='wise')!.state).toBe('complete'));
   await vi.waitFor(async()=>expect((await integrations.read()).find(s=>s.id==='revolut')!.state).toBe(cancelQueued?'cancelled':'complete'));
   expect(calls).toEqual(cancelQueued?['wise.csv']:['wise.csv','revolut.csv']);expect(process).toHaveBeenCalledTimes(cancelQueued?1:2);expect(integrations.busy).toBe(false);
  }finally{release();await integrations.close();}
 });
 it('dispatches every browser provider to the existing protected export-file setup',async()=>{
  const setup=vi.fn(async()=>{}),integrations=new BankIntegrations({database:db,secrets,statements:archive,directory:join(directory,'browser'),setup});
  for(const id of ['erste','privat-personal','wise','revolut'] as const){await integrations.start(id);await vi.waitFor(async()=>expect((await integrations.read()).find(s=>s.id===id)!.state).toBe('failed'));expect(setup).toHaveBeenLastCalledWith(expect.objectContaining({id,secrets,signal:expect.any(AbortSignal),consume:expect.any(Function)}));}
  expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(0);expect(await db.all('SELECT id FROM import_artifacts')).toHaveLength(0);await integrations.close();
 });
 it('stops before archive/import if a competing host write begins during acquisition',async()=>{
  let busy=false;const setup=vi.fn(async()=>{}),integrations=new BankIntegrations({database:db,secrets,statements:archive,directory:join(directory,'browser'),busy:()=>busy,setup,transport:{now,wait:async()=>{},fetch:vi.fn(async url=>{if(String(url).endsWith('client-info'))return response(monoInfo());busy=true;return response([monoRow()]);})}});
  await integrations.start('monobank');await vi.waitFor(async()=>expect((await integrations.read()).find(s=>s.id==='monobank')!.state).toBe('failed'));
  expect((await integrations.read()).find(s=>s.id==='monobank')).toMatchObject({code:'INTEGRATION_BUSY',files:0});expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(0);expect(await db.all('SELECT id FROM import_artifacts')).toHaveLength(0);
  await expect(integrations.connect('monobank')).rejects.toThrow('INTEGRATION_BUSY');expect(setup).not.toHaveBeenCalled();await integrations.close();
 });
 it('imports with verified backup/readback, excludes holds, retries without duplicates and fails changed evidence atomically',async()=>{
  let rows=[monoRow(),{...monoRow('SYNTHETIC-HOLD'),hold:true}];const integrations=new BankIntegrations({database:db,secrets,statements:archive,directory:join(directory,'browser'),transport:{now,wait:async()=>{},fetch:vi.fn(async url=>String(url).endsWith('client-info')?response(monoInfo()):response(rows))}}),before=await store.read();
  async function run(){await integrations.start('monobank');await vi.waitFor(async()=>expect((await integrations.read()).find(s=>s.id==='monobank')!.state).toMatch(/complete|failed/u),{timeout:10000});}
  await run();expect((await integrations.read()).find(s=>s.id==='monobank')?.code).toBe('INTEGRATION_WINDOW_ONLY');expect((await integrations.read()).find(s=>s.id==='monobank')).toMatchObject({state:'complete',files:1,report:'refresh_required'});expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(1);expect((await archive.read()).accounts[0]!.dataThrough).toBe('2090-01-10');expect((await store.read()).report).toEqual(before.report);expect((await store.read()).state).toEqual(before.state);
  await run();expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(1);
  rows=[monoRow('SYNTHETIC-1',undefined,1100)];await run();expect((await integrations.read()).find(s=>s.id==='monobank')!.state).toBe('failed');expect((await db.get<{amount:number}>('SELECT amount_minor AS amount FROM ledger_entries'))!.amount).toBe(1200);await integrations.close();
 },20000);
 it('accepts fixed IDs only, protects actions and never includes credentials in web responses',async()=>{
  const integrations={read:vi.fn(async()=>[{id:'monobank',mode:'api',state:'ready',verified:false,files:0,report:'unchanged'}]),connect:vi.fn(async()=>{}),start:vi.fn(async()=>{}),cancel:vi.fn(async()=>{})};
  const server=createWorkspaceServer({store,statements:archive,integrations:integrations as never,centers:new FinanceCenters(db),staticDirectory:resolve('src/web'),sourceCurrent:true});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  try{
   const address=server.address();if(!address||typeof address==='string')throw new Error('SYNTHETIC');const origin=`http://127.0.0.1:${address.port}`,page=await fetch(origin+'/accounts'),cookie=page.headers.getSetCookie()[0]!.split(';')[0]!,workspace=await(await fetch(origin+'/api/workspace',{headers:{Cookie:cookie}})).json();
   const headers={Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Moneywave-Csrf':workspace.csrf};
   expect((await fetch(origin+'/api/account-integrations/start',{method:'POST',headers:{...headers,'X-Moneywave-Csrf':'WRONG'},body:'{"id":"monobank"}'})).status).toBe(403);
   expect((await fetch(origin+'/api/account-integrations/start',{method:'POST',headers,body:'{"id":"monobank","url":"https://synthetic.invalid"}'})).status).toBe(400);expect(integrations.start).not.toHaveBeenCalled();
   const result=await fetch(origin+'/api/account-integrations/start',{method:'POST',headers,body:'{"id":"monobank"}'});expect(result.status).toBe(202);expect(await result.text()).not.toContain('SYNTHETIC-TOKEN');expect(integrations.start).toHaveBeenCalledWith('monobank');
  }finally{await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()));}
 });
 it('requires every selected Privat API identity to be known even for FOP scope',async()=>{
  const knownFop=other,unknownFop='UA003052990000000000000000003';
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-privatbank','privatbank','SYNTHETIC')");await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('SYNTHETIC-FOP','provider-privatbank','SOLE_PROPRIETOR','current','UAH','SYNTHETIC',?)",[hmacIdentifier(knownFop,idKey)]);
  const bytes=Buffer.from(JSON.stringify({moneywaveAcquisition:1,provider:'privatbank',capturedAt:now().toISOString(),responses:[{operation:'balances',body:JSON.stringify({balances:[{acc:knownFop,currency:'UAH'},{acc:unknownFop,currency:'UAH'}]})},...([knownFop,unknownFop].map(account=>({operation:'transactions',account,body:'{"transactions":[]}'})))]}));
  expect(await detectStatementAccount(db,bytes,key)).toMatchObject({status:'ambiguous',accountId:null});await expect(archive.save({filename:'acquisition.json',revision:(await archive.read()).revision},bytes)).rejects.toThrow('STATEMENT_ACCOUNT_AMBIGUOUS');
 });
 it('archives Flex, appends NAV only, preserves report decisions and rejects conflicts without replacing prior observations',async()=>{
  const pdf=Buffer.from('%PDF- SYNTHETIC'),sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
  const brokerage=brokerageSchema.parse({provider:'IBKR',accountKey:'SYNTHETIC',currency:'USD',sourceSha256:sha(pdf),start:'2090-01-01',end:'2090-01-08',observations:[{date:'2090-01-08',precision:'day',source:'owner',nav:900,cash:900,equities:0,fixedIncome:0}],statistics:{twr:0,drawdown:0,beginningNav:900,endingNav:900,mtm:0,netDeposits:0,dividends:0,interest:0,fees:0,other:0,annualReturns:[]},fx:{source:'ECB',evidenceSha256:'a'.repeat(64),rates:[]}});
  await db.run('INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES(?,?,?,?,?,?)',['SYNTHETIC-PDF',sha(pdf),pdf,pdf.length,'ibkr_portfolio_analyst','1']);
  await store.seed({...(await store.read()).report,brokerage},true);const before=await store.read();
  const xml=Buffer.from('<FlexQueryResponse><FlexStatements><FlexStatement accountId="U000000"><AccountInformation accountId="U000000" currency="USD"/><EquitySummaryInBase><EquitySummaryByReportDateInBase accountId="U000000" reportDate="20900109" cash="2.00" stock="3.00" bonds="4.00" total="9.00" options="0" commodities="0" notes="0" interestAccruals="0" softDollars="0" dividendAccruals="0" slbCashCollateral="0" slbDirectSecuritiesBorrowed="0" slbDirectSecuritiesLent="0"/></EquitySummaryInBase></FlexStatement></FlexStatements></FlexQueryResponse>');
  const run=(bytes:Buffer)=>importFlexStatement({database:db,bytes,now,pdfIdentity:async()=> 'U000000',backup:()=>backupBeforeStatement({database:db,directory:join(directory,'backups'),key,openDatabase:openEncryptedDatabase})});
  await run(xml);const after=await store.read();expect(after.report.brokerage!.observations).toHaveLength(2);expect(after.report.brokerage!.statistics).toEqual(before.report.brokerage!.statistics);expect(after.report.brokerage!.sourceSha256).toBe(sha(pdf));expect({...after.report,brokerage:undefined}).toEqual({...before.report,brokerage:undefined});expect(after.state).toEqual(before.state);expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(0);
  await run(xml);expect((await store.read()).revision).toBe(after.revision);
  const unsupported=Buffer.from(xml.toString().replace('options="0"','options="1"'));await expect(run(unsupported)).rejects.toThrow('INTEGRATION_FLEX_ASSETS_UNSUPPORTED');expect((await store.read()).report).toEqual(after.report);expect(await db.get('SELECT id FROM import_artifacts WHERE sha256=?',[sha(unsupported)])).toBeTruthy();
  const conflict=Buffer.from(xml.toString().replace('total="9.00"','total="10.00"').replace('cash="2.00"','cash="3.00"'));await expect(run(conflict)).rejects.toThrow('INTEGRATION_FLEX_CONFLICT');expect((await store.read()).report).toEqual(after.report);
 },20000);
});
