import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {CategoryPolicyService} from '@/server/categorization/category-policy-service';
import {AutonomousCategorizationService} from '@/server/categorization/autonomous-service';
import {CategorizationApplicationService} from '@/server/categorization/application-service';
import {saveWorkspaceCategoryRules} from '@/server/workspace/processing-rules';
import {WorkspaceStore} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';

describe('confirmed statement payee categories',()=>{
 let root:string,db:EncryptedDatabase,sourceRow:number;
 beforeEach(async()=>{
  root=await mkdtemp(join(tmpdir(),'moneywave-synthetic-payee-'));sourceRow=0;
  db=await openEncryptedDatabase(join(root,'test.db'),Buffer.alloc(32,43));await applyMigrations(db);
  for(const provider of ['erste','monobank','synthetic-other']){
   await db.run('INSERT INTO providers(id,code,display_name) VALUES(?,?,?)',[provider,provider,'Synthetic bank']);
   await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES(?,?,'PERSONAL','card','EUR','Synthetic',?)",[provider,provider,provider.padEnd(64,'a')]);
  }
  await db.run("INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES('synthetic',?,?,9,'erste_personal','synthetic')",['f'.repeat(64),Buffer.from('SYNTHETIC')]);
  await db.run("INSERT INTO import_batches(id,artifact_id,status,row_count) VALUES('synthetic','synthetic','committed',99)");
 });
 afterEach(async()=>{await db.close();await rm(root,{recursive:true,force:true});});
 async function entry(id:string,options:{provider?:string;payee?:string|null;kind?:string;direction?:'debit'|'credit';description?:string}={}){
  const direction=options.direction??'debit',amount=direction==='debit'?-1000:1000;
  await db.run("INSERT INTO source_records(id,batch_id,source_row_number,dedupe_fingerprint,row_state,source_metadata_json) VALUES(?,'synthetic',?,?,'posted',?)",[id,++sourceRow,randomUUID().replaceAll('-','').padEnd(64,'0'),JSON.stringify({counterpartyName:options.payee===undefined?'Synthetic Utility Ltd':options.payee})]);
  await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind,private_description) VALUES(?,?,?,'EUR',?,'2090-01-01',?,?)",[id,options.provider??'erste',amount,direction,options.kind??'unclassified',options.description??'SYNTHETIC invoice 1001']);
  await db.run("INSERT INTO transaction_evidence(id,ledger_entry_id,source_record_id,observed_amount_minor,observed_currency,observed_direction) VALUES(?,?,?,?,'EUR',?)",[id,id,id,amount,direction]);
 }
 const rule={providerCode:'erste' as const,counterpartyName:'Synthetic Utility Ltd',categoryCode:'utilities'};
 const latest=(id:string)=>db.get<{code:string;method:string}>(`SELECT c.code,a.method FROM category_assignments a JOIN categories c ON c.id=a.category_id WHERE a.ledger_entry_id=? ORDER BY a.assigned_at DESC,a.rowid DESC LIMIT 1`,[id]);
 it('uses exact normalized payees on new invoices without AI and remains stable',async()=>{
  const policy=new CategoryPolicyService(db);expect(await policy.saveConfirmedPayeeRules([rule])).toEqual({saved:1});
  expect(await policy.saveConfirmedPayeeRules([{...rule,counterpartyName:'  SYNTHETIC   Utility Ltd  '}])).toEqual({saved:0});
  await entry('first');await entry('next',{payee:' SYNTHETIC   utility ltd ',description:'SYNTHETIC invoice 9002'});
  const classify=vi.fn(async()=>{throw new Error('NO_AI_EXPECTED');});const service=new AutonomousCategorizationService(db,{categorizeBatch:classify});
  expect(await service.run()).toMatchObject({assigned:2,deterministic:2});
  for(const id of ['first','next']){expect(await latest(id)).toEqual({code:'utilities',method:'user_rule'});expect(await db.get('SELECT entry_kind AS kind FROM ledger_entries WHERE id=?',[id])).toEqual({kind:'terminal_personal_expense'});}
  expect(await service.run()).toMatchObject({assigned:0});expect(classify).not.toHaveBeenCalled();
  const single=vi.fn(async()=>{throw new Error('NO_AI_EXPECTED');});
  expect(await new CategorizationApplicationService(db,{categorize:single}).categorizeWithOpenAI('next','SYNTHETIC invoice')).toMatchObject({categoryCode:'utilities'});
  expect(single).not.toHaveBeenCalled();
 });
 it('does not match other providers, similar names, free text, credits, fees or movements',async()=>{
  await new CategoryPolicyService(db).saveConfirmedPayeeRules([rule]);
  await entry('other',{provider:'synthetic-other'});await entry('similar',{payee:'Synthetic Utility Ltd Shop'});
  await entry('missing',{payee:null,description:'Synthetic Utility Ltd'});await entry('credit',{direction:'credit'});
  await entry('fee',{kind:'explicit_fee'});await entry('movement',{kind:'transfer_out'});
  await entry('signal',{description:'SYNTHETIC TRANSFER BETWEEN OWN CARDS'});
  expect(await new CategoryPolicyService(db).apply()).toMatchObject({assigned:0});
  expect(await db.get('SELECT count(*) AS n FROM category_assignments')).toEqual({n:0});
 });
 it('preserves manual and exact decisions and rejects conflicting rules atomically',async()=>{
  const policy=new CategoryPolicyService(db);await policy.saveConfirmedPayeeRules([rule]);
  await entry('manual');await entry('exact');await entry('independent');
  for(const [id,method] of [['manual','manual'],['independent','user_rule']])await db.run("INSERT INTO category_assignments(id,ledger_entry_id,category_id,method,classification_version) VALUES(?,?,'personal-education',?,'synthetic-independent')",[id,id,method]);
  await policy.saveConfirmedRules([{entryId:'exact',categoryCode:'education',confirmedFx:false}]);await policy.apply();
  for(const id of ['manual','exact','independent'])expect(await latest(id)).toMatchObject({code:'education'});
  await expect(policy.saveConfirmedPayeeRules([{...rule,counterpartyName:'Synthetic new payee'}, {...rule,categoryCode:'education'}])).rejects.toThrow('CATEGORY_PAYEE_RULE_CONFLICT');
  expect(await db.get("SELECT count(*) AS n FROM categorization_rules WHERE json_extract(match_json,'$.type')='confirmed-statement-payee-category-v1'")).toEqual({n:1});
  await expect(policy.saveConfirmedPayeeRules([{...rule,categoryCode:'transfers'}])).rejects.toThrow('CATEGORY_PAYEE_TARGET_INVALID');
 });
 const descriptionRules=[
  {providerCode:'monobank' as const,description:'Synthetic Mobile',mode:'merchant_token' as const,categoryCode:'utilities'},
  {providerCode:'monobank' as const,description:'Synthetic Vignette',mode:'merchant_token' as const,categoryCode:'transport'},
  ...['Synthetic Recipient A','Synthetic Recipient B'].map(description=>({providerCode:'monobank' as const,description,mode:'exact' as const,categoryCode:'p2p'})),
 ];
 it('remembers normalized merchant tokens and exact recipients without AI on later transactions',async()=>{
  const policy=new CategoryPolicyService(db);expect(await policy.saveConfirmedDescriptionRules(descriptionRules)).toEqual({saved:4});
  expect(await policy.saveConfirmedDescriptionRules(descriptionRules.map(r=>({...r,description:'  '+r.description.toUpperCase().replaceAll(' ','   ')+'  '})))).toEqual({saved:0});
  const examples=[['mobile','SYNTHETIC MOBILE\nSYNTHETIC TOPUP 111','utilities'],['vignette','SYNTHETIC* SYNTHETIC VIGNETTE','transport'],['a','SYNTHETIC RECIPIENT A','p2p'],['b',' Synthetic   Recipient B ','p2p'],['next','Synthetic Mobile\nSYNTHETIC TOPUP 999','utilities']];
  for(const [id,description] of examples)await entry(id,{provider:'monobank',description});
  const ai=vi.fn(async()=>{throw new Error('NO_AI_EXPECTED');});
  expect(await new AutonomousCategorizationService(db,{categorizeBatch:ai}).run()).toMatchObject({assigned:5,deterministic:5});
  for(const [id,,code] of examples)expect(await latest(id)).toEqual({code,method:'user_rule'});
  expect(ai).not.toHaveBeenCalled();expect(await policy.apply()).toMatchObject({assigned:0});
  const single=vi.fn(async()=>{throw new Error('NO_AI_EXPECTED');});
  expect(await new CategorizationApplicationService(db,{categorize:single}).categorizeWithOpenAI('next','SYNTHETIC')).toMatchObject({categoryCode:'utilities'});expect(single).not.toHaveBeenCalled();
 });
 it('protects other names, banks, credits, fees and movements from description rules',async()=>{
  const policy=new CategoryPolicyService(db);await policy.saveConfirmedDescriptionRules(descriptionRules);
  await entry('other-bank',{provider:'synthetic-other',description:'Synthetic Mobile'});
  for(const [id,description] of [['longer','Synthetic MobileShop'],['prefix','OtherSynthetic Mobile'],['recipient','Synthetic Recipient A Junior'],['other-recipient','Synthetic Recipient C']])await entry(id,{provider:'monobank',description});
  await entry('credit',{provider:'monobank',description:'Synthetic Mobile',direction:'credit'});
  await entry('fee',{provider:'monobank',description:'Synthetic Mobile',kind:'explicit_fee'});
  await entry('movement',{provider:'monobank',description:'Synthetic Mobile',kind:'transfer_out'});
  await entry('signal',{provider:'monobank',description:'TRANSFER BETWEEN OWN CARDS Synthetic Mobile'});
  expect(await policy.apply()).toMatchObject({assigned:0});expect(await db.all('SELECT id FROM category_assignments')).toHaveLength(0);
 });
 it('preserves decisions and fails atomically on conflicting description rules',async()=>{
  const policy=new CategoryPolicyService(db);await policy.saveConfirmedDescriptionRules(descriptionRules);
  await entry('manual',{provider:'monobank',description:'Synthetic Mobile'});await entry('exact',{provider:'monobank',description:'Synthetic Recipient A'});
  await db.run("INSERT INTO category_assignments(id,ledger_entry_id,category_id,method) VALUES('manual','manual','personal-education','manual')");
  await policy.saveConfirmedRules([{entryId:'exact',categoryCode:'education',confirmedFx:false}]);await policy.apply();
  for(const id of ['manual','exact'])expect(await latest(id)).toMatchObject({code:'education'});
  await expect(policy.saveConfirmedDescriptionRules([{...descriptionRules[0],description:'Synthetic New'}, {...descriptionRules[0],categoryCode:'education'}])).rejects.toThrow('CATEGORY_DESCRIPTION_RULE_CONFLICT');
  expect(await db.get("SELECT count(*) AS n FROM categorization_rules WHERE json_extract(match_json,'$.type')='confirmed-statement-description-category-v1'")).toEqual({n:4});
  await expect(policy.saveConfirmedDescriptionRules([{...descriptionRules[0],categoryCode:'transfers'}])).rejects.toThrow('CATEGORY_DESCRIPTION_TARGET_INVALID');
  await policy.saveConfirmedDescriptionRules([{providerCode:'monobank',description:'Synthetic Mobile invoice',mode:'exact',categoryCode:'education'}]);
  await entry('new-conflict',{provider:'monobank',description:'Synthetic Mobile invoice'});
  const before=await db.all('SELECT * FROM category_assignments');await expect(policy.apply()).rejects.toThrow('CATEGORY_DESCRIPTION_RULE_CONFLICT');
  expect(await db.all('SELECT * FROM category_assignments')).toEqual(before);
 });
 it('keeps utilities and people-transfer corrections canonical across workspace capture',async()=>{
  await entry('utility',{kind:'terminal_personal_expense'});await entry('people',{kind:'terminal_personal_expense'});
  const store=new WorkspaceStore(db);await store.seed(reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-01-31',generatedAt:'2090-02-01'},ledgerDigest:'synthetic',sources:[],collections:[],plan:{},months:[{month:'2090-01',income:0,tax:0,bank:0,netSpending:2000,grossSpending:2000,partial:false}],rows:['utility','people'].map(id=>({id,date:'2090-01-01',provider:'Synthetic',source:'synthetic',description:'SYNTHETIC',group:'Інше',homeGroup:'Інше',eur:1000}))}));
  for(const [id,category] of [['utility','Комунальні та зв’язок'],['people','Перекази людям']])await store.mutate({action:'row',revision:await store.revision(),id,category,note:'',excluded:false});
  await saveWorkspaceCategoryRules(db);await new CategoryPolicyService(db).apply();
  expect(await latest('utility')).toMatchObject({code:'utilities'});expect(await latest('people')).toMatchObject({code:'p2p'});
  expect((await saveWorkspaceCategoryRules(db)).saved).toBe(0);
 });
});
