import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore,ledgerFingerprint} from '@/server/workspace/store';
import {effectiveRows,reportSchema,summary} from '@/server/workspace/model';
import {cashFacts,cashOutflows,recurringOccurrences,type CashRecurring} from '@/server/workspace/cash-ledger';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {budgetOutliers} from '@/server/workspace/budget-outliers';

// CSH-02/03/06 (synthetic only): regular cash expenses, owner month-end balances and their journal.
const now=()=>new Date('2090-03-12T12:00:00Z'),today='2090-03-12';
const fixture=()=>reportSchema.parse({version:2,coverage:{start:'2090-01-01',end:'2090-02-28',generatedAt:'2090-03-01'},ledgerDigest:'synthetic',sources:[],collections:[],plan:{'Кава':5000},
 rows:[{id:'synthetic-bank',date:'2090-02-10',eur:2000,group:'Кава',description:'SYNTHETIC bank',provider:'synthetic',source:'synthetic'}],
 months:[{month:'2090-01',income:50000,tax:0,bank:0,netSpending:0,grossSpending:0,partial:false},{month:'2090-02',income:50000,tax:0,bank:0,netSpending:2000,grossSpending:2000,partial:false}]});
const gym={id:'synthetic-gym',accountId:'synthetic-cash-eur',amountMinor:4000,category:'Кава',description:'SYNTHETIC gym',startDate:'2090-01-31',endMonth:null};
const recurring=(overrides={},mode='create',revision=0)=>({action:'cashRecurring',revision,mode,recurring:{...gym,...overrides}});
const balance=(overrides={},mode='create',revision=0)=>({action:'cashBalance',revision,mode,balance:{id:'synthetic-february',accountId:'synthetic-cash-eur',period:'2090-02',amountMinor:'5000',...overrides}});

describe('regular cash occurrences (pure)',()=>{
 const item:CashRecurring={...gym,currency:'EUR'};
 it('clamps the day to each month end, stops at the last month and never runs past today',()=>{
  expect(recurringOccurrences(item,'2090-03-12').map(o=>[o.id,o.date])).toEqual([['cash-recurring:synthetic-gym:2090-01','2090-01-31'],['cash-recurring:synthetic-gym:2090-02','2090-02-28']]);
  expect(recurringOccurrences(item,'2090-03-31').map(o=>o.date)).toEqual(['2090-01-31','2090-02-28','2090-03-31']);
  expect(recurringOccurrences({...item,endMonth:'2090-01'},'2090-12-31').map(o=>o.date)).toEqual(['2090-01-31']);
  expect(recurringOccurrences({...item,startDate:'2090-12-01'},'2090-03-12')).toEqual([]);
  expect(recurringOccurrences({...item,startDate:'2089-11-15'},'2090-01-15').map(o=>o.date)).toEqual(['2089-11-15','2089-12-15','2090-01-15']);
 });
 it('lists one-off expenses and occurrences up to today as dated outflows',()=>{
  const state={cashExpenses:[{id:'one',accountId:'synthetic-cash-eur',date:'2090-02-01',amountMinor:300,category:'Їжа',description:'',currency:'EUR' as const,eur:300,rate:'1',rateSource:'identity' as const,publicationDate:'2090-02-01'}],cashRecurring:[item],cashBalances:[{id:'b',accountId:'synthetic-cash-eur',period:'2090-03',amountMinor:'1',currency:'EUR' as const}]};
  expect(cashOutflows(state,today).map(o=>[o.id,o.date,o.amountMinor,o.description])).toEqual([['cash-recurring:synthetic-gym:2090-01','2090-01-31',4000,'SYNTHETIC gym'],['cash:one','2090-02-01',300,'Їжа'],['cash-recurring:synthetic-gym:2090-02','2090-02-28',4000,'SYNTHETIC gym']]);
  // A month that has not ended is not yet an observation.
  expect(cashFacts(state,today).balances).toEqual([]);
  expect(cashFacts(state,'2090-03-31').balances).toHaveLength(1);
 });
});

describe('cash ledger mutations (synthetic only)',()=>{
 let root:string,db:EncryptedDatabase,store:WorkspaceStore,centers:FinanceCenters;
 beforeEach(async()=>{
  root=await mkdtemp(join(tmpdir(),'moneywave-cash-ledger-'));db=await openEncryptedDatabase(join(root,'test.db'),Buffer.alloc(32,85));await applyMigrations(db);
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('synthetic-provider','cash','SYNTHETIC cash')");
  for(const currency of ['EUR','USD']){
   const id='synthetic-cash-'+currency.toLowerCase();
   await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'synthetic-provider','PERSONAL','cash',?,?)",[id,currency,'SYNTHETIC '+currency]);
   await db.run("INSERT INTO cash_opening_balances(account_id,opening_date,balance_minor,currency,evidence_kind) VALUES(?,'2090-01-01',10000,?,'user_asserted')",[id,currency]);
  }
  store=new WorkspaceStore(db,now);centers=new FinanceCenters(db,now);await store.seed(fixture());
 });
 afterEach(async()=>{await db.close();await rm(root,{recursive:true,force:true});});
 const eur=async(asOf=today)=>{const w=await store.read();return (await centers.capital(asOf,'EUR',undefined,cashFacts(w.state,today))).positions.find(p=>p.id==='synthetic-cash-eur')!;};

 it('deducts a regular expense from cash every month and counts each occurrence in the budget, without touching evidence',async()=>{
  const fingerprint=await ledgerFingerprint(db);
  await store.mutate(recurring());
  const w=await store.read(),rows=effectiveRows(w.report,w.state,today);
  expect(rows.filter(r=>r.source==='manual_cash_recurring').map(r=>[r.id,r.date,r.eur,r.reportingScope,r.provider])).toEqual([
   ['cash-recurring:synthetic-gym:2090-01','2090-01-31',4000,'cashflow','Готівка EUR'],['cash-recurring:synthetic-gym:2090-02','2090-02-28',4000,'cashflow','Готівка EUR']]);
  const view=summary(w.report,w.state,'2090',today);
  // CSH-07: both occurrences count once in their category besides the report's own row.
  expect(view.net).toBe(10000);expect(view.categories.find(c=>c.category==='Кава')?.actual).toBe(10000);
  expect(budgetOutliers(w.report,w.state,{from:'2090-01-01',to:'2090-12-31'},today).items.some(i=>i.id.startsWith('cash'))).toBe(false);
  expect((await eur()).nativeMinor).toBe('2000');expect((await eur('2090-01-30')).nativeMinor).toBe('10000');
  expect(await ledgerFingerprint(db)).toBe(fingerprint);
 });
 it('edits, ends, deletes and undoes a regular expense and validates its account and months',async()=>{
  await expect(store.mutate(recurring({accountId:'synthetic-cash-usd'}))).rejects.toThrow('CASH_RECURRING_EUR_ONLY');
  await expect(store.mutate(recurring({startDate:'2089-12-31'}))).rejects.toThrow('CASH_BEFORE_OPENING');
  await expect(store.mutate(recurring({endMonth:'2089-12'}))).rejects.toThrow('CASH_RECURRING_END_INVALID');
  await expect(store.mutate(recurring({accountId:'missing'}))).rejects.toThrow('CASH_ACCOUNT_INVALID');
  await expect(store.mutate(recurring({},'update'))).rejects.toThrow('CASH_RECURRING_NOT_FOUND');
  expect(()=>store.mutate(recurring({amountMinor:0}))).toThrow();
  expect((await store.read()).revision).toBe(0);
  await store.mutate(recurring());
  await expect(store.mutate(recurring({},'create',1))).rejects.toThrow('CASH_RECURRING_EXISTS');
  await store.mutate(recurring({endMonth:'2090-01',amountMinor:3000},'update',1));
  expect((await eur()).nativeMinor).toBe('7000');
  await store.mutate({action:'deleteCashRecurring',revision:2,id:gym.id});expect((await eur()).nativeMinor).toBe('10000');
  await store.mutate({action:'undo',revision:3});expect((await store.read()).state.cashRecurring).toMatchObject([{amountMinor:3000,endMonth:'2090-01'}]);
  await expect(store.mutate({action:'deleteCashRecurring',revision:4,id:'missing'})).rejects.toThrow('CASH_RECURRING_NOT_FOUND');
 });
 it('anchors cash on an owner month-end balance and rejects future, duplicate, pre-opening and workbook months',async()=>{
  await store.mutate(recurring());
  await expect(store.mutate(balance({period:'2090-03'},'create',1))).rejects.toThrow('CASH_BALANCE_FUTURE');
  await expect(store.mutate(balance({period:'2089-12'},'create',1))).rejects.toThrow('CASH_BEFORE_OPENING');
  expect(()=>store.mutate(balance({amountMinor:'-1'},'create',1))).toThrow();
  expect(()=>store.mutate(balance({amountMinor:'1.5'},'create',1))).toThrow();
  await store.mutate(balance({},'create',1));
  // February's balance already includes February's occurrence; nothing later has happened yet.
  expect(await eur()).toMatchObject({nativeMinor:'5000',precision:'month',observedAt:'2090-02',source:'manual_cash'});
  await expect(store.mutate(balance({id:'other'},'create',2))).rejects.toThrow('CASH_BALANCE_EXISTS');
  await store.mutate(balance({amountMinor:'004500'},'update',2));expect((await eur()).nativeMinor).toBe('4500');
  expect((await store.read()).state.cashBalances[0].amountMinor).toBe('4500');
  expect((await eur('2090-03-31')).nativeMinor).toBe('4500');
  await store.mutate({action:'deleteCashBalance',revision:3,id:'synthetic-february'});expect((await eur()).nativeMinor).toBe('2000');
  await store.mutate({action:'undo',revision:4});expect((await eur()).nativeMinor).toBe('4500');
  await db.run("INSERT INTO manual_workbooks(id,contract_version) VALUES('synthetic-book','1')");
  await db.run("INSERT INTO manual_position_series(id,lineage_id,label_key,display_name,provider_code,position_kind,currency,account_id) VALUES('synthetic-series','synthetic-book',?,'SYNTHETIC cash','cash','cash','EUR','synthetic-cash-eur')",['s'.repeat(64)]);
  await db.run("INSERT INTO manual_position_facts(id,series_id,period,amount_minor) VALUES('synthetic-january','synthetic-series','2090-01',8000)");
  await expect(store.mutate(balance({id:'january',period:'2090-01'},'create',5))).rejects.toThrow('CASH_BALANCE_FROM_WORKBOOK');
  const history=await store.cashHistory((await store.read()).state);
  expect(history.find(r=>r.period==='2090-02')).toMatchObject({origin:'owner',entryId:'synthetic-february',changeMinor:'-3500',recordedMinor:'4000',unrecordedMinor:'500'});
  // Capital history gains the owner month.
  expect((await centers.capitalHistory(today,'EUR',undefined,cashFacts((await store.read()).state,today))).some(p=>p.asOf==='2090-02-28')).toBe(true);
 });
 it('restores each cash field from the newest journal payload that carries it after an older reader writes',async()=>{
  await store.mutate(recurring());await store.mutate(balance({},'create',1));
  const current=await store.read(),legacy=structuredClone(current.state) as Record<string,unknown>;
  delete legacy.cashRecurring;delete legacy.cashBalances;
  // An older release saves an unrelated change and then a cash expense, both without the newer fields.
  await db.run("INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(3,'budget',?,?)",[JSON.stringify(legacy),JSON.stringify(legacy)]);
  const withExpense={...legacy,cashExpenses:[{id:'older',accountId:'synthetic-cash-eur',date:'2090-02-01',amountMinor:100,category:'Їжа',description:'',currency:'EUR',eur:100,rate:'1',rateSource:'identity',publicationDate:'2090-02-01'}]};
  await db.run("INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(4,'cashExpense',?,?)",[JSON.stringify(legacy),JSON.stringify(withExpense)]);
  await db.run('UPDATE workspace_state SET revision=4,payload_json=? WHERE id=1',[JSON.stringify(withExpense)]);
  const restored=(await store.read()).state;
  expect(restored.cashExpenses.map(e=>e.id)).toEqual(['older']);
  expect(restored.cashRecurring.map(e=>e.id)).toEqual([gym.id]);expect(restored.cashBalances.map(e=>e.id)).toEqual(['synthetic-february']);
 });
 it('keeps the current cash fields when undoing a non-cash change and preserves them across report refresh',async()=>{
  await store.mutate(recurring());
  await store.mutate({action:'budget',revision:1,category:'Кава',from:'2090-01',amount:6000});
  await store.mutate(balance({},'create',2));
  await store.mutate({action:'undo',revision:3});
  let w=await store.read();expect(w.state.cashBalances).toEqual([]);expect(w.state.cashRecurring).toHaveLength(1);
  await store.mutate(balance({},'create',4));
  await store.mutate({action:'budget',revision:5,category:'Кава',from:'2090-02',amount:7000});
  await store.mutate({action:'undo',revision:6});
  w=await store.read();expect(w.state.cashBalances).toHaveLength(1);expect(w.state.cashRecurring).toHaveLength(1);
  const report=fixture();report.coverage.generatedAt='2090-03-02';await store.seed(report,true);
  w=await store.read();expect(w.state.cashBalances).toHaveLength(1);expect(w.state.cashRecurring).toHaveLength(1);
 });
});
