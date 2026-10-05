import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {cashHistory} from '@/server/workspace/cash-history';
import type {CashBalanceFact} from '@/server/workspace/cash-ledger';
import {FinanceCenters} from '@/server/read-model/finance-centers';

describe('cash monthly source history (synthetic only)',()=>{
 let root:string,db:EncryptedDatabase;
 beforeEach(async()=>{
  root=await mkdtemp(join(tmpdir(),'moneywave-cash-history-'));db=await openEncryptedDatabase(join(root,'test.db'),Buffer.alloc(32,67));await applyMigrations(db);
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('synthetic-provider','cash','SYNTHETIC')");
  for(const id of ['synthetic-cash','synthetic-other'])await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'synthetic-provider','PERSONAL','cash','EUR',?)",[id,id]);
  await db.run("INSERT INTO manual_workbooks(id,contract_version) VALUES('synthetic-book','1')");
  for(const [id,kind,account] of [['synthetic-series','cash','synthetic-cash'],['synthetic-bank','bank',null],['synthetic-other-series','cash','synthetic-other']] as const){
   await db.run("INSERT INTO manual_position_series(id,lineage_id,label_key,display_name,provider_code,position_kind,currency,account_id) VALUES(?,'synthetic-book',?,?,'cash',?,'EUR',?)",[id,id.repeat(64).slice(0,64),id,kind,account]);
  }
  await db.run("INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES('synthetic-artifact',?,X'0102',2,'manual_positions','1')",['a'.repeat(64)]);
  await db.run("INSERT INTO manual_import_batches(id,lineage_id,artifact_id,cell_count,backup_status) VALUES('synthetic-batch','synthetic-book','synthetic-artifact',2,'verified')");
  await fact('first','synthetic-series','2090-01','123456789012345');
  await fact('last','synthetic-series','2090-03','42000');
  await fact('future','synthetic-series','2090-04','50000');
  await fact('bank','synthetic-bank','2090-02','10000');
  await fact('other','synthetic-other-series','2090-01','70000');
  for(const [id,address] of [['source-one','G2'],['source-two','G8']])await db.run("INSERT INTO manual_source_cells(id,batch_id,sheet_name,cell_address,disposition,fact_id) VALUES(?,'synthetic-batch','Savings',?,'linked_to_ledger','first')",[id,address]);
 });
 async function fact(id:string,series:string,period:string,amount:string){await db.run('INSERT INTO manual_position_facts(id,series_id,period,amount_minor) VALUES(?,?,?,CAST(? AS INTEGER))',[id,series,period,amount]);}
 afterEach(async()=>{await db.close();await rm(root,{recursive:true,force:true});});
 it('keeps exact month observations and cell provenance without filling missing months or including future/bank positions',async()=>{
  const before=await db.all('SELECT * FROM manual_position_facts');await db.exec('PRAGMA query_only=ON');
  const rows=await cashHistory(db,'2090-03-31');
  expect(rows).toHaveLength(3);expect(rows.map(r=>r.period)).toEqual(['2090-03','2090-01','2090-01']);
  expect(rows.find(r=>r.period==='2090-01'&&r.accountId==='synthetic-cash')).toMatchObject({amountMinor:'123456789012345',conflicting:false,sources:[{sheet:'Savings',address:'G2'},{sheet:'Savings',address:'G8'}]});
  expect((await cashHistory(db,'2090-03-15')).map(r=>r.period)).toEqual(['2090-01','2090-01']);
  expect(await db.all('SELECT * FROM manual_position_facts')).toEqual(before);
 });
 it('keeps differing same-month sources unresolved and does not merge different accounts of the same currency',async()=>{
  await fact('conflict','synthetic-series','2090-01','12500');
  const rows=await cashHistory(db,'2090-01-31');
  expect(rows).toHaveLength(2);
  expect(rows.find(r=>r.accountId==='synthetic-cash')).toMatchObject({amountMinor:null,conflicting:true});
  expect(rows.find(r=>r.accountId==='synthetic-other')).toMatchObject({amountMinor:'70000',conflicting:false});
 });
});

// CSH-04: each month's change split into recorded movements, recorded spending and a neutral remainder.
describe('cash monthly flow (synthetic only)',()=>{
 let root:string,db:EncryptedDatabase;
 const outflows=[
  {accountId:'synthetic-eur',currency:'EUR',date:'2090-01-09',amountMinor:500},   // before the opening
  {accountId:'synthetic-eur',currency:'EUR',date:'2090-01-25',amountMinor:3000},
  {accountId:'synthetic-eur',currency:'EUR',date:'2090-02-28',amountMinor:1000},
  {accountId:'synthetic-eur',currency:'USD',date:'2090-02-01',amountMinor:9999},  // another currency
  {accountId:'synthetic-usd',currency:'USD',date:'2090-02-11',amountMinor:200},
 ].map((o,i)=>({...o,id:`o${i}`,eur:o.amountMinor,category:'Synthetic',description:'',recurringId:null}));
 const facts=(balances:CashBalanceFact[]=[])=>({outflows,balances});
 beforeEach(async()=>{
  root=await mkdtemp(join(tmpdir(),'moneywave-cash-gaps-'));db=await openEncryptedDatabase(join(root,'test.db'),Buffer.alloc(32,68));await applyMigrations(db);
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('synthetic-provider','cash','SYNTHETIC')");
  await db.run("INSERT INTO manual_workbooks(id,contract_version) VALUES('synthetic-book','1')");
  for(const [account,currency] of [['synthetic-eur','EUR'],['synthetic-usd','USD'],['synthetic-late','EUR'],['synthetic-bare','EUR']] as const){
   await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'synthetic-provider','PERSONAL','cash',?,?)",[account,currency,account]);
   await db.run("INSERT INTO manual_position_series(id,lineage_id,label_key,display_name,provider_code,position_kind,currency,account_id) VALUES(?,'synthetic-book',?,?,'cash','cash',?,?)",[account+'-series',account.padEnd(64,'x'),account,currency,account]);
  }
  await db.run("INSERT INTO manual_position_series(id,lineage_id,label_key,display_name,provider_code,position_kind,currency,account_id) VALUES('synthetic-loose-series','synthetic-book',?,'loose','cash','cash','EUR',NULL)",['l'.repeat(64)]);
  for(const [account,date,amount,currency] of [['synthetic-eur','2090-01-10',100000,'EUR'],['synthetic-usd','2089-12-01',50000,'USD'],['synthetic-late','2090-03-01',0,'EUR']] as const)
   await db.run("INSERT INTO cash_opening_balances(account_id,opening_date,balance_minor,currency,evidence_kind) VALUES(?,?,?,?,'user_asserted')",[account,date,amount,currency]);
  for(const [id,account,amount,currency,at] of [
   ['before-opening','synthetic-eur',7777,'EUR','2090-01-05T12:00:00Z'],['withdrawal','synthetic-eur',50000,'EUR','2090-01-20T09:00:00Z'],
   ['other-currency','synthetic-eur',5000,'USD','2090-01-21T09:00:00Z'],['deposit','synthetic-eur',-20000,'EUR','2090-02-15T10:00:00Z'],
   ['month-end','synthetic-eur',10000,'EUR','2090-03-31T23:59:59Z'],['next-month','synthetic-eur',999,'EUR','2090-04-01T00:00:00Z'],
   ['usd-in','synthetic-usd',1000,'USD','2090-02-10T08:00:00Z']] as const)
   await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind) VALUES(?,?,?,?,?,?,'synthetic')",[id,account,amount,currency,amount<0?'debit':'credit',at]);
  for(const [series,period,amount] of [
   ['synthetic-eur','2089-12',90000],['synthetic-eur','2090-01',150000],['synthetic-eur','2090-02',129700],['synthetic-eur','2090-03',138500],
   ['synthetic-usd','2090-01',50000],['synthetic-usd','2090-03',50300],['synthetic-late','2090-02',1000],['synthetic-late','2090-03',1500],
   ['synthetic-bare','2090-01',100],['synthetic-loose','2090-01',5]] as const)await fact(`${series}-${period}`,series+'-series',period,amount);
 });
 async function fact(id:string,series:string,period:string,amount:number){await db.run('INSERT INTO manual_position_facts(id,series_id,period,amount_minor) VALUES(?,?,?,?)',[id,series,period,amount]);}
 afterEach(async()=>{await db.close();await rm(root,{recursive:true,force:true});});
 const flow=(rows:Awaited<ReturnType<typeof cashHistory>>,account:string|null)=>Object.fromEntries(rows.filter(r=>r.accountId===account).map(r=>[r.period,r.changeMinor===null?null:[r.changeMinor,r.inMinor,r.outMinor,r.recordedMinor,r.unrecordedMinor]]));

 it('splits each change into recorded movements, recorded spending and the remainder with exact boundaries',async()=>{
  await db.exec('PRAGMA query_only=ON');
  const rows=await cashHistory(db,'2090-03-31',facts());
  // [change, in, out, recorded, unrecorded]; January starts the series (its interval begins before the opening).
  expect(flow(rows,'synthetic-eur')).toEqual({'2089-12':null,'2090-01':null,'2090-02':['-20300','0','-20000','1000','700'],'2090-03':['8800','10000','0','0','-1200']});
  // A skipped month belongs to the next observation; another currency on the account is ignored.
  expect(flow(rows,'synthetic-usd')).toEqual({'2090-01':null,'2090-03':['300','1000','0','200','-500']});
  expect(flow(rows,'synthetic-late')).toEqual({'2090-02':null,'2090-03':null});
  expect(flow(rows,'synthetic-bare')).toEqual({'2090-01':null});
  expect(flow(rows,null)).toEqual({'2090-01':null});
  for(const r of rows.filter(r=>r.changeMinor!==null))
   expect(BigInt(r.changeMinor!)).toBe(BigInt(r.inMinor!)+BigInt(r.outMinor!)-BigInt(r.recordedMinor!)+BigInt(r.unrecordedMinor!));
  expect(rows.every(r=>r.origin==='workbook'&&r.entryId===null)).toBe(true);
 });
 it('leaves a conflicting month without flow and measures the next month from the last eligible one',async()=>{
  await fact('conflict','synthetic-eur-series','2090-02',1);
  const rows=await cashHistory(db,'2090-03-31',facts());
  expect(rows.find(r=>r.accountId==='synthetic-eur'&&r.period==='2090-02')).toMatchObject({conflicting:true,amountMinor:null,changeMinor:null,unrecordedMinor:null});
  expect(flow(rows,'synthetic-eur')['2090-03']).toEqual(['-11500','10000','-20000','1000','-500']);
 });
 it('adds owner month-end entries as observations: once when equal to the workbook, a conflict otherwise',async()=>{
  const owner={id:'owner-april',accountId:'synthetic-eur',currency:'EUR',period:'2090-04',amountMinor:'130000'};
  let rows=await cashHistory(db,'2090-04-30',facts([owner,{id:'owner-equal',accountId:'synthetic-eur',currency:'EUR',period:'2090-03',amountMinor:'138500'}]));
  expect(rows.find(r=>r.accountId==='synthetic-eur'&&r.period==='2090-04')).toMatchObject({origin:'owner',entryId:'owner-april',amountMinor:'130000',
   changeMinor:'-8500',inMinor:'999',outMinor:'0',recordedMinor:'0',unrecordedMinor:'-9499'});
  expect(rows.filter(r=>r.accountId==='synthetic-eur'&&r.period==='2090-03')).toEqual([expect.objectContaining({origin:'workbook',amountMinor:'138500',conflicting:false})]);
  rows=await cashHistory(db,'2090-04-30',facts([{...owner,period:'2090-03',amountMinor:'1'}]));
  expect(rows.find(r=>r.accountId==='synthetic-eur'&&r.period==='2090-03')).toMatchObject({conflicting:true,amountMinor:null});
  // An entry for a month that has not ended yet is not an observation.
  expect((await cashHistory(db,'2090-04-29',facts([owner]))).some(r=>r.period==='2090-04')).toBe(false);
 });
 it('anchors capital on a later owner month and applies only later outflows after it',async()=>{
  const centers=new FinanceCenters(db,()=>new Date('2090-05-15T12:00:00Z'));
  const recurring={id:'cash-recurring:gym:2090-05',accountId:'synthetic-eur',currency:'EUR',date:'2090-05-03',amountMinor:4000,eur:4000,category:'Synthetic',description:'',recurringId:'gym'};
  const april={...recurring,id:'cash-recurring:gym:2090-04',date:'2090-04-03'};
  const owner={id:'owner-april',accountId:'synthetic-eur',currency:'EUR',period:'2090-04',amountMinor:'130000'};
  const position=async(input:Parameters<FinanceCenters['capital']>[3])=>(await centers.capital('2090-05-15','EUR',undefined,input)).positions.find(p=>p.accountId==='synthetic-eur')!;
  // Workbook March + April movement − both occurrences.
  expect((await position({outflows:[april,recurring],balances:[]})).nativeMinor).toBe('131499');
  // The owner April month already includes April's occurrence and movement.
  expect(await position({outflows:[april,recurring],balances:[owner]})).toMatchObject({nativeMinor:'126000',precision:'month',observedAt:'2090-04',manualEvidence:expect.objectContaining({origin:'owner'})});
  expect(await position({outflows:[],balances:[{...owner,period:'2090-03',amountMinor:'1'}]})).toMatchObject({status:'conflict',nativeMinor:null});
  // A plain outflow list still works for older callers.
  expect((await position([recurring])).nativeMinor).toBe('135499');
 });
 it('ignores months after the cutoff and needs no outflows',async()=>{
  expect(flow(await cashHistory(db,'2090-03-15',facts()),'synthetic-eur')).toEqual({'2089-12':null,'2090-01':null,'2090-02':['-20300','0','-20000','1000','700']});
  expect(flow(await cashHistory(db,'2090-02-28'),'synthetic-eur')['2090-02']).toEqual(['-20300','0','-20000','0','-300']);
 });
});
