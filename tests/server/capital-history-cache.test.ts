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

const key=Buffer.alloc(32,91);
const fixture=()=>reportSchema.parse({version:2,coverage:{start:'2090-01-01',end:'2090-01-31',generatedAt:'2090-02-01'},ledgerDigest:'synthetic',sources:[],collections:[],plan:{},rows:[],months:[{month:'2090-01',income:50000,tax:0,bank:0,netSpending:0,grossSpending:0,partial:false}]});
const opening=(db:EncryptedDatabase,date:string,minor:number)=>db.run("INSERT INTO cash_opening_balances(account_id,opening_date,balance_minor,currency,evidence_kind) VALUES('synthetic-cash',?,?,'EUR','user_asserted')",[date,minor]);
type Point={asOf:string;knownMinor:string};

describe('capital history cache (synthetic only)',()=>{
 let root:string,db:EncryptedDatabase,store:WorkspaceStore,day:string,runs:number,fail:boolean,capitals:number,rateReads:number;
 const servers:Server[]=[];
 const now=()=>new Date(`${day}T12:00:00Z`);
 async function start(extra:{warmCapitalHistoryAfterMs?:number;rewarmCapitalHistoryMs?:number}={},pause?:Promise<void>){
  const centers=new FinanceCenters(db,now);
  const counted={capital:async(...args:Parameters<FinanceCenters['capital']>)=>{capitals++;return centers.capital(...args);},capitalHistory:async(...args:Parameters<FinanceCenters['capitalHistory']>)=>{runs++;if(fail)throw new Error('SYNTHETIC_FAILURE');await pause;return centers.capitalHistory(...args);}};
  const server=createWorkspaceServer({store,centers:counted,now,staticDirectory:resolve('src/web'),sourceCurrent:true,fxQuotes:{read:async()=>{rateReads++;return null;},refresh:async()=>{throw new Error('SYNTHETIC_OFFLINE');}},...extra});servers.push(server);
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');
  const origin=`http://127.0.0.1:${address.port}`,Cookie=(await fetch(origin)).headers.get('set-cookie')!.split(';')[0];
  return {period:async()=>(await fetch(origin+'/api/period?period=2090-01',{headers:{Cookie}})).json() as Promise<{currentCapital:{knownNetMinor:string}}>,history:async(poll=false)=>{const response=await fetch(origin+'/api/capital-history'+(poll?'?wait=0':''),{headers:{Cookie}});return {status:response.status,points:response.ok?await response.json() as Point[]:[]};}};
 }
 beforeEach(async()=>{
  day='2090-03-12';runs=0;fail=false;capitals=0;rateReads=0;
  root=await mkdtemp(join(tmpdir(),'moneywave-capital-cache-'));db=await openEncryptedDatabase(join(root,'test.db'),key);await applyMigrations(db);
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('synthetic-provider','cash','SYNTHETIC cash')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES('synthetic-cash','synthetic-provider','PERSONAL','cash','EUR','SYNTHETIC EUR')");
  await opening(db,'2090-01-01',10000);
  store=new WorkspaceStore(db,now);await store.seed(fixture());
 });
 afterEach(async()=>{
  for(const server of servers.splice(0))await new Promise<void>(done=>server.close(()=>done()));
  await db.close();await rm(root,{recursive:true,force:true});
 });

 it('computes once for repeated and concurrent reads of unchanged data',async()=>{
  const {history}=await start();
  const [a,b]=await Promise.all([history(),history()]),c=await history();
  expect(runs).toBe(1);expect(b.points).toEqual(a.points);expect(c.points).toEqual(a.points);
  expect(a.points.at(-1)).toMatchObject({asOf:'2090-03-12',knownMinor:'10000'});
 });
 it('recomputes after a change through the same connection, through another connection and on a new day',async()=>{
  const {history}=await start();
  await history();expect(runs).toBe(1);
  await db.run("UPDATE cash_opening_balances SET balance_minor=12000 WHERE account_id='synthetic-cash'");
  expect((await history()).points.at(-1)?.knownMinor).toBe('12000');expect(runs).toBe(2);
  const other=await openEncryptedDatabase(join(root,'test.db'),key);
  try{await other.run("UPDATE cash_opening_balances SET balance_minor=15000 WHERE account_id='synthetic-cash'");}finally{await other.close();}
  expect((await history()).points.at(-1)?.knownMinor).toBe('15000');expect(runs).toBe(3);
  day='2090-03-13';
  expect((await history()).points.at(-1)?.asOf).toBe('2090-03-13');expect(runs).toBe(4);
  await history();expect(runs).toBe(4);
 });
 it('drops a failed computation instead of caching the failure',async()=>{
  const {history}=await start();fail=true;
  expect((await history()).status).toBe(400);
  fail=false;
  expect((await history()).status).toBe(200);expect(runs).toBe(2);
 });
 it('polls one cold history without holding open a response',async()=>{
  let release!:()=>void;const pause=new Promise<void>(done=>{release=done;}),{history}=await start({},pause);
  expect((await history(true)).status).toBe(202);expect((await history(true)).status).toBe(202);
  await vi.waitFor(()=>expect(runs).toBe(1));release();
  await vi.waitFor(async()=>expect((await history(true)).status).toBe(200));expect(runs).toBe(1);
 });
 it('rejects mixed-version history if evidence changes during a cold computation',async()=>{
  let release!:()=>void;const pause=new Promise<void>(done=>{release=done;}),{history}=await start({},pause);
  const pending=history();await vi.waitFor(()=>expect(runs).toBe(1));
  await db.run("UPDATE cash_opening_balances SET balance_minor=12000 WHERE account_id='synthetic-cash'");release();
  expect((await pending).status).toBe(400);expect((await history()).points.at(-1)?.knownMinor).toBe('12000');expect(runs).toBe(2);
 });
 it('warms the cache when the server starts listening, so the first read reuses it',async()=>{
  const {history}=await start({warmCapitalHistoryAfterMs:0});
  await vi.waitFor(()=>expect(runs).toBe(1));
  expect((await history()).points.at(-1)?.knownMinor).toBe('10000');expect(runs).toBe(1);
 });
 it('keeps a period read per day and store stamp while public rates are read each time',async()=>{
  const {period}=await start();
  const first=await period(),calls=capitals;expect(calls).toBeGreaterThan(0);
  expect(await period()).toEqual(first);expect(capitals).toBe(calls);expect(rateReads).toBe(2);
  await db.run("UPDATE cash_opening_balances SET balance_minor=12000 WHERE account_id='synthetic-cash'");
  expect((await period()).currentCapital.knownNetMinor).not.toBe(first.currentCapital.knownNetMinor);expect(capitals).toBeGreaterThan(calls);
  const changed=capitals;day='2090-03-13';await period();expect(capitals).toBeGreaterThan(changed);
 });
 it('recomputes in the background after a data change and at a new day, before anyone reads',async()=>{
  const {history,period}=await start({warmCapitalHistoryAfterMs:0,rewarmCapitalHistoryMs:20});
  await vi.waitFor(()=>expect(runs).toBe(1));
  await period();const read=capitals;
  await db.run("UPDATE cash_opening_balances SET balance_minor=12000 WHERE account_id='synthetic-cash'");
  await vi.waitFor(()=>expect(runs).toBe(2));
  // The period read before the change is recomputed too, so the next read is served from memory.
  // The background warm makes three capital reads (today's history point, then the period's cutoff and today); a slow
  // host can stretch each one, so wait for all three and then for quiet.
  await vi.waitFor(()=>expect(capitals).toBeGreaterThanOrEqual(read+3),{timeout:10000});
  let last=-1;
  while(last!==capitals){last=capitals;await new Promise(done=>setTimeout(done,300));}
  const warmed=capitals;
  expect((await period()).currentCapital.knownNetMinor).toBe('12000');expect(capitals).toBe(warmed);
  day='2090-03-13';await vi.waitFor(()=>expect(runs).toBe(3));
  expect((await history()).points.at(-1)).toMatchObject({asOf:'2090-03-13',knownMinor:'12000'});expect(runs).toBe(3);
 });
});
