import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hmacIdentifier} from '@/domain/privacy';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {deriveIdentifierHmacKey} from '@/server/secrets/key-derivation';
import {ERSTE_HEADERS} from '@/server/import/erste';
import {ZEN_HEADERS} from '@/server/import/zen';
import {detectStatementAccount} from '../../scripts/statement-account-detection';
import {buildStatementDetector} from '../../scripts/build-statement-detector';
import {legacyWorkbookFromRows,workbookFromRows,workbookWithFormula} from '../helpers/workbook';

const key=Buffer.alloc(32,67),identifierKey=deriveIdentifierHmacKey(key);
const erste=()=>Buffer.from(['Promet po racunu HR1210010051863000160 Valuta EUR',ERSTE_HEADERS.join(';'),'1;01.01.2090;01.01.2090;SYNTHETIC deposit;;;100,00;100,00;;;;;SYNTH-1'].join('\n'));
const personalHeaders=['Дата','Категорія','Картка','Опис операції','Сума в валюті картки','Валюта картки','Сума в валюті транзакції','Валюта транзакції','Залишок на кінець періоду','Валюта залишку'];
const personalRows=(cards:string[])=>[['SYNTHETIC EXPORT'],personalHeaders,...cards.map(card=>['01.01.2090 10:00:00','Synthetic',card,'SYNTHETIC',1,'UAH',1,'UAH',1,'UAH'])];
const fopHeaders=['№','Дата проведення','Сума','Валюта','Рахунок відправника','Рахунок отримувача','Призначення платежу','Стан платежу'];
const fop=(recipient:string)=>workbookFromRows([fopHeaders,['SYNTH-1','01.01.2090 10:00:00',1,'USD','SYNTH-PERSONAL',recipient,'SYNTHETIC','Отримано']]);
const monoRows=[['Клієнт: SYNTHETIC PERSON'],['Інформація по картці: SYNTH-CARD'],['Рахунок: SYNTH-MONO'],['Дата і час операції','Деталі операції','MCC','Сума в валюті картки (UAH)','Сума в валюті операції','Валюта','Курс','Сума комісій (UAH)','Сума кешбеку (UAH)','Залишок після операції'],['01.01.2090 12:00:00','SYNTHETIC',4829,1,1,'UAH',1,0,0,1]];
describe('read-only statement account detection',()=>{
 let directory:string,db:EncryptedDatabase;
 beforeEach(async()=>{directory=await mkdtemp(join(tmpdir(),'moneywave-detection-'));db=await openEncryptedDatabase(join(directory,'synthetic.db'),key);await applyMigrations(db);for(const code of ['erste','zen','privatbank','monobank','revolut','wise'])await db.run('INSERT INTO providers(id,code,display_name) VALUES(?,?,?)',[code,code,code]);});
 afterEach(async()=>{await db.close();await rm(directory,{recursive:true,force:true});});
 async function account(id:string,provider:string,currency:string,identifier?:string,scope='PERSONAL'){
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES(?,?,?,'current',?,?,?)",[id,provider,scope,currency,id,identifier?hmacIdentifier(identifier,identifierKey):null]);
 }
 async function instrument(id:string,accountId:string){await db.run("INSERT INTO account_instruments(id,account_id,instrument_kind,identifier_hmac,masked_display) VALUES(?,?,'card',?,'SYNTHETIC')",[id,accountId,hmacIdentifier(id,identifierKey)]);}
 it('requires exact provider, native currency and explicit identity without any database write',async()=>{
  await account('wrong-bank','zen','EUR','HR1210010051863000160');
  expect(await detectStatementAccount(db,erste(),key)).toMatchObject({status:'unmatched',accountId:null});
  await db.run("UPDATE accounts SET provider_id='erste',currency='USD' WHERE id='wrong-bank'");
  expect((await detectStatementAccount(db,erste(),key)).status).toBe('unmatched');
  await db.run("UPDATE accounts SET currency='EUR' WHERE id='wrong-bank'");
  const before=await db.all('SELECT * FROM accounts'),changes=await db.get('SELECT total_changes() AS n');
  expect(await detectStatementAccount(db,erste(),key)).toEqual({status:'matched',accountId:'wrong-bank',basis:'identifier'});
  expect(await db.all('SELECT * FROM accounts')).toEqual(before);expect(await db.get('SELECT total_changes() AS n')).toEqual(changes);expect(key.equals(Buffer.alloc(32,67))).toBe(true);
 });
 it('collapses same-account cards, matches all distinct known accounts, and refuses partly unknown identities',async()=>{
  await account('personal-a','privatbank','UAH');await account('personal-b','privatbank','UAH');
  await instrument('SYNTH-CARD-1','personal-a');await instrument('SYNTH-CARD-2','personal-a');await instrument('SYNTH-CARD-3','personal-b');
  expect(await detectStatementAccount(db,workbookFromRows(personalRows(['SYNTH-CARD-1','SYNTH-CARD-2'])),key)).toMatchObject({status:'matched',accountId:'personal-a'});
  expect(await detectStatementAccount(db,workbookFromRows(personalRows(['SYNTH-CARD-3','SYNTH-CARD-1','SYNTH-CARD-2'])),key)).toEqual({status:'matched',accountId:'personal-a',accountIds:['personal-a','personal-b'],basis:'identifier'});
  expect(await detectStatementAccount(db,workbookFromRows(personalRows(['SYNTH-CARD-1','SYNTH-UNKNOWN'])),key)).toMatchObject({status:'ambiguous',accountId:null});
  expect((await detectStatementAccount(db,workbookFromRows(personalRows(['SYNTH-UNKNOWN'])),key)).status).toBe('unmatched');
 });
 it('restricts a FOP journal to existing FOP accounts, ignoring personal and unknown counterparties',async()=>{
  await account('personal','privatbank','USD','SYNTH-PERSONAL');await account('fop','privatbank','USD','SYNTH-FOP','SOLE_PROPRIETOR');
  expect(await detectStatementAccount(db,fop('SYNTH-FOP'),key)).toMatchObject({status:'matched',accountId:'fop'});
  expect((await detectStatementAccount(db,fop('SYNTH-EXTERNAL'),key)).status).toBe('unmatched');
 });
 it('uses Monobank account identity and refuses formula-bearing worksheets',async()=>{
  await account('mono','monobank','UAH','SYNTH-MONO');
  expect(await detectStatementAccount(db,legacyWorkbookFromRows(monoRows),key)).toMatchObject({status:'matched',accountId:'mono'});
  expect((await detectStatementAccount(db,workbookWithFormula(monoRows,'D5','1+1'),key)).status).toBe('unsupported');
 });
 it('uses ZEN metadata, and never guesses from unsupported content',async()=>{
  await account('zen-eur','zen','EUR','LT121000000000000001');
  const bytes=Buffer.from(['Local IBAN / Account Number: LT121000000000000001','Date: 1 Jan 2090 to 31 Jan 2090','Opening balance:,0.00,EUR','Closing balance:,0.00,EUR','Total income:,0.00,EUR','Total outcome:,0.00,EUR',ZEN_HEADERS.join(',')].join('\n'));
  expect(await detectStatementAccount(db,bytes,key)).toMatchObject({status:'matched',accountId:'zen-eur'});
  for(const input of ['%PDF-SYNTHETIC','SYNTHETIC Revolut EUR','date,amount\n2090-01-01,1'])expect((await detectStatementAccount(db,Buffer.from(input),key)).status).toBe('unsupported');
 });
 it('bundles the same parser path for the immutable native host release',async()=>{
  await account('erste-eur','erste','EUR','HR1210010051863000160');const destination=join(directory,'detector.cjs');await buildStatementDetector(destination);
  const bundled=await import(pathToFileURL(destination).href);
  expect(await bundled.detectStatementAccount(db,erste(),key)).toEqual(await detectStatementAccount(db,erste(),key));
  await account('personal-a','privatbank','UAH');await account('personal-b','privatbank','UAH');await instrument('SYNTH-1','personal-a');await instrument('SYNTH-2','personal-b');
  expect(await bundled.detectStatementAccount(db,workbookFromRows(personalRows(['SYNTH-1','SYNTH-2'])),key)).toMatchObject({status:'matched',accountIds:['personal-a','personal-b']});
 });
 async function binding(provider:string,id='binding'){
  await account(`${id}-account`,provider,'EUR',`${provider}-local-user-binding:${id}`);
  await db.run("INSERT OR IGNORE INTO manual_workbooks(id,contract_version) VALUES('synthetic-book','1')");
  await db.run("INSERT INTO manual_position_series(id,lineage_id,label_key,display_name,provider_code,position_kind,currency,account_id) VALUES(?,'synthetic-book',?,'SYNTHETIC',?,'bank','EUR',?)",[id,id.padEnd(64,'x'),provider,`${id}-account`]);
 }
 const consolidated=()=>Buffer.from([
  'Current Accounts Summaries',
  '', 'EUR Current account summary','', 'Current account details',
  'Account Number (IBAN),LT121000000000000001', 'Financial institution name,Revolut Bank UAB',
  '', 'USD Current account summary','', 'Current account details',
  'Account Number (IBAN),LT121000000000000001', 'Financial institution name,Revolut Bank UAB',
  'Current Accounts Transaction Statements', 'Date,Description,Category,Money in/out,Balance',
 ].join('\n'));
 it('uses an existing explicit binding for consolidated Revolut and retains additional currency sections',async()=>{
  const bytes=consolidated();expect((await detectStatementAccount(db,bytes,key)).status).toBe('unsupported');
  await binding('revolut');const before=await db.get('SELECT total_changes() AS n');
  expect(await detectStatementAccount(db,bytes,key)).toEqual({status:'matched',accountId:'binding-account',basis:'existing_binding',currencies:['EUR','USD']});
  expect(await db.get('SELECT total_changes() AS n')).toEqual(before);
  const conflict=Buffer.from(bytes.toString().replace('Account Number (IBAN),LT121000000000000001','Account Number (IBAN),LT121000000000000002'));
  expect((await detectStatementAccount(db,conflict,key)).status).toBe('unsupported');
  await binding('revolut','second');expect((await detectStatementAccount(db,bytes,key)).status).toBe('ambiguous');
 });
 it('requires the established HMAC binding for identifier-free Wise and Revolut exports',async()=>{
  await binding('wise');
  const wise=workbookFromRows([['ID','Date','Date Time','Amount','Currency','Description','Running Balance','Total Fees','Transaction Type','Transaction Details Type'],['SYNTH-1','01.01.2090','01.01.2090 10:00:00',1,'EUR','SYNTHETIC',1,0,'CREDIT','TRANSFER']]);
  expect(await detectStatementAccount(db,wise,key)).toMatchObject({status:'matched',accountId:'binding-account',basis:'existing_binding'});
  await db.run("UPDATE accounts SET identifier_hmac=? WHERE id='binding-account'",['a'.repeat(64)]);
  expect((await detectStatementAccount(db,wise,key)).status).toBe('unmatched');
  await binding('revolut','revolut');
  const revolut=Buffer.from('Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nTRANSFER,Current,2090-01-01 10:00:00,2090-01-01 10:00:00,SYNTHETIC,1,0,EUR,COMPLETED,1');
  expect(await detectStatementAccount(db,revolut,key)).toMatchObject({status:'matched',accountId:'revolut-account',basis:'existing_binding'});
 });

});
