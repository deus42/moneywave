import {describe,it,expect,beforeEach,afterEach} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {applyHistoryPlan,emptyHistoryPlan,uniqueFeePairs,uniqueBalanceBridge,uniqueRepeatedRoutePairs} from '@/server/reconciliation/history-mapping';
let db:EncryptedDatabase,dir:string;
beforeEach(async()=>{dir=await mkdtemp(join(tmpdir(),'wave-map-synthetic-'));db=await openEncryptedDatabase(join(dir,'test.db'),Buffer.alloc(32,12));await applyMigrations(db);await db.run("INSERT INTO providers(id,code,display_name) VALUES('test','test','SYNTHETIC')");for(const id of ['a','b'])await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'test','PERSONAL','bank','EUR','SYNTHETIC')",[id]);for(const [id,account,minor] of [['d','a','-10200'],['c','b','10000']])await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind) VALUES(?,?,CAST(? AS INTEGER),'EUR',?,'2090-01-02T00:0:0','unclassified')",[id,account,minor,id==='d'?'debit':'credit']);});
afterEach(async()=>{await db.close();await rm(dir,{recursive:true,force:true});});
describe('historical mapping guards',()=>{
 it('retires a wrong accepted pair without deleting evidence and replaces it atomically',async()=>{
  await applyHistoryPlan(db,{...emptyHistoryPlan(),pairs:[{debitIds:['d'],creditIds:['c'],evidence:'source_account_exact'}]});
  const old=(await db.get<{id:string}>('SELECT id FROM movement_groups'))!.id;
  for(const [id,minor,direction] of [['d2','-10000','debit'],['c2','10200','credit']])await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind) VALUES(?,'a',CAST(? AS INTEGER),'EUR',?,'2090-01-02','unclassified')",[id,minor,direction]);
  const plan={...emptyHistoryPlan(),superseded:[{groupId:old,entryIds:['d','c'],reason:'SYNTHETIC identity correction'}],pairs:[{debitIds:['d'],creditIds:['c2'],evidence:'source_account_exact' as const},{debitIds:['d2'],creditIds:['c'],evidence:'source_account_exact' as const}]};
  await expect(applyHistoryPlan(db,{...plan,pairs:plan.pairs.slice(0,1)})).rejects.toThrow('HISTORY_SUPERSESSION_UNCOVERED');
  expect((await db.get<{status:string}>('SELECT status FROM movement_groups WHERE id=?',[old]))?.status).toBe('confirmed');
  await applyHistoryPlan(db,plan);
  expect((await db.get<{status:string}>('SELECT status FROM movement_groups WHERE id=?',[old]))?.status).toBe('unlinked');
  const audit=await db.get<{payload:string}>("SELECT safe_details_json AS payload FROM audit_events WHERE event_code='WAVE_MAPPING_SUPERSEDED' AND entity_id=?",[old]);
  expect(JSON.parse(audit!.payload).legs).toHaveLength(2);
  expect(await db.all('SELECT * FROM movement_legs WHERE movement_group_id=?',[old])).toHaveLength(0);
  expect(await db.all("SELECT * FROM audit_events WHERE event_code='WAVE_MAPPING_SUPERSEDED'")).toHaveLength(1);
  await expect(applyHistoryPlan(db,plan)).rejects.toThrow('HISTORY_SUPERSESSION_CHANGED');
 });
 it('requires amount, explicit fee, identity and mutual uniqueness',()=>{
  const d={id:'d',accountId:'a',currency:'EUR',date:'2090-01-02',minor:'-10200',fee:'200',eligible:true,targets:['b']},c={...d,id:'c',accountId:'b',minor:'10000',fee:'0',targets:[]};
  expect(uniqueFeePairs([d],[c])).toHaveLength(1);
  expect(uniqueFeePairs([{...d,targets:[]}],[c])).toHaveLength(0);
  expect(uniqueFeePairs([d],[c,{...c,id:'other'}])).toHaveLength(0);
  expect(uniqueBalanceBridge([{accountId:'a',from:'2090-01-01',to:'2090-01-03',minor:-200n},{accountId:'b',from:'2090-01-01',to:'2090-01-03',minor:-200n}],'2090-01-02',-200n)).toBeNull();
 });
 it('uses repeated exact route identity to disambiguate duplicate top-up amounts',()=>{
  const row=(id:string,date:string,direction:'debit'|'credit',description:string,groupId:string|null,accountId=direction==='debit'?'a':'b')=>({id,date,direction,description,groupId,groupEvidence:groupId?'automatic_exact':null,accountId,currency:'EUR',minor:direction==='debit'?'-10000':'10000'});
  const history=[row('old-out-1','2090-01-01','debit','SYNTHETIC destination', 'group-1'),row('old-in-1','2090-01-01','credit','Top-up by *1111','group-1'),row('old-out-2','2090-01-08','debit','SYNTHETIC destination','group-2'),row('old-in-2','2090-01-08','credit','Top-up by *1111','group-2')];
  const outgoing=row('new-out','2090-02-01','debit','SYNTHETIC destination',null),matching=row('new-in','2090-02-01','credit','Top-up by *1111',null),other=row('other-in','2090-02-01','credit','Top-up by *2222',null);
  expect(uniqueRepeatedRoutePairs([...history,outgoing,matching,other],new Set())).toEqual([{debit:outgoing,credit:matching}]);
  expect(uniqueRepeatedRoutePairs([...history.slice(0,2),outgoing,matching,other],new Set())).toEqual([]);
  expect(uniqueRepeatedRoutePairs([...history.map(e=>({...e,groupEvidence:'owner_exchange'})),outgoing,matching,other],new Set())).toEqual([]);
  expect(uniqueRepeatedRoutePairs([...history.map(e=>({...e,date:e.date.replace('2090-01','2090-03')})),outgoing,matching,other],new Set())).toEqual([]);
  expect(uniqueRepeatedRoutePairs([...history,outgoing,matching,{...matching,id:'competing-in'}],new Set())).toEqual([]);
  expect(uniqueRepeatedRoutePairs([...history,outgoing,matching,other],new Set(['new-out']))).toEqual([]);
 });
 it('atomically normalizes dates and persists disjoint pairs with readback',async()=>{
  const plan=emptyHistoryPlan();plan.dates=[{id:'d',before:'2090-01-02T00:0:0',after:'2090-01-02T00:00:00'}];plan.pairs=[{debitIds:['d'],creditIds:['c'],evidence:'source_fee_exact',fee:{minor:'200',currency:'EUR'}}];
  await applyHistoryPlan(db,plan);
  expect((await db.all('SELECT * FROM movement_groups')).length).toBe(1);
  expect((await db.get<{n:number}>('SELECT COUNT(*) AS n FROM cost_components'))?.n).toBe(1);
  await expect(applyHistoryPlan(db,{...emptyHistoryPlan(),pairs:plan.pairs})).rejects.toThrow('HISTORY_PAIR_ALREADY_LINKED');
  expect((await db.all('SELECT * FROM movement_groups')).length).toBe(1);
 });
 it('records a same-currency transfer difference as unexplained, never as a fee',async()=>{
  const pair={debitIds:['d'],creditIds:['c'],evidence:'source_account_gap' as const};
  await applyHistoryPlan(db,{...emptyHistoryPlan(),pairs:[pair]});
  const cost=await db.get<{method:string;minor:string}>("SELECT method,CAST(amount_minor AS TEXT) AS minor FROM cost_components");
  expect(cost).toMatchObject({method:'unexplained_gap',minor:'200'});
  expect((await db.get<{kind:string}>("SELECT evidence_kind AS kind FROM movement_groups"))?.kind).toBe('source_account_gap');
  await expect(applyHistoryPlan(db,{...emptyHistoryPlan(),pairs:[pair]})).rejects.toThrow('HISTORY_PAIR_ALREADY_LINKED');
 });
 it('rejects an implausibly large unexplained gap without writing a movement',async()=>{
  await db.run("UPDATE ledger_entries SET amount_minor=-15000 WHERE id='d'");
  await expect(applyHistoryPlan(db,{...emptyHistoryPlan(),pairs:[{debitIds:['d'],creditIds:['c'],evidence:'source_account_gap'}]})).rejects.toThrow('HISTORY_GAP_AMOUNT_INVALID');
  expect(await db.all('SELECT id FROM movement_groups')).toHaveLength(0);
 });
 it('rolls back earlier changes if optimistic source checks fail',async()=>{
  const plan=emptyHistoryPlan();plan.dates=[{id:'d',before:'2090-01-02T00:0:0',after:'2090-01-02T00:00:00'},{id:'missing',before:'2090-01-02T00:0:0',after:'2090-01-02T00:00:00'}];await expect(applyHistoryPlan(db,plan)).rejects.toThrow('HISTORY_DATE_CHANGED');
  expect((await db.get<{date:string}>('SELECT occurred_at AS date FROM ledger_entries WHERE id=\'d\''))?.date).toBe('2090-01-02T00:0:0');
 });
 it('materializes a cash counterpart only once with exact statement amount and date',async()=>{
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES('cash','test','PERSONAL','cash','EUR','SYNTHETIC cash')");
  const plan=emptyHistoryPlan();plan.cashLegs=[{bankId:'c',accountId:'cash',currency:'EUR',minor:'-10000',date:'2090-01-02T00:0:0'}];
  await applyHistoryPlan(db,plan);expect((await db.get<{minor:string}>("SELECT CAST(amount_minor AS TEXT) AS minor FROM ledger_entries WHERE id='wave-cash:c'"))?.minor).toBe('-10000');
  await expect(applyHistoryPlan(db,plan)).rejects.toThrow('HISTORY_CASH_ALREADY_LINKED');
 });
 it('materializes an ATM withdrawal into owned cash without inventing a later deposit',async()=>{
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES('cash','test','PERSONAL','cash','EUR','SYNTHETIC cash')");
  const plan=emptyHistoryPlan();plan.cashLegs=[{bankId:'d',accountId:'cash',currency:'EUR',minor:'10200',date:'2090-01-02T00:0:0',kind:'withdrawal'}];
  await applyHistoryPlan(db,plan);
  expect(await db.get<{minor:string;direction:string;date:string}>("SELECT CAST(amount_minor AS TEXT) AS minor,direction,occurred_at AS date FROM ledger_entries WHERE id='wave-cash:d'")).toMatchObject({minor:'10200',direction:'credit',date:'2090-01-02T00:0:0'});
  expect((await db.get<{evidence:string}>("SELECT evidence_kind AS evidence FROM movement_groups WHERE id='wave-cash-group:d'"))?.evidence).toBe('cash_withdrawal_description');
  await expect(applyHistoryPlan(db,plan)).rejects.toThrow('HISTORY_CASH_ALREADY_LINKED');
 });
});
