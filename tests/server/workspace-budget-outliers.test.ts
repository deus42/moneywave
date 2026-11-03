import {describe,expect,it} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {budgetOutliers} from '@/server/workspace/budget-outliers';
import {effectiveRows,initialState,reportSchema,rowSchema,summary,type ReportRow} from '@/server/workspace/model';
import {openEncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore} from '@/server/workspace/store';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {createWorkspaceServer} from '@/server/workspace/http';

const selected={from:'2091-01-01',to:'2091-01-31'},today='2091-02-01';
const row=(id:string,date:string,eur:number,extra:Partial<ReportRow>={})=>rowSchema.parse({id,date,eur,
  group:'SYNTHETIC groceries',description:'SYNTHETIC market',provider:'SYNTHETIC bank',source:'synthetic',currency:'EUR',...extra});
function fixture(values=[7000,7100,6900,7200,7000,6800,7400,7000,7300,7000,6900,7100],amount=24800){
  const report=reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2091-01-31',generatedAt:today},ledgerDigest:'synthetic',sources:[],collections:[],plan:{'SYNTHETIC groceries':90000},
    rows:[...values.map((value,index)=>row(`synthetic-history-${index}`,`2090-${String(10+Math.floor(index/4)).padStart(2,'0')}-${String(1+index%4).padStart(2,'0')}`,value)),row('synthetic-large','2091-01-10',amount)],
    months:Array.from({length:13},(_,i)=>({month:i===12?'2091-01':`2090-${String(i+1).padStart(2,'0')}`,income:0,tax:0,bank:0,grossSpending:0,netSpending:0,partial:false}))});
  for(const month of report.months)month.grossSpending=month.netSpending=report.rows.filter(r=>r.date.startsWith(month.month)).reduce((n,r)=>n+r.eur,0);
  return report;
}

describe('individual budget outliers',()=>{
  it('explains a specific payment from the prior cohort without mutating facts or totals',()=>{
    const report=fixture(),state=initialState(report),before=structuredClone({report,state}),totals=summary(report,state,'2091-01',today);
    const result=budgetOutliers(report,state,selected,today);
    expect(result).toMatchObject({considered:1,comparable:1,insufficient:0,items:[{id:'synthetic-large',amount:24800,typical:7000,excess:17800,cohort:'description',sampleCount:12,monthCount:3,partialHistory:false,from:'2090-10-01',to:'2090-12-04'}]});
    expect(result.items[0].history).toHaveLength(8);expect(result.items[0].ratio).toBeCloseTo(248/70);
    expect(summary(report,state,'2091-01',today)).toEqual(totals);expect({report,state}).toEqual(before);
  });
  it('keeps ordinary automotive payments below the conservative category guard',()=>{
    const report=fixture(Array(12).fill(1000));
    report.rows=report.rows.slice(0,12);
    report.rows.forEach(r=>r.group='Авто');
    report.rows.push(...['fuel','parking','parts','annual insurance','maintenance'].map((kind,index)=>
      row(`synthetic-ordinary-${index}`,'2091-01-10',30000,{group:'Авто',description:`SYNTHETIC ${kind}`})));
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({considered:5,comparable:5,insufficient:0,items:[]});
  });
  it('keeps ordinary recurring payments while detecting a substantial increase in the same bill',()=>{
    const report=fixture(Array(12).fill(1000),18000);
    report.rows.slice(0,12).forEach(r=>r.description='SYNTHETIC small shop');
    for(let i=0;i<9;i++)report.rows.push(row(`synthetic-usual-${i}`,`2090-${10+Math.floor(i/3)}-1${i%3}`,17000));
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({comparable:1,items:[]});
    report.rows.at(12)!.eur=55000;
    expect(budgetOutliers(report,initialState(report),selected,today).items[0]).toMatchObject({id:'synthetic-large',typical:17000,cohort:'description'});
  });
  it('normalizes only exact text case/whitespace and keeps distinct references/currencies apart',()=>{
    const report=fixture();report.rows.at(-1)!.description='  synthetic   MARKET  ';
    expect(budgetOutliers(report,initialState(report),selected,today).items[0].cohort).toBe('description');
    report.rows.at(-1)!.description='SYNTHETIC market ref 999';
    expect(budgetOutliers(report,initialState(report),selected,today).items[0]).toMatchObject({cohort:'category',sampleCount:12,reviewAbove:20000});
    report.rows.at(-1)!.description='SYNTHETIC market';
    report.rows.at(-1)!.currency='USD';
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({comparable:0,insufficient:1,items:[]});
  });
  it.each([
    {category:'Продукти',ceiling:15000},{category:'Кафе та ресторани',ceiling:15000},{category:'Подарунки',ceiling:20000},
  ])('honors the inclusive normal range for $category without disabling larger findings',({category,ceiling})=>{
    const report=fixture(Array(12).fill(1000),ceiling);
    report.rows.forEach(r=>r.group=category);
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({comparable:1,items:[]});
    report.rows.at(-1)!.eur=ceiling+1;
    expect(budgetOutliers(report,initialState(report),selected,today).items[0]).toMatchObject({id:'synthetic-large',normalUpTo:ceiling,cohort:'description'});
  });
  it('uses effective canonical categories for normal ranges independently of names and budgets',()=>{
    const report=fixture(Array(12).fill(1000),20000),state=initialState(report);
    for(const r of report.rows)state.overrides[r.id]={category:'Подарунки та благодійність',note:'',excluded:false};
    state.categoryNames['Подарунки та благодійність']='SYNTHETIC renamed category';
    state.budgets=[{category:'Подарунки та благодійність',from:'2090-01',amount:1}];
    expect(budgetOutliers(report,state,selected,today)).toMatchObject({comparable:1,items:[]});
    state.categoryNames['Подарунки та благодійність']='SYNTHETIC second name';
    report.rows.at(-1)!.eur=50000;
    expect(budgetOutliers(report,state,selected,today).items[0]).toMatchObject({normalUpTo:20000,amount:50000});
  });
  it('uses category evidence without treating blank descriptions as a shared merchant',()=>{
    const report=fixture();report.rows.forEach(r=>r.description=' ');
    expect(budgetOutliers(report,initialState(report),selected,today).items[0]).toMatchObject({cohort:'category',sampleCount:12});
  });
  it('finds a first-time large payment from prior individual category payments without changing facts',()=>{
    const report=fixture();report.rows.at(-1)!.description='SYNTHETIC first purchase';
    const state=initialState(report),before=structuredClone({report,state}),totals=summary(report,state,'2091-01',today);
    const result=budgetOutliers(report,state,selected,today);
    expect(result).toMatchObject({considered:1,comparable:1,insufficient:0,items:[{id:'synthetic-large',cohort:'category',typical:7000,reviewAbove:20000,sampleCount:12,monthCount:3}]});
    expect(result.items[0].history).toHaveLength(8);expect({report,state}).toEqual(before);
    expect(summary(report,state,'2091-01',today)).toEqual(totals);
  });
  it.each([
    {category:'SYNTHETIC groceries',floor:20000},{category:'Авто',floor:50000},{category:'Авто та пальне',floor:50000},
  ])('honors the inclusive first-time threshold in $category',({category,floor})=>{
    const report=fixture(Array(12).fill(1000),floor);report.rows.forEach(r=>r.group=category);
    report.rows.at(-1)!.description='SYNTHETIC one-time purchase';
    const state=initialState(report);state.categoryNames[category]='SYNTHETIC renamed';report.plan[category]=1;
    expect(budgetOutliers(report,state,selected,today)).toMatchObject({comparable:1,items:[]});
    report.rows.at(-1)!.eur=floor+1;
    expect(budgetOutliers(report,state,selected,today).items[0]).toMatchObject({cohort:'category',reviewAbove:floor});
  });
  it('does not let isolated earlier large purchases mask a new individual finding',()=>{
    const report=fixture([...Array(10).fill(1000),50000,60000],30000);report.rows.at(-1)!.description='SYNTHETIC first purchase';
    const before=structuredClone(report);
    expect(budgetOutliers(report,initialState(report),selected,today).items[0]).toMatchObject({id:'synthetic-large',cohort:'category',typical:1000,reviewAbove:20000});
    expect(report).toEqual(before);
  });
  it('uses an inclusive robust upper fence for a genuinely variable category',()=>{
    const report=fixture([...Array(4).fill(1000),...Array(4).fill(6000),...Array(4).fill(20000)],48500);report.rows.at(-1)!.description='SYNTHETIC first purchase';
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({comparable:1,items:[]});
    report.rows.at(-1)!.eur=48501;
    expect(budgetOutliers(report,initialState(report),selected,today).items[0]).toMatchObject({cohort:'category',reviewAbove:48500});
  });
  it('protects a sparse known description using its actual earlier payment amount',()=>{
    const report=fixture(Array(12).fill(5000),50000);report.rows.at(-1)!.description='SYNTHETIC annual payment';
    for(let i=0;i<120;i++)report.rows.push(row(`synthetic-extra-${i}`,`2090-${10+Math.floor(i/40)}-${String(1+i%20).padStart(2,'0')}`,5000));
    report.rows.push(row('synthetic-sparse-history','2090-12-28',30000,{description:'SYNTHETIC annual payment'}));
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({comparable:1,items:[]});
    report.rows.at(12)!.eur=60001;
    expect(budgetOutliers(report,initialState(report),selected,today).items[0]).toMatchObject({id:'synthetic-large',cohort:'category',reviewAbove:60000});
  });
  it.each(['samples','months','currency'] as const)('keeps first-time %s evidence limitations explicit',kind=>{
    const report=fixture();report.rows.at(-1)!.description='SYNTHETIC first purchase';
    if(kind==='samples')report.rows.splice(0,1);
    if(kind==='months')report.rows.slice(0,12).forEach((r,i)=>r.date=`2090-12-${String(i+1).padStart(2,'0')}`);
    if(kind==='currency')report.rows.at(-1)!.currency='USD';
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({comparable:0,insufficient:1,items:[]});
  });
  it('never uses current-month or future payments to establish the category threshold',()=>{
    const report=fixture();report.rows.at(-1)!.description='SYNTHETIC first purchase';
    const state=initialState(report),before=budgetOutliers(report,state,selected,today).items[0];
    report.rows.push(row('synthetic-later','2091-01-20',900000),row('synthetic-future','2091-02-10',900000));
    expect(budgetOutliers(report,state,selected,today).items.find(r=>r.id==='synthetic-large')).toEqual(before);
  });
  it('finds first-time payments across the all-history range and respects a selected year',()=>{
    const report=fixture(),earlier=fixture();report.rows.at(-1)!.description='SYNTHETIC recent first purchase';
    earlier.rows.forEach(r=>{r.id='early:'+r.id;r.group='SYNTHETIC earlier category';r.date=r.date.startsWith('2091')?r.date.replace('2091','2090'):r.date.replace('2090','2089');});
    earlier.rows.at(-1)!.description='SYNTHETIC earlier first purchase';
    earlier.months.forEach(m=>m.month=m.month.startsWith('2091')?m.month.replace('2091','2090'):m.month.replace('2090','2089'));
    report.coverage.start='2089-01-01';report.rows.push(...earlier.rows);
    report.months.push(...earlier.months.filter(m=>!report.months.some(existing=>existing.month===m.month)));
    const state=initialState(report),all=summary(report,state,'all',today);
    expect(budgetOutliers(report,state,all.range,today).items.map(r=>r.id)).toEqual(['synthetic-large','early:synthetic-large']);
    const year=summary(report,state,'2090',today);
    expect(budgetOutliers(report,state,year.range,today).items.map(r=>r.id)).toEqual(['early:synthetic-large']);
  });
  it.each([
    {amount:14999,flag:false},{amount:15000,flag:true},{amount:20000,flag:true},
  ])('applies the absolute and ratio gates with zero MAD ($amount)',({amount,flag})=>{
    const report=fixture(Array(12).fill(7500),amount),result=budgetOutliers(report,initialState(report),selected,today);
    expect(result.items.length>0).toBe(flag);expect(JSON.stringify(result)).not.toMatch(/NaN|Infinity|null/u);
  });
  it('ignores tiny but relatively large payments and wide ordinary dispersion',()=>{
    const report=fixture(Array(12).fill(100),3000);
    expect(budgetOutliers(report,initialState(report),selected,today).items).toEqual([]);
    const varied=fixture([100,200,1000,2000,5000,10000,15000,20000,25000,30000,35000,40000],40000);
    expect(budgetOutliers(varied,initialState(varied),selected,today).items).toEqual([]);
  });
  it('keeps fractional-cent medians without rounding before threshold evaluation',()=>{
    const report=fixture([2499,2500,2499,2500,2499,2500,2499,2500,2499,2500,2499,2500],7499);
    expect(budgetOutliers(report,initialState(report),selected,today).items).toEqual([]);
    report.rows.at(-1)!.eur=7500;
    expect(budgetOutliers(report,initialState(report),selected,today).items[0]).toMatchObject({typical:2499.5,excess:5000.5});
  });
  it('compares three monthly payments and still requires three distinct earlier months',()=>{
    const report=fixture();report.rows=report.rows.filter((_r,i)=>[0,4,8,12].includes(i));
    const result=budgetOutliers(report,initialState(report),selected,today);
    expect(result).toMatchObject({considered:1,comparable:1,insufficient:0,items:[{id:'synthetic-large',cohort:'description',sampleCount:3,monthCount:3}]});
    expect(result.items[0].history).toHaveLength(3);
    report.rows.at(-1)!.eur=7000;
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({comparable:1,items:[]});
    report.rows.splice(1,1);
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({considered:1,comparable:0,insufficient:1,items:[]});
    const clustered=fixture();clustered.rows.slice(0,12).forEach((r,i)=>r.date=`2090-12-${String(i+1).padStart(2,'0')}`);
    expect(budgetOutliers(clustered,initialState(clustered),selected,today).comparable).toBe(0);
  });
  it.each([
    {category:'Продукти',amount:15000},{category:'Кафе та ресторани',amount:15000},{category:'Подарунки',amount:20000},
  ])('does not reintroduce normal $category payments with only three prior observations',({category,amount})=>{
    const report=fixture(Array(12).fill(1000),amount);
    report.rows=report.rows.filter((_r,i)=>[0,4,8,12].includes(i));report.rows.forEach(r=>r.group=category);
    expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({considered:1,comparable:1,insufficient:0,items:[]});
  });
  it.each(['partial','manualOnly','unknown','coverage','unlisted'] as const)('retains known payments and discloses %s coverage',kind=>{
    for(const cohort of ['description','category'] as const){
      const report=fixture();
      if(cohort==='category')report.rows.at(-1)!.description='SYNTHETIC first purchase';
      if(kind==='coverage')report.coverage.start='2090-11-02';
      else if(kind==='unknown')report.months[10].unknown=1;
      else if(kind==='unlisted')report.months.splice(10,1);
      else report.months[10][kind]=true;
      const state=initialState(report),before=structuredClone({report,state});
      expect(budgetOutliers(report,state,selected,today)).toMatchObject({comparable:1,insufficient:0,items:[{id:'synthetic-large',cohort,sampleCount:12,monthCount:3,partialHistory:true}]});
      expect({report,state}).toEqual(before);
    }
  });
  it('retains a resolved payment in sparse monthly history without fabricating missing observations',()=>{
    const report=fixture();
    report.rows=report.rows.filter((_r,i)=>i===0||i===4||i===12);
    report.coverage.end='2090-11-30';report.months=report.months.filter(m=>m.month<='2090-11');
    report.rows.push(row('synthetic-recorded-prior','2090-12-10',7000));
    const state=initialState(report);
    expect(budgetOutliers(report,state,selected,today).items[0]).toMatchObject({id:'synthetic-large',cohort:'description',sampleCount:3,monthCount:3,partialHistory:true});
    report.rows.pop();
    expect(budgetOutliers(report,state,selected,today)).toMatchObject({comparable:0,insufficient:1,items:[]});
  });
  it('excludes the current month, future rows and history outside the 12-month lookback',()=>{
    const report=fixture(),state=initialState(report),baseline=budgetOutliers(report,state,selected,today);
    report.rows.push(row('synthetic-later','2091-01-20',900000),row('synthetic-future','2091-02-10',900000));
    const result=budgetOutliers(report,state,selected,today);
    expect(result.items.find(r=>r.id==='synthetic-large')).toEqual(baseline.items[0]);
    expect(result.considered).toBe(2);
    report.rows.slice(0,12).forEach((r,i)=>r.date=`2089-${10+Math.floor(i/4)}-0${1+i%4}`);
    expect(budgetOutliers(report,state,selected,today).comparable).toBe(0);
  });
  it('allows a known current-month payment with partial coverage but never uses the candidate month as history',()=>{
    const report=fixture();report.months[12].partial=true;report.coverage.end='2091-01-15';
    expect(budgetOutliers(report,initialState(report),selected,'2091-01-15').items).toHaveLength(1);
    expect(budgetOutliers(report,initialState(report),selected,'2091-01-09').considered).toBe(0);
  });
  it('omits excluded, unresolved, historical, trip/settlement and negative rows',()=>{
    for(const change of [{excluded:true},{unresolved:true},{amountBasis:'historical' as const},{trip:'SYNTHETIC trip'},{spendingType:'settlement' as const},{eur:-24800},{reportingScope:'purchase_only' as const},{reportingScope:'trip_only' as const},{reportingScope:'cash_only' as const}]){
      const report=fixture();Object.assign(report.rows.at(-1)!,change);
      // Effective rows recalculate trip membership from the current overlay.
      if('trip' in change)report.collections=[{id:'synthetic-trip',kind:'trip',name:'SYNTHETIC trip',start:'2091-01-01',end:'2091-01-20',rowIds:['synthetic-large'],budget:null,note:'',season:false,referenceAmount:null,manualPayment:null}];
      expect(budgetOutliers(report,initialState(report),selected,today)).toMatchObject({considered:0,items:[]});
    }
  });
  it('honors corrections and split parts without counting the parent twice',()=>{
    const report=fixture(),state=initialState(report);
    state.overrides['synthetic-large']={category:'SYNTHETIC groceries',note:'',excluded:true,operationType:'fx'};
    expect(budgetOutliers(report,state,selected,today).items).toEqual([]);
    state.overrides={};Object.assign(report.rows.at(-1)!,{source:'ledger',nativeMinor:'-24800'});
    state.operationSplits={'synthetic-large':{currency:'EUR',note:'',parts:[
      {id:'large',name:'SYNTHETIC market',amountMinor:23800,kind:'expense',category:'SYNTHETIC groceries'},
      {id:'small',name:'SYNTHETIC small',amountMinor:1000,kind:'expense',category:'SYNTHETIC groceries'},
    ]}};
    expect(budgetOutliers(report,state,selected,today).items.map(r=>r.id)).toEqual(['split:synthetic-large:large']);
    expect(effectiveRows(report,state).filter(r=>!r.excluded&&r.date.startsWith('2091')).reduce((n,r)=>n+r.eur,0)).toBe(24800);
  });
  it('counts recorded cash in Budget (CSH-07), keeps a legacy cash-only row out and preserves stable ranking, identities and facts',()=>{
    const report=fixture(),state=initialState(report);
    state.cashExpenses=[{id:'synthetic-cash',accountId:'synthetic-cash-account',currency:'EUR',amountMinor:40000,eur:40000,date:'2091-01-10',category:'SYNTHETIC groceries',description:'SYNTHETIC market',rate:'1',rateSource:'identity',publicationDate:'2091-01-10'}];
    report.rows.push(row('synthetic-tie-z','2091-01-10',40000),row('synthetic-tie-a','2091-01-10',40000),row('synthetic-legacy-cash','2091-01-10',40000,{reportingScope:'cash_only'}));
    const before=structuredClone({report,state});
    expect(budgetOutliers(report,state,selected,today).items.map(r=>r.id)).toEqual(['cash:synthetic-cash','synthetic-tie-a','synthetic-tie-z','synthetic-large']);
    expect({report,state}).toEqual(before);
  });
  it('does not use monthly spending growth or budget breaches as anomaly inputs',()=>{
    const report=fixture(Array(12).fill(7000),7000),state=initialState(report);
    report.months[12].grossSpending=900000;report.months[12].netSpending=900000;report.plan['SYNTHETIC groceries']=1;
    expect(budgetOutliers(report,state,selected,today)).toMatchObject({comparable:1,items:[]});
  });
});

it('serves the read-only projection through the protected period route without a revision change',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'moneywave-outliers-synthetic-'));
  const database=await openEncryptedDatabase(join(directory,'synthetic.db'),Buffer.alloc(32,71));
  let server:ReturnType<typeof createWorkspaceServer>|undefined;
  try{
    await applyMigrations(database);const store=new WorkspaceStore(database),report=fixture();
    report.rows.push(row('synthetic-one-off','2091-01-11',90000,{description:'SYNTHETIC first purchase'}));
    report.months.at(-1)!.grossSpending+=90000;report.months.at(-1)!.netSpending+=90000;await store.seed(report);
    const before=await store.read();
    server=createWorkspaceServer({store,centers:new FinanceCenters(database),staticDirectory:resolve('src/web'),sourceCurrent:true,now:()=>new Date(today)});
    await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));
    const address=server.address();if(!address||typeof address==='string')throw new Error('SYNTHETIC_SERVER_FAILED');
    const origin=`http://127.0.0.1:${address.port}`;
    expect((await fetch(origin+'/api/period?period=2091-01')).status).toBe(401);
    const page=await fetch(origin+'/budget'),cookie=page.headers.get('set-cookie')!.split(';')[0];
    const response=await fetch(origin+'/api/period?period=2091-01',{headers:{Cookie:cookie}});
    expect(response.status).toBe(200);const data=await response.json();
    expect(data.budgetOutliers.items).toHaveLength(2);expect(data.budgetOutliers.items[0]).toMatchObject({id:'synthetic-one-off',cohort:'category',reviewAbove:20000});
    expect(data.budgetOutliers.items[1]).toMatchObject({id:'synthetic-large',cohort:'description'});
    expect(data.net).toBe(summary(report,before.state,'2091-01',today).net);expect(data.revision).toBe(before.revision);
    expect(await store.read()).toEqual(before);
  }finally{if(server)await new Promise<void>(resolve=>server!.close(()=>resolve()));await database.close();await rm(directory,{recursive:true,force:true});}
});
