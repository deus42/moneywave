import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it,vi} from 'vitest';
const source=readFileSync('src/web/account-updates.js','utf8').replaceAll('export function ','function ');
const {accountRows,renderAccountUpdates}=runInNewContext(source+'\n({accountRows,renderAccountUpdates})',{Intl,Date}) as {accountRows:(accounts:object[],statuses?:object[])=>string;renderAccountUpdates:()=>string};
describe('compact bank grouped accounts',()=>{
 it('groups each bank once, preserves currencies and offers no manual account or date controls',()=>{
  const row={name:'SYNTHETIC',scope:'PERSONAL',dataThrough:null,precision:null,upload:null};
  const html=accountRows([{...row,id:'a',provider:'erste',currency:'EUR'},{...row,id:'b',provider:'monobank',currency:'UAH'},{...row,id:'c',provider:'erste',currency:'USD'}]);
  expect(html.match(/<h2 /g)).toHaveLength(2);expect(html.match(/<li /g)).toHaveLength(3);expect(html).toContain('EUR');expect(html).toContain('USD');
  expect(renderAccountUpdates()).not.toMatch(/<select|type="date"|type="submit"/);expect(html).not.toContain('data-statement-account');
 });
 it('keeps source precision, removes all receipt clutter and escapes private display metadata',()=>{
  const html=accountRows([{id:'synthetic',name:'<script>synthetic</script>',provider:'test',currency:'EUR',dataThrough:'2090-04',precision:'month',source:'manual',upload:{filename:'<script>.csv',uploadedAt:'2090-05-16T12:00:00.000Z',through:'2090-05-10',status:'saved',currencies:['EUR','USD']}},{id:'empty',name:'Synthetic unknown',provider:'test',currency:'USD',dataThrough:null,precision:null,upload:null}]);
  expect(html).toContain('кві 2090');expect(html).not.toContain('04.2090');expect(html).toContain('Немає даних');expect(html).not.toMatch(/<details|Вказана дата|Очікує обробки|Завантажено|Захищена копія|Валюти у файлі|\.csv/);expect(html).not.toContain('<script>');expect(html).toContain('&lt;script&gt;synthetic');
 });
 it.each(['waiting','running','failed'])('keeps other bank actions enabled when one provider is %s',state=>{
  const html=accountRows(['erste','monobank','wise'].map(provider=>({id:provider,name:'SYNTHETIC',provider,scope:'PERSONAL',currency:'EUR',dataThrough:null})),[{id:'erste',mode:'browser',state,code:'INTEGRATION_WINDOW_FAILED'},{id:'wise',mode:'browser',state:'ready'},{id:'monobank',mode:'api',state:'ready'}]);
  expect(html).not.toMatch(/\bdisabled\b/u);expect(html).toContain('data-integration-id="wise" data-integration-action="start"');expect(html).toContain('data-integration-id="monobank" data-integration-action="start"');expect(html).toContain('aria-label="Налаштувати підключення monobank"');
  expect(html).toContain(`data-integration-id="erste" data-integration-action="${state==='failed'?'start':'cancel'}"`);
 });
 it('lays each bank out as a card with its scope, status and recorded check only (AU-10)',()=>{
  const row={name:'SYNTHETIC',currency:'EUR',dataThrough:'2090-04-30',precision:'day'};
  const html=accountRows([{...row,id:'f',provider:'privatbank',scope:'SOLE_PROPRIETOR'},{...row,id:'p',provider:'privatbank',scope:'PERSONAL'},{...row,id:'i',provider:'ibkr',scope:'PERSONAL'},{...row,id:'w',provider:'ethereum',name:'0x1234567890abcdef1234567890abcdef12345678'}],[{id:'privat-fop',mode:'api',state:'failed',code:'INTEGRATION_EXPORT_FAILED',lastSuccessfulAt:'2090-04-30T10:12:00.000Z'},{id:'privat-personal',mode:'browser',state:'ready'},{id:'ibkr',mode:'api',state:'disconnected'}]);
  expect(html.match(/<section class="account-bank"/g)).toHaveLength(4);
  expect(html).toMatch(/<h2 [^>]*>ПриватБанк<span class="account-bank-scope">ФОП<\/span><\/h2>/u);expect(html).toMatch(/<h2 [^>]*>ПриватБанк<span class="account-bank-scope">Особисті<\/span><\/h2>/u);
  expect(html).toContain('data-integration-state="failed" role="status">Не вдалося експортувати виписку. Спробуй ще раз.</p>');expect(html.match(/>Перевірено </g)).toHaveLength(1);expect(html).toContain('<time datetime="2090-04-30T10:12:00.000Z">');
  expect(html).not.toContain('Перевірено: —');expect(html).toContain('data-integration-id="ibkr" data-integration-action="connect"');
  expect(html).toContain('<span>0x1234…5678</span>');expect(html).toContain('title="0x1234567890abcdef1234567890abcdef12345678"');
 });
 it('puts the upload action in the title row with its hint as a title, without a column line (AU-10)',()=>{
  const page=renderAccountUpdates(),head=page.slice(0,page.indexOf('<div class="account-updates">'));
  expect(head).toContain('<div class="head">');expect(head).toContain('id="statement-upload-form"');expect(head).toContain('data-account-reload');expect(head).toContain('class="statement-feedback" hidden');
  expect(head).toContain('title="Рахунок визначиться автоматично"');expect(head).toContain('aria-describedby="statement-upload-hint"');expect(head).toContain('<span id="statement-upload-hint" hidden>Рахунок визначиться автоматично</span>');
  expect(page).not.toContain('statement-hint');expect(page).not.toContain('account-columns');expect(page).not.toContain('Банк / рахунок');expect(page.slice(page.indexOf('<div class="account-updates">'))).toContain('data-account-list');
 });
});

describe('automatic upload controller',()=>{
 class Element{
  value='';files:Array<{name:string;size:number}>=[];hidden=false;disabled=false;isConnected=true;textContent='';innerHTML='';classList={toggle:vi.fn()};
  handlers=new Map<string,(event?:unknown)=>unknown>();addEventListener(name:string,callback:(event?:unknown)=>unknown){this.handlers.set(name,callback);}setAttribute(){} removeAttribute(){}
  querySelector(){return null;}
 }
 function setup(){
  const form=new Element(),root=new Element(),reload=new Element(),file=new Element(),result=new Element(),feedback=new Element(),retry=new Element(),label=new Element(),list=new Element(),bar=new Element();
  Object.assign(form,{elements:{statement:file},querySelector:(selector:string)=>({'[data-statement-result]':result,'.statement-feedback':feedback,'[data-statement-retry]':retry,'[data-file-label]':label,'[data-statement-progress]':bar})[selector]});
  Object.assign(root,{querySelector:(selector:string)=>selector==='#statement-upload-form'?form:list});
  const pending:Array<(result:unknown)=>void>=[];
  const accounts=[{id:'a',name:'SYNTHETIC A',provider:'erste',currency:'EUR',dataThrough:null},{id:'b',name:'SYNTHETIC B',provider:'erste',currency:'USD',dataThrough:null}];
  let progress:unknown=null;
  const fetch=vi.fn((url:string,options?:unknown)=>{void options;return url==='/api/account-integrations'?Promise.resolve({ok:true,json:async()=>({integrations:[]})}):url==='/api/account-statements/progress'?Promise.resolve({ok:true,json:async()=>({processing:progress})}):url==='/api/accounts'?Promise.resolve({ok:true,json:async()=>({revision:0,accounts})}):new Promise(resolve=>pending.push(resolve));});
  const {mountAccountUpdates}=runInNewContext(source+'\n({mountAccountUpdates})',{Intl,Date,fetch,setTimeout}) as {mountAccountUpdates:(root:Element,options:object)=>void};
  mountAccountUpdates(root,{csrf:'SYNTHETIC',reloadButton:reload});
  const choose=()=>{file.value='SYNTHETIC.csv';file.files=[{name:'SYNTHETIC.csv',size:100}];file.handlers.get('change')!();};
  const answer=(index:number,value:unknown,ok=true)=>pending[index]({ok,json:async()=>value});
  return {file,reload,result,retry,fetch,choose,answer,bar,form,setProgress:(p:unknown)=>{progress=p;}};
 }
 it('automatically saves once, sends no caller association and refreshes after success',async()=>{
  const ui=setup();expect(ui.file.disabled).toBe(true);await vi.waitFor(()=>expect(ui.file.disabled).toBe(false));
  ui.choose();expect(ui.file.disabled).toBe(true);expect(ui.reload.disabled).toBe(true);ui.choose();
  expect(ui.fetch.mock.calls.filter(c=>c[0]==='/api/account-statements')).toHaveLength(1);
  const options=ui.fetch.mock.calls.find(c=>c[0]==='/api/account-statements')?.[1] as unknown as {headers:Record<string,string>};
  expect(JSON.parse(decodeURIComponent(options.headers['X-Moneywave-Statement']))).toEqual({filename:'SYNTHETIC.csv',revision:0});
  ui.answer(0,{duplicate:false,receipt:{accountId:'a'}});await vi.waitFor(()=>expect(ui.file.disabled).toBe(false));
  expect(ui.file.value).toBe('');expect(ui.result.textContent).toContain('Виписку збережено.');expect(ui.fetch.mock.calls.filter(c=>c[0]==='/api/accounts')).toHaveLength(2);
 });
 it('retains a retryable file after archive failure',async()=>{
  const ui=setup();await vi.waitFor(()=>expect(ui.file.disabled).toBe(false));ui.choose();ui.answer(0,{error:'STATEMENT_BACKUP_FAILED'},false);
  await vi.waitFor(()=>expect(ui.retry.hidden).toBe(false));expect(ui.file.value).toBe('SYNTHETIC.csv');ui.retry.handlers.get('click')!();
  ui.answer(1,{duplicate:true,receipt:{accountId:'a'}});await vi.waitFor(()=>expect(ui.file.value).toBe(''));expect(ui.result.textContent).toContain('Виписку збережено.');
 });
 it('shows an unrecognized file error without offering manual association',async()=>{
  const ui=setup();await vi.waitFor(()=>expect(ui.file.disabled).toBe(false));ui.choose();ui.answer(0,{error:'STATEMENT_ACCOUNT_UNRECOGNIZED'},false);
  await vi.waitFor(()=>expect(ui.file.disabled).toBe(false));expect(ui.file.value).toBe('');expect(ui.retry.hidden).toBe(true);expect(ui.result.textContent).toContain('Файл не збережено');
 });
 it('confirms a multi-account archive without asking for a target or falsely describing a single currency',async()=>{
  const ui=setup();await vi.waitFor(()=>expect(ui.file.disabled).toBe(false));ui.choose();ui.answer(0,{duplicate:false,receipt:{accountId:'a',accountIds:['a','b']}});
  await vi.waitFor(()=>expect(ui.file.value).toBe(''));expect(ui.result.textContent).toContain('Виписку збережено.');expect(ui.result.textContent).not.toContain('· EUR');
 });

 it('shows actual row progress, waits for commit and refreshes dates after completion',async()=>{
  const ui=setup();await vi.waitFor(()=>expect(ui.file.disabled).toBe(false));
  const running={artifactId:'synthetic',status:'running',phase:'importing',completed:2,total:5};ui.setProgress(running);ui.choose();ui.answer(0,{processing:running});
  await vi.waitFor(()=>expect(ui.result.textContent).toBe('Оброблено 2 з 5'));expect(ui.bar.hidden).toBe(false);expect(ui.fetch.mock.calls.filter(c=>c[0]==='/api/accounts')).toHaveLength(1);
  ui.setProgress({...running,status:'complete',completed:5,warnings:0});await vi.waitFor(()=>expect(ui.result.textContent).toBe('Готово. Рахунки оновлено.'));
  expect(ui.bar.hidden).toBe(true);expect(ui.file.disabled).toBe(false);expect(ui.fetch.mock.calls.filter(c=>c[0]==='/api/accounts')).toHaveLength(2);
 });
 it('retries processing from archived artifact without selecting or uploading the file again',async()=>{
  const ui=setup();await vi.waitFor(()=>expect(ui.file.disabled).toBe(false));ui.choose();
  ui.answer(0,{processing:{artifactId:'synthetic-id',status:'failed',error:'STATEMENT_PROCESSING_FAILED'}});
  await vi.waitFor(()=>expect(ui.retry.hidden).toBe(false));expect(ui.file.value).toBe('');ui.retry.handlers.get('click')!();
  const call=ui.fetch.mock.calls.find(c=>c[0]==='/api/account-statements/process');expect(JSON.parse((call?.[1] as {body:string}).body)).toEqual({artifactId:'synthetic-id'});
  ui.answer(1,{processing:{artifactId:'synthetic-id',status:'complete',warnings:0}});await vi.waitFor(()=>expect(ui.file.disabled).toBe(false));expect(ui.result.textContent).toContain('Рахунки оновлено');
 });

});
