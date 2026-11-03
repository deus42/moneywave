import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {categoryInsights,readBudgetAccountEvidence,type BudgetAccountEvidence} from '@/server/workspace/category-insights';
import {budgetOutliers} from '@/server/workspace/budget-outliers';
import {initialState,reportSchema,rowSchema,summary,type WorkspaceReport} from '@/server/workspace/model';
import {WorkspaceStore} from '@/server/workspace/store';
import {createWorkspaceServer} from '@/server/workspace/http';

const category='SYNTHETIC food',today='2026-10-06',unknown:BudgetAccountEvidence={available:false,accounts:[]};
const row=(id:string,date:string,eur:number)=>rowSchema.parse({id,date,eur,group:category,description:'SYNTHETIC market',provider:'SYNTHETIC',source:'ledger',currency:'EUR',nativeMinor:String(-eur)});
function fixture():WorkspaceReport{
  const rows=[row('synthetic-prior','2026-09-02',2000),row('synthetic-current','2026-10-02',3000),row('synthetic-later','2026-10-05',5000)];
  return reportSchema.parse({version:1,coverage:{start:'2026-01-01',end:today,generatedAt:today},ledgerDigest:'synthetic',sources:[],collections:[],plan:{[category]:4000},rows,
    months:Array.from({length:10},(_,i)=>{const month=`2026-${String(i+1).padStart(2,'0')}`,total=rows.filter(r=>r.date.startsWith(month)).reduce((n,r)=>n+r.eur,0);return {month,income:0,tax:0,bank:0,grossSpending:total,netSpending:total,partial:i===9};})});
}

describe('category financial projection (BCI-02/04/05)',()=>{
  it('matches Budget across corrections, refunds, exclusion, partial/gap/zero and historical plans',()=>{
    const report=fixture(),state=initialState(report);report.months=report.months.filter(m=>m.month!=='2026-05');
    report.rows.push(row('synthetic-refund','2026-09-03',-500),{...row('synthetic-excluded','2026-09-04',900),excluded:true});
    state.overrides['synthetic-prior']={category,name:'SYNTHETIC correction',note:'',excluded:false};
    state.budgetCategories=[category];state.budgets=[{category,from:'2026-07',to:'2026-08',amount:0},{category,from:'2026-09',amount:2200}];
    state.cashExpenses=[{id:'synthetic-cash',accountId:'synthetic-cash',date:'2026-09-02',currency:'EUR',amountMinor:9999,eur:9999,rate:'1',rateSource:'identity',publicationDate:'2026-09-02',category,description:'SYNTHETIC cash'}];
    const before=structuredClone({report,state}),result=categoryInsights(report,state,category,'2026-10',today,unknown);
    for(const point of result.months){
      if(point.actual!==null)expect(point.actual).toBe(summary(report,state,point.month,today).categories.find(c=>c.category===category)?.actual??0);
      if(point.plan!==null)expect(point.plan).toBe(summary(report,state,point.month,today).categories.find(c=>c.category===category)?.plan);
    }
    expect(result.months[0]).toMatchObject({month:'2026-05',actual:null,status:'missing',plan:null});
    expect(result.months[1]).toMatchObject({actual:0,status:'complete',plan:null});
    expect(result.months[2]).toMatchObject({actual:0,plan:0});
    // CSH-07: the recorded cash expense counts in September's actual like any payment.
    expect(result.months[4]).toMatchObject({actual:1500+9999,plan:2200});
    expect(result.months[5]).toMatchObject({actual:8000,plan:2200,excess:5800,status:'partial'});
    expect({report,state}).toEqual(before);
  });
  it('bounds monthly context and retains period totals for year/all/range',()=>{
    const report=fixture(),state=initialState(report);
    for(const period of ['2026','all','2026-02..2026-10']){
      const result=categoryInsights(report,state,category,period,today,unknown);
      expect(result.months.length).toBeLessThanOrEqual(12);
      expect(result.months.at(-1)?.month).toBe(today.slice(0,7));
      expect(result.context).toEqual(summary(report,state,period,today).categories.find(c=>c.category===category));
      expect(result.comparison).toMatchObject({available:false,reason:'monthly_only'});
    }
    expect(()=>categoryInsights(report,state,category,'2026-13',today,unknown)).toThrow('PERIOD_INVALID');
    expect(()=>categoryInsights(report,state,'SYNTHETIC missing','2026-10',today,unknown)).toThrow('CATEGORY_NOT_FOUND');
  });
  it('distinguishes explicit zero budgets from gaps after an ended schedule',()=>{
    const report=fixture(),state=initialState(report);state.budgetCategories=[category];state.budgets=[{category,from:'2026-07',to:'2026-07',amount:0}];
    const result=categoryInsights(report,state,category,'2026-10',today,unknown);
    expect(result.months.find(m=>m.month==='2026-07')?.plan).toBe(0);
    expect(result.months.find(m=>m.month==='2026-08')?.plan).toBeNull();expect(result.planDefined).toBe(false);
    expect(result.context.plan).toBe(summary(report,state,'2026-10',today).categories.find(c=>c.category===category)?.plan);
  });
  it('uses report-complete months independently of account evidence, but rejects partial history',()=>{
    const report=fixture(),state=initialState(report);
    expect(categoryInsights(report,state,category,'2026-09',today,unknown).comparison).toMatchObject({available:true,basis:'report_complete',current:{actual:2000},previous:{actual:0},delta:2000,percent:null});
    report.months.find(m=>m.month==='2026-08')!.unknown=100;
    expect(categoryInsights(report,state,category,'2026-09',today,unknown).comparison).toMatchObject({available:false,reason:'previous_incomplete'});
  });
  it('compares matching days, exposes ties, preserves period total and guards unknown/short months/precision',()=>{
    const report=fixture(),state=initialState(report),accounts=['synthetic-a','synthetic-b'].map(id=>({id,name:id,provider:'SYNTHETIC',currency:'EUR',kind:'card',through:'2026-10-03',basis:'balance' as const}));
    const comparison=categoryInsights(report,state,category,'2026-10',today,{available:true,accounts}).comparison;
    expect(comparison).toMatchObject({available:true,basis:'known_payments',current:{from:'2026-10-01',to:'2026-10-03',actual:3000},previous:{from:'2026-09-01',to:'2026-09-03',actual:2000},delta:1000,percent:50});
    expect(comparison.limiters).toHaveLength(2);
    expect(categoryInsights(report,state,category,'2026-10',today,{available:true,accounts}).context.actual).toBe(8000);
    expect(categoryInsights(report,state,category,'2026-10',today,unknown).comparison).toMatchObject({available:false,reason:'account_scope_unknown'});
    expect(categoryInsights(report,state,category,'2026-10',today,{available:true,accounts:[{...accounts[0],through:null}]}).comparison).toMatchObject({reason:'account_evidence_missing',limiters:[{id:'synthetic-a'}]});
    expect(categoryInsights(report,state,category,'2026-10',today,{available:true,accounts:[{...accounts[0],through:'2026-09-20'}]}).comparison).toMatchObject({reason:'account_evidence_stale'});
    state.collections=[{id:'synthetic-month',kind:'trip',name:'SYNTHETIC month payment',start:'2026-10-01',end:'2026-10-31',budget:null,note:'',rowIds:[],season:false,referenceAmount:null,manualPayment:null,payments:[{id:'synthetic-payment',date:'2026-10',eur:100,description:'SYNTHETIC payment',reportingScope:'cashflow'}]}];
    expect(categoryInsights(report,state,'Відпустки та подорожі','2026-10',today,{available:true,accounts}).comparison).toMatchObject({reason:'day_precision_missing'});
    for(const year of [2024,2025]){
      const short=fixture();short.coverage={start:`${year}-02-01`,end:`${year}-03-31`,generatedAt:today};short.rows=[row('synthetic-march',`${year}-03-30`,1000)];
      short.months=[{...short.months[0],month:`${year}-02`},{...short.months[0],month:`${year}-03`,partial:true}];
      const result=categoryInsights(short,initialState(short),category,`${year}-03`,`${year}-03-31`,{available:true,accounts:[{...accounts[0],through:`${year}-03-31`}]});
      expect(result.comparison).toMatchObject({available:true,current:{to:`${year}-03-${year===2024?'29':'28'}`,actual:0},previous:{to:`${year}-02-${year===2024?'29':'28'}`}});
    }
  });
  it('ranks one category share per split parent and keeps exact existing anomaly identities',()=>{
    const report=fixture(),state=initialState(report);report.rows.push(row('synthetic-split','2026-10-03',12000));
    state.operationSplits={'synthetic-split':{currency:'EUR',note:'',parts:[{id:'a',name:'SYNTHETIC food a',amountMinor:3000,kind:'expense',category},{id:'b',name:'SYNTHETIC food b',amountMinor:4000,kind:'expense',category},{id:'c',name:'SYNTHETIC other',amountMinor:5000,kind:'expense',category:'SYNTHETIC other'}]}};
    report.rows.push({...row('synthetic-refund','2026-10-03',-4000)}, {...row('synthetic-unresolved','2026-10-03',99000),unresolved:true}, {...row('synthetic-estimate','2026-10-03',90000),amountBasis:'historical'});
    const top=categoryInsights(report,state,category,'2026-10',today,unknown).top;
    expect(top.items[0]).toMatchObject({id:'synthetic-split',amount:7000,rowIds:['split:synthetic-split:a','split:synthetic-split:b'],split:true});
    expect(top.items.map(i=>i.id)).toEqual(['synthetic-split','synthetic-later','synthetic-current']);expect(top.remaining).toBe(0);
    const unusual=fixture();unusual.rows=[];
    for(let i=0;i<12;i++)unusual.rows.push(row(`synthetic-usual-${i}`,`2026-${String(6+Math.floor(i/4)).padStart(2,'0')}-0${i%4+1}`,7000));
    unusual.rows.push(row('synthetic-unusual','2026-09-10',24800));
    const s=initialState(unusual),result=categoryInsights(unusual,s,category,'2026-09',today,unknown);
    expect(result.top.items[0].findings).toEqual(budgetOutliers(unusual,s,{from:'2026-09-01',to:'2026-09-30'},today).items);
    expect(result.top.items[0].findings[0].id).toBe('synthetic-unusual');
  });
});

describe('report-bound account evidence and protected read (BCI-03/06)',()=>{
  let directory:string,db:EncryptedDatabase;
  beforeEach(async()=>{directory=await mkdtemp(join(tmpdir(),'moneywave-synthetic-category-'));db=await openEncryptedDatabase(join(directory,'synthetic.db'),Buffer.alloc(32,71));await applyMigrations(db);});
  afterEach(async()=>{await db.close();await rm(directory,{recursive:true,force:true});});
  async function account(id:string,kind='card'){
    await db.run("INSERT OR IGNORE INTO providers(id,code,display_name) VALUES('synthetic-bank','synthetic-bank','SYNTHETIC bank')");
    await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'synthetic-bank','PERSONAL',?,'EUR',?)",[id,kind,id]);
  }
  async function source(id:string,hash:string,status='committed',rowState='posted'){
    await db.run("INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES(?,?,?,1,'erste_personal','synthetic')",[id,hash,Buffer.from('S')]);
    await db.run('INSERT INTO import_batches(id,artifact_id,status,row_count) VALUES(?,?,?,1)',[id,id,status]);
    await db.run('INSERT INTO source_records(id,batch_id,source_row_number,dedupe_fingerprint,row_state) VALUES(?,?,1,?,?)',[id,id,hash,rowState]);
  }
  async function balance(id:string,accountId:string,observed:string,sourceId:string|null,kind='statement'){
    await db.run("INSERT INTO balance_snapshots(id,account_id,balance_minor,currency,observed_at,evidence_kind,source_record_id) VALUES(?,?,0,'EUR',?,?,?)",[id,accountId,observed,kind,sourceId]);
  }
  it('includes quiet/balance-only accounts, collapses cards and admits only committed report-bound exact-day evidence',async()=>{
    const report=fixture();report.rows=[];report.sources=[{name:'SYNTHETIC statement A',sha256:'a'.repeat(64)},{name:'SYNTHETIC statement B',sha256:'b'.repeat(64)}];
    await account('synthetic-active');await account('synthetic-quiet');await account('synthetic-unrelated');
    await source('synthetic-a','a'.repeat(64));await source('synthetic-b','b'.repeat(64),'committed','non_posted');
    await balance('synthetic-balance-a','synthetic-active','2026-10-05','synthetic-a');await balance('synthetic-balance-b','synthetic-quiet','2026-10-03','synthetic-b');
    for(const id of ['synthetic-card-1','synthetic-card-2'])await db.run("INSERT INTO account_instruments(id,account_id,instrument_kind,identifier_hmac,masked_display) VALUES(?,'synthetic-active','card',?,?)",[id,(id.endsWith('1')?'1':'2').repeat(64),'SYNTHETIC card']);
    await source('synthetic-new','c'.repeat(64));await balance('synthetic-new-balance','synthetic-quiet','2026-10-06','synthetic-new');
    await source('synthetic-preview','d'.repeat(64),'preview');await balance('synthetic-preview-balance','synthetic-quiet','2026-10-06','synthetic-preview');
    await balance('synthetic-manual','synthetic-quiet','2026-10-06',null,'manual');
    await db.run("INSERT INTO source_records(id,batch_id,source_row_number,dedupe_fingerprint,row_state) VALUES('synthetic-b-month','synthetic-b',2,?,'non_posted')",['9'.repeat(64)]);
    await balance('synthetic-month','synthetic-quiet','2026-10','synthetic-b-month');
    await balance('synthetic-unrelated-balance','synthetic-unrelated','2026-10-06','synthetic-new');
    const result=await readBudgetAccountEvidence(db,report,today);
    expect(result.available).toBe(true);expect(result.accounts).toHaveLength(2);
    expect(result.accounts.find(a=>a.id==='synthetic-quiet')).toMatchObject({through:'2026-10-03',basis:'balance'});
    expect(categoryInsights(report,initialState(report),category,'2026-10',today,result).comparison).toMatchObject({available:true,current:{to:'2026-10-03'},limiters:[{id:'synthetic-quiet'}]});
    await db.run("DELETE FROM balance_snapshots WHERE id='synthetic-balance-b'");
    expect((await readBudgetAccountEvidence(db,report,today)).available).toBe(true);
    expect((await readBudgetAccountEvidence(db,report,today)).accounts.find(a=>a.id==='synthetic-quiet')?.through).toBeNull();
  });
  it('rejects partial membership, conflicting source accounts and unsupported metadata without name guesses',async()=>{
    const report=fixture();await account('synthetic-a');await account('synthetic-b');await source('synthetic-source','e'.repeat(64));
    report.sources=[{name:'SYNTHETIC statement',sha256:'e'.repeat(64)}];
    expect((await readBudgetAccountEvidence(db,report,today)).available).toBe(false);
    report.rows=[];
    await balance('synthetic-one','synthetic-a','2026-10-03','synthetic-source');
    expect((await readBudgetAccountEvidence(db,report,today)).available).toBe(true);
    await balance('synthetic-two','synthetic-b','2026-10-03','synthetic-source');
    expect((await readBudgetAccountEvidence(db,report,today)).available).toBe(false);
    await db.run("DELETE FROM balance_snapshots WHERE id='synthetic-two'");await db.run("UPDATE accounts SET account_type='synthetic-unknown-kind' WHERE id='synthetic-a'");
    expect((await readBudgetAccountEvidence(db,report,today)).available).toBe(false);
    report.sources.push({name:'SYNTHETIC absent source',sha256:'f'.repeat(64)});
    expect((await readBudgetAccountEvidence(db,report,today)).available).toBe(false);
  });
  it('binds original report row IDs to canonical account/evidence, never provider labels',async()=>{
    const report=fixture();await account('synthetic-linked');await source('synthetic-source','a'.repeat(64));report.sources=[{name:'SYNTHETIC',sha256:'a'.repeat(64)}];report.rows=[report.rows[1]];
    await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind) VALUES('synthetic-current','synthetic-linked',-3000,'EUR','debit','2026-10-02','expense')");
    await db.run("INSERT INTO transaction_evidence(id,ledger_entry_id,source_record_id,observed_amount_minor,observed_currency,observed_direction) VALUES('synthetic-evidence','synthetic-current','synthetic-source',-3000,'EUR','debit')");
    expect(await readBudgetAccountEvidence(db,report,today)).toMatchObject({available:true,accounts:[{id:'synthetic-linked',through:'2026-10-02',basis:'transaction'}]});
    await db.run("UPDATE transaction_evidence SET observed_amount_minor=-3001 WHERE id='synthetic-evidence'");
    expect((await readBudgetAccountEvidence(db,report,today)).available).toBe(false);
    // SYN-10: an earlier statement's amount stays valid evidence only when an audited settlement replaced exactly that amount.
    await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES('synthetic-settled','LEDGER_AMOUNT_SETTLED','ledger_entry','synthetic-current',?)",[JSON.stringify({reason:'privat_statement_settled_amount',previousAmountMinor:'-3002',amountMinor:'-3000'})]);
    expect((await readBudgetAccountEvidence(db,report,today)).available).toBe(false);
    await db.run("UPDATE audit_events SET safe_details_json=? WHERE id='synthetic-settled'",[JSON.stringify({reason:'privat_statement_settled_amount',previousAmountMinor:'-3001',amountMinor:'-3000'})]);
    expect((await readBudgetAccountEvidence(db,report,today)).available).toBe(true);
  });
  it('requires session/origin/CSRF, validates scope/revision and leaves all persisted financial state unchanged',async()=>{
    const store=new WorkspaceStore(db,()=>new Date(today+'T12:00:00Z'));await store.seed(fixture());
    const server=createWorkspaceServer({store,now:()=>new Date(today+'T12:00:00Z'),sourceCurrent:true,staticDirectory:resolve('src/web'),centers:{} as never});
    await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw new Error('SYNTHETIC_ADDRESS');
    const origin=`http://127.0.0.1:${address.port}`;
    try{
      const home=await fetch(origin),cookie=home.headers.get('set-cookie')!.split(';')[0];await home.text();
      const workspace=await (await fetch(origin+'/api/workspace',{headers:{cookie}})).json() as {csrf:string};
      const before=await store.read(),stamp=await store.version();
      const send=(body:unknown,extra:Record<string,string>={})=>fetch(origin+'/api/category-insights',{method:'POST',headers:{cookie,origin,'content-type':'application/json','x-moneywave-csrf':workspace.csrf,...extra},body:JSON.stringify(body)});
      const input={category,period:'2026-10',revision:0};
      expect((await send(input,{'x-moneywave-csrf':''})).status).toBe(403);
      expect((await send(input,{origin:'https://synthetic.invalid'})).status).toBe(403);
      expect((await send({...input,revision:1})).status).toBe(409);
      expect((await send({...input,category:'SYNTHETIC missing'})).status).toBe(400);
      expect((await send({...input,period:'2026-10&secret=SYNTHETIC'})).status).toBe(400);
      const response=await send(input);expect(response.status).toBe(200);expect(await response.json()).toMatchObject({revision:0,reportDigest:before.digest,context:{actual:8000},comparison:{reason:'account_scope_unknown'}});
      expect(await store.read()).toEqual(before);expect(await store.version()).toBe(stamp);
      const original=store.version.bind(store);let calls=0;store.version=async()=>`${await original()}${++calls===2?':synthetic-concurrent-change':''}`;
      await expect(store.categoryInsights(input)).rejects.toThrow('REVISION_CONFLICT');
    }finally{await new Promise<void>(done=>server.close(()=>done()));}
  });
});
