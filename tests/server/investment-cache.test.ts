import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import type {Server} from 'node:http';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {createWorkspaceServer} from '@/server/workspace/http';
import type {InvestmentReferences} from '../../scripts/investment-references';

const fixture=()=>reportSchema.parse({version:2,coverage:{start:'2090-01-01',end:'2090-03-12',generatedAt:'2090-03-12'},ledgerDigest:'synthetic',sources:[],collections:[],plan:{},rows:[],months:['01','02','03'].map(m=>({month:`2090-${m}`,income:50000,tax:0,bank:0,netSpending:0,grossSpending:0,partial:false}))});
const reference=():InvestmentReferences=>({version:1,capturedAt:'2090-03-12T00:00:00Z',digest:'synthetic-reference-1',etf:[{date:'2090-01-01',value:'100'}],fx:[{date:'2090-01-01',value:'1.1'}],hicp:[{date:'2090-01',value:'100'}],sources:{etf:{url:'https://example.com',sha256:'a'.repeat(64)},fx:{url:'https://example.com',sha256:'b'.repeat(64)},hicp:{url:'https://example.com',sha256:'c'.repeat(64)}}});

describe('investment read cache (synthetic only)',()=>{
 let root:string,db:EncryptedDatabase,store:WorkspaceStore,server:Server,origin:string,Cookie:string,day:string,refs:InvestmentReferences;
 const now=()=>new Date(`${day}T12:00:00Z`);
 const get=(cash=false,period='all',poll=false)=>fetch(`${origin}/api/investments?period=${period}${cash?'&cash=1':''}${poll?'&wait=0':''}`,{headers:{Cookie}});
 beforeEach(async()=>{
  day='2090-03-12';refs=reference();root=await mkdtemp(join(tmpdir(),'mw-investment-cache-'));
  db=await openEncryptedDatabase(join(root,'synthetic.db'),Buffer.alloc(32,89));await applyMigrations(db);store=new WorkspaceStore(db,now);await store.seed(fixture());
  server=createWorkspaceServer({store,centers:new FinanceCenters(db,now),now,staticDirectory:resolve('src/web'),sourceCurrent:true,investmentReferences:{read:async()=>refs}});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');
  origin=`http://127.0.0.1:${address.port}`;Cookie=(await fetch(origin)).headers.get('set-cookie')!.split(';')[0];
 });
 afterEach(async()=>{vi.restoreAllMocks();await new Promise<void>(done=>server.close(()=>done()));await db.close();await rm(root,{recursive:true,force:true});});
 it('returns base analytics while cash history is slow and retries a failed enriched run',async()=>{
  let release!:(value:[])=>void;const pending=new Promise<[]>(done=>{release=done;});
  const history=vi.spyOn(FinanceCenters.prototype,'capitalHistory').mockImplementationOnce(()=>pending).mockRejectedValueOnce(new Error('SYNTHETIC_FAILURE'));
  const near=vi.spyOn(store,'nearPerformance');
  const full=get(true);await vi.waitFor(()=>expect(history).toHaveBeenCalledOnce());
  expect((await (await get()).json()).cashPending).toBe(true);release([]);expect((await full).ok).toBe(true);
  // Invalidate the day to exercise failed history followed by recovery with the same base analytics.
  day='2090-03-13';expect((await get(true)).ok).toBe(false);expect((await get(true)).ok).toBe(true);expect(near).toHaveBeenCalledTimes(2);
 });
 it('shares expensive base work across concurrent and progressive reads, preserving exact results',async()=>{
  const near=vi.spyOn(store,'nearPerformance'),revision=await store.revision();
  const [a,b]=await Promise.all([get(),get()]);expect(await a.json()).toEqual(await b.json());
  const first=await (await get()).json(),full=await (await get(true)).json();expect(near).toHaveBeenCalledOnce();
  expect(first.cashPending).toBe(true);expect(full.cashPending).toBe(false);expect(full.nearPerformance).toEqual(first.nearPerformance);expect(full.broker).toEqual(first.broker);
  expect(await store.revision()).toBe(revision);
 });
 it('answers pending polls promptly and returns the same coalesced result when ready',async()=>{
  let release!:()=>void;const gate=new Promise<void>(done=>{release=done;});
  const near=vi.spyOn(store,'nearPerformance').mockImplementationOnce(async()=>{await gate;return null;});
  const first=await get(false,'all',true);expect(first.status).toBe(202);expect(await first.json()).toEqual({pending:true});
  expect((await get(false,'all',true)).status).toBe(202);await vi.waitFor(()=>expect(near).toHaveBeenCalledOnce());release();
  await vi.waitFor(async()=>expect((await get(false,'all',true)).status).toBe(200));expect(near).toHaveBeenCalledOnce();
 });
 it('reports a failed pending job once, then permits a fresh read',async()=>{
  const near=vi.spyOn(store,'nearPerformance').mockRejectedValueOnce(new Error('SYNTHETIC_FAILURE'));
  expect((await get(false,'all',true)).status).toBe(202);
  await vi.waitFor(async()=>expect((await get(false,'all',true)).status).toBe(400));
  expect((await get(false,'all',true)).status).toBe(202);
  await vi.waitFor(async()=>expect((await get(false,'all',true)).status).toBe(200));expect(near).toHaveBeenCalledTimes(2);
 });
 it('invalidates on day, selection, and store changes; reference changes rebuild comparisons only',async()=>{
  const near=vi.spyOn(store,'nearPerformance');await get();await get();expect(near).toHaveBeenCalledTimes(1);
  await get(false,'2090-01');expect(near).toHaveBeenCalledTimes(2);
  refs={...refs,digest:'synthetic-reference-2',capturedAt:'2090-03-12T01:00:00Z'};
  expect((await (await get()).json()).comparisons.capturedAt).toBe(refs.capturedAt);expect(near).toHaveBeenCalledTimes(2);
  day='2090-03-13';await get();expect(near).toHaveBeenCalledTimes(3);
  await store.seed({...fixture(),coverage:{...fixture().coverage,generatedAt:'2090-03-13'}},true);await get();expect(near).toHaveBeenCalledTimes(4);
 });
 it('drops failed base work so the next read recovers',async()=>{
  const near=vi.spyOn(store,'nearPerformance').mockRejectedValueOnce(new Error('SYNTHETIC_FAILURE'));
  expect((await get()).ok).toBe(false);expect((await get()).ok).toBe(true);expect(near).toHaveBeenCalledTimes(2);
 });
 it('rejects a stale in-flight result and recomputes after a data change',async()=>{
  let release!:()=>void;const gate=new Promise<void>(done=>{release=done;});
  const near=vi.spyOn(store,'nearPerformance').mockImplementationOnce(async()=>{await gate;return null;});
  const pending=get();await vi.waitFor(()=>expect(near).toHaveBeenCalledOnce());
  await store.seed({...fixture(),coverage:{...fixture().coverage,generatedAt:'2090-03-13'}},true);release();
  expect((await pending).ok).toBe(false);const result=await (await get()).json();expect(result.revision).toBe(await store.revision());expect(near).toHaveBeenCalledTimes(2);
 });
 it('bounds cached selections rather than retaining arbitrary period reads',async()=>{
  const near=vi.spyOn(store,'nearPerformance');for(const period of ['all','last12','2090','2090-01','2090-02'])expect((await get(false,period)).ok).toBe(true);
  await get();expect(near).toHaveBeenCalledTimes(6);
 });
});
