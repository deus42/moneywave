import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,readFile,realpath,rm,stat,symlink,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import type {Server} from 'node:http';
import {createHash} from 'node:crypto';
import {AccountStatements,backupBeforeStatement,STATEMENT_LIMIT,type StatementDetection} from '../../scripts/account-statements';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {ledgerFingerprint,WorkspaceStore} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {createWorkspaceServer} from '@/server/workspace/http';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {ImportRepository} from '@/server/import/repository';
import {CryptoStore} from '@/server/workspace/crypto';
import {brokerageSchema} from '@/server/workspace/brokerage';

const now=()=>new Date('2090-05-16T12:00:00.000Z'),key=Buffer.alloc(32,27),bytes=Buffer.from('date,description,amount\n2090-05-10,SYNTHETIC,-10\n');
describe('manual account statement archive',()=>{
 let directory:string,db:EncryptedDatabase,store:WorkspaceStore,archive:AccountStatements,server:Server|undefined;
 const backup=vi.fn(async()=>{}),identify=vi.fn<()=>Promise<StatementDetection>>();
 beforeEach(async()=>{
  directory=await mkdtemp(join(await realpath(tmpdir()),'moneywave-statements-'));db=await openEncryptedDatabase(join(directory,'synthetic.db'),key);await applyMigrations(db);
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-test','test','Synthetic')");
  for(const id of ['synthetic-a','synthetic-b','synthetic-empty'])await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'provider-test','PERSONAL','current','EUR',?)",[id,id]);
  await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind) VALUES('synthetic-row','synthetic-a',-100,'EUR','debit','2090-04-20T12:00:00Z','expense')");
  await db.run("INSERT INTO balance_snapshots(id,account_id,balance_minor,currency,observed_at,evidence_kind) VALUES('synthetic-balance','synthetic-a',100,'EUR','2090-04-25','statement')");
  await db.run("INSERT INTO manual_workbooks(id,contract_version) VALUES('synthetic-book','1')");
  await db.run("INSERT INTO manual_position_series(id,lineage_id,label_key,display_name,provider_code,position_kind,currency,account_id) VALUES('synthetic-linked','synthetic-book',?,'Synthetic linked','test','bank','EUR','synthetic-b')",['a'.repeat(64)]);
  await db.run("INSERT INTO manual_position_series(id,lineage_id,label_key,display_name,provider_code,position_kind,currency) VALUES('synthetic-manual','synthetic-book',?,'Synthetic manual cash','cash','cash','EUR')",['b'.repeat(64)]);
  for(const [id,series,period] of [['fact-a','synthetic-linked','2090-03'],['fact-b','synthetic-manual','2090-04'],['future','synthetic-manual','2090-05']])await db.run('INSERT INTO manual_position_facts(id,series_id,period,amount_minor) VALUES(?,?,?,100)',[id,series,period]);
  store=new WorkspaceStore(db,now);await store.seed(reportSchema.parse({version:1,coverage:{start:'2090-04-01',end:'2090-04-30',generatedAt:now().toISOString()},ledgerDigest:'synthetic',sources:[],rows:[],months:[{month:'2090-04',income:0,tax:0,bank:0,fx:0,grossSpending:0,netSpending:0,partial:false}],plan:{},collections:[]}));
  identify.mockReset();identify.mockResolvedValue({status:'matched',accountId:'synthetic-a',basis:'identifier'});backup.mockReset();backup.mockResolvedValue(undefined);archive=new AccountStatements({database:db,copyDirectory:join(directory,'uploads'),backup,now,identify});
 });
 afterEach(async()=>{if(server)await new Promise<void>(r=>server!.close(()=>r()));server=undefined;await db.close();await rm(directory,{recursive:true,force:true});});
 const input=(revision=0)=>({accountId:'synthetic-a',filename:'SYNTHETIC.csv',through:'2090-05-10',revision});
 it('rechecks content despite previous receipts without backup, storage or revision changes',async()=>{
  expect(await archive.detect({filename:'monobank.csv'},bytes)).toMatchObject({status:'matched',accountId:'synthetic-a'});expect(backup).not.toHaveBeenCalled();expect(await archive.receipts()).toHaveLength(0);expect((await store.read()).revision).toBe(0);
  await archive.save(input(),bytes);backup.mockClear();const before=await store.read(),fingerprint=await ledgerFingerprint(db);
  expect(await archive.detect({filename:'renamed.csv'},bytes)).toEqual({status:'matched',accountId:'synthetic-a',basis:'identifier'});
  expect(backup).not.toHaveBeenCalled();expect(await store.read()).toEqual(before);expect(await ledgerFingerprint(db)).toBe(fingerprint);expect(await archive.receipts()).toHaveLength(1);
  await expect(archive.detect({filename:'../SYNTHETIC.csv'},bytes)).rejects.toThrow('STATEMENT_INPUT_INVALID');
  await expect(archive.detect({filename:'SYNTHETIC.csv'},Buffer.alloc(STATEMENT_LIMIT+1))).rejects.toThrow('STATEMENT_TOO_LARGE');
 });
 it('keeps full-history source dates independent of upload/declared dates, missing evidence and manual month precision',async()=>{
  const {accounts}=await archive.read();expect(accounts).toHaveLength(4);
  expect(accounts.find(a=>a.id==='synthetic-a')).toMatchObject({dataThrough:'2090-04-25',precision:'day',source:'statement',upload:null});
  expect(accounts.find(a=>a.id==='synthetic-b')).toMatchObject({dataThrough:'2090-03',precision:'month',source:'manual'});
  expect(accounts.find(a=>a.id==='synthetic-empty')).toMatchObject({dataThrough:null,precision:null});
  expect(accounts.find(a=>a.id==='manual:synthetic-manual')).toMatchObject({dataThrough:'2090-04',precision:'month'});
  await archive.save(input(),bytes);
  expect((await archive.read()).accounts.find(a=>a.id==='synthetic-a')).toMatchObject({dataThrough:'2090-04-25',upload:{uploadedAt:now().toISOString(),through:'2090-05-10',status:'saved'}});
 });
 it('verifies both exact copies, encrypted at rest, backup gate, unchanged financial state and repeat repair',async()=>{
  const fingerprint=await ledgerFingerprint(db),overlay=(await store.read()).state,ledger=await db.all('SELECT * FROM ledger_entries');
  const saved=await archive.save(input(),bytes);expect(saved.duplicate).toBe(false);expect(backup).toHaveBeenCalledTimes(1);
  const path=join(directory,'uploads',saved.receipt.sha256+'.csv');expect(await readFile(path)).toEqual(bytes);expect((await stat(path)).mode&0o777).toBe(0o600);expect((await stat(join(directory,'uploads'))).mode&0o777).toBe(0o700);
  const artifact=await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE id=?',[saved.receipt.artifactId]);expect(artifact?.bytes).toEqual(bytes);expect((await readFile(db.path)).includes(bytes)).toBe(false);
  expect(await ledgerFingerprint(db)).toBe(fingerprint);expect((await store.read()).state).toEqual(overlay);expect(await db.all('SELECT * FROM ledger_entries')).toEqual(ledger);
  expect(await archive.save(input(),bytes)).toMatchObject({duplicate:true,receipt:{uploadedAt:now().toISOString()}});expect((await archive.receipts())).toHaveLength(1);expect((await store.read()).revision).toBe(1);
  await unlink(path);expect((await archive.save(input(),bytes)).duplicate).toBe(true);expect(await readFile(path)).toEqual(bytes);
  await expect(store.mutate({action:'undo',revision:1})).rejects.toThrow('NOTHING_TO_UNDO');
  expect(await archive.save({...input(1),accountId:'synthetic-b'},bytes)).toMatchObject({duplicate:true,receipt:{accountId:'synthetic-a'}});
 });
 it('keeps wallet capture dates and broker month/owner precision independent of later valuation cutoffs',async()=>{
  await new CryptoStore(db,now).save({chain:'near',account:'synthetic.near',observedAt:'2090-04-17T12:00:00Z',source:'Pikespeak',sourceUrl:'https://pikespeak.ai/account/synthetic.near',usdMinor:100,evidenceSha256:'c'.repeat(64),parts:[{label:'Synthetic NEAR',quantity:'1 NEAR',usdMinor:100}]});
  const broker=brokerageSchema.parse({provider:'IBKR',accountKey:'synthetic-broker',currency:'USD',sourceSha256:createHash('sha256').update(bytes).digest('hex'),start:'2090-04-01',end:'2090-04-30',observations:[{date:'2090-04-30',precision:'month',source:'statement',nav:100,cash:100,equities:0,fixedIncome:0}],statistics:{twr:0,drawdown:0,beginningNav:100,endingNav:100,mtm:0,netDeposits:0,dividends:0,interest:0,fees:0,other:0,annualReturns:[]},fx:{source:'ECB',evidenceSha256:'e'.repeat(64),rates:[]}});
  const report=(await store.read()).report;await store.seed({...report,brokerage:broker},true);
  let accounts=(await archive.read()).accounts;
  expect(accounts.find(a=>a.id==='crypto:near:synthetic.near')).toMatchObject({dataThrough:'2090-04-17',source:'observation'});
  expect(accounts.find(a=>a.id==='broker:synthetic-broker')).toMatchObject({dataThrough:'2090-04',precision:'month',source:'statement'});
  expect(await archive.detect({filename:'SYNTHETIC.csv'},bytes)).toEqual({status:'matched',accountId:'broker:synthetic-broker',basis:'imported_file'});expect(backup).not.toHaveBeenCalled();
  broker.observations.push({date:'2090-05-10',precision:'day',source:'owner',nav:100,cash:100,equities:0,fixedIncome:0});
  broker.observations.push({date:'2090-06-10',precision:'day',source:'owner',nav:100,cash:100,equities:0,fixedIncome:0});
  await store.seed({...report,brokerage:broker},true);accounts=(await archive.read()).accounts;
  expect(accounts.find(a=>a.id==='broker:synthetic-broker')).toMatchObject({dataThrough:'2090-05-10',precision:'day',source:'owner'});
 });
 it('fails before acceptance on a bad backup, then permits retry; rolls back a database failure and removes its new duplicate',async()=>{
  backup.mockRejectedValueOnce(new Error('STATEMENT_BACKUP_FAILED'));
  await expect(archive.save(input(),bytes)).rejects.toThrow('STATEMENT_BACKUP_FAILED');expect(await archive.receipts()).toHaveLength(0);
  const run=vi.spyOn(db,'run');run.mockImplementationOnce(async()=>{throw new Error('SYNTHETIC_WRITE_FAILURE');});
  await expect(archive.save(input(),bytes)).rejects.toThrow('SYNTHETIC_WRITE_FAILURE');run.mockRestore();expect(await archive.receipts()).toHaveLength(0);expect((await store.read()).revision).toBe(0);
  expect(await db.get('SELECT id FROM import_artifacts')).toBeUndefined();expect((await archive.save(input(),bytes)).duplicate).toBe(false);
 });
 it('rejects stale revision, invalid input, future dates, wrong signatures and oversized uploads before backup',async()=>{
  for(const changes of [{filename:'../SYNTHETIC.csv'},{through:'2090-02-30'},{through:'2090-06-01'},{revision:3},{filename:'SYNTHETIC.exe'},{filename:'SYNTHETIC.pdf'}])await expect(archive.save({...input(),...changes},bytes)).rejects.toThrow();
  await expect(archive.save(input(),Buffer.alloc(STATEMENT_LIMIT+1))).rejects.toThrow('STATEMENT_TOO_LARGE');await expect(archive.save(input(),Buffer.alloc(0))).rejects.toThrow('STATEMENT_EMPTY');expect(backup).not.toHaveBeenCalled();
 });
 it('refuses corrupt or linked copies and never overwrites them',async()=>{
  const saved=await archive.save(input(),bytes),path=join(directory,'uploads',saved.receipt.sha256+'.csv');
  await writeFile(path,'SYNTHETIC CORRUPTION');await expect(archive.save(input(),bytes)).rejects.toThrow('STATEMENT_COPY_CONFLICT');expect(await readFile(path,'utf8')).toBe('SYNTHETIC CORRUPTION');
  await unlink(path);const target=join(directory,'target');await writeFile(target,bytes);await symlink(target,path);await expect(archive.save(input(),bytes)).rejects.toThrow();
 });
 it('creates a restore-verified encrypted backup on the native host',async()=>{
  const nativeRun=db.run.bind(db);
  const run=vi.spyOn(db,'run').mockImplementation(async(sql,parameters)=>{
   if(sql.startsWith('ATTACH DATABASE')){
    const info=await stat(String(parameters?.[0]));
    expect(info.isFile()).toBe(true);expect(info.size).toBe(0);expect(info.mode&0o777).toBe(0o600);
   }
   return nativeRun(sql,parameters);
  });
  await backupBeforeStatement({database:db,directory:join(directory,'backups'),key,openDatabase:openEncryptedDatabase});
  run.mockRestore();
  await expect(backupBeforeStatement({database:db,directory:join(directory,'backups'),key:Buffer.alloc(31),openDatabase:openEncryptedDatabase})).rejects.toThrow('STATEMENT_BACKUP_FAILED');
 });
 it('allows a later established import to adopt archive bytes without losing the receipt or duplicating the artifact',async()=>{
  const saved=await archive.save(input(),bytes),repository=new ImportRepository(db);
  expect(await repository.hasArtifact(saved.receipt.sha256)).toBe(false);
  await repository.commitImport({artifact:{bytes,sha256:saved.receipt.sha256,parserKind:'erste_personal',parserVersion:'synthetic@1'},provider:{code:'test',displayName:'Synthetic'},registrations:[{accountId:'synthetic-a',displayName:'synthetic-a',ownerScope:'PERSONAL',accountType:'current',currency:'EUR',identifierHash:'f'.repeat(64),identifierKind:'account',maskedDisplay:'Synthetic'}],normalization:{kind:'erste_personal',rows:[]}});
  expect(await repository.hasArtifact(saved.receipt.sha256)).toBe(true);expect((await db.all('SELECT id FROM import_artifacts'))).toHaveLength(1);expect((await archive.receipts())[0]).toMatchObject({artifactId:saved.receipt.artifactId,status:'processed'});
 });
 it('protects account reads and uploads with session, Origin and CSRF and persists only authorized binary input',async()=>{
  server=createWorkspaceServer({store,statements:archive,centers:new FinanceCenters(db,now),staticDirectory:resolve('src/web'),sourceCurrent:true,now});
  await new Promise<void>(r=>server!.listen(0,'127.0.0.1',r));const address=server.address();if(!address||typeof address==='string')throw new Error('SYNTHETIC_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;
  const landing=await fetch(origin+'/accounts'),cookie=landing.headers.getSetCookie()[0].split(';')[0],workspace=await(await fetch(origin+'/api/workspace',{headers:{Cookie:cookie}})).json();
  expect((await fetch(origin+'/api/accounts')).status).toBe(401);expect((await fetch(origin+'/api/accounts',{headers:{Cookie:cookie}})).status).toBe(200);
  const headers={Cookie:cookie,Origin:origin,'X-Moneywave-Csrf':workspace.csrf,'Content-Type':'application/octet-stream','X-Moneywave-Statement':encodeURIComponent(JSON.stringify(input()))};
  const post=(overrides:Record<string,string>={},suffix='')=>fetch(origin+'/api/account-statements'+suffix,{method:'POST',headers:{...headers,...overrides},body:bytes});
  for(const suffix of ['','/detect']){expect((await post({Cookie:''},suffix)).status).toBe(401);expect((await post({Origin:'https://evil.invalid'},suffix)).status).toBe(403);expect((await post({'X-Moneywave-Csrf':''},suffix)).status).toBe(403);expect((await post({'Content-Type':'application/json'},suffix)).status).toBe(403);}expect(backup).not.toHaveBeenCalled();
  expect(await(await post({},'/detect')).json()).toEqual({status:'matched',accountId:'synthetic-a',basis:'identifier'});expect((await store.read()).revision).toBe(0);expect(await db.all('SELECT id FROM import_artifacts')).toHaveLength(0);
  expect((await post()).status).toBe(200);expect(await(await post()).json()).toMatchObject({duplicate:true});
  identify.mockImplementation(async()=>({status:'unsupported',accountId:null,basis:null}) as never);
  expect(await(await post()).json()).toEqual({error:'STATEMENT_ACCOUNT_UNRECOGNIZED'});
 });
 it('supersedes a wrong legacy receipt after backup without changing evidence or ledger',async()=>{
  const saved=await archive.save(input(),bytes),before=await ledgerFingerprint(db),ledger=await db.all('SELECT * FROM ledger_entries');
  // Emulate the previous release's owner-selected archival association.
  const wrong={...saved.receipt,accountId:'synthetic-b'};delete wrong.detectionBasis;
  await db.run("UPDATE workspace_history SET after_json=? WHERE action='statementUpload'",[JSON.stringify(wrong)]);
  const repaired=await archive.save({filename:'RENAMED.csv',revision:1,accountId:'synthetic-b'},bytes);
  expect(repaired.receipt.accountId).toBe('synthetic-a');expect(backup).toHaveBeenCalledTimes(2);
  const history=await db.all<{before_json:string;after_json:string}>("SELECT before_json,after_json FROM workspace_history WHERE action='statementUpload' ORDER BY revision");
  expect(history).toHaveLength(2);expect(JSON.parse(history[0].after_json).accountId).toBe('synthetic-b');expect(JSON.parse(history[1].before_json).accountId).toBe('synthetic-b');
  const view=await archive.read();expect(view.accounts.find(a=>a.id==='synthetic-b')?.upload).toBeNull();expect(view.accounts.find(a=>a.id==='synthetic-a')?.upload?.artifactId).toBe(saved.receipt.artifactId);
  expect(await ledgerFingerprint(db)).toBe(before);expect(await db.all('SELECT * FROM ledger_entries')).toEqual(ledger);expect(await db.all('SELECT id FROM import_artifacts')).toHaveLength(1);
 });
 it('never uses an archival receipt when content detection fails',async()=>{
  await archive.save(input(),bytes);backup.mockClear();const revision=(await archive.read()).revision;
  identify.mockImplementation(async()=>({status:'unsupported',accountId:null,basis:null}) as never);
  expect(await archive.detect({filename:'renamed.csv'},bytes)).toMatchObject({status:'unsupported'});
  await expect(archive.save({filename:'renamed.csv',revision},bytes)).rejects.toThrow('STATEMENT_ACCOUNT_UNRECOGNIZED');
  expect(backup).not.toHaveBeenCalled();expect((await archive.read()).revision).toBe(revision);
 });

 it('archives a multi-account statement once and shows one receipt on every matched account after reload',async()=>{
  identify.mockResolvedValue({status:'matched',accountId:'synthetic-a',accountIds:['synthetic-b','synthetic-a','synthetic-a'],basis:'identifier'});
  const before=await ledgerFingerprint(db),state=(await store.read()).state;
  const saved=await archive.save({filename:'SYNTHETIC.csv',revision:0},bytes);
  expect(saved.receipt.accountIds).toEqual(['synthetic-a','synthetic-b']);expect(backup).toHaveBeenCalledTimes(1);
  expect(await readFile(join(directory,'uploads',saved.receipt.sha256+'.csv'))).toEqual(bytes);
  expect((await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE id=?',[saved.receipt.artifactId]))?.bytes).toEqual(bytes);
  const reloaded=new AccountStatements({database:db,copyDirectory:join(directory,'uploads'),backup,now,identify});
  const view=await reloaded.read();expect(view.accounts.filter(a=>a.upload?.artifactId===saved.receipt.artifactId).map(a=>a.id)).toEqual(['synthetic-a','synthetic-b']);
  identify.mockResolvedValue({status:'matched',accountId:'synthetic-b',accountIds:['synthetic-a','synthetic-b'],basis:'identifier'});
  expect((await reloaded.save({filename:'RENAMED.csv',revision:0},bytes)).duplicate).toBe(true);
  expect(await reloaded.receipts()).toHaveLength(1);expect(await db.all('SELECT id FROM import_artifacts')).toHaveLength(1);expect((await store.read()).revision).toBe(1);
  expect(await ledgerFingerprint(db)).toBe(before);expect((await store.read()).state).toEqual(state);
 });
 it('requires every detected account to exist and preserves a narrower legacy receipt until a backed-up supersession succeeds',async()=>{
  const saved=await archive.save(input(),bytes);backup.mockClear();
  identify.mockResolvedValue({status:'matched',accountId:'synthetic-a',accountIds:['synthetic-a','missing'],basis:'identifier'});
  await expect(archive.save(input(1),bytes)).rejects.toThrow('STATEMENT_ACCOUNT_INVALID');expect(backup).not.toHaveBeenCalled();
  identify.mockResolvedValue({status:'matched',accountId:'synthetic-a',accountIds:['synthetic-a','synthetic-b'],basis:'identifier'});
  backup.mockRejectedValueOnce(new Error('STATEMENT_BACKUP_FAILED'));
  await expect(archive.save(input(1),bytes)).rejects.toThrow('STATEMENT_BACKUP_FAILED');expect((await archive.read()).accounts.find(a=>a.id==='synthetic-b')?.upload).toBeNull();
  await archive.save(input(1),bytes);expect((await archive.read()).accounts.find(a=>a.id==='synthetic-b')?.upload?.artifactId).toBe(saved.receipt.artifactId);
  expect(await db.all("SELECT revision FROM workspace_history WHERE action='statementUpload'")).toHaveLength(2);expect(await db.all('SELECT id FROM import_artifacts')).toHaveLength(1);
 });

});
