import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import type {Server} from 'node:http';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {createWorkspaceServer} from '@/server/workspace/http';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import type {IntegrationStatus} from '@/server/integrations/types';
import type {ReportRefreshResult} from '../../scripts/report-refresh-job';

// Synthetic only (RRF-07): an empty 2090 report and a stub refresh source.
const refreshed:ReportRefreshResult={status:'refreshed',rows:3,months:1,revision:2,previousRevision:1};
describe('owner report refresh route (RRF-07)',()=>{
 let dir:string,db:EncryptedDatabase,server:Server,origin:string,cookie:string,csrf:string,statuses:IntegrationStatus[];
 let release:(()=>void)|null;
 const source={refresh:vi.fn(async():Promise<ReportRefreshResult>=>refreshed)};
 const integrations={read:vi.fn(async()=>statuses),connect:vi.fn(),start:vi.fn(),cancel:vi.fn()};
 async function start(options:{withSource?:boolean;answerAfter?:number}={}){
  const store=new WorkspaceStore(db);
  server=createWorkspaceServer({store,integrations,...(options.withSource===false?{}:{reportRefresh:source}),...(options.answerAfter?{refreshAnswerAfterMs:options.answerAfter}:{}),centers:new FinanceCenters(db),staticDirectory:resolve('src/web'),sourceCurrent:false});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();if(!address||typeof address==='string')throw new Error('TEST_ADDRESS');origin=`http://127.0.0.1:${address.port}`;
  const home=await fetch(origin);cookie=home.headers.getSetCookie()[0]!.split(';')[0]!;csrf=(await(await fetch(origin+'/api/workspace',{headers:{Cookie:cookie}})).json()).csrf;
 }
 beforeEach(async()=>{
  statuses=[{id:'monobank',mode:'api',state:'complete',verified:true,files:1,report:'refresh_required'}];release=null;source.refresh.mockReset();source.refresh.mockResolvedValue(refreshed);integrations.start.mockClear();
  dir=await mkdtemp(join(tmpdir(),'moneywave-report-refresh-http-'));db=await openEncryptedDatabase(join(dir,'synthetic.db'),Buffer.alloc(32,41));await applyMigrations(db);
  await new WorkspaceStore(db).seed(reportSchema.parse({version:1,coverage:{start:'2090-04-01',end:'2090-04-30',generatedAt:'2090-05-01T00:00:00.000Z'},ledgerDigest:'synthetic',sources:[],rows:[],months:[],plan:{},collections:[],costRows:[]}));
 });
 afterEach(async()=>{release?.();await new Promise<void>(r=>server.close(()=>r()));await db.close();await rm(dir,{recursive:true,force:true});});
 const get=async()=>(await fetch(origin+'/api/report-refresh',{headers:{Cookie:cookie}})).json();
 const post=(value:unknown={},headers:Record<string,string>={})=>fetch(origin+'/api/report-refresh',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Moneywave-Csrf':csrf,...headers},body:JSON.stringify(value)});

 it('rejects missing session, origin, CSRF and any caller input before starting a refresh',async()=>{
  await start();
  expect((await fetch(origin+'/api/report-refresh')).status).toBe(401);
  expect((await post({}, {Cookie:''})).status).toBe(401);
  expect((await post({}, {Origin:'https://evil.invalid'})).status).toBe(403);
  expect((await post({}, {'X-Moneywave-Csrf':''})).status).toBe(403);
  expect((await post({commit:true})).status).toBe(400);
  expect(source.refresh).not.toHaveBeenCalled();
 });
 it('offers the button only while the report is stale, refreshes once and clears the state',async()=>{
  await start();
  expect(await get()).toEqual({required:true,running:false});
  const response=await post();expect(response.status).toBe(200);expect(await response.json()).toEqual({reportRefresh:refreshed});
  statuses=[{...statuses[0]!,report:'unchanged'}];
  expect(await get()).toEqual({required:false,running:false});expect(source.refresh).toHaveBeenCalledTimes(1);
 });
 it('has no button without a refresh source',async()=>{
  await start({withSource:false});
  expect(await get()).toEqual({required:false,running:false});expect((await post()).status).toBe(503);
 });
 it('refuses while an import is waiting, running or being uploaded',async()=>{
  await start();
  for(const state of ['waiting','running'] as const){
   statuses=[{id:'erste',mode:'browser',state,verified:false,files:0,report:'unchanged'}];
   const response=await post();expect(response.status).toBe(409);expect(await response.json()).toEqual({error:'REPORT_REFRESH_BUSY'});
  }
  expect(source.refresh).not.toHaveBeenCalled();
 });
 it('answers a long run with pending, blocks imports and edits meanwhile, joins repeats and hands over the result',async()=>{
  source.refresh.mockImplementation(()=>new Promise(resolve=>{release=()=>resolve(refreshed);}));
  await start({answerAfter:30});
  const first=await post();expect(first.status).toBe(202);expect(await first.json()).toEqual({pending:true});
  expect(await get()).toEqual({required:true,running:true});
  expect((await post()).status).toBe(202);expect(source.refresh).toHaveBeenCalledTimes(1);
  const change=await fetch(origin+'/api/change',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Moneywave-Csrf':csrf},body:'{}'});
  expect(change.status).toBe(409);expect(await change.json()).toEqual({error:'REPORT_REFRESH_BUSY'});
  expect((await fetch(origin+'/api/account-integrations/start',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Moneywave-Csrf':csrf},body:'{"id":"monobank"}'})).status).toBe(409);
  expect(integrations.start).not.toHaveBeenCalled();
  release!();
  await vi.waitFor(async()=>{const done=await post();expect(done.status).toBe(200);expect(await done.json()).toEqual({reportRefresh:refreshed});});
  expect(source.refresh).toHaveBeenCalledTimes(1);
 });
 it('keeps the button after a failure and reports only a fixed outcome code',async()=>{
  await start();
  source.refresh.mockRejectedValueOnce(new Error('REPORT_REFRESH_REVIEW'));
  let response=await post();expect(response.status).toBe(500);expect(await response.json()).toEqual({error:'REPORT_REFRESH_REVIEW'});
  source.refresh.mockRejectedValueOnce(new Error('REPORT_REFRESH_BUSY'));
  response=await post();expect(response.status).toBe(409);expect(await response.json()).toEqual({error:'REPORT_REFRESH_BUSY'});
  source.refresh.mockRejectedValueOnce(new Error('SYNTHETIC private detail'));
  response=await post();expect(response.status).toBe(500);expect(await response.json()).toEqual({error:'REPORT_REFRESH_FAILED'});
  expect((await get()).required).toBe(true);
 });
});
