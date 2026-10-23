import {afterEach,beforeEach,describe,expect,it} from 'vitest';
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

// Independently synthetic: two bank rows (one refund linked to a purchase) and a one-event NEAR ledger.
const at='2090-02-01T00:00:00.000Z',account='synthetic.near';
const nearLedger={version:1,account,capturedAt:at,from:'2090-02-01',through:'2090-02-02',precision:'nearblocks_export',
 events:[{id:'synthetic-receipt',transaction:'syntheticTransaction',kind:'receipt',at,block:'1234',from:'sender.near',to:account,quantity:'4',method:'TRANSFER',status:'success',asset:'NEAR'}],
 sources:[{kind:'receipt',sha256:'a'.repeat(64),url:'https://nearblocks.io/address/synthetic.near'}],
 prices:[{date:'2090-02-01',nearUsdt:'5',eurUsdt:'2',sourceUrl:'https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=1d',evidenceSha256:'b'.repeat(64)}],
 reconciliation:{observedAt:at,nativeQuantity:'4',reconstructedQuantity:'4',residual:'0',status:'matched',evidenceSha256:'c'.repeat(64)}};
const fixture=(ledger:boolean)=>reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-02-28',generatedAt:'2090-03-01'},ledgerDigest:'synthetic',sources:[],
 rows:[{id:'synthetic-book',date:'2090-01-12',eur:10000,group:'Books',homeGroup:'Books',description:'SYNTHETIC purchase',provider:'SYNTHETIC bank',source:'synthetic',originalCategory:'SYNTHETIC original'},
  {id:'synthetic-refund',date:'2090-02-02',eur:-3000,group:'Books',homeGroup:'Books',description:'SYNTHETIC refund',provider:'SYNTHETIC bank',source:'synthetic',purchaseId:'synthetic-book'},
  {id:'synthetic-food',date:'2090-02-05',eur:5000,group:'Food',homeGroup:'Food',description:'SYNTHETIC groceries',provider:'SYNTHETIC bank',source:'synthetic'}],
 months:[{month:'2090-01',income:50000,tax:1000,bank:20,netSpending:10000,grossSpending:10000,partial:false,fx:30},{month:'2090-02',income:50000,tax:0,bank:20,netSpending:1800,grossSpending:2000,partial:false,fx:10}],plan:{Books:6000,Food:7000},collections:[],...(ledger?{nearLedger}:{})});

describe('light workspace payload (synthetic only)',()=>{
 let root:string,db:EncryptedDatabase,server:Server|undefined;
 const now=()=>new Date('2090-03-02T12:00:00Z');
 async function start(ledger:boolean){
  const store=new WorkspaceStore(db,now);await store.seed(fixture(ledger));
  const created=createWorkspaceServer({store,centers:new FinanceCenters(db,now),now,staticDirectory:resolve('src/web'),sourceCurrent:true});server=created;
  await new Promise<void>(done=>created.listen(0,'127.0.0.1',done));const address=created.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');
  const origin=`http://127.0.0.1:${address.port}`,Cookie=(await fetch(origin)).headers.get('set-cookie')!.split(';')[0];
  return (path:string)=>fetch(origin+path,{headers:{Cookie}}).then(r=>r.json());
 }
 beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'moneywave-payload-'));db=await openEncryptedDatabase(join(root,'test.db'),Buffer.alloc(32,57));await applyMigrations(db);});
 afterEach(async()=>{if(server)await new Promise<void>(done=>server!.close(()=>done()));server=undefined;await db.close();await rm(root,{recursive:true,force:true});});

 it('leaves the NEAR ledger to its own read and keeps only the report-row fields the page uses',async()=>{
  const get=await start(true),workspace=await get('/api/workspace');
  expect(workspace.nearLedger).toBe(true);expect(workspace.report.nearLedger).toBeUndefined();
  expect(workspace.report.rows).toEqual([
   {id:'synthetic-book',date:'2090-01-12',eur:10000,description:'SYNTHETIC purchase',group:'Books',homeGroup:'Books'},
   {id:'synthetic-refund',date:'2090-02-02',eur:-3000,description:'SYNTHETIC refund',group:'Books',homeGroup:'Books',purchaseId:'synthetic-book'},
   {id:'synthetic-food',date:'2090-02-05',eur:5000,description:'SYNTHETIC groceries',group:'Food',homeGroup:'Food'}]);
  // Effective rows still carry everything else.
  expect(workspace.rows.find((r:{id:string})=>r.id==='synthetic-book')).toMatchObject({provider:'SYNTHETIC bank',source:'synthetic',originalCategory:'SYNTHETIC original'});
  const ledger=await get('/api/near-ledger');
  expect(Object.keys(ledger).sort()).toEqual(['account','events','from','reconciliation','stakingHistory','stakingRewards','through']);
  expect(ledger).toMatchObject({account,from:'2090-02-01',through:'2090-02-02',stakingHistory:false,reconciliation:{status:'matched'}});
  expect(ledger.events[0]).toMatchObject({id:'synthetic-receipt',marketEurMinor:'1000',priceUsdt:'5'});
 });
 it('reports no ledger when the report has none',async()=>{
  const get=await start(false);
  expect((await get('/api/workspace')).nearLedger).toBe(false);expect(await get('/api/near-ledger')).toBeNull();
 });
});
