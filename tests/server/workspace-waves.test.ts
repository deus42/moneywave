import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceWavesReader,explainCash,type WaveEntry,type WaveAccount} from '@/server/workspace/waves';
import {initialState,reportSchema} from '@/server/workspace/model';
import {createWorkspaceServer} from '@/server/workspace/http';
import {WorkspaceStore} from '@/server/workspace/store';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import type {CashMonthObservation} from '@/server/workspace/cash-history';

const report=()=>reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-03-31',generatedAt:'2090-04-01'},ledgerDigest:'synthetic',sources:[],rows:[],months:['2090-01','2090-02','2090-03'].map(month=>({month,income:0,tax:0,bank:0,netSpending:0,grossSpending:0,partial:false})),plan:{},collections:[]});
let db:EncryptedDatabase,root:string;
async function account(id:string,currency='EUR',type='card') {await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'synthetic','PERSONAL',?,?,?)",[id,type,currency,`SYNTHETIC ${id}`]);}
async function entry(id:string,accountId:string,amount:string,kind='transfer_out',date:string|null='2090-02-10',currency='EUR',description='SYNTHETIC transfer'){await db.run('INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind,private_description) VALUES(?,?,CAST(? AS INTEGER),?,?,?,?,?)',[id,accountId,amount,currency,BigInt(amount)<0n?'debit':'credit',date,kind,description]);}
async function group(id:string,entries:string[]){await db.run("INSERT INTO movement_groups(id,status,evidence_kind) VALUES(?,'confirmed','synthetic')",[id]);for(const [i,e] of entries.entries())await db.run("INSERT INTO movement_legs(id,movement_group_id,ledger_entry_id,leg_kind,position) SELECT ?,?,id,entry_kind,? FROM ledger_entries WHERE id=?",[`${id}-${i}`,id,i,e]);}
const read=async(from='2090-01-01',to='2090-03-31',r=report(),state=initialState(r),all=false)=>{await db.exec('PRAGMA query_only=ON');return new WorkspaceWavesReader(db).read({from,to},r,state,'2090-04-01',all);};
beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'moneywave-waves-'));db=await openEncryptedDatabase(join(root,'synthetic.db'),Buffer.alloc(32,41));await applyMigrations(db);await db.run("INSERT INTO providers(id,code,display_name) VALUES('synthetic','synthetic','SYNTHETIC')");await account('a');await account('b');await account('cash','EUR','cash');});
afterEach(async()=>{await db.close();await rm(root,{recursive:true,force:true});});

describe('complete Waves read model',()=>{
 it('uses explicit merchant evidence when a later import is absent from the saved report, preserving transfer priority',async()=>{
  await db.run("INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES('merchant-artifact',?,X'01',1,'synthetic','1')",['7'.repeat(64)]);
  await db.run("INSERT INTO import_batches(id,artifact_id,status,row_count) VALUES('merchant-batch','merchant-artifact','committed',4)");
  const cases=[['merchant',{sourceCategory:'Цифрові товари'}],['mcc-merchant',{mcc:'5734'}],['p2p-priority',{sourceCategory:'Цифрові товари',mcc:'4829'}],['unclassified-unknown',{}]] as const;
  for(const [i,[id,metadata]] of cases.entries()){
   await entry(id,'a','-18000','unclassified',undefined,'EUR','SYNTHETIC '+id);
   await db.run("INSERT INTO source_records(id,batch_id,source_row_number,dedupe_fingerprint,row_state,source_metadata_json) VALUES(?,?,?,?, 'posted', ?)",[id+'-source','merchant-batch',i+1,String(i+2).repeat(64),JSON.stringify(metadata)]);
   await db.run("INSERT INTO transaction_evidence(id,ledger_entry_id,source_record_id,observed_amount_minor,observed_currency,observed_direction) VALUES(?,?,?,-18000,'EUR','debit')",[id+'-evidence',id,id+'-source']);
  }
  const before=await db.all('SELECT * FROM ledger_entries'),result=await read();
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId).sort()).toEqual(['p2p-priority','unclassified-unknown']);
  expect(await db.all('SELECT * FROM ledger_entries')).toEqual(before);
 });
 it('discloses an owner salary origin of an uncovered debit without minting income or removing the funding gap',async()=>{
  await db.run("UPDATE accounts SET owner_scope='SOLE_PROPRIETOR' WHERE id='a'");
  await entry('salary-draw','a','-7000','transfer_out');await entry('salary-received','b','7000','transfer_in');await group('salary-route',['salary-draw','salary-received']);
  await db.run("INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES('salary-artifact',?,X'01',1,'synthetic','1')",['8'.repeat(64)]);
  await db.run("INSERT INTO import_batches(id,artifact_id,status,row_count) VALUES('salary-batch','salary-artifact','committed',1)");
  await db.run("INSERT INTO source_records(id,batch_id,source_row_number,dedupe_fingerprint,row_state,source_metadata_json) VALUES('salary-source','salary-batch',1,?,'posted',?)",['9'.repeat(64),JSON.stringify({waveFundingOrigin:'SYNTHETIC salary',waveFundingProvenance:'owner_confirmed',waveFundingMissing:'SYNTHETIC incoming statement absent',wavePurpose:'own_transfer'})]);
  await db.run("INSERT INTO transaction_evidence(id,ledger_entry_id,source_record_id,observed_amount_minor,observed_currency,observed_direction) VALUES('salary-evidence','salary-draw','salary-source',-7000,'EUR','debit')");
  const result=await read(),gap=result.flow!.roots.find(r=>r.id.startsWith('gap:'))!;
  expect(gap).toMatchObject({kind:'unknown',amountMinor:'7000',label:'SYNTHETIC salary · поза покриттям виписки',provenance:'owner_confirmed_missing_statement',missing:'SYNTHETIC incoming statement absent'});
  expect(result.flow!.totals.sourceEurMinor).toBe('0');expect(result.mapping?.unresolvedTransfers).toEqual([]);expect(result.mapping?.status).toBe('needs_evidence');
  expect(result.entries.find(e=>e.id==='salary-draw')).toMatchObject({purpose:'own_transfer',fundingOrigin:'SYNTHETIC salary'});
 });
 it('retains every canonical foreign-bank entry for account tabs without adding synthetic cash or Ukrainian-bank activity',async()=>{
  for(const provider of ['wise','revolut','erste','zen']){
   await db.run('INSERT OR IGNORE INTO providers(id,code,display_name) VALUES(?,?,?)',[provider,provider,'SYNTHETIC '+provider]);
   await account('synthetic-'+provider);
   await db.run('UPDATE accounts SET provider_id=(SELECT id FROM providers WHERE code=?) WHERE id=?',[provider,'synthetic-'+provider]);
   await entry(provider+'-purchase','synthetic-'+provider,'-1234','terminal_personal_expense');
   await entry(provider+'-fee','synthetic-'+provider,'-25','explicit_fee');
   await entry(provider+'-credit','synthetic-'+provider,'2000','transfer_in');
   await entry(provider+'-earlier','synthetic-'+provider,'3000','transfer_in','2090-01-15');
   await entry(provider+'-future','synthetic-'+provider,'4000','transfer_in','2091-01-15');
  }
  await entry('unrelated-purchase','a','-100','terminal_personal_expense');
  const before=await db.all('SELECT * FROM ledger_entries'),r=await read('2090-02-01','2090-02-28');
  expect(r.accountEntryIds).toHaveLength(16);expect(new Set(r.accountEntryIds).size).toBe(16);
  for(const provider of ['wise','revolut','erste','zen']){
   expect(r.accountEntryIds).toContain(provider+'-purchase');expect(r.accountEntryIds).not.toContain(provider+'-future');
   expect(r.entries.find(e=>e.id===provider+'-purchase')).toMatchObject({amountMinor:'-1234',inPeriod:true});
   expect(r.entries.find(e=>e.id===provider+'-earlier')?.inPeriod).toBe(false);
  }
  expect(r.accountEntryIds).not.toContain('unrelated-purchase');
  expect(r.flow?.links.flatMap(l=>l.entryIds)).not.toContain('wise-purchase');
  expect(await db.all('SELECT * FROM ledger_entries')).toEqual(before);
 });
 it('exposes a cash-purchase overlay as presentation intent without inferring a receipt or changing records',async()=>{
  await entry('synthetic-fx','a','-12000','transfer_out');
  const r=report(),state=initialState(r);state.overrides['synthetic-fx']={operationType:'cash_fx',category:'synthetic',note:'',excluded:true};
  const before=await db.all('SELECT * FROM ledger_entries'),result=await read('2090-02-01','2090-02-28',r,state);
  expect(result.entries.find(e=>e.id==='synthetic-fx')).toMatchObject({cashIntent:'exchange',amountMinor:'-12000'});
  expect(result.entries.filter(e=>e.accountId==='cash')).toHaveLength(0);expect(result.estimatedFlow).toBeUndefined();
  expect(await db.all('SELECT * FROM ledger_entries')).toEqual(before);
 });
 it('exposes the canonical dated balance separately from transfer volume without a write',async()=>{
  await entry('in','a','70000','transfer_in');await entry('out','a','-10000');
  await db.run("INSERT INTO balance_snapshots(id,account_id,balance_minor,currency,observed_at,evidence_kind) VALUES('synthetic-close','a',54321,'EUR','2090-02-10','statement')");
  const before=await db.all('SELECT * FROM ledger_entries'),result=await read();
  expect(result.balances).toMatchObject({asOf:'2090-03-31'});
  expect(result.balances?.positions.find(p=>p.id==='a')).toMatchObject({nativeMinor:'54321',observedAt:'2090-02-10',source:'statement',carriedForward:true});
  expect(result.flow?.totals.receivedEurMinor).toBe('70000');expect(await db.all('SELECT * FROM ledger_entries')).toEqual(before);
 });
 it('shows every credit once regardless of classification, preserving grouped counterparts outside the selected month',async()=>{
  await entry('out','a','-1000','transfer_out','2090-01-31');await entry('in','b','1000','transfer_in','2090-02-01');await group('direct',['out','in']);
  await entry('income','a','5000','business_income');await entry('refund','b','100','terminal_personal_expense');await entry('unknown','b','200','unclassified');await entry('future','b','900','transfer_in','2091-01-01');
  const result=await read('2090-02-01','2090-02-28');expect(result.counts.credits).toBe(4);
  const actual=result.routes.filter(r=>r.status!=='hypothesis').flatMap(r=>r.entryIds).filter(id=>result.entries.find(e=>e.id===id)?.direction==='credit');
  expect(actual.sort()).toEqual(['in','income','refund','unknown']);expect(new Set(actual).size).toBe(actual.length);
  expect(result.entries.find(e=>e.id==='out')?.inPeriod).toBe(false);expect(result.entries.some(e=>e.id==='future')).toBe(false);
 });
 it('retains exact large native integers, multi-leg groups and their fee component once',async()=>{
  await entry('out','a','-9007199254740993');await entry('in1','b','9007199254740992','transfer_in');await entry('in2','cash','1','transfer_in');await entry('fee','a','-1','explicit_fee');await group('multi',['out','in1','in2','fee']);
  await db.run("INSERT INTO cost_components(id,movement_group_id,method,amount_minor,currency,estimated) VALUES('fee-cost','multi','explicit_statement_fee',1,'EUR',0)");
  const r=await read();expect(r.routes).toHaveLength(1);expect(r.routes[0]?.entryIds).toHaveLength(4);expect(r.routes[0]?.costs).toEqual([{method:'explicit_statement_fee',minor:'1',currency:'EUR'}]);expect(r.entries.find(e=>e.id==='out')?.amountMinor).toBe('-9007199254740993');
 });
 it('keeps candidate alternatives separate, excludes established expense debits and never persists guesses',async()=>{
  for(const id of ['one','two'])await entry(id,'a','-1000');await entry('receipt','b','1000','transfer_in');await entry('expense','a','-1000','terminal_personal_expense');await entry('corrected','a','-1000','unclassified');
  const r=report();r.rows.push({id:'corrected',date:'2090-02-10',eur:1000,group:'SYNTHETIC food',description:'SYNTHETIC',provider:'synthetic',source:'ledger',sourceRefs:[],excluded:false,unresolved:false});
  const before=await db.all('SELECT * FROM movement_groups');const result=await read(undefined,undefined,r);expect(result.routes.filter(r=>r.status==='hypothesis').map(r=>r.entryIds).sort()).toEqual([['one','receipt'],['two','receipt']]);expect(await db.all('SELECT * FROM movement_groups')).toEqual(before);
 });
 it('requires cached EUR evidence for cross-currency hypotheses and keeps it estimated',async()=>{
  await account('uah','UAH');await entry('debit','uah','-40000','transfer_out',undefined,'UAH');await entry('credit','b','1000','transfer_in');
  let r=await read();expect(r.counts.hypotheses).toBe(0);await db.exec('PRAGMA query_only=OFF');
  await db.run("INSERT INTO ledger_entry_valuations(ledger_entry_id,source_currency,target_currency,converted_amount_minor,requested_date,rate_text,source,publication_date,formula_version) VALUES('debit','UAH','EUR',-1000,'2090-02-10','0.025','NBU','2090-02-10','synthetic')");
  r=await read();expect(r.routes.find(r=>r.status==='hypothesis')).toMatchObject({estimated:true,comparisonCurrency:'EUR',differenceMinor:'0'});
 });
 it('uses cash/third-party descriptions only as a labelled possible path and bounds alternative count',async()=>{
  await entry('out','a','-1000','transfer_out',undefined,'EUR','Transfer to SYNTHETIC PERSON');await entry('receipt','b','1000','transfer_in',undefined,'EUR','Transfer from SYNTHETIC PERSON');
  for(let i=0;i<7;i++)await entry(`cash-${i}`,'a','-1000','transfer_out',undefined,'EUR','Cash withdrawal SYNTHETIC');
  const r=await read();expect(r.routes.find(r=>r.id==='candidate:out:receipt')?.via).toBe('third_party');expect(r.counts.hypotheses).toBe(5);expect(r.counts.omittedCandidates).toBe(3);expect(r.routes.some(r=>r.status==='hypothesis'&&r.via==='cash')).toBe(true);
 });
 it('excludes already linked direct legs from candidate reuse, unknown dates from calendar windows, and distant pairs',async()=>{
  await entry('direct-out','a','-1000');await entry('direct-in','b','1000','transfer_in');await group('matched',['direct-out','direct-in']);await entry('unlinked','b','1000','transfer_in');await entry('old','a','-1000','transfer_out','2090-01-01');
  await db.run("INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES('artifact',?,X'01',1,'synthetic','1')",['a'.repeat(64)]);
  await db.run("INSERT INTO import_batches(id,artifact_id,status,row_count) VALUES('batch','artifact','committed',1)");
  await db.run("INSERT INTO source_records(id,batch_id,source_row_number,dedupe_fingerprint,row_state) VALUES('source','batch',1,?,'unresolved')",['b'.repeat(64)]);
  await db.run("INSERT INTO unresolved_observations(id,source_record_id,position,account_id,amount_minor,currency,direction) VALUES('undated','source',0,'b',1000,'EUR','credit')");
  const r=await read();expect(r.counts.hypotheses).toBe(0);expect(r.counts.undated).toBe(1);expect(r.entries.some(e=>e.id==='pending:undated')).toBe(false);
  const all=await read(undefined,undefined,report(),undefined,true);expect(all.entries.some(e=>e.id==='pending:undated')).toBe(true);
 });
 it('includes unresolved transfer kinds without description wording and does not confuse business income or refunds with transfers',async()=>{
  await entry('out','a','-1000','unlinked_transfer_out',undefined,'EUR','SYNTHETIC merchant');await entry('in','b','1000','personal_income',undefined,'EUR','SYNTHETIC person');
  await entry('foreign','b','2000','unlinked_transfer_in',undefined,'EUR','SYNTHETIC');await entry('income','b','1000','business_income');await entry('refund','b','1000','terminal_personal_expense');
  const r=await read();expect(r.entries.find(e=>e.id==='foreign')?.transferLike).toBe(true);expect(r.routes.find(r=>r.suggested)?.entryIds).toEqual(['out','in']);expect(r.routes.filter(r=>r.status==='hypothesis')).toHaveLength(1);
  expect(r.entries.find(e=>e.id==='income')?.creditKind).toBe('income');expect(r.entries.find(e=>e.id==='refund')?.creditKind).toBe('refund');
 });
 it('audits statement-proven transfers even when an automatic category called them expenses',async()=>{
  await entry('p2p','a','-9400','terminal_personal_expense',undefined,'EUR','SYNTHETIC recipient');
  await entry('owner-expense','a','-1000','terminal_personal_expense',undefined,'EUR','SYNTHETIC final gift');
  await entry('therapist','a','-1000','terminal_personal_expense',undefined,'EUR','SYNTHETIC therapist');
  await entry('rent-old','a','-880','terminal_personal_expense','2090-01-10','EUR','SYNTHETIC named landlord');
  for(let i=1;i<=3;i++)await entry(`rent-${i}`,'a','-1200','terminal_personal_expense',`2090-02-${String(10+i).padStart(2,'0')}`,'EUR','SYNTHETIC named landlord');
  await db.run("INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES('p2p-artifact',?,X'01',1,'synthetic','1')",['c'.repeat(64)]);
  await db.run("INSERT INTO import_batches(id,artifact_id,status,row_count) VALUES('p2p-batch','p2p-artifact','committed',4)");
  for(const [i,id] of ['p2p','owner-expense','therapist','rent-old'].entries()){
   await db.run("INSERT INTO source_records(id,batch_id,source_row_number,dedupe_fingerprint,row_state,source_metadata_json) VALUES(?,?,?,?, 'posted', ?)",[id+'-source','p2p-batch',i+1,['d','e','f','g'][i]!.repeat(64),JSON.stringify({mcc:'4829'})]);
   await db.run("INSERT INTO transaction_evidence(id,ledger_entry_id,source_record_id,observed_amount_minor,observed_currency,observed_direction) VALUES(?,?,?,?, 'EUR','debit')",[id+'-evidence',id,id+'-source',i===0?-9400:i===3?-880:-1000]);
  }
  const r=report();for(const [id,eur] of [['p2p',9400],['owner-expense',1000]] as const)r.rows.push({id,date:'2090-02-10',eur,group:'SYNTHETIC spending',description:'SYNTHETIC',provider:'synthetic',source:'ledger',sourceRefs:[],excluded:false,unresolved:false});
  r.rows.push({id:'therapist',date:'2090-02-10',eur:1000,group:'Психолог',description:'SYNTHETIC',provider:'synthetic',source:'ledger',sourceRefs:[],excluded:false,unresolved:false});
  for(let i=1;i<=3;i++)r.rows.push({id:`rent-${i}`,date:`2090-02-${String(10+i).padStart(2,'0')}`,eur:1200,group:'Оренда',description:'SYNTHETIC',provider:'synthetic',source:'ledger',sourceRefs:[],excluded:false,unresolved:false});
  const state=initialState(r);state.overrides['owner-expense']={operationType:'expense',category:'SYNTHETIC spending',note:'',excluded:false};
  const result=await read(undefined,undefined,r,state);
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).toContain('p2p');
  expect(result.entries.find(e=>e.id==='p2p')?.transferLike).toBe(true);
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).not.toContain('owner-expense');
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).not.toContain('therapist');
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).not.toContain('rent-old');
 });
 it('keeps exact owner-confirmed support terminal and shows an intermediary cash route without a fabricated receipt',async()=>{
  await entry('salary','a','20000','business_income','2090-02-09');
  await entry('support','a','-3000','transfer_out',undefined,'EUR','SYNTHETIC family');
  await entry('cash-purchase','a','-5000','terminal_personal_expense',undefined,'EUR','SYNTHETIC intermediary');
  await entry('personal','a','-1500','terminal_personal_expense',undefined,'EUR','SYNTHETIC card payout');
  await entry('loan','a','-1200','terminal_personal_expense',undefined,'EUR','SYNTHETIC loan');
  await db.run("INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES('owner-artifact',?,X'01',1,'synthetic','1')",['a'.repeat(64)]);
  await db.run("INSERT INTO import_batches(id,artifact_id,status,row_count) VALUES('owner-batch','owner-artifact','committed',4)");
  for(const [i,id,metadata,amount] of [
   [1,'support',{mcc:'4829',wavePurpose:'family_support',wavePresentation:'account_detail',waveProvenance:'historical_owner_confirmation'},-3000],
   [2,'cash-purchase',{mcc:'4829',wavePurpose:'cash_fx',waveVia:'SYNTHETIC intermediary',waveCounterpartyProvider:'olya',waveProvenance:'owner_confirmed_cash_route',waveMissing:'SYNTHETIC receipt missing'},-5000],
   [3,'personal',{mcc:'4829',wavePurpose:'personal_outflow',wavePresentation:'account_detail',waveProvenance:'owner_general',waveMissing:'SYNTHETIC precise purpose unknown'},-1500],
   [4,'loan',{mcc:'4829',wavePurpose:'loan_principal',wavePresentation:'account_detail',waveProvenance:'owner_confirmed',waveCounterpartyName:'SYNTHETIC borrower',waveMissing:'SYNTHETIC repayment not identified'},-1200],
  ] as const){
   await db.run("INSERT INTO source_records(id,batch_id,source_row_number,dedupe_fingerprint,row_state,source_metadata_json) VALUES(?,?,?,?, 'posted', ?)",[id+'-source','owner-batch',i,String(i).repeat(64),JSON.stringify(metadata)]);
   await db.run("INSERT INTO transaction_evidence(id,ledger_entry_id,source_record_id,observed_amount_minor,observed_currency,observed_direction) VALUES(?,?,?,?, 'EUR','debit')",[id+'-evidence',id,id+'-source',amount]);
  }
  const result=await read();
  expect(result.entries.find(e=>e.id==='support')).toMatchObject({presentation:'account_detail',transferLike:false,purpose:'family_support'});
  expect(result.flow?.allocations.support).toEqual([{rootId:'root:salary',minor:'3000'}]);
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).not.toContain('support');
  expect(result.entries.find(e=>e.id==='cash-purchase')).toMatchObject({counterpartyProvider:'olya',transferLike:true,purpose:'cash_fx'});
  expect(result.accounts.find(a=>a.id==='boundary:olya')?.name).toBe('SYNTHETIC intermediary');
  expect(result.flow?.links.find(l=>l.entryIds.includes('cash-purchase'))).toMatchObject({from:'a',to:'boundary:olya',status:'owner_confirmed'});
  expect(result.flow?.links.some(l=>l.from==='boundary:olya'&&l.to==='cash')).toBe(false);
  expect(result.entries.find(e=>e.id==='personal')).toMatchObject({presentation:'account_detail',transferLike:false,purpose:'personal_outflow',provenance:'owner_general'});
  expect(result.entries.find(e=>e.id==='loan')).toMatchObject({presentation:'account_detail',transferLike:false,purpose:'loan_principal',missing:'SYNTHETIC repayment not identified'});
  expect(result.flow?.allocations.personal).toEqual([{rootId:'root:salary',minor:'1500'}]);
  expect(result.flow?.allocations.loan).toEqual([{rootId:'root:salary',minor:'1200'}]);
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).not.toContain('personal');
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).not.toContain('loan');
  expect(result.mapping?.knownRouteMissingEvidence).toBe(2);
 });
 it('keeps small transfers and investment coverage separate from material bank gaps',async()=>{
  await account('uah','UAH');
  await entry('small','a','-9900');await entry('material','a','-10000');await entry('unvalued','uah','-300000','transfer_out',undefined,'UAH');
  const result=await read();
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId).sort()).toEqual(['material','small','unvalued']);
  expect(result.mapping?.materialBankTransfers.map(x=>x.entryId).sort()).toEqual(['material','unvalued']);
  expect(result.mapping?.minorBankTransfers).toBe(1);
  expect(result.mapping?.investmentCounterpartGaps).toBe(0);
 });
 it('keeps exact same-account reversals and stated refunds out of unknown routes',async()=>{
  await entry('exchange','a','-85','unclassified',undefined,'EUR','SYNTHETIC currency exchange');
  await entry('reversal','a','85','unclassified',undefined,'EUR','SYNTHETIC currency exchange reversal');
  await entry('refund','a','70','personal_income',undefined,'EUR','Refund from SYNTHETIC merchant');
  const result=await read();
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).not.toEqual(expect.arrayContaining(['exchange','reversal','refund']));
  expect(result.entries.find(e=>e.id==='reversal')).toMatchObject({presentation:'account_detail',creditKind:'refund'});
  expect(result.entries.find(e=>e.id==='exchange')).toMatchObject({presentation:'account_detail',transferLike:false});
 });
 it('names a missing card destination only after repeated confirmed matches to one provider',async()=>{
  for(const [provider,id] of [['synthetic-destination','destination'],['synthetic-other','other']] as const){
   await db.run('INSERT INTO providers(id,code,display_name) VALUES(?,?,?)',[provider,provider,provider]);
   await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,?,'PERSONAL','card','EUR',?)",[id,provider,id]);
  }
  for(const [id,date,description,receiver] of [
   ['known-1','2090-01-02','To card **1234','destination'],['known-2','2090-01-09','To card **1234','destination'],
   ['mixed-1','2090-01-03','To card **5678','destination'],['mixed-2','2090-01-10','To card **5678','other'],
  ] as const){await entry(id,'a','-1000','transfer_out',date,'EUR',description);await entry(`${id}-credit`,receiver,'1000','transfer_in',date);await group(id,[id,`${id}-credit`]);}
  await entry('missing','a','-900','transfer_out','2090-02-10','EUR','To card **1234');
  await entry('ambiguous','a','-900','transfer_out','2090-02-10','EUR','To card **5678');
  const result=await read();
  expect(result.entries.find(e=>e.id==='missing')).toMatchObject({counterpartyProvider:'synthetic-destination',provenance:'confirmed_payee_history'});
  expect(result.flow?.links.find(l=>l.entryIds.includes('missing'))).toMatchObject({to:'destination',status:'historical_destination',creditIds:[]});
  expect(result.entries.find(e=>e.id==='ambiguous')?.counterpartyProvider).toBeUndefined();
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).toContain('ambiguous');
  expect(result.mapping?.unresolvedTransfers.map(x=>x.entryId)).not.toContain('missing');
  expect(result.entries.filter(e=>e.id==='missing')).toHaveLength(1);
 });
 it('does not use mobile top-ups or merchant currency conversion as transfer sources',async()=>{
  await entry('mobile','a','-1000','unclassified',undefined,'EUR','SYNTHETIC mobile top up');await entry('purchase','a','-1000','unclassified',undefined,'EUR','SYNTHETIC payment currency conversion');await entry('in','b','1000','personal_income');
  expect((await read()).routes.filter(r=>r.status==='hypothesis')).toHaveLength(0);
 });
 it('builds waves before filtering and preserves the entire cross-month wave and stable identity',async()=>{
  await entry('out','a','-1000','transfer_out','2090-01-31');await entry('in','b','1000','transfer_in','2090-01-31');await group('first',['out','in']);
  await entry('out-two','b','-700','transfer_out','2090-02-01');await entry('in-two','cash','700','transfer_in','2090-02-01');await group('second',['out-two','in-two']);
  const full=await read(),february=await read('2090-02-01','2090-02-28');expect(full.waves).toHaveLength(1);expect(february.waves).toEqual(full.waves);expect(february.waves![0]!.routeIds).toEqual(['group:first','group:second']);expect(february.routes).toHaveLength(2);expect(february.counts.credits).toBe(1);expect(february.entries.find(e=>e.id==='in')?.inPeriod).toBe(false);
 });
 it('retains navigable context waves beyond the period without inflating in-period credit counts',async()=>{
  await entry('root','a','1000','business_income','2090-01-01');
  await entry('out','a','-700','transfer_out','2090-02-10');await entry('in','b','700','transfer_in','2090-02-10');await group('later',['out','in']);
  const r=await read('2090-01-01','2090-01-31');expect(r.counts.credits).toBe(1);expect(r.waves).toHaveLength(1);expect(r.contextWaves).toHaveLength(1);
  expect(r.waves![0]!.continuations).toContainEqual({waveId:'group:later',accountId:'a',currency:'EUR',direction:'after',days:40});
  expect(r.entries.find(e=>e.id==='in')?.inPeriod).toBe(false);expect([...r.contextWaves![0]!.entryIds].sort()).toEqual(['in','out']);
 });
 it('protects the new HTTP endpoint and serves the read-only module',async()=>{
  await entry('incoming','b','500','business_income','2090-04-01');const store=new WorkspaceStore(db);await store.seed(report());await db.exec('PRAGMA query_only=ON');
  const server=createWorkspaceServer({store,centers:new FinanceCenters(db),waves:new WorkspaceWavesReader(db),staticDirectory:join(process.cwd(),'src/web'),sourceCurrent:true,now:()=>new Date('2090-04-01')});await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{const address=server.address();if(!address||typeof address==='string')throw Error('TEST_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;expect((await fetch(origin+'/api/waves?period=all')).status).toBe(401);const home=await fetch(origin);const cookie=home.headers.get('set-cookie')!.split(';')[0]!;const res=await fetch(origin+'/api/waves?period=all',{headers:{cookie}});expect(res.status).toBe(200);expect((await res.json()).counts.credits).toBe(1);expect((await fetch(origin+'/waves.js',{headers:{cookie}})).status).toBe(404);expect((await fetch(origin+'/format.js')).status).toBe(200);}finally{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
 });
 it('serves repeated concurrent period reads after a partial owner route gains a confirmed pair',async()=>{
  await entry('synthetic-sent','a','-1000');await entry('synthetic-received','b','1000','transfer_in');await group('synthetic-accepted',['synthetic-sent','synthetic-received']);
  await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES('synthetic-policy','WAVE_OWNER_SOURCE_POLICY','synthetic','dispositions',?)",[JSON.stringify({flowRoutes:[{entryId:'synthetic-received',provider:'synthetic',direction:'credit',origin:'SYNTHETIC older origin',purpose:'own_transfer',missing:'SYNTHETIC formerly missing counterpart'}]})]);
  const store=new WorkspaceStore(db);await store.seed(report());
  const before=await db.all('SELECT * FROM ledger_entries'),legs=await db.all('SELECT * FROM movement_legs'),policy=await db.all('SELECT * FROM audit_events');
  await db.exec('PRAGMA query_only=ON');
  const server=createWorkspaceServer({store,centers:new FinanceCenters(db),waves:new WorkspaceWavesReader(db),staticDirectory:join(process.cwd(),'src/web'),sourceCurrent:true,now:()=>new Date('2090-04-01')});await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
   const address=server.address();if(!address||typeof address==='string')throw Error('TEST_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;
   const cookie=(await fetch(origin)).headers.get('set-cookie')!.split(';')[0]!;
   for(let round=0;round<2;round++)await Promise.all(['last12','all','2090-02','last12'].map(async period=>{
    const response=await fetch(`${origin}/api/waves?period=${period}`,{headers:{cookie}});expect(response.status).toBe(200);
    const result=await response.json();expect(result.routes.find((route:{id:string})=>route.id==='group:synthetic-accepted')?.entryIds.sort()).toEqual(['synthetic-received','synthetic-sent']);
    expect(result.entries.find((entry:{id:string})=>entry.id==='synthetic-received')).toMatchObject({groupId:'synthetic-accepted',groupStatus:'confirmed',amountMinor:'1000'});
   }));
   expect(await db.all('SELECT * FROM ledger_entries')).toEqual(before);expect(await db.all('SELECT * FROM movement_legs')).toEqual(legs);expect(await db.all('SELECT * FROM audit_events')).toEqual(policy);
  }finally{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
 });
 it('replays Waves once per period, day and data version and keeps the two latest results (OVR-05)',async()=>{
  await entry('incoming','b','500','business_income','2090-04-01');const store=new WorkspaceStore(db);await store.seed(report());
  const reader=new WorkspaceWavesReader(db);let reads=0;
  const counting={read:(...args:Parameters<WorkspaceWavesReader['read']>)=>{reads++;return reader.read(...args);}} as unknown as WorkspaceWavesReader;
  const server=createWorkspaceServer({store,centers:new FinanceCenters(db),waves:counting,staticDirectory:join(process.cwd(),'src/web'),sourceCurrent:true,now:()=>new Date('2090-04-01')});await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
   const address=server.address();if(!address||typeof address==='string')throw Error('TEST_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;
   const cookie=(await fetch(origin)).headers.get('set-cookie')!.split(';')[0]!;
   const get=async(period:string)=>{const res=await fetch(`${origin}/api/waves?period=${period}`,{headers:{cookie}});expect(res.status).toBe(200);return await res.json() as {revision:number;counts:{credits:number}};};
   const first=await get('all');expect((await get('all')).revision).toBe(first.revision);expect(reads).toBe(1);
   await get('2090');expect(reads).toBe(2);await get('all');expect(reads).toBe(2);
   // Any ledger write changes the store stamp, so the next read replays FIFO with the new entry.
   await entry('later','b','300','business_income','2090-04-01');expect((await get('all')).counts.credits).toBe(2);expect(reads).toBe(3);
   await get('2090');await get('all');expect(reads).toBe(4);
   await get('2090-03');expect(reads).toBe(5);await get('2090');expect(reads).toBe(6);
  }finally{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
 });
});
const cashAccount:WaveAccount={id:'cash',name:'SYNTHETIC cash',provider:'cash',currency:'EUR',type:'cash',scope:'PERSONAL'};
const bankAccount:WaveAccount={...cashAccount,id:'bank',provider:'synthetic',type:'card'};
const observation=(period:string,amountMinor:string|null,conflicting=false):CashMonthObservation=>({accountId:'cash',seriesId:'synthetic-series',name:'SYNTHETIC cash',currency:'EUR',period,amountMinor,conflicting,sources:[{sheet:'SYNTHETIC',address:'A1'}]});
const cashEntry=(id:string,amountMinor:string,extra:Partial<WaveEntry>={}):WaveEntry=>({id,accountId:'cash',amountMinor,currency:'EUR',reportMinor:amountMinor,direction:BigInt(amountMinor)<0n?'debit':'credit',date:'2090-02-10',kind:'transfer_in',description:'SYNTHETIC',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:true,...extra});
const explain=(obs:CashMonthObservation[],entries:WaveEntry[]=[],state=initialState(report()))=>explainCash(obs,entries,[cashAccount,bankAccount],state,{from:'2090-01-01',to:'2090-03-31'});
describe('monthly cash explanations',()=>{
 it('keeps the first observation unknown, then subtracts recorded movements and adds explicit expenses exactly once',()=>{
  const state=initialState(report());state.cashExpenses.push({id:'synthetic-expense',accountId:'cash',currency:'EUR',date:'2090-02-11',amountMinor:200,eur:200,category:'SYNTHETIC',description:'SYNTHETIC',rate:'1',rateSource:'identity',publicationDate:'2090-02-11'});
  const r=explain([observation('2090-01','1000'),observation('2090-02','1800')],[cashEntry('cash-receipt','500')],state);
  expect(r.find(r=>r.to==='2090-01-31')).toMatchObject({from:null,residualMinor:null});expect(r.find(r=>r.to==='2090-02-28')).toMatchObject({changeMinor:'800',recordedMinor:'500',expensesMinor:'200',residualMinor:'500'});
 });
 it('shows gaps as intervals and refuses arithmetic for conflicting or unbound observations',()=>{
  const r=explain([observation('2090-01','1000'),observation('2090-03','1800')]);expect(r[0]).toMatchObject({from:'2090-02-01',spansMonths:true,residualMinor:'800'});
  expect(explain([observation('2090-01',null,true),observation('2090-02','1800')])[0]).toMatchObject({conflict:true,residualMinor:null,suggestions:[]});
  expect(explain([{...observation('2090-01','1000'),accountId:null},{...observation('2090-02','1800'),accountId:null}])[0]?.residualMinor).toBeNull();
 });
 it('explains combined possible additions without creating cash or reusing known cash-side movements',()=>{
  const entries=[cashEntry('source-one','-300',{accountId:'bank'}),cashEntry('source-two','-500',{accountId:'bank'}),cashEntry('already-linked','-800',{accountId:'bank',groupId:'known'}),cashEntry('expense','-800',{accountId:'bank',transferLike:false})];
  const before=structuredClone(entries),r=explain([observation('2090-01','1000'),observation('2090-02','1800')],entries);
  expect(r[0]?.suggestions[0]).toMatchObject({entryIds:expect.arrayContaining(['source-one','source-two']),amountMinor:'800',differenceMinor:'0',estimated:false});expect(entries).toEqual(before);expect(r[0]?.suggestions.flatMap(s=>s.entryIds)).not.toContain('already-linked');
 });
 it('keeps reductions as net gaps and checks bank credits as possible destinations; zero needs no explanation',()=>{
  const receipt=cashEntry('bank-receipt','400',{accountId:'bank'});const r=explain([observation('2090-01','1000'),observation('2090-02','600'),observation('2090-03','600')],[receipt]);
  expect(r.find(r=>r.to==='2090-02-28')).toMatchObject({residualMinor:'-400',suggestions:[{entryIds:['bank-receipt'],amountMinor:'400',differenceMinor:'0',estimated:false}]});expect(r[0]).toMatchObject({residualMinor:'0',suggestions:[]});
 });
 it('respects original cash currency and suppresses conflicting source evidence',()=>{
  const withdrawal=cashEntry('withdrawal','-40000',{accountId:'bank',currency:'UAH',sourceMoney:{minor:'1000',currency:'EUR'},cashSignal:'withdrawal'});
  expect(explain([observation('2090-01','0'),observation('2090-02','1000')],[withdrawal])[0]?.suggestions[0]).toMatchObject({amountMinor:'1000',estimated:false});
  expect(explain([observation('2090-01','0'),observation('2090-02','1000')],[{...withdrawal,sourceConflict:true}])[0]?.suggestions).toEqual([]);
 });
 it('keeps rounded cash observations approximate without exact-match suggestions',()=>{
  const withdrawal=cashEntry('withdrawal','-1000',{accountId:'bank',cashSignal:'withdrawal'});
  const r=explainCash([observation('2090-01','3000'),observation('2090-02','4000')],[withdrawal],[cashAccount,bankAccount],initialState(report()),{from:'2090-01-01',to:'2090-03-31'},true);
  expect(r[0]).toMatchObject({approximate:true,residualMinor:'1000',suggestions:[]});
 });
});
