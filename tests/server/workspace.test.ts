import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { get, request } from 'node:http';
import { openEncryptedDatabase, type EncryptedDatabase } from '@/server/db/database';
import { applyMigrations } from '@/server/db/migrations';
import { WorkspaceStore } from '@/server/workspace/store';
import { changeState, collectionTotals, comparisonFor, effectiveRows, initialState, reportSchema, stateSchema, summary } from '@/server/workspace/model';
import { createWorkspaceServer } from '@/server/workspace/http';
import { FinanceCenters } from '@/server/read-model/finance-centers';
import { CryptoStore } from '@/server/workspace/crypto';

const fixture = () => reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-02-28',generatedAt:'2090-03-01'},ledgerDigest:'synthetic',sources:[],
 rows:[
 {id:'synthetic-book',date:'2090-01-12',eur:10000,group:'Books',homeGroup:'Books',description:'SYNTHETIC purchase',provider:'SYNTHETIC bank',source:'synthetic'},
 {id:'synthetic-refund',date:'2090-02-02',eur:-3000,group:'Books',homeGroup:'Books',description:'SYNTHETIC refund',provider:'SYNTHETIC bank',source:'synthetic',purchaseId:'synthetic-book'},
 {id:'synthetic-food',date:'2090-02-05',eur:5000,group:'Food',homeGroup:'Food',description:'SYNTHETIC groceries',provider:'SYNTHETIC bank',source:'synthetic'},
 ],months:[{month:'2090-01',income:50000,tax:1000,bank:20,netSpending:10000,grossSpending:10000,partial:false,fx:30},{month:'2090-02',income:50000,tax:0,bank:20,netSpending:1800,grossSpending:2000,partial:false,fx:10}],plan:{Books:6000,Food:7000},collections:[]});

describe('workspace financial projection',()=>{
 it('renames categories without moving rows, plans or financial history',()=>{
  const report=fixture(),before=structuredClone(report),state=initialState(report);
  const renamed=changeState(report,state,{action:'categoryName',revision:0,category:'Books',name:'Reading'});
  expect(renamed.categoryNames).toEqual({Books:'Reading'});
  expect(summary(report,renamed,'2090')).toEqual(summary(report,state,'2090'));
  expect(comparisonFor(report,renamed,'2090-02','2090-02-28')).toEqual(comparisonFor(report,state,'2090-02','2090-02-28'));
  expect(report).toEqual(before);
  expect(changeState(report,renamed,{action:'categoryName',revision:1,category:'Books',name:'Books'}).categoryNames).toEqual({});
  expect(()=>changeState(report,renamed,{action:'categoryName',revision:1,category:'Food',name:'reading'})).toThrow('CATEGORY_NAME_TAKEN');
  expect(()=>changeState(report,state,{action:'categoryName',revision:0,category:'Books',name:'food'})).toThrow('CATEGORY_NAME_TAKEN');
  expect(()=>changeState(report,state,{action:'categoryName',revision:0,category:'Missing',name:'New'})).toThrow('CATEGORY_NOT_FOUND');
 });
 it('keeps operation names separate from notes and preserves named refunds when recategorizing',()=>{
  const report=fixture();let state=initialState(report);
  state=changeState(report,state,{action:'row',revision:0,id:'synthetic-refund',category:'Books',name:'Synthetic recovery title',note:'Synthetic refund note',excluded:false});
  state=changeState(report,state,{action:'row',revision:1,id:'synthetic-book',category:'Equipment',name:'Synthetic purchase title',note:'Synthetic personal note',excluded:false});
  expect(effectiveRows(report,state).find(r=>r.id==='synthetic-book')?.description).toBe('Synthetic purchase title');
  expect(effectiveRows(report,state).find(r=>r.id==='synthetic-refund')?.description).toBe('Synthetic recovery title');
  expect(state.overrides['synthetic-refund'].note).toBe('Synthetic refund note');
  expect(summary(report,state,'2090').categories.find(c=>c.category==='Equipment')?.actual).toBe(7000);
  expect(report.rows[0].description).toBe('SYNTHETIC purchase');
  const legacy=stateSchema.parse({budgets:[],collections:[],overrides:{'synthetic-book':{category:'Books',note:'Legacy title',excluded:false}}});
  expect(legacy.categoryNames).toEqual({});expect(effectiveRows(report,legacy)[0].description).toBe('Legacy title');
 });
 it('adds period flows once and keeps unallocated refunds separate',()=>{
  const report=fixture(),state=initialState(report),year=summary(report,state,'2090');
  expect(year.net).toBe(11800);expect(year.income).toBe(100000);expect(year.remainder).toBe(87160);expect(year.fx).toBe(40);expect(year.plan).toBe(26000);expect(year.partial).toBe(true);
  expect(year.categories.reduce((a,c)=>a+c.actual,0)-year.refunds).toBe(year.net);
  expect(year.net).toBe(summary(report,state,'2090-01').net+summary(report,state,'2090-02').net);
 });
 it('tracks a purchase and a trip without adding their amounts to cash spending',()=>{
  const report=fixture();let state=initialState(report);
  state=changeState(report,state,{action:'collection',revision:0,collection:{id:'book',kind:'purchase',name:'Synthetic item',start:'2090-01-12',end:'2090-01-12',budget:9000,note:'',rowIds:['synthetic-book','synthetic-refund'],season:false,referenceAmount:null,manualPayment:null}});
  state=changeState(report,state,{action:'collection',revision:0,collection:{id:'trip',kind:'trip',name:'Synthetic trip',start:'2090-01-10',end:'2090-01-20',budget:12000,note:'',rowIds:['synthetic-book','synthetic-refund'],season:false,referenceAmount:null,manualPayment:null}});
  expect(summary(report,state,'2090').net).toBe(11800);
  expect(collectionTotals(state.collections[0],effectiveRows(report,state))).toMatchObject({paid:10000,recovered:3000,net:7000,count:2});
  expect(()=>changeState(report,state,{action:'collection',revision:0,collection:{...state.collections[1],id:'other-trip'}})).toThrow('LINK_ALREADY_ASSIGNED');
 });
 it('changes only a selected category and its linked recovery, with immutable originals',()=>{
  const report=fixture(),before=structuredClone(report);const state=changeState(report,initialState(report),{action:'row',revision:0,id:'synthetic-book',category:'Equipment',note:'Synthetic note',excluded:false});
  expect(summary(report,state,'2090').categories.find(c=>c.category==='Equipment')?.actual).toBe(7000);
  expect(summary(report,state,'2090').net).toBe(11800);expect(report).toEqual(before);
  const excluded=changeState(report,state,{action:'row',revision:1,id:'synthetic-book',category:'Equipment',note:'Own transfer',excluded:true});
  expect(summary(report,excluded,'2090').net).toBe(4800);
 });
 it('versions budget limits without changing prior months or capital',()=>{
  const report=fixture(),state=changeState(report,initialState(report),{action:'budget',revision:0,from:'2090-02',category:'Books',amount:11000});
  expect(summary(report,state,'2090-01').plan).toBe(13000);expect(summary(report,state,'2090-02').plan).toBe(18000);
  expect(summary(report,state,'2090').plan).toBe(31000);expect(summary(report,state,'2090').net).toBe(11800);
 });
 it('rejects non-calendar filters, duplicate amounts and fabricated links',()=>{
  const report=fixture(),state=initialState(report);
  expect(()=>summary(report,state,'2090-13')).toThrow('PERIOD_INVALID');
  expect(()=>summary(report,state,'2091')).toThrow('PERIOD_UNAVAILABLE');
  expect(()=>changeState(report,state,{action:'row',revision:0,id:'missing',category:'Food',note:'',excluded:false})).toThrow('ROW_NOT_FOUND');
 });
 it('includes an explicit manual payment once and refuses a second bank debit for it',()=>{
  const report=fixture(),collection={id:'manual-item',kind:'purchase' as const,name:'Synthetic manual item',start:'2090-03-03',end:'2090-03-03',budget:null,note:'',rowIds:[],season:false,referenceAmount:null,manualPayment:{date:'2090-03-03',eur:7300}};
  const state=changeState(report,initialState(report),{action:'collection',revision:0,collection});
  const month=summary(report,state,'2090-03');expect(month.net).toBe(7300);expect(month.manualOnly).toBe(true);expect(month.fx).toBeNull();
  expect(collectionTotals(collection,effectiveRows(report,state)).net).toBe(7300);
  expect(()=>changeState(report,state,{action:'collection',revision:1,collection:{...collection,rowIds:['synthetic-book']}})).toThrow('MANUAL_PAYMENT_WITH_BANK_DEBIT');
  const linked=changeState(report,state,{action:'collection',revision:1,collection:{...collection,manualPayment:null,rowIds:['synthetic-book']}});
  expect(summary(report,linked,'2090').net).toBe(11800);
 });
 it('compares the same partial-month dates and does not compare an incomplete prior year',()=>{
  const report=fixture(),state=initialState(report);report.months[1].grossSpending=report.months[1].netSpending;
  const comparison=comparisonFor(report,state,'2090-02','2090-02-08');expect(comparison?.from).toBe('2090-01-01');expect(comparison?.to).toBe('2090-01-08');
  expect(comparisonFor(report,state,'2090-02','2090-02-28')?.to).toBe('2090-01-31');
  expect(comparisonFor(report,state,'2090','2090-02-28')).toBeNull();
 });
});

describe('encrypted workspace and protected HTTP',()=>{
 let directory:string,db:EncryptedDatabase,store:WorkspaceStore;
 beforeEach(async()=>{directory=await mkdtemp(join(tmpdir(),'moneywave-workspace-synthetic-'));db=await openEncryptedDatabase(join(directory,'test.db'),Buffer.alloc(32,81));await applyMigrations(db);store=new WorkspaceStore(db);await store.seed(fixture());});
 afterEach(async()=>{await db.close();await rm(directory,{recursive:true,force:true});});
 it('persists category and operation names across reopen and supports undo',async()=>{
  await store.mutate({action:'categoryName',revision:0,category:'Books',name:'Reading'});
  await store.mutate({action:'row',revision:1,id:'synthetic-book',category:'Books',name:'Named synthetic item',note:'Separate note',excluded:false});
  await db.close();db=await openEncryptedDatabase(join(directory,'test.db'),Buffer.alloc(32,81));store=new WorkspaceStore(db);
  expect((await store.read()).state.categoryNames.Books).toBe('Reading');
  expect((await store.read()).state.overrides['synthetic-book'].name).toBe('Named synthetic item');
  await store.mutate({action:'undo',revision:2});
  expect((await store.read()).state.overrides['synthetic-book']).toBeUndefined();
  expect((await store.read()).state.categoryNames.Books).toBe('Reading');
  expect((await store.read()).report).toEqual(fixture());
 });
 it('persists revisions, rejects stale writes, and restores the previous state',async()=>{
  const original=await store.read();await store.mutate({action:'budget',revision:0,from:'2090-02',category:'Food',amount:8000});
  await expect(store.mutate({action:'budget',revision:0,from:'2090-02',category:'Food',amount:9000})).rejects.toThrow('REVISION_CONFLICT');
  await db.close();db=await openEncryptedDatabase(join(directory,'test.db'),Buffer.alloc(32,81));store=new WorkspaceStore(db);
  expect((await store.read()).state.budgets[0].amount).toBe(8000);await store.mutate({action:'undo',revision:1});
  expect((await store.read()).state).toEqual(original.state);expect(await store.history()).toHaveLength(2);
  expect((await db.get<{n:number}>('SELECT count(*) AS n FROM ledger_entries'))?.n).toBe(0);
  expect((await readFile(join(directory,'test.db'))).includes(Buffer.from('SYNTHETIC purchase'))).toBe(false);
 });
 it('persists operation corrections and trip links in one encrypted revision with undo',async()=>{
  const trip={id:'synthetic-trip',kind:'trip',name:'SYNTHETIC trip',start:'2090-02-10',end:'2090-02-14',budget:null,rowIds:[]};
  await store.mutate({action:'collection',revision:0,collection:trip});
  const before=await store.read();
  await store.mutate({action:'row',revision:1,id:'synthetic-book',category:'Books',name:'SYNTHETIC renamed',note:'',excluded:false,tripId:trip.id});
  expect((await store.read()).revision).toBe(2);
  await db.close();db=await openEncryptedDatabase(join(directory,'test.db'),Buffer.alloc(32,81));store=new WorkspaceStore(db);
  const saved=await store.read();expect(saved.state.collections[0].rowIds).toEqual(['synthetic-book']);
  expect(saved.state.overrides['synthetic-book'].name).toBe('SYNTHETIC renamed');expect(saved.report).toEqual(before.report);
  await expect(store.mutate({action:'row',revision:2,id:'synthetic-food',category:'Food',name:'SYNTHETIC rejected',note:'',excluded:false,tripId:'missing'})).rejects.toThrow('COLLECTION_NOT_FOUND');
  expect(await store.read()).toEqual(saved);
  await store.mutate({action:'undo',revision:2});expect((await store.read()).state).toEqual(before.state);
  expect((await db.get<{n:number}>('SELECT count(*) AS n FROM ledger_entries'))?.n).toBe(0);
 });
 it('serializes concurrent changes and allows one winner for a revision',async()=>{
  const outcomes=await Promise.allSettled([8000,9000].map(amount=>store.mutate({action:'budget',revision:0,from:'2090-02',category:'Food',amount})));
  expect(outcomes.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect((await store.read()).revision).toBe(1);
 });
 it('accepts a future purchase plan but rejects recording it as an already-paid expense',async()=>{
  const datedStore=new WorkspaceStore(db,()=>new Date('2090-03-01'));
  const collection={id:'future-synthetic',kind:'purchase' as const,name:'SYNTHETIC future item',start:'2090-03-02',end:'2090-03-02',budget:4000,note:'',rowIds:[],season:false,referenceAmount:null,manualPayment:{date:'2090-03-02',eur:4000}};
  await expect(datedStore.mutate({action:'collection',revision:0,collection})).rejects.toThrow('FUTURE_MANUAL_PAYMENT');
  await datedStore.mutate({action:'collection',revision:0,collection:{...collection,manualPayment:null}});
  expect(summary((await datedStore.read()).report,(await datedStore.read()).state,'2090').net).toBe(11800);
 });
 it('refreshes an explicit report without discarding user edits or old source snapshots',async()=>{
  await store.mutate({action:'row',revision:0,id:'synthetic-book',category:'Equipment',note:'Synthetic correction',excluded:false});
  const replacement=fixture();replacement.coverage.generatedAt='2090-03-02';
  await expect(store.seed(replacement)).rejects.toThrow('WORKSPACE_ALREADY_INITIALIZED');
  await store.seed(replacement,true);expect((await store.read()).state.overrides['synthetic-book'].category).toBe('Equipment');
  expect((await db.get<{n:number}>('SELECT count(*) AS n FROM workspace_reports'))?.n).toBe(2);
  const invalid=fixture();invalid.rows=[];invalid.months=[];
  await expect(store.seed(invalid,true)).rejects.toThrow('REFRESH_WOULD_ORPHAN_EDITS');
 });
 it('atomically installs a reviewed v2 report and preserves subsequent edits and undo',async()=>{
  await store.mutate({action:'row',revision:0,id:'synthetic-book',category:'Equipment',name:'SYNTHETIC retained title',note:'SYNTHETIC note',excluded:false});
  const current=await store.read(),report=fixture();report.version=2;
  await expect(store.reconcile(report,current.state,0)).rejects.toThrow('REVISION_CONFLICT');
  expect((await store.read()).revision).toBe(1);
  const result=await store.reconcile(report,current.state,1);
  expect(result.revision).toBe(2);
  expect((await store.read()).report.version).toBe(2);
  expect((await store.read()).state.overrides).toEqual(current.state.overrides);
  expect((await store.reconcile(report,(await store.read()).state,2)).inserted).toBe(false);
  const syntheticTrip={id:'synthetic-paid-trip',kind:'trip',name:'SYNTHETIC cash trip',start:'2090-02-01',end:'2090-02-02',budget:7000,rowIds:[],payments:[{id:'synthetic-cash',date:'2090-02',eur:1100,description:'SYNTHETIC month-only cash'}]};
  const dated=new WorkspaceStore(db,()=>new Date('2090-03-01'));
  await dated.mutate({action:'collection',revision:2,collection:syntheticTrip});
  expect(summary((await dated.read()).report,(await dated.read()).state,'2090-02').net).toBe(2900);
  await dated.mutate({action:'undo',revision:3});
  expect((await dated.read()).state).toEqual(current.state);
  const invalid=fixture();invalid.version=2;invalid.rows=invalid.rows.slice(1);invalid.months[0].grossSpending=0;
  await expect(dated.reconcile(invalid,current.state,4)).rejects.toThrow('REFRESH_WOULD_ORPHAN_EDITS');
  expect((await dated.read()).revision).toBe(4);
  expect((await db.get<{n:number}>('SELECT count(*) AS n FROM ledger_entries'))?.n).toBe(0);
 });
 it('checks Host, Origin, session, CSRF and size; uses the requested year cutoff bounded by today',async()=>{
  let asOf='';const server=createWorkspaceServer({store,sourceCurrent:true,now:()=>new Date('2090-03-05T12:00:00Z'),staticDirectory:resolve('src/web'),centers:{capital:async date=>{asOf=date??'';return {asOf,currency:'EUR',positions:[],knownAssetsMinor:'0',knownLiabilitiesMinor:'0',knownNetMinor:'0',completeNetWorthMinor:null,unvaluedCount:0,carriedForwardCount:0};},capitalHistory:async()=>[]}});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;
  try{
   expect((await fetch(origin+'/api/workspace')).status).toBe(401);
   expect((await fetch(origin+'/api/annual-comparison?mode=calendar&year=2090')).status).toBe(401);
   expect((await fetch(origin+'/api/budget-years')).status).toBe(401);
   const badHost = await new Promise<number|undefined>(done=>get(origin,{headers:{Host:'evil.invalid'}},response=>{response.resume();done(response.statusCode);}));
   expect(badHost).toBe(403);
   expect((await fetch(origin,{headers:{Origin:'https://evil.invalid'}})).status).toBe(403);
   const landing=await fetch(origin);const cookie=landing.headers.get('set-cookie')!.split(';')[0];expect(landing.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
   expect(landing.headers.get('content-type')).toBe('text/html; charset=utf-8');
   for(const path of ['/overview','/investments','/waves','/budget','/events','/purchases','/transactions','/cash','/investments/']){
    const chapter=await fetch(origin+path+'?period=all');expect(chapter.status).toBe(200);
    expect(chapter.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(chapter.headers.get('set-cookie')?.split(';')[0]).toBe(cookie);
    expect(await chapter.text()).toContain('<nav class="nav"');
   }
   expect((await fetch(origin+'/not-a-chapter',{headers:{Cookie:cookie}})).status).toBe(404);
   expect((await fetch(origin+'/investments/private',{headers:{Cookie:cookie}})).status).toBe(404);
   const logo=await fetch(origin+'/moneywave-mark.png');expect(logo.status).toBe(200);expect(logo.headers.get('content-type')).toBe('image/png');
   expect(Buffer.from(await logo.arrayBuffer()).subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
   const charts=await fetch(origin+'/capital-chart.js');expect(charts.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
   const library=await fetch(origin+'/vendor/echarts.min.js');expect(library.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
   const bundle=Buffer.from(await library.arrayBuffer());
   expect(bundle.equals(readFileSync(join(dirname(createRequire(import.meta.url).resolve('echarts')),'echarts.min.js')))).toBe(true);
   expect(bundle.toString('utf8')).toContain('t.version="6.1.0"');
   expect((await fetch(origin+'/moneywave-mark.png',{headers:{Origin:'https://evil.invalid'}})).status).toBe(403);
   expect((await fetch(origin+'/unknown.png',{headers:{Cookie:cookie}})).status).toBe(404);
   const data=await (await fetch(origin+'/api/workspace',{headers:{Cookie:cookie}})).json();
   expect(await(await fetch(origin+'/api/capital-history',{headers:{Cookie:cookie}})).json()).toEqual([]);
   const budgetComparison=await(await fetch(origin+'/api/budget-years',{headers:{Cookie:cookie}})).json();
   expect(budgetComparison.revision).toBe(data.revision);
   expect(budgetComparison.years).toContainEqual(expect.objectContaining({year:2090,plan:156000,actual:11800,complete:false,variance:null}));
   const yearComparison=await(await fetch(origin+'/api/annual-comparison?mode=calendar&year=2090',{headers:{Cookie:cookie}})).json();
   expect(yearComparison.current.net).toBe(11800);expect(yearComparison.previous.net).toBeNull();expect(yearComparison.delta).toBeNull();
   expect((await fetch(origin+'/api/annual-comparison?mode=trailing&asOf=2090-02-30',{headers:{Cookie:cookie}})).status).toBe(400);
   const change={action:'budget',revision:0,from:'2090-02',category:'Food',amount:8100};
   expect((await fetch(origin+'/api/change',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json',Origin:origin},body:JSON.stringify(change)})).status).toBe(403);
   const headers={Cookie:cookie,'Content-Type':'application/json',Origin:origin,'X-Moneywave-Csrf':data.csrf};
   expect((await fetch(origin+'/api/change',{method:'POST',headers,body:JSON.stringify(change)})).status).toBe(200);
   const invalidLink=await fetch(origin+'/api/change',{method:'POST',headers,body:JSON.stringify({action:'row',revision:1,id:'synthetic-book',category:'Books',note:'',excluded:false,tripId:'missing'})});
   expect(invalidLink.status).toBe(400);expect(await invalidLink.json()).toEqual({error:'COLLECTION_NOT_FOUND'});
   expect((await store.read()).revision).toBe(1);
   expect((await fetch(origin+'/api/change',{method:'POST',headers,body:' '.repeat(128001)})).status).toBe(400);
   const annual=await(await fetch(origin+'/api/period?period=2090',{headers:{Cookie:cookie}})).json();expect(annual.net).toBe(11800);expect(annual.capital.asOf).toBe('2090-03-05');
   const all=await(await fetch(origin+'/api/period?period=all',{headers:{Cookie:cookie}})).json();
   expect(all.net).toBe(annual.net);expect(all.comparison).toBeNull();expect(all.capital.asOf).toBe('2090-03-05');expect(all.capital).toEqual(all.currentCapital);
   expect((await fetch(origin+'/data/runtime/test.db',{headers:{Cookie:cookie}})).status).toBe(404);
  }finally{await new Promise<void>(done=>server.close(()=>done()));}
 });
 it('uses the same reconstructed crypto total in period capital and monthly history',async()=>{
  const now=()=>new Date('2090-03-05'),crypto=new CryptoStore(db,now);
  await db.run("INSERT INTO providers(id,code,display_name) VALUES ('synthetic-history','synthetic-history','SYNTHETIC')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES ('synthetic-history','synthetic-history','PERSONAL','cash','EUR','SYNTHETIC')");
  await db.run("INSERT INTO cash_opening_balances(account_id,opening_date,balance_minor,currency,evidence_kind) VALUES ('synthetic-history','2090-02-01',10000,'EUR','user_asserted')");
  const observation={chain:'near',account:'synthetic.near',source:'Pikespeak',sourceUrl:'https://pikespeak.ai/account/synthetic.near',observedAt:'2090-03-01T10:00:00.000Z',usdMinor:12500,evidenceSha256:'a'.repeat(64),parts:[{label:'SYNTHETIC NEAR',quantity:'125',usdMinor:12500}],note:''};
  await crypto.save(observation);
  const price=(pair:string,open:string)=>({month:'2090-02',pair,open,sourceUrl:`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=1M`,evidenceSha256:'b'.repeat(64),capturedAt:'2090-03-05T00:00:00.000Z'});
  await store.installCryptoHistory({holdings:[{observation,fromMonth:'2090-02',confirmedAt:'2090-03-05T00:00:00.000Z',quantityBasis:'user_confirmed_constant',assets:['NEAR']}],prices:[price('NEARUSDT','2'),price('EURUSDT','1.25')]},0);
  const server=createWorkspaceServer({store,sourceCurrent:true,now,staticDirectory:resolve('src/web'),centers:new FinanceCenters(db,now),crypto});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;
  try{
   const landing=await fetch(origin),Cookie=landing.headers.get('set-cookie')!.split(';')[0];
   const period=await(await fetch(origin+'/api/period?period=2090-02',{headers:{Cookie}})).json();
   const history=await(await fetch(origin+'/api/capital-history',{headers:{Cookie}})).json();
   expect(period.capital).toMatchObject({asOf:'2090-02-28',bankNetMinor:'10000',cryptoMinor:'20000',knownNetMinor:'30000'});
   expect(history.find((p:{asOf:string})=>p.asOf==='2090-02-28')).toMatchObject({bankMinor:'10000',cryptoMinor:'20000',knownMinor:period.capital.knownNetMinor});
   expect(history.at(-1)).toMatchObject({asOf:'2090-03-05',partialMonth:true,bankMinor:'10000',cryptoMinor:'0',missingCount:1});
   await db.run("INSERT INTO fx_rate_cache(base_currency,quote_currency,requested_date,rate_text,source,publication_date) VALUES ('USD','EUR','2090-03-04','0.8','ECB','2090-03-04')");
   await crypto.save({...observation,observedAt:'2090-03-04T10:00:00.000Z',usdMinor:25000,evidenceSha256:'c'.repeat(64),parts:[{label:'SYNTHETIC updated NAV',quantity:'125',usdMinor:25000},{label:'SYNTHETIC unpriced NFT',quantity:'1',usdMinor:null}]});
   await new CryptoStore(db,()=>new Date('2090-03-07')).save({...observation,observedAt:'2090-03-06T10:00:00.000Z',usdMinor:50000,evidenceSha256:'d'.repeat(64),parts:[{label:'SYNTHETIC later NAV',quantity:'125',usdMinor:50000}]});
   const refreshed=await(await fetch(origin+'/api/capital-history',{headers:{Cookie}})).json();
   const current=await(await fetch(origin+'/api/period?period=all',{headers:{Cookie}})).json();
   expect(refreshed).toHaveLength(2);
   expect(refreshed[0]).toEqual(history[0]);
   expect(refreshed.at(-1)).toMatchObject({asOf:current.capital.asOf,partialMonth:true,bankMinor:current.capital.bankNetMinor,cryptoMinor:'20000',knownMinor:current.capital.knownNetMinor,valuedCount:2,missingCount:0,cryptoUnpricedCount:1});
   expect(current.capital.crypto).toHaveLength(1);
   expect(current.capital.crypto[0].observedAt).toBe('2090-03-04T10:00:00.000Z');
   expect((await(await fetch(origin+'/api/period?period=2090-02',{headers:{Cookie}})).json()).capital).toEqual(period.capital);
   expect((await store.read()).revision).toBe(1);
  }finally{await new Promise<void>(done=>server.close(()=>done()));}
 });
 it('serves current crypto with every reporting period and anchors the rolling range to the clock',async()=>{
  let today='2090-03-05';const now=()=>new Date(today+'T12:00:00Z'),crypto=new CryptoStore(db,now);
  await db.run("INSERT INTO fx_rate_cache(base_currency,quote_currency,requested_date,rate_text,source,publication_date) VALUES ('USD','EUR','2090-03-01','0.8','ECB','2090-03-01')");
  await crypto.save({chain:'near',account:'synthetic.near',source:'Pikespeak',sourceUrl:'https://pikespeak.ai/account/synthetic.near',observedAt:'2090-03-01T10:00:00.000Z',usdMinor:12500,evidenceSha256:'a'.repeat(64),parts:[{label:'SYNTHETIC NAV',quantity:'125',usdMinor:12500}]});
  const server=createWorkspaceServer({store,sourceCurrent:true,now,staticDirectory:resolve('src/web'),centers:new FinanceCenters(db,now),crypto});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;
  try{
   const landing=await fetch(origin),Cookie=landing.headers.get('set-cookie')!.split(';')[0];
   for(const period of ['2090-01','2090','all','last12']){
    const response=await fetch(origin+`/api/period?period=${period}`,{headers:{Cookie}});expect(response.status).toBe(200);
    const view=await response.json();
    expect(view.currentCapital).toMatchObject({asOf:today,cryptoMinor:'10000',knownNetMinor:'10000'});
    expect(view.currentCapital.crypto).toHaveLength(1);expect(view.currentCapital.crypto[0].observedAt).toBe('2090-03-01T10:00:00.000Z');
    if(period==='2090-01')expect(view.capital.crypto).toEqual([]);else expect(view.capital).toEqual(view.currentCapital);
    if(period==='last12'){
     expect(view).toMatchObject({range:{from:'2089-04-01',to:'2090-03-31'},availableRange:{from:'2090-01-01',to:'2090-02-28'},net:11800,partial:true,comparison:null});
     expect(view.months).toHaveLength(2);
    }
   }
   const history=await(await fetch(origin+'/api/capital-history',{headers:{Cookie}})).json();
   expect(history).toHaveLength(1);
   expect(history[0]).toMatchObject({asOf:today,partialMonth:true,bankMinor:'0',cryptoMinor:'10000',knownMinor:'10000',valuedCount:1,missingCount:0});
   today='2092-03-05';
   const empty=await(await fetch(origin+'/api/period?period=last12',{headers:{Cookie}})).json();
   expect(empty.months).toEqual([]);expect(empty.availableRange).toBeNull();expect(empty.currentCapital.crypto).toHaveLength(1);
   expect((await db.get<{n:number}>('SELECT count(*) n FROM crypto_observations'))?.n).toBe(1);
   expect((await store.read()).revision).toBe(0);
  }finally{await new Promise<void>(done=>server.close(()=>done()));}
 });
 it('protects the explicit Tailscale origin with owner identity, Secure cookies and CSRF',async()=>{
  const remote='https://synthetic.example.ts.net:9443',login='synthetic@example.invalid';
  const options={store,sourceCurrent:true,staticDirectory:resolve('src/web'),centers:new FinanceCenters(db)};
  for(const origin of ['http://synthetic.example.ts.net','https://evil.invalid','https://synthetic.example.ts.net/path','https://user@synthetic.example.ts.net','https://synthetic.example.ts.net/']){
   expect(()=>createWorkspaceServer({...options,tailscale:{origin,login}})).toThrow();
  }
  expect(()=>createWorkspaceServer({...options,tailscale:{origin:remote,login:''}})).toThrow('TAILSCALE_CONFIG_INVALID');
  const server=createWorkspaceServer({...options,tailscale:{origin:remote,login}});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');const local=`http://127.0.0.1:${address.port}`;
  const call=(path:string,headers:Record<string,string>={},body?:string)=>new Promise<{status:number|undefined;headers:import('node:http').IncomingHttpHeaders;body:string}>((done,reject)=>{
   const req=request(local+path,{method:body===undefined?'GET':'POST',headers},res=>{let text='';res.setEncoding('utf8');res.on('data',chunk=>text+=chunk);res.on('end',()=>done({status:res.statusCode,headers:res.headers,body:text}));});req.on('error',reject);req.end(body);
  });
  const identity={Host:new URL(remote).host,'Tailscale-User-Login':login};
  try{
   expect((await call('/',{Host:identity.Host})).status).toBe(403);
   expect((await call('/healthz',{Host:identity.Host})).status).toBe(403);
   expect((await call('/healthz',identity)).status).toBe(200);
   expect((await call('/',{...identity,'Tailscale-User-Login':'other@example.invalid'})).status).toBe(403);
   expect((await call('/',{...identity,Host:'evil.invalid','X-Forwarded-Host':identity.Host,'X-Forwarded-Proto':'https'})).status).toBe(403);
   expect((await call('/',{...identity,Origin:local})).status).toBe(403);
   expect((await call('/',{...identity,'Sec-Fetch-Site':'cross-site'})).status).toBe(403);
   expect((await call('/api/workspace',identity)).status).toBe(401);
   expect((await call('/investments',{Host:identity.Host})).status).toBe(403);
   expect((await call('/investments',{...identity,Origin:local})).status).toBe(403);
   const direct=await call('/investments?period=all',identity);expect(direct.status).toBe(200);
   expect(direct.headers['set-cookie']![0]).toContain('HttpOnly; SameSite=Strict; Path=/; Secure');
   const root=await call('/',identity);expect(root.status).toBe(200);
   const setCookie=root.headers['set-cookie']![0];expect(setCookie).toContain('__Host-moneywave_session_');expect(setCookie).toContain('; Secure');expect(setCookie).toContain('HttpOnly; SameSite=Strict; Path=/');
   const Cookie=setCookie.split(';')[0],authenticated={...identity,Cookie};
   const workspace=await call('/api/workspace',authenticated);expect(workspace.status).toBe(200);
   const csrf=JSON.parse(workspace.body).csrf;
   expect((await call('/api/workspace',{Host:identity.Host,Cookie})).status).toBe(403);
   expect((await call('/api/workspace',{Cookie})).status).toBe(403);
   expect((await call('/',{'Tailscale-User-Login':login})).status).toBe(403);
   expect((await call('/api/workspace',{...identity,Cookie:Cookie.replace('__Host-','')})).status).toBe(401);
   const change=JSON.stringify({action:'budget',revision:0,from:'2090-02',category:'Food',amount:8100});
   const headers={...authenticated,'Content-Type':'application/json','X-Moneywave-Csrf':csrf};
   expect((await call('/api/change',headers,change)).status).toBe(403);
   expect((await call('/api/change',{...headers,Origin:'https://evil.invalid'},change)).status).toBe(403);
   expect((await call('/api/change',{...headers,Origin:remote,'X-Moneywave-Csrf':'bad'},change)).status).toBe(403);
   expect((await call('/api/change',{...headers,Origin:remote},change)).status).toBe(200);
   expect((await store.read()).revision).toBe(1);
   expect((await call('/data/runtime/moneywave.db',authenticated)).status).toBe(404);
  }finally{await new Promise<void>(done=>server.close(()=>done()));}
 });
 it('uses all owned accounts for net worth and chart without changing income and spending',async()=>{
  await db.run("INSERT OR IGNORE INTO providers (id,code,display_name) VALUES ('wise','wise','Synthetic foreign bank')");
  await db.run("INSERT OR IGNORE INTO providers (id,code,display_name) VALUES ('monobank','monobank','Synthetic operating bank')");
  await db.run("INSERT OR IGNORE INTO providers (id,code,display_name) VALUES ('privatbank','privatbank','Synthetic second operating bank')");
  await db.run("INSERT INTO providers (id,code,display_name) VALUES ('synthetic-cash','synthetic-cash','Synthetic cash')");
  const accounts=[['foreign','wise','card','PERSONAL',10000],['foreign-debt','wise','card','PERSONAL',-1000],['operating','monobank','card','PERSONAL',20000],['operating-debt','privatbank','card','PERSONAL',-5000],['business','wise','business','SOLE_PROPRIETOR',30000],['cash','synthetic-cash','cash','PERSONAL',2000]] as const;
  for(const [id,provider,type,scope,amount] of accounts){
   await db.run('INSERT INTO accounts (id,provider_id,owner_scope,account_type,currency,display_name) VALUES (?,?,?,?,?,?)',[id,provider,scope,type,'EUR',`SYNTHETIC ${id}`]);
   if(type==='cash')await db.run("INSERT INTO cash_opening_balances (account_id,opening_date,balance_minor,currency,evidence_kind) VALUES (?,'2090-01-01',?,'EUR','user_asserted')",[id,amount]);
   else for(const day of ['2090-01-31','2090-02-28'])await db.run("INSERT INTO balance_snapshots (id,account_id,balance_minor,currency,observed_at,evidence_kind) VALUES (?,?,?,'EUR',?,'statement')",[`${id}-${day}`,id,amount,day]);
  }
  await db.run("INSERT INTO accounts (id,provider_id,owner_scope,account_type,currency,display_name) VALUES ('foreign-missing','wise','PERSONAL','card','USD','SYNTHETIC unknown balance')");
  let today='2090-03-01';const now=()=>new Date(today),centers=new FinanceCenters(db,now);
  const original=await centers.capital('2090-02-28','EUR');
  expect(original.knownNetMinor).toBe('56000');
  const server=createWorkspaceServer({store,sourceCurrent:true,now,staticDirectory:resolve('src/web'),centers});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;
  try{
   const landing=await fetch(origin),Cookie=landing.headers.get('set-cookie')!.split(';')[0];
   const annual=await(await fetch(origin+'/api/period?period=2090',{headers:{Cookie}})).json();
   expect(annual.capital).toMatchObject({knownAssetsMinor:'62000',knownLiabilitiesMinor:'6000',knownNetMinor:'56000',unvaluedCount:1,completeNetWorthMinor:null});
   expect(annual.capital.positions.map((p:{id:string})=>p.id).sort()).toEqual(['business','cash','foreign','foreign-debt','foreign-missing','operating','operating-debt']);
   expect(annual.net).toBe(11800);expect(annual.income).toBe(100000);expect(annual.tax).toBe(1000);expect(annual.bank).toBe(40);
   const history=await(await fetch(origin+'/api/capital-history',{headers:{Cookie}})).json();
   expect(history).toHaveLength(3);
   expect(history.at(-1)).toMatchObject({asOf:today,partialMonth:true});
   for(const point of history){
    const month=await(await fetch(origin+`/api/period?period=${point.partialMonth?'all':point.asOf.slice(0,7)}`,{headers:{Cookie}})).json();
    expect(point).toMatchObject({knownMinor:'56000',bankAccountMinor:'54000',cashMinor:'2000',cashValuedCount:1,bankAccountValuedCount:5,valuedCount:6,missingCount:1});
    expect(point.knownMinor).toBe(month.capital.knownNetMinor);
    expect((BigInt(point.bankAccountMinor)+BigInt(point.cashMinor)+BigInt(point.brokerMinor??0)+BigInt(point.cryptoMinor)).toString()).toBe(point.knownMinor);
    expect(month.capital.bankAccountMinor).toBe(point.bankAccountMinor);expect(month.capital.cashMinor).toBe(point.cashMinor);
   }
   expect(await centers.capital('2090-02-28','EUR')).toEqual(original);
   today='2090-02-28';
   const monthEnd=await(await fetch(origin+'/api/capital-history',{headers:{Cookie}})).json();
   expect(monthEnd).toEqual(history.slice(0,2));
  }finally{await new Promise<void>(done=>server.close(()=>done()));}
 });
});

describe('capital evidence report update',()=>{
 it('preserves raw report content and user overlays when installing public history prices',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'moneywave-capital-update-'));
  const db=await openEncryptedDatabase(join(directory,'synthetic.db'),Buffer.alloc(32,29));
  try{
   await applyMigrations(db);const store=new WorkspaceStore(db);await store.seed(fixture());
   const before=await store.read(),raw=await db.get<{payload_json:string}>('SELECT payload_json FROM workspace_state WHERE id=1');
   const evidence={holdings:[],prices:[{pair:'NEARUSDT',open:'2.5',month:'2090-01',sourceUrl:'https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=1M',evidenceSha256:'a'.repeat(64),capturedAt:'2090-03-01T00:00:00.000Z'}]};
   await store.installCryptoHistory(evidence,before.revision);
   const after=await store.read();expect(after.report.cryptoHistory).toEqual(evidence);expect(after.state).toEqual(before.state);
   expect((await db.get<{payload_json:string}>('SELECT payload_json FROM workspace_state WHERE id=1'))?.payload_json).toBe(raw?.payload_json);
   expect({...after.report,cryptoHistory:undefined}).toEqual({...before.report,cryptoHistory:undefined});
   await store.seed(fixture(),true);expect((await store.read()).report.cryptoHistory).toEqual(evidence);
   const duplicate=await store.installCryptoHistory(evidence,after.revision);expect(duplicate.inserted).toBe(false);
   await expect(store.installCryptoHistory(evidence,before.revision)).rejects.toThrow('REVISION_CONFLICT');
  }finally{await db.close();await rm(directory,{recursive:true,force:true});}
 });
});
