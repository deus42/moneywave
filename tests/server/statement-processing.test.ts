import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {hmacIdentifier} from '@/domain/privacy';
import {deriveIdentifierHmacKey} from '@/server/secrets/key-derivation';
import {AccountStatements,backupBeforeStatement} from '../../scripts/account-statements';
import {detectStatementAccount} from '../../scripts/statement-account-detection';
import {processStatement,readStatementProgress,type StatementProgress} from '../../scripts/statement-processing';
import {workbookFromRows} from '../helpers/workbook';
import {createWorkspaceServer} from '@/server/workspace/http';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {CategoryPolicyService} from '@/server/categorization/category-policy-service';
const key=Buffer.alloc(32,61),identifierKey=deriveIdentifierHmacKey(key);
const headers=['Дата i час операції','Деталі операції','MCC','Сума в валюті картки (UAH)','Сума в валюті операції','Валюта','Курс','Сума комісій (UAH)','Сума кешбеку (UAH)','Залишок після операції'];
const english=['Date and time','Description','MCC','Card currency amount, (UAH)','Operation amount','Operation currency','Exchange rate','Commission, (UAH)','Cashback amount, (UAH)','Balance'];
const row=(day:number)=>[`${String(day).padStart(2,'0')}.01.2090 12:00:00`,'SYNTHETIC',4829,10,10,'UAH',1,0,0,day*10];
const workbook=(days=[1,2],identity='A')=>workbookFromRows([[`Рахунок: SYNTHETIC-${identity}`],[`Інформація по картці: SYNTHETIC-CARD-${identity}`],headers,...days.map(row)]);
const csv=(en=false,days=[2,3])=>Buffer.from([(en?english:headers),...days.map(row)].map(r=>r.map(c=>`"${String(c).replaceAll('"','""')}"`).join(',')).join('\n'));
describe('automatic statement processing',()=>{
 let directory:string,db:EncryptedDatabase,store:WorkspaceStore,archive:AccountStatements;
 const backup=vi.fn(async()=>{});
 beforeEach(async()=>{
  directory=await mkdtemp(join(await realpath(tmpdir()),'moneywave-processing-'));db=await openEncryptedDatabase(join(directory,'synthetic.db'),key);await applyMigrations(db);
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-monobank','monobank','Synthetic monobank')");
  for(const id of ['A','B']){
   await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES(?,'provider-monobank','PERSONAL','current','UAH',?,?)",[id,`SYNTHETIC ${id}`,hmacIdentifier(`SYNTHETIC-${id}`,identifierKey)]);
   await db.run("INSERT INTO account_instruments(id,account_id,instrument_kind,identifier_hmac,masked_display) VALUES(?,?,'card',?,'SYNTHETIC')",[`card-${id}`,id,hmacIdentifier(`SYNTHETIC-${id}:SYNTHETIC-CARD-${id}`,identifierKey)]);
  }
  store=new WorkspaceStore(db);await store.seed(reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-01-01',generatedAt:'2090-01-01T00:00:00Z'},ledgerDigest:'synthetic',sources:[],rows:[],months:[{month:'2090-01',income:0,tax:0,bank:0,fx:0,grossSpending:0,netSpending:0,partial:false}],plan:{},collections:[]}));
  backup.mockReset();backup.mockImplementation(()=>backupBeforeStatement({database:db,directory:join(directory,'backups'),key,openDatabase:openEncryptedDatabase}));
  archive=new AccountStatements({database:db,copyDirectory:join(directory,'uploads'),now:()=>new Date('2090-02-01T00:00:00Z'),backup,identify:bytes=>detectStatementAccount(db,bytes,key)});
 });
 afterEach(async()=>{await db.close();await rm(directory,{recursive:true,force:true});});
 async function save(bytes:Buffer,extension='xlsx'){return archive.save({filename:`SYNTHETIC.${extension}`,revision:(await archive.read()).revision},bytes);}
 async function process(artifactId:string,onProgress:(p:StatementProgress)=>void=()=>{}){return processStatement({database:db,key,artifactId,backup,onProgress});}
 it('categorizes new Erste payee invoices atomically, preserves source evidence and does not broaden the rule',async()=>{
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-erste','erste','Synthetic Erste')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('erste','provider-erste','PERSONAL','current','EUR','SYNTHETIC',?)",[hmacIdentifier('HR1210010051863000160',identifierKey)]);
  const policy=new CategoryPolicyService(db);await policy.saveConfirmedPayeeRules([{providerCode:'erste',counterpartyName:'Synthetic Utility Ltd',categoryCode:'utilities'}]);
  const fixture=(invoice:string,month='01')=>Buffer.from(['Own IBAN,Booking Date,Amount,Currency,Partner Name,Text,Reference',
   `HR1210010051863000160,02.${month}.2090,-10.00,EUR,Synthetic Utility Ltd,SYNTHETIC invoice ${invoice},SYNTHETIC-${invoice}`,
   `HR1210010051863000160,03.${month}.2090,-1.00,EUR,Synthetic Utility Ltd,Naknada,SYNTHETIC-FEE-${invoice}`,
   `HR1210010051863000160,04.${month}.2090,10.00,EUR,Synthetic Utility Ltd,SYNTHETIC refund,SYNTHETIC-CREDIT-${invoice}`,
   `HR1210010051863000160,05.${month}.2090,-2.00,EUR,Synthetic Other Ltd,SYNTHETIC invoice,SYNTHETIC-OTHER-${invoice}`].join('\n'));
  const first=await save(fixture('1001'),'csv'),before=await store.read();
  const injected=vi.spyOn(CategoryPolicyService.prototype,'applyImportedRulesInTransaction').mockRejectedValueOnce(new Error('SYNTHETIC_CATEGORY_FAILURE'));
  expect(await process(first.receipt.artifactId)).toMatchObject({status:'failed'});expect(injected).toHaveBeenCalledOnce();injected.mockRestore();
  expect(await db.all("SELECT id FROM ledger_entries WHERE account_id='erste'")).toHaveLength(0);
  expect(await db.all('SELECT id FROM category_assignments')).toHaveLength(0);expect((await store.read()).revision).toBe(before.revision);
  expect(await process(first.receipt.artifactId)).toMatchObject({status:'complete',created:4});
  const second=await save(fixture('9002','02'),'csv');expect(await process(second.receipt.artifactId)).toMatchObject({status:'complete',created:4});
  const assignments=await db.all(`SELECT c.code,a.method,e.entry_kind AS kind FROM category_assignments a JOIN categories c ON c.id=a.category_id JOIN ledger_entries e ON e.id=a.ledger_entry_id`);
  expect(assignments).toEqual(Array.from({length:2},()=>({code:'utilities',method:'user_rule',kind:'terminal_personal_expense'})));
  expect((await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE id=?',[first.receipt.artifactId]))!.bytes).toEqual(fixture('1001'));
  expect((await store.read()).report).toEqual(before.report);expect((await store.read()).state).toEqual(before.state);
  expect(await process(second.receipt.artifactId)).toMatchObject({status:'complete',created:0});expect(await db.all('SELECT id FROM category_assignments')).toHaveLength(2);
 });
 it('applies recurring Monobank descriptions inside the import transaction on subsequent uploads',async()=>{
  await new CategoryPolicyService(db).saveConfirmedDescriptionRules([
   {providerCode:'monobank',description:'Synthetic Mobile',mode:'merchant_token',categoryCode:'utilities'},
   {providerCode:'monobank',description:'Synthetic Vignette',mode:'merchant_token',categoryCode:'transport'},
   ...['Synthetic Recipient A','Synthetic Recipient B'].map(description=>({providerCode:'monobank' as const,description,mode:'exact' as const,categoryCode:'p2p'})),
  ]);
  const fixture=(start:number,detail:string)=>workbookFromRows([['Рахунок: SYNTHETIC-A'],['Інформація по картці: SYNTHETIC-CARD-A'],headers,
   ...['Synthetic Mobile\n'+detail,'SYNTHETIC* Synthetic Vignette','Synthetic Recipient A','Synthetic Recipient B'].map((description,i)=>[`${String(start+i).padStart(2,'0')}.01.2090 12:00:00`,description,4829,-10,-10,'UAH',1,0,0,1000-i*10])]);
  const bytes=fixture(1,'SYNTHETIC TOPUP 111'),first=await save(bytes),before=await store.read();
  const injected=vi.spyOn(CategoryPolicyService.prototype,'applyImportedRulesInTransaction').mockRejectedValueOnce(new Error('SYNTHETIC_CATEGORY_FAILURE'));
  expect(await process(first.receipt.artifactId)).toMatchObject({status:'failed'});expect(injected).toHaveBeenCalledOnce();injected.mockRestore();
  expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(0);expect(await db.all('SELECT id FROM category_assignments')).toHaveLength(0);expect((await store.read()).revision).toBe(before.revision);
  expect(await process(first.receipt.artifactId)).toMatchObject({status:'complete',created:4});
  const second=await save(fixture(11,'SYNTHETIC TOPUP 999'));expect(await process(second.receipt.artifactId)).toMatchObject({status:'complete',created:4});
  expect(await db.all('SELECT c.code,count(*) AS n FROM category_assignments a JOIN categories c ON c.id=a.category_id GROUP BY c.code ORDER BY c.code')).toEqual([{code:'p2p',n:4},{code:'transport',n:2},{code:'utilities',n:2}]);
  expect((await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE id=?',[first.receipt.artifactId]))!.bytes.equals(bytes)).toBe(true);
  expect((await store.read()).report).toEqual(before.report);expect((await store.read()).state).toEqual(before.state);
  expect(await process(second.receipt.artifactId)).toMatchObject({status:'complete',created:0});expect(await db.all('SELECT id FROM category_assignments')).toHaveLength(8);
 });
 it('commits counted progress, both exact source copies, source dates and revision without replacing report/overlay',async()=>{
  const bytes=workbook(),saved=await save(bytes),before=await store.read(),events:StatementProgress[]=[];
  const result=await process(saved.receipt.artifactId,p=>events.push(p));
  expect(result).toMatchObject({status:'complete',completed:2,total:2,created:2,warnings:0});
  expect(events.filter(p=>p.phase==='importing').map(p=>p.completed)).toEqual([0,1,2]);expect(events.at(-1)?.status).toBe('complete');
  const after=await store.read();expect(after.revision).toBe(before.revision+1);expect(after.report).toEqual(before.report);expect(after.state).toEqual(before.state);
  expect((await archive.read()).accounts.find(a=>a.id==='A')?.dataThrough).toBe('2090-01-02');expect(await readStatementProgress(db)).toEqual(result);
  expect((await readFile(join(directory,'uploads',saved.receipt.sha256+'.xlsx'))).equals(bytes)).toBe(true);
  expect((await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE id=?',[saved.receipt.artifactId]))?.bytes.equals(bytes)).toBe(true);
  expect(await archive.save({filename:'RENAMED.xlsx',revision:0},bytes)).toMatchObject({duplicate:true});expect((await store.read()).revision).toBe(after.revision);
  expect(await process(saved.receipt.artifactId)).toMatchObject({status:'complete',created:0});expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(2);
  await expect(store.mutate({action:'undo',revision:after.revision})).rejects.toThrow('NOTHING_TO_UNDO');
 });
 it.each([false,true])('binds metadata-free CSV language=%s by exact evidence, deduplicates overlap and imports new rows',async en=>{
  expect((await archive.detect({filename:'SYNTHETIC.csv'},csv(en))).status).toBe('unmatched');
  const prior=await save(workbook());expect((await process(prior.receipt.artifactId)).status).toBe('complete');
  const changes=await db.get('SELECT total_changes() AS n');expect(await archive.detect({filename:'wrong-bank.csv'},csv(en))).toMatchObject({status:'matched',accountId:'A',basis:'existing_binding'});expect(await db.get('SELECT total_changes() AS n')).toEqual(changes);
  const saved=await save(csv(en),'csv');expect(await process(saved.receipt.artifactId)).toMatchObject({status:'complete',created:1,total:2});expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(3);
  expect((await archive.read()).accounts.find(a=>a.id==='A')?.dataThrough).toBe('2090-01-03');
  const unknown=Buffer.from(csv(en).toString().replaceAll('4829','5999'));expect((await archive.detect({filename:'SYNTHETIC.csv'},unknown)).status).toBe('unmatched');
 });
 it('imports bound Wise CSV, keeps exact bytes and deduplicates workbook overlap and retries',async()=>{
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-wise','wise','Synthetic Wise')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('wise-account','provider-wise','PERSONAL','bank','EUR','SYNTHETIC',?)",[hmacIdentifier('wise-local-user-binding:wise-series',identifierKey)]);
  await db.run("INSERT INTO manual_workbooks(id,contract_version) VALUES('synthetic-wise-book','1')");
  await db.run("INSERT INTO manual_position_series(id,lineage_id,label_key,display_name,provider_code,position_kind,currency,account_id) VALUES('wise-series','synthetic-wise-book',?,'SYNTHETIC','wise','bank','EUR','wise-account')",['synthetic-wise'.padEnd(64,'x')]);
  const hs=['ID','Date','Date Time','Amount','Currency','Description','Running Balance','Total Fees','Transaction Type','Transaction Details Type'];
  const old=['SYNTHETIC-OLD','04.01.2090','04.01.2090 10:00:00',20,'EUR','Synthetic deposit',20,0,'CREDIT','CARD'];
  const prior=await save(workbookFromRows([hs,old]));expect(await process(prior.receipt.artifactId)).toMatchObject({status:'complete',created:1,warnings:0});
  const bytes=Buffer.from([hs.map(h=>h==='ID'?'TransferWise ID':h==='Total Fees'?'Total fees':h),['SYNTHETIC-NEW','05-01-2090','05-01-2090 11:00:00.321',-3,'EUR','Synthetic debit',17,0,'DEBIT','TRANSFER'],old.map((v,i)=>i===2?'04-01-2090 10:00:00.123':v)].map(r=>r.map(c=>`"${c}"`).join(',')).join('\n'));
  expect(await archive.detect({filename:'SYNTHETIC.csv'},bytes)).toMatchObject({status:'matched',accountId:'wise-account',basis:'existing_binding'});
  const saved=await save(bytes,'csv'),result=await process(saved.receipt.artifactId);
  expect(result).toMatchObject({status:'complete',total:2,created:1,warnings:0});
  expect(await db.all("SELECT id FROM ledger_entries WHERE account_id='wise-account'")).toHaveLength(2);
  expect((await readFile(join(directory,'uploads',saved.receipt.sha256+'.csv'))).equals(bytes)).toBe(true);
  expect((await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE id=?',[saved.receipt.artifactId]))?.bytes.equals(bytes)).toBe(true);
  const revision=(await archive.read()).revision;
  expect(await save(bytes,'csv')).toMatchObject({duplicate:true});
  expect(await process(saved.receipt.artifactId)).toMatchObject({status:'complete',created:0});
  expect((await archive.read()).revision).toBe(revision);
  expect((await archive.read()).accounts.find(a=>a.id==='wise-account')?.dataThrough).toBe('2090-01-05');
 });
 it('keeps stored Wise times when a re-export moves known references by a whole hour (SYN-10)',async()=>{
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-wise','wise','Synthetic Wise')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('wise-account','provider-wise','PERSONAL','bank','EUR','SYNTHETIC',?)",[hmacIdentifier('wise-local-user-binding:wise-series',identifierKey)]);
  await db.run("INSERT INTO manual_workbooks(id,contract_version) VALUES('synthetic-wise-book','1')");
  await db.run("INSERT INTO manual_position_series(id,lineage_id,label_key,display_name,provider_code,position_kind,currency,account_id) VALUES('wise-series','synthetic-wise-book',?,'SYNTHETIC','wise','bank','EUR','wise-account')",['synthetic-wise'.padEnd(64,'x')]);
  const hs=['TransferWise ID','Date','Date Time','Amount','Currency','Description','Running Balance','Total fees','Transaction Type','Transaction Details Type'];
  const file=(rows:string[][])=>Buffer.from([hs,...rows].map(r=>r.map(c=>`"${c}"`).join(',')).join('\n'));
  const old=(time:string)=>['SYNTHETIC-OLD','05-10-2090',`05-10-2090 ${time}.200`,'20.00','EUR','Synthetic deposit','20.00','0.00','CREDIT','DEPOSIT'];
  const fresh=['SYNTHETIC-NEW','06-10-2090','06-10-2090 09:00:00.100','-3.00','EUR','Synthetic debit','17.00','0.00','DEBIT','TRANSFER'];
  const prior=await save(file([old('10:30:15')]),'csv');expect(await process(prior.receipt.artifactId)).toMatchObject({status:'complete',created:1,warnings:0});
  const entries=()=>db.all<{occurredAt:string}>("SELECT occurred_at AS occurredAt FROM ledger_entries WHERE account_id='wise-account' ORDER BY occurred_at");
  const unresolved=await save(file([fresh,old('10:00:15')]),'csv');
  expect(await process(unresolved.receipt.artifactId)).toMatchObject({status:'failed',error:'STATEMENT_PROCESSING_CONFLICT'});
  expect(await entries()).toEqual([{occurredAt:'2090-10-05T10:30:15'}]);
  const shifted=await save(file([fresh,old('09:30:15')]),'csv');
  expect(await process(shifted.receipt.artifactId)).toMatchObject({status:'complete',total:2,created:1,warnings:0});
  expect(await entries()).toEqual([{occurredAt:'2090-10-05T10:30:15'},{occurredAt:'2090-10-06T09:00:00'}]);
  const metadata=await db.get<{json:string}>("SELECT s.source_metadata_json AS json FROM source_records s JOIN import_batches b ON b.id=s.batch_id WHERE b.artifact_id=? AND b.status='committed' AND s.source_row_number=3",[shifted.receipt.artifactId]);
  expect(JSON.parse(metadata!.json)).toMatchObject({providerOccurredAt:'2090-10-05T09:30:15',overlapTimestampPreserved:'true'});
  expect(await db.get<{count:number}>("SELECT COUNT(*) AS count FROM reconciliation_conflicts")).toMatchObject({count:0});
 });
 it('settles a changed personal-Privat amount only on automatic acquisition, keeping time, evidence and audit (SYN-10)',async()=>{
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-privatbank','privatbank','Synthetic Privat')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('privat','provider-privatbank','PERSONAL','card','UAH','SYNTHETIC',?)",[hmacIdentifier('SYNTHETIC-PRIVAT',identifierKey)]);
  await db.run("INSERT INTO account_instruments(id,account_id,instrument_kind,identifier_hmac,masked_display) VALUES('privat-card','privat','card',?,'SYNTHETIC')",[hmacIdentifier('SYNTH-CARD-0001',identifierKey)]);
  const hs=['Дата','Категорія','Картка','Опис операції','Сума в валюті картки','Валюта картки','Сума в валюті транзакції','Валюта транзакції','Залишок на кінець періоду','Валюта залишку'];
  const file=(rows:[string,string,string][])=>workbookFromRows([['SYNTHETIC PRIVAT EXPORT'],hs,...rows.map(([at,text,amount])=>[`${at}:00`,'Synthetic','SYNTH-CARD-0001',text,amount,'UAH',amount,'UAH','10.00','UAH'])]);
  const prior=await save(file([['01.10.2090 10:00','SYNTHETIC SHOP','-1.00'],['01.10.2090 12:00','SYNTHETIC OTHER','-2.00']]));
  expect(await process(prior.receipt.artifactId)).toMatchObject({status:'complete',created:2,warnings:0});
  const hold=(await db.get<{id:string}>("SELECT id FROM ledger_entries WHERE private_description='SYNTHETIC SHOP'"))!.id;
  await db.run("INSERT INTO ledger_entry_valuations(ledger_entry_id,source_currency,target_currency,converted_amount_minor,requested_date,rate_text,source,publication_date,formula_version) VALUES(?,'UAH','UAH',-100,'2090-10-01','1','identity','2090-10-01','synthetic'),(?,'UAH','EUR',-200,'2090-10-01','2','NBU','2090-10-01','synthetic')",[hold,hold]);
  const entries=()=>db.all<{text:string;amount:number;at:string}>("SELECT private_description AS text,amount_minor AS amount,occurred_at AS at FROM ledger_entries ORDER BY occurred_at,private_description");
  const before=await entries(),fresh=file([['01.10.2090 11:00','SYNTHETIC SHOP','-1.25'],['01.10.2090 12:00','SYNTHETIC OTHER','-2.00'],['02.10.2090 09:00','SYNTHETIC NEW','-3.00']]);
  const upload=await save(fresh);
  expect(await process(upload.receipt.artifactId)).toMatchObject({status:'failed',error:'STATEMENT_SOURCE_OVERLAP_UNRESOLVED'});
  expect(await entries()).toEqual(before);
  const automatic=(artifactId:string)=>processStatement({database:db,key,artifactId,backup,onProgress:()=>{},settleAmounts:true});
  expect(await automatic(upload.receipt.artifactId)).toMatchObject({status:'complete',created:1,warnings:0});
  expect(await entries()).toEqual([{text:'SYNTHETIC SHOP',amount:-125,at:'2090-10-01T10:00:00'},{text:'SYNTHETIC OTHER',amount:-200,at:'2090-10-01T12:00:00'},{text:'SYNTHETIC NEW',amount:-300,at:'2090-10-02T09:00:00'}]);
  expect(await db.all("SELECT target_currency AS target,converted_amount_minor AS amount FROM ledger_entry_valuations WHERE ledger_entry_id=? ORDER BY target_currency",[hold])).toEqual([{target:'EUR',amount:-250},{target:'UAH',amount:-125}]);
  expect(await db.all("SELECT observed_amount_minor AS amount FROM transaction_evidence WHERE ledger_entry_id=? ORDER BY rowid",[hold])).toEqual([{amount:-100},{amount:-125}]);
  const audit=await db.all<{entity:string;details:string}>("SELECT entity_id AS entity,safe_details_json AS details FROM audit_events WHERE event_code='LEDGER_AMOUNT_SETTLED'");
  expect(audit.map(a=>({entity:a.entity,...JSON.parse(a.details)}))).toEqual([{entity:hold,reason:'privat_statement_settled_amount',previousAmountMinor:'-100',amountMinor:'-125',sha256:upload.receipt.sha256}]);
  const metadata=await db.get<{json:string}>("SELECT s.source_metadata_json AS json FROM source_records s JOIN import_batches b ON b.id=s.batch_id WHERE b.artifact_id=? AND b.status='committed' AND s.source_row_number=3",[upload.receipt.artifactId]);
  expect(JSON.parse(metadata!.json)).toMatchObject({settledAmount:'true',providerOccurredAt:'2090-10-01T11:00:00',overlapTimestampPreserved:'true'});
  expect(await db.get("SELECT COUNT(*) AS count FROM reconciliation_conflicts")).toEqual({count:0});
  expect(await automatic(upload.receipt.artifactId)).toMatchObject({status:'complete',created:0,warnings:0});
  expect((await entries()).map(e=>e.amount)).toEqual([-125,-200,-300]);
  expect(await db.get("SELECT COUNT(*) AS count FROM audit_events WHERE event_code='LEDGER_AMOUNT_SETTLED'")).toEqual({count:1});
 });
 it('pairs several settled personal-Privat amounts by their exact time and imports a new same-text payment once (SYN-10)',async()=>{
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-privatbank','privatbank','Synthetic Privat')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('privat','provider-privatbank','PERSONAL','card','UAH','SYNTHETIC',?)",[hmacIdentifier('SYNTHETIC-PRIVAT',identifierKey)]);
  await db.run("INSERT INTO account_instruments(id,account_id,instrument_kind,identifier_hmac,masked_display) VALUES('privat-card','privat','card',?,'SYNTHETIC')",[hmacIdentifier('SYNTH-CARD-0001',identifierKey)]);
  const hs=['Дата','Категорія','Картка','Опис операції','Сума в валюті картки','Валюта картки','Сума в валюті транзакції','Валюта транзакції','Залишок на кінець періоду','Валюта залишку'];
  const file=(rows:[string,string][])=>workbookFromRows([['SYNTHETIC PRIVAT EXPORT'],hs,...rows.map(([at,amount])=>[`01.10.2090 ${at}:00`,'Synthetic','SYNTH-CARD-0001','SYNTHETIC SHOP',amount,'UAH',amount,'UAH','10.00','UAH'])]);
  const prior=await save(file([['10:00','-1.00'],['15:00','-2.00']]));expect(await process(prior.receipt.artifactId)).toMatchObject({status:'complete',created:2});
  const fresh=await save(file([['15:00','-1.90'],['10:00','-1.10'],['18:00','-0.50']]));
  expect(await processStatement({database:db,key,artifactId:fresh.receipt.artifactId,backup,onProgress:()=>{},settleAmounts:true})).toMatchObject({status:'complete',created:1,warnings:0});
  expect(await db.all("SELECT occurred_at AS at,amount_minor AS amount FROM ledger_entries ORDER BY occurred_at")).toEqual([{at:'2090-10-01T10:00:00',amount:-110},{at:'2090-10-01T15:00:00',amount:-190},{at:'2090-10-01T18:00:00',amount:-50}]);
  expect(await db.all("SELECT json_extract(safe_details_json,'$.previousAmountMinor') AS previous FROM audit_events WHERE event_code='LEDGER_AMOUNT_SETTLED' ORDER BY json_extract(safe_details_json,'$.previousAmountMinor')")).toEqual([{previous:'-100'},{previous:'-200'}]);
  expect(await db.get("SELECT COUNT(*) AS count FROM reconciliation_conflicts")).toEqual({count:0});
 });
 it('keeps a personal-Privat charge and reversal the newer automatic statement omits, with an audit (SYN-10)',async()=>{
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-privatbank','privatbank','Synthetic Privat')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('privat','provider-privatbank','PERSONAL','card','UAH','SYNTHETIC',?)",[hmacIdentifier('SYNTHETIC-PRIVAT',identifierKey)]);
  await db.run("INSERT INTO account_instruments(id,account_id,instrument_kind,identifier_hmac,masked_display) VALUES('privat-card','privat','card',?,'SYNTHETIC')",[hmacIdentifier('SYNTH-CARD-0001',identifierKey)]);
  const hs=['Дата','Категорія','Картка','Опис операції','Сума в валюті картки','Валюта картки','Сума в валюті транзакції','Валюта транзакції','Залишок на кінець періоду','Валюта залишку'];
  const file=(rows:[string,string,string][])=>workbookFromRows([['SYNTHETIC PRIVAT EXPORT'],hs,...rows.map(([at,text,amount])=>[`${at}:00`,'Synthetic','SYNTH-CARD-0001',text,amount,'UAH',amount,'UAH','10.00','UAH'])]);
  const prior=await save(file([['01.10.2090 10:00','SYNTHETIC SHOP','-1.00'],['01.10.2090 11:00','SYNTHETIC SHOP','-0.50'],['01.10.2090 12:00','SYNTHETIC SHOP','0.50'],['01.10.2090 12:00','SYNTHETIC OTHER','-2.00']]));
  expect(await process(prior.receipt.artifactId)).toMatchObject({status:'complete',created:4,warnings:0});
  const netted=(await db.all<{id:string}>("SELECT id FROM ledger_entries WHERE private_description='SYNTHETIC SHOP' AND occurred_at>'2090-10-01T10:00:00' ORDER BY occurred_at")).map(e=>e.id);
  const entries=()=>db.all<{text:string;amount:number;at:string}>("SELECT private_description AS text,amount_minor AS amount,occurred_at AS at FROM ledger_entries ORDER BY occurred_at,private_description");
  const before=await entries(),upload=await save(file([['01.10.2090 10:00','SYNTHETIC SHOP','-1.00'],['01.10.2090 12:00','SYNTHETIC OTHER','-2.00'],['02.10.2090 09:00','SYNTHETIC NEW','-3.00']]));
  expect(await process(upload.receipt.artifactId)).toMatchObject({status:'failed',error:'STATEMENT_SOURCE_OVERLAP_UNRESOLVED'});
  expect(await entries()).toEqual(before);
  expect(await processStatement({database:db,key,artifactId:upload.receipt.artifactId,backup,onProgress:()=>{},settleAmounts:true})).toMatchObject({status:'complete',created:1,warnings:0});
  expect(await entries()).toEqual([...before,{text:'SYNTHETIC NEW',amount:-300,at:'2090-10-02T09:00:00'}]);
  expect(await db.all(`SELECT ledger_entry_id AS id,COUNT(*) AS count FROM transaction_evidence WHERE ledger_entry_id IN (?,?) GROUP BY ledger_entry_id ORDER BY ledger_entry_id`,netted)).toEqual([...netted].sort().map(id=>({id,count:1})));
  const audit=await db.all<{entity:string;details:string}>("SELECT entity_id AS entity,safe_details_json AS details FROM audit_events WHERE event_code='LEDGER_ABSENCE_NETTED' ORDER BY entity_id");
  expect(audit.map(a=>({entity:a.entity,...JSON.parse(a.details)}))).toEqual([...netted].sort().map(entity=>({entity,reason:'privat_statement_netted_absence',entries:2,sha256:upload.receipt.sha256})));
  expect(await db.get("SELECT COUNT(*) AS count FROM audit_events WHERE event_code='LEDGER_AMOUNT_SETTLED'")).toEqual({count:0});
  expect(await db.get("SELECT COUNT(*) AS count FROM reconciliation_conflicts")).toEqual({count:0});
 });
 it.each([
  ['an ordinary upload','changed',false,[['01.10.2090 10:00','SYNTHETIC SHOP','-1.25']]],
  ['two remaining rows at other times','settle-shape-s1-r2-m1-t0-a0-x0',true,[['01.10.2090 10:15','SYNTHETIC SHOP','-1.25'],['01.10.2090 10:30','SYNTHETIC SHOP','-0.50']]],
  ['an equal amount at another time','settle-shape-s2-r2-m1-t1-a1-x0',true,[['01.10.2090 10:00','SYNTHETIC SHOP','-1.10'],['01.10.2090 16:00','SYNTHETIC SHOP','-2.00']]],
  ['another direction','settle-shape-s1-r1-m1-t1-a0-x1',true,[['01.10.2090 10:00','SYNTHETIC SHOP','1.00']]],
  ['a linked entry','settle-linked',true,[['01.10.2090 10:00','SYNTHETIC SHOP','-1.25']]],
  ['an occupied amount and time','settle-identity',true,[['01.10.2090 10:00','SYNTHETIC SHOP','-3.00']]],
  ['a single absent entry','settle-shape-s2-r1-m1-t0-a0-x0',true,[['01.10.2090 10:00','SYNTHETIC SHOP','-1.00']]],
  ['an absent set that does not sum to zero','settle-shape-s3-r1-m2-t0-a0-x0',true,[['01.10.2090 10:00','SYNTHETIC SHOP','-1.00']]],
  ['a linked netted entry','netted-linked',true,[['01.10.2090 10:00','SYNTHETIC SHOP','-1.00']]],
  ['a netted set beside a new row','settle-shape-s3-r2-m2-t0-a0-x0',true,[['01.10.2090 10:00','SYNTHETIC SHOP','-1.00'],['01.10.2090 13:00','SYNTHETIC SHOP','-0.70']]],
  ['a netted set beside a settlement','settle-shape-s3-r1-m3-t1-a0-x0',true,[['01.10.2090 10:00','SYNTHETIC SHOP','-1.25']]],
 ] as [string,string,boolean,[string,string,string][]][])('keeps the personal-Privat overlap stop for %s (SYN-10)',async(label,reason,settle,rows)=>{
  const {PrivatPersonalStatementAdapter}=await import('@/server/import/privat-personal');
  const {validatePrivatPersonalOverlap}=await import('@/server/import/privat-personal-overlap');
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-privatbank','privatbank','Synthetic Privat')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('privat','provider-privatbank','PERSONAL','card','UAH','SYNTHETIC',?)",[hmacIdentifier('SYNTHETIC-PRIVAT',identifierKey)]);
  const insert=(id:string,amount:number,at:string,text:string)=>db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind,private_description) VALUES(?,'privat',?,'UAH',?,?,'unclassified',?)",[id,amount,amount<0?'debit':'credit',at,text]);
  await insert('hold',-100,'2090-10-01T10:00:00','SYNTHETIC SHOP');await insert('other',-300,'2090-10-01T10:00:00','SYNTHETIC OTHER');
  if(label==='an equal amount at another time')await insert('second',-200,'2090-10-01T15:00:00','SYNTHETIC SHOP');
  if(label==='a linked entry')await db.run("INSERT INTO movement_candidates(id,debit_entry_id,credit_entry_id,match_kind) VALUES('synthetic','hold','other','exact')");
  if(label==='a single absent entry')await insert('charge',-50,'2090-10-01T11:00:00','SYNTHETIC SHOP');
  if(label.includes('netted')||label.includes('sum to zero')){await insert('charge',-50,'2090-10-01T11:00:00','SYNTHETIC SHOP');await insert('refund',label.includes('sum to zero')?40:50,'2090-10-01T12:00:00','SYNTHETIC SHOP');}
  if(label==='a linked netted entry')await db.run("INSERT INTO movement_candidates(id,debit_entry_id,credit_entry_id,match_kind) VALUES('synthetic','charge','refund','exact')");
  const adapter=new PrivatPersonalStatementAdapter({identifierKey}),card=hmacIdentifier('SYNTH-CARD-0001',identifierKey);
  const hs=['Дата','Категорія','Картка','Опис операції','Сума в валюті картки','Валюта картки','Сума в валюті транзакції','Валюта транзакції','Залишок на кінець періоду','Валюта залишку'];
  const bytes=workbookFromRows([['SYNTHETIC PRIVAT EXPORT'],hs,...rows.map(([at,text,amount])=>[`${at}:00`,'Synthetic','SYNTH-CARD-0001',text,amount,'UAH',amount,'UAH','10.00','UAH'])]);
  const observations=adapter.normalize(adapter.parse(bytes),{ownership:new Map([[card,{accountId:'privat',ownerScope:'PERSONAL'}]]),mappingComplete:true}).rows.flatMap(r=>r.observations);
  await expect(validatePrivatPersonalOverlap(db,observations,{settle})).rejects.toMatchObject({message:'STATEMENT_SOURCE_OVERLAP_UNRESOLVED',reason});
  expect(reason).toMatch(/^(changed|(settle|netted)-[a-z0-9-]+)$/u);
  expect((await db.all<{amount:number}>("SELECT amount_minor AS amount FROM ledger_entries WHERE id IN ('hold','other') ORDER BY id")).map(e=>e.amount)).toEqual([-100,-300]);
 });
 it('refuses conflicting CSV anchors, malformed rows and formulas',async()=>{
  for(const id of ['A','B']){const saved=await save(workbook([1,2],id));expect((await process(saved.receipt.artifactId)).status).toBe('complete');}
  expect((await archive.detect({filename:'SYNTHETIC.csv'},csv())).status).toBe('ambiguous');
  expect((await archive.detect({filename:'SYNTHETIC.csv'},Buffer.from(csv().toString().replaceAll('SYNTHETIC','=1+1')))).status).toBe('unsupported');
 });
 it('keeps archive on backup failure and retries without ledger changes',async()=>{
  const saved=await save(workbook());backup.mockRejectedValueOnce(new Error('STATEMENT_BACKUP_FAILED'));
  expect(await process(saved.receipt.artifactId)).toMatchObject({status:'failed',error:'STATEMENT_BACKUP_FAILED'});expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(0);
  expect(await process(saved.receipt.artifactId)).toMatchObject({status:'complete'});
 });
 it('rolls back the whole ledger import when readback fails and persists retryable failure',async()=>{
  const saved=await save(workbook()),original=db.all.bind(db),before=(await archive.read()).revision;
  const read=vi.spyOn(db,'all').mockImplementation(async(sql,p)=>sql.startsWith('SELECT s.source_row_number AS line,s.row_state')?[]:original(sql,p));
  expect(await process(saved.receipt.artifactId)).toMatchObject({status:'failed',error:'STATEMENT_PROCESSING_READBACK'});read.mockRestore();
  expect(await db.all('SELECT id FROM ledger_entries')).toHaveLength(0);expect(await db.all('SELECT id FROM source_records')).toHaveLength(0);expect((await archive.read()).revision).toBe(before);expect(await readStatementProgress(db)).toMatchObject({status:'failed'});
  expect(await process(saved.receipt.artifactId)).toMatchObject({status:'complete',created:2});
 });
 it('marks an unfinished journal as interrupted after restart',async()=>{
  const saved=await save(workbook());await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES('synthetic-job','STATEMENT_PROCESSING','import_artifact',?,?)",[saved.receipt.artifactId,JSON.stringify({artifactId:saved.receipt.artifactId,status:'running',phase:'importing',completed:1,total:2})]);
  expect(await readStatementProgress(db)).toMatchObject({status:'interrupted',error:'STATEMENT_PROCESSING_INTERRUPTED'});
 });
 it('returns a background job, keeps reads responsive, rejects competing writes and protects retry endpoints',async()=>{
  let resume!:()=>void;const paused=new Promise<void>(r=>{resume=r;});
  const source=Object.assign(archive,{processing:()=>readStatementProgress(db),process:async(artifactId:string,onProgress:(p:StatementProgress)=>void)=>{await paused;return process(artifactId,onProgress);}});
  const server=createWorkspaceServer({store,statements:source,centers:new FinanceCenters(db),staticDirectory:resolve('src/web'),sourceCurrent:true});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  try{
   const address=server.address();if(!address||typeof address==='string')throw new Error('SYNTHETIC');const origin=`http://127.0.0.1:${address.port}`;
   const page=await fetch(origin+'/accounts'),cookie=page.headers.getSetCookie()[0].split(';')[0],workspace=await(await fetch(origin+'/api/workspace',{headers:{Cookie:cookie}})).json();
   const headers={Cookie:cookie,Origin:origin,'Content-Type':'application/octet-stream','X-Moneywave-Csrf':workspace.csrf,'X-Moneywave-Statement':encodeURIComponent(JSON.stringify({filename:'SYNTHETIC.xlsx',revision:0}))};
   const upload=await fetch(origin+'/api/account-statements',{method:'POST',headers,body:new Uint8Array(workbook())}),value=await upload.json();expect(upload.status).toBe(200);expect(value.processing.status).toBe('running');
   expect((await fetch(origin+'/api/accounts',{headers:{Cookie:cookie}})).status).toBe(200);
   expect((await fetch(origin+'/api/account-statements',{method:'POST',headers,body:new Uint8Array(workbook())})).status).toBe(409);
   const retryHeaders={...headers,'Content-Type':'application/json'};
   expect((await fetch(origin+'/api/account-statements/process',{method:'POST',headers:{...retryHeaders,'X-Moneywave-Csrf':''},body:JSON.stringify({artifactId:value.receipt.artifactId})})).status).toBe(403);
   expect((await fetch(origin+'/api/account-statements/process',{method:'POST',headers:retryHeaders,body:JSON.stringify({artifactId:'../../synthetic'})})).status).toBe(400);
   resume();await vi.waitFor(async()=>expect((await(await fetch(origin+'/api/account-statements/progress',{headers:{Cookie:cookie}})).json()).processing.status).toBe('complete'));
  }finally{resume();await new Promise<void>(r=>server.close(()=>r()));}
 });
});
