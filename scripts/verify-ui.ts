import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stripVTControlCharacters} from 'node:util';
import {chromium,type Browser,type Locator,type Page} from 'playwright-core';
import {AccountStatements} from './account-statements';
import {openEncryptedDatabase} from '../src/server/db/database';
import {applyMigrations} from '../src/server/db/migrations';
import {FinanceCenters} from '../src/server/read-model/finance-centers';
import {createWorkspaceServer} from '../src/server/workspace/http';
import {
 activeCashMinor,bookCategory,browserNow,browserWaves,foodCategory,seedBrowserWorkspace,travelCategory,
} from '../tests/fixtures/synthetic/browser-workspace';

const host='127.0.0.1';
const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const viewports=[{width:1440,height:900},{width:390,height:844},{width:360,height:844}];
const chapters={
 overview:'Огляд',investments:'Інвестиції',budget:'Бюджет',transactions:'Операції',
 cash:'Готівка',accounts:'Виписки',citizenship:'Громадянство',
};
const modalSelector='.detail-page.record-modal[aria-modal="true"]';
type Store=Awaited<ReturnType<typeof seedBrowserWorkspace>>;
const offlineAction=async()=>{throw new Error('SYNTHETIC_UI_READ_ONLY_SOURCE');};

let passed=0,failed=0;
async function check(name:string,run:()=>Promise<void>){
 try{await run();passed++;console.log(`PASS ${name}`);}
 catch(error){
  failed++;
  const lines=stripVTControlCharacters(error instanceof Error?error.message:String(error)).split('\n');
  console.error(`FAIL ${name} · ${(lines.find(line=>line.includes('waiting for locator'))??lines[0]).trim()}`);
 }
}

async function withWorkspace(path:string,clean:boolean,run:(origin:string,store:Store)=>Promise<void>){
 const db=await openEncryptedDatabase(path,Buffer.alloc(32,91));
 try{
  await applyMigrations(db);
  const store=await seedBrowserWorkspace(db,{clean});
  const server=createWorkspaceServer({
   store,centers:new FinanceCenters(db,browserNow),now:browserNow,sourceCurrent:true,
   staticDirectory:fileURLToPath(new URL('../src/web',import.meta.url)),
   waves:{read:async range=>browserWaves(range)},
   statements:new AccountStatements({database:db,copyDirectory:join(dirname(path),'synthetic-statements'),now:browserNow,backup:offlineAction}),
   integrations:{read:async()=>[],connect:offlineAction,start:offlineAction,cancel:offlineAction},
  });
  try{
   await new Promise<void>((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,host,()=>{server.off('error',reject);resolve();});
   });
   const address=server.address();
   assert(address&&typeof address!=='string','Loopback server address missing');
   await run(`http://${host}:${address.port}`,store);
  }finally{
   if(server.listening)await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
 }finally{await db.close();}
}

async function load(page:Page,origin:string,chapter:keyof typeof chapters){
 const response=await page.goto(`${origin}/${chapter}?period=2090`);
 assert.equal(response?.status(),200,`HTTP status for ${chapter}`);
 const csp=response?.headers()['content-security-policy']??'';
 assert.match(csp,/(?:^|; )script-src 'self'; style-src 'self';/u,'Strict script and style CSP');
 assert.doesNotMatch(csp,/unsafe-inline|unsafe-eval/u);
 await page.locator(`body[data-page="${chapter}"]`).waitFor({state:'attached'});
 await page.getByRole('heading',{name:chapters[chapter],level:1,exact:true}).waitFor();
 if(chapter==='accounts')await page.locator('.account-bank-row').first().waitFor();
 if(chapter==='citizenship')await page.waitForFunction(()=>document.querySelector('#screen')!.textContent!.includes('Країни'));
}

async function layout(page:Page){
 assert.equal(await page.locator('details').count(),0,'No accordion elements');
 assert.equal(await page.locator('button:not([type])').count(),0,'Every button has an explicit type');
 assert.deepEqual(await page.evaluate(()=>{
  const {scrollWidth}=document.documentElement;
  return scrollWidth>window.innerWidth?{scrollWidth,viewport:window.innerWidth}:null;
 }),null,'Document fits the viewport');
 assert.equal(await page.evaluate(()=>Array.from(document.querySelectorAll('*')).some(el=>
  el.getAttributeNames().some(name=>name.startsWith('on')),
 )),false,'No inline event handlers');
}

async function assertCentered(modal:Locator,page:Page){
 await modal.waitFor();
 const box=await modal.boundingBox(),viewport=page.viewportSize()!;
 const backdrop=await page.locator('#record-backdrop').boundingBox();
 assert(backdrop,'Record modal has a backdrop');
 assert(box,'Record modal has a box');
 assert(box.width<=560&&box.y>=15&&box.y+box.height<=viewport.height-15,'Record modal fits within its margins');
 assert(Math.abs(box.x+box.width/2-backdrop.width/2)<2&&Math.abs(box.y+box.height/2-backdrop.height/2)<2,
  `Record modal is centered (dialog ${box.x},${box.y} ${box.width}×${box.height}; backdrop ${backdrop.width}×${backdrop.height})`);
 assert.equal(await page.locator('#screen').evaluate(el=>(el as HTMLElement).inert),true,'Modal makes the background inert');
}

async function assertFocus(locator:Locator){
 const focus=await locator.evaluate(el=>el===document.activeElement?null:{
  expected:el.textContent,actual:document.activeElement?.getAttribute('data-wave-group')??document.activeElement?.tagName,
 });
 assert.equal(focus,null,`Focus landed on the expected control (${JSON.stringify(focus)})`);
}

async function verifyNav(page:Page,width:number){
 const desktop=width===1440;
 assert.equal(await page.locator('.nav a:visible').count(),desktop?6:5,'Visible chapter tab count');
 assert.equal(await page.locator('.nav a[data-page=citizenship]').isVisible(),desktop,'Desktop citizenship tab visibility');
 assert.equal(await page.locator('.citizenship-page-link').isVisible(),!desktop,'Mobile citizenship link visibility');
 assert.equal(await page.locator('.nav').evaluate(el=>{
  const css=getComputedStyle(el);
  return css.position==='fixed'&&css.gridTemplateColumns.split(' ').length===5&&Math.abs(el.getBoundingClientRect().bottom-innerHeight)<2;
 }),!desktop,'Phone navigation is a five-column bottom bar');
 const period=page.locator('#period-trigger'),picker=page.locator('#period-popover');
 await page.locator('#action-inbox').waitFor();
 await period.click();
 await picker.waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await picker.isVisible(),false,'Escape closes the period picker');
 await assertFocus(period);
 await period.click();
 await picker.locator('[data-period=last12]').click();
 await period.getByText('Останні 12 місяців').waitFor();
 assert(await period.evaluate(el=>{
  const trigger=el.getBoundingClientRect(),badge=document.querySelector('#action-inbox')!.getBoundingClientRect();
  const title=el.querySelector('strong')!;
  return trigger.left>=0&&trigger.right<=innerWidth&&trigger.right<=badge.left&&
   el.scrollWidth<=el.clientWidth&&title.scrollWidth<=title.clientWidth;
 }),'The full last-12-months label fits with the Inbox badge');
 await page.locator(desktop?'.nav a[data-page=citizenship]':'.citizenship-page-link').click();
 await page.getByRole('heading',{name:'Громадянство',exact:true,level:1}).waitFor();
 assert(await page.locator('#action-inbox').evaluate(el=>(el as HTMLElement).hidden&&el.getClientRects().length===0),'Citizenship hides an Inbox with outstanding items');
}

async function verifyOverview(page:Page,width:number){
 await page.locator('[data-capital-overview] canvas').first().waitFor();
 const geometry=await page.locator('.mw-overview').evaluate(el=>{
  return {capital:el.querySelector('.mw-networth')!.getBoundingClientRect().toJSON(),
   income:el.querySelector('.ov-income')!.getBoundingClientRect().toJSON(),
   accounts:el.querySelector('.mw-accounts')!.getBoundingClientRect().toJSON()};
 });
 const {capital,income,accounts}=geometry;
 if(width===1440){
  assert(Math.abs(capital.height-income.height)<1&&Math.abs(capital.top-income.top)<1&&capital.right<=income.left,'Capital and Income share the first row');
  assert(accounts.top>=capital.bottom&&accounts.left===capital.left&&Math.abs(accounts.right-income.right)<1,'Accounts spans the second row');
 }else assert(income.top>=capital.bottom&&accounts.top>=income.bottom,'Overview cards stack in order');
 const delta=page.locator('.ov-capital-change [data-private]');
 assert.match(await delta.innerText(),/^\+€[\d\s]+,\d{2}$/u,'Signed positive synthetic Capital delta');
 await page.locator('.ov-capital-change .mw-tip').click();
 await page.locator('.mw-tip-pop').waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('.mw-tip-pop').isVisible(),false);
 await page.locator('#amount-privacy').click();
 assert.equal(await delta.innerText(),'****');
 await page.locator('#amount-privacy').click();
 assert.match(await delta.innerText(),/^\+€/u);
}

async function verifyWaves(page:Page){
 const root=page.locator('#overview-waves'),primary=root.getByRole('tablist',{name:'Діаграма'});
 const shown=async(id:string)=>{
  await page.waitForFunction(id=>document.querySelector('#overview-waves')?.getAttribute('data-show')===id,id);
  await root.locator('.wv-flow :is(.wave-sankey,.wv-bank-chart) svg').first().waitFor({state:'attached'});
  assert.equal(await root.locator('.wv-flow').count(),1,'Exactly one Waves diagram is mounted');
 };
 await shown('spending');
 const spending=primary.getByRole('tab',{name:'Витрати',exact:true});
 await spending.focus();
 await page.keyboard.press('ArrowRight');
 await shown('privat');
 await assertFocus(primary.getByRole('tab',{name:'Зарплата',selected:true}));
 await primary.getByRole('tab',{name:'Готівка'}).click();
 await shown('cash');
 await primary.getByRole('tab',{name:'Банки'}).click();
 await shown('wise');
 await root.getByRole('tab',{name:'Erste',exact:true}).click();
 await shown('erste');
 await primary.getByRole('tab',{name:'Крипто'}).click();
 await shown('in');
 await root.getByRole('tab',{name:'У крипту',selected:true}).press('ArrowRight');
 await shown('out');
 await primary.getByRole('tab',{name:'Банки'}).click();
 await shown('erste');
 await spending.click();
 await shown('spending');
 await root.locator('[data-spend-select=category]').filter({hasText:foodCategory}).press('Enter');
 const figures=root.locator('.wv-detail [data-private]');
 assert.match(await figures.first().innerText(),/€/u);
 await page.locator('#amount-privacy').click();
 assert((await figures.allTextContents()).every(text=>text==='****'),'Waves detail figures are masked');
 await page.locator('#amount-privacy').click();
 await root.getByRole('button',{name:'В Операції →'}).click();
 await page.waitForURL(url=>url.pathname==='/transactions'&&url.searchParams.get('category')===foodCategory);
 await page.locator('#search').waitFor();
 assert(await page.locator('.tx-main[data-row=synthetic-market]').isVisible(),'Category filter keeps matching rows');
 assert.equal(await page.locator('.tx-main[data-row=synthetic-book]').count(),0,'Category filter omits other rows');
}

async function verifyMonthly(page:Page){
 await page.locator('.ov-income').getByRole('button',{name:'Деталі',exact:true}).click();
 await page.getByRole('heading',{name:'За місяцями'}).waitFor();
 const chart=page.locator('[data-monthly-chart]');
 const canvas=await chart.locator('canvas').first().boundingBox();
 assert(canvas&&canvas.width>0&&canvas.height>0,'Monthly chart has a nonzero canvas');
 assert.equal(await page.locator('.monthly-report tbody tr').count(),3);
 await chart.press('End');
 const live=page.locator('.monthly-chart .capital-live');
 assert.match(await live.textContent()??'',/−[\d\s,]+%/u,'Closed month has a negative unspent share');
 const instance=await chart.evaluateHandle(el=>{
  const windowWithChart=window as unknown as Window&{echarts:{getInstanceByDom:(el:Element)=>unknown}};
  return windowWithChart.echarts.getInstanceByDom(el);
 });
 try{
  await page.locator('#amount-privacy').click();
  assert.equal(await instance.evaluate(raw=>{
   const chart=raw as {getOption:()=>{yAxis:{axisLabel:{formatter:(value:number)=>string}}[]}};
   return chart.getOption().yAxis.every(axis=>axis.axisLabel.formatter(1)==='****');
  }),true,'Both chart axes mask amounts');
  await chart.press('Home');
  assert.doesNotMatch(await live.textContent()??'',/€|%/u,'Monthly chart announcement masks amounts');
  assert.equal(await page.locator('.monthly-rate').first().innerText(),'****');
  await page.locator('#amount-privacy').click();
  await page.locator('.topbar [data-action=back]').click();
  await page.locator('.ov-income').waitFor();
  assert.equal(await chart.count(),0);
  assert.equal(await instance.evaluate(raw=>(raw as {isDisposed:()=>boolean}).isDisposed()),true,'Back disposes the ECharts instance');
 }finally{await instance.dispose();}
}

async function verifyTransactions(page:Page,store:Store){
 const search=page.locator('#search');
 await search.fill('SYHETIC');
 const original=await search.elementHandle();
 assert(original);
 try{
  await search.evaluate(el=>(el as HTMLInputElement).setSelectionRange(2,2));
  await page.keyboard.type('NT');
  assert.equal(await search.inputValue(),'SYNTHETIC');
  assert(await original.evaluate(el=>el===document.querySelector('#search')&&el===document.activeElement&&(el as HTMLInputElement).selectionStart===4),'Search preserves DOM node, focus and caret');
 }finally{await original.dispose();}
 await search.fill('');
 const row=(id:string)=>page.locator('.tx-cat').and(page.locator(`[data-row=${id}]`));
 const undo=page.locator('#notice .toast-undo');
 const before=await store.read();
 await row('synthetic-market').click();
 const popover=page.getByRole('dialog',{name:'Категорія',exact:true});
 await popover.getByRole('option',{name:bookCategory,exact:true}).click();
 await undo.waitFor();
 assert.equal((await store.read()).state.overrides['synthetic-market']?.category,bookCategory);
 assert.match(await row('synthetic-market').innerText(),new RegExp(bookCategory,'u'));
 await undo.click();
 await page.waitForFunction(id=>document.querySelector(`.tx-cat[data-row="${id}"] .tx-cat-label`)?.textContent?.includes('їжа'),'synthetic-market');
 const prior=await store.read();
 assert.deepEqual(prior.state.overrides,before.state.overrides,'Single row undo restores the original override');
 await page.mouse.move(0,0);
 const boxes=['synthetic-market','synthetic-book'].map(id=>page.locator(`[data-tx-select=${id}]`));
 for(const box of boxes)assert.equal(await box.evaluate(el=>getComputedStyle(el).opacity),'0','Selection controls are quiet at rest');
 for(const box of boxes)await box.check();
 const bulk=page.locator('.tx-bulk-bar');
 await bulk.waitFor();
 assert.equal(await bulk.locator('.tx-bulk-count').innerText(),'Обрано 2');
 await page.emulateMedia({media:'print'});
 try{
  assert.equal(await bulk.isVisible(),false,'Bulk controls are hidden in print');
  assert.equal(await page.locator('.app-header').isVisible(),false,'Navigation is hidden in print');
  assert.equal(await page.locator('#screen').isVisible(),true,'Operations remain printable');
 }finally{await page.emulateMedia({media:'screen'});}
 await bulk.locator('[data-bulk-category]').selectOption(travelCategory);
 await undo.waitFor();
 const saved=await store.read();
 assert.equal(saved.revision,prior.revision+1,'Bulk category edit writes one revision');
 for(const id of ['synthetic-market','synthetic-book'])assert.equal(saved.state.overrides[id]?.category,travelCategory);
 assert.equal(await bulk.count(),0);
 await undo.click();
 await page.waitForFunction(()=>!document.querySelector('#notice .toast-undo'));
 const reverted=await store.read();
 assert.equal(reverted.revision,saved.revision+1);
 assert.deepEqual(reverted.state,prior.state,'One undo restores both rows');
}

async function verifyPalette(page:Page){
 const input=page.locator('#command-input'),palette=page.locator('#command-palette'),trigger=page.locator('#command-trigger');
 await trigger.focus();
 for(const shortcut of ['Meta+k','Control+k']){
  await page.keyboard.press(shortcut);
  await input.waitFor();
  await assertFocus(input);
  await page.keyboard.press('Escape');
  assert.equal(await palette.count(),0);
  await assertFocus(trigger);
 }
 const period=page.locator('#period-trigger');
 await period.click();
 await page.locator('#period-popover').waitFor();
 await page.keyboard.press('Control+k');
 await input.waitFor();
 assert.equal(await page.locator('#period-popover').isVisible(),false);
 await page.keyboard.press('Escape');
 await assertFocus(period);
 await page.locator('#amount-privacy').click();
 await trigger.click();
 for(const [query,group,result] of [
  ['інвест','Розділи','Інвестиції'],['потребує уваги','Дії','Потребує уваги · 3'],
  ['синтетична їжа','Категорії',foodCategory],['synthetic market','Операції','SYNTHETIC Market'],
 ]){
  await input.fill(query);
  await palette.getByRole('group',{name:group,exact:true}).getByRole('option',{name:new RegExp(result,'iu')}).first().waitFor();
 }
 assert.equal(await palette.locator('.cp-amount').first().innerText(),'****');
 await input.fill('інвестиції');
 await input.press('Enter');
 await page.waitForURL(url=>url.pathname==='/investments');
 await page.locator('.investment-cash').waitFor();
 assert.equal(await palette.count(),0);
 await page.locator('#amount-privacy').click();
}

async function verifyInbox(page:Page){
 const button=page.locator('#action-inbox'),modal=page.locator(modalSelector);
 assert.equal(await button.getAttribute('aria-label'),'Потребує уваги · 3');
 assert.equal(await button.locator('.inbox-badge').innerText(),'3');
 await page.locator('.ov-income').getByRole('button',{name:'Деталі',exact:true}).click();
 await page.locator('[data-monthly-chart]').waitFor();
 await button.click();
 await assertCentered(modal,page);
 await page.keyboard.press('Escape');
 await page.locator('[data-monthly-chart]').waitFor();
 await page.locator('.topbar [data-action=back]').click();
 await page.locator('.ov-income').waitFor();
 await button.click();
 await assertCentered(modal,page);
 assert.equal(await modal.locator('.inbox-item').count(),3);
 assert.equal(await modal.locator('[data-inbox=purchases] .inbox-count').innerText(),'1');
 await modal.locator('[data-inbox=review]').click();
 await page.waitForURL(url=>url.pathname==='/transactions');
 await page.locator('.tx-main[data-row=synthetic-review]').waitFor();
 assert.equal(await page.locator('#transaction-status').inputValue(),'review');
 assert.equal(await modal.count(),0,'Inbox jump closes the dialog');
 assert.equal(await page.locator('#screen').evaluate(el=>(el as HTMLElement).inert),false);
 await page.evaluate(()=>history.back());
 await modal.locator('[data-inbox=purchases]').click();
 await page.waitForURL(url=>url.pathname==='/purchases');
 await page.getByRole('heading',{name:'Покупки',exact:true}).waitFor();
 await page.evaluate(()=>history.back());
 await modal.locator('[data-inbox="cash:synthetic-cash-eur:2090-03"]').click();
 await page.waitForURL(url=>url.pathname==='/cash');
 await modal.locator('#cash-balance-form').waitFor();
 assert.equal(await modal.locator('[name=balanceAccount]').inputValue(),'synthetic-cash-eur');
 assert.equal(await modal.locator('[name=balanceMonth]').inputValue(),'2090-03');
}

async function verifyCash(page:Page,store:Store){
 const rate=page.locator('.cash-regular-head [data-private]');
 const expected=new Intl.NumberFormat('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2}).format(activeCashMinor/100);
 assert.equal(await rate.innerText(),`€${expected} / міс.`,'Run-rate equals the active recurring EUR total');
 await page.locator('#amount-privacy').click();
 assert.equal(await rate.innerText(),'****');
 await page.locator('#amount-privacy').click();
 const list=page.getByRole('tablist',{name:'Валюта графіка'});
 await list.getByRole('tab',{name:'EUR',selected:true}).press('ArrowRight');
 const usd=list.getByRole('tab',{name:'USD',selected:true});
 await assertFocus(usd);
 assert.match(await page.locator('[data-cash-chart]').getAttribute('aria-label')??'',/USD/u);
 await page.getByRole('button',{name:'+ Витрата',exact:true}).click();
 const modal=page.locator(modalSelector);
 await assertCentered(modal,page);
 const select=modal.locator('select[name=cashCategory]'),custom=modal.locator('input[name=cashCategoryOther]');
 await select.selectOption({label:'Інша категорія…'});
 await custom.waitFor();
 assert.equal(await custom.getAttribute('required'),'');
 await select.selectOption({label:foodCategory});
 assert.equal(await custom.isVisible(),false);
 assert.equal(await custom.isDisabled(),true);
 const before=await store.read(),category='SYNTHETIC custom category';
 await select.selectOption('__other');
 await custom.fill(category);
 await modal.locator('#cash-amount').fill('1,23');
 await modal.getByRole('button',{name:'Додати витрату',exact:true}).click();
 await page.getByRole('status').filter({hasText:'Витрату збережено'}).waitFor();
 await modal.waitFor({state:'hidden'});
 const saved=await store.read();
 assert.equal(saved.revision,before.revision+1);
 assert.equal(saved.state.cashExpenses.at(-1)?.category,category,'Custom category is persisted');
 await page.keyboard.press('Control+k');
 const command=page.locator('#command-input');
 await command.fill('скасувати останню');
 await command.press('Enter');
 await page.getByText('Збережено',{exact:true}).waitFor();
 assert.deepEqual((await store.read()).state,before.state,'Cash undo restores the synthetic fixture');
}

async function verifyInvestments(page:Page){
 assert.equal(await page.locator('.invest-tiles').count(),0);
 await page.locator('.invest-part').first().waitFor();
 const link=page.locator('[data-invest-jump=investment-cash-title]');
 await link.click();
 const card=page.locator('#investment-cash-title');
 await assertFocus(card);
 const box=await card.boundingBox();
 assert(box&&box.y>=0&&box.y+box.height<=page.viewportSize()!.height,'Investment component scrolls to its card');
}

async function verifyOverlays(page:Page){
 const opener=page.locator('.tx-main[data-row=synthetic-market]'),modal=page.locator(modalSelector);
 await opener.click();
 await assertCentered(modal,page);
 const tip=modal.locator('.mw-tip').first();
 await tip.scrollIntoViewIfNeeded();
 await tip.click();
 await page.locator('.mw-tip-pop').waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('.mw-tip-pop').isVisible(),false);
 assert.equal(await modal.isVisible(),true,'First Escape leaves the record open');
 await page.keyboard.press('Control+k');
 await page.locator('#command-input').waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('#command-palette').count(),0);
 assert.equal(await modal.isVisible(),true,'Palette Escape leaves the record open');
 await assertFocus(tip);
 await page.keyboard.press('Escape');
 await page.locator('#detail-page').waitFor({state:'hidden'});
 assert.equal(await page.locator('#screen').evaluate(el=>(el as HTMLElement).inert),false);
 await assertFocus(opener);
 await page.locator('.tx-cat[data-row=synthetic-market]').click();
 await page.locator('.ic-search').waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('.ic-pop').count(),0);
 await assertFocus(page.locator('.tx-cat[data-row=synthetic-market]'));
 await opener.click();
 await assertCentered(modal,page);
 await page.keyboard.press('Control+k');
 await page.locator('#command-input').waitFor();
 await page.evaluate(()=>history.back());
 await page.locator('#detail-page').waitFor({state:'hidden'});
 assert.equal(await page.locator('#command-palette').count(),0,'Browser Back closes the overlays with the record');
 assert.equal(await page.locator('.app-header').evaluate(el=>(el as HTMLElement).inert),false);
 await assertFocus(opener);
}

async function checkedBrowser(browser:Browser,origin:string,viewport:typeof viewports[number],run:(page:Page)=>Promise<void>){
 const context=await browser.newContext({viewport,reducedMotion:'reduce',serviceWorkers:'block'});
 const problems:string[]=[];
 await context.route('**/*',route=>{
  if(new URL(route.request().url()).origin===origin)return route.continue();
  problems.push('off-origin request');return route.abort();
 });
 const page=await context.newPage();
 page.setDefaultTimeout(4500);
 page.setDefaultNavigationTimeout(9000);
 page.on('response',response=>{if(response.status()>=400)problems.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`);});
 page.on('pageerror',error=>problems.push(`pageerror: ${error.message}`));
 page.on('console',message=>{if(message.type()==='error')problems.push(`console: ${message.text()}`);});
 try{await run(page);}
 finally{
  await context.close();
  await check(`${viewport.width}×${viewport.height} browser health`,async()=>{
   assert.equal(problems.length,0,problems[0]??'Browser errors');
  });
 }
}

const root=await mkdtemp(join(tmpdir(),'moneywave-verify-ui-'));
try{
 const browser=await chromium.launch({headless:true,executablePath:existsSync(chrome)?chrome:undefined});
 try{
  await withWorkspace(join(root,'synthetic.db'),false,async(origin,store)=>{
   for(const viewport of viewports)await checkedBrowser(browser,origin,viewport,async page=>{
    const run=(name:string,fn:()=>Promise<void>)=>check(`${viewport.width}×${viewport.height} ${name}`,fn);
    for(const chapter of Object.keys(chapters) as (keyof typeof chapters)[])await run(`/${chapter} layout`,async()=>{
     await load(page,origin,chapter);
     await layout(page);
     if(chapter==='citizenship')assert(await page.locator('#action-inbox').evaluate(el=>(el as HTMLElement).hidden));
    });
    for(const [chapter,name,fn] of [
     ['overview','navigation and period picker',()=>verifyNav(page,viewport.width)],
     ['overview','Capital layout and privacy',()=>verifyOverview(page,viewport.width)],
     ['overview','lazy Waves and category drill-down',()=>verifyWaves(page)],
     ['overview','monthly ECharts and privacy',()=>verifyMonthly(page)],
     ['transactions','live search, inline edit, atomic bulk edit and Undo',()=>verifyTransactions(page,store)],
     ['overview','command palette and privacy',()=>verifyPalette(page)],
     ['overview','Action Inbox count, modal and jump',()=>verifyInbox(page)],
     ['cash','active Cash run-rate, currencies and custom category',()=>verifyCash(page,store)],
     ['investments','Investment component navigation',()=>verifyInvestments(page)],
     ['transactions','centered record, Escape layering and focus',()=>verifyOverlays(page)],
    ] as const)await run(name,async()=>{
     await load(page,origin,chapter);
     await fn();
     await layout(page);
    });
   });
  });
  await withWorkspace(join(root,'synthetic-clean.db'),true,async origin=>{
   for(const viewport of viewports)await checkedBrowser(browser,origin,viewport,async page=>{
    await check(`${viewport.width}×${viewport.height} zero-item Action Inbox`,async()=>{
     await load(page,origin,'overview');
     assert(await page.locator('#action-inbox').evaluate(el=>(el as HTMLElement).hidden&&el.getClientRects().length===0));
    });
   });
  });
 }finally{await browser.close();}
}catch(error){failed++;console.error('FAIL synthetic workspace setup or cleanup ·',error instanceof Error?error.message.split('\n')[0]:String(error));}
finally{await rm(root,{recursive:true,force:true});}

console.log(`UI verification · ${passed}/${passed+failed} checks passed`);
if(failed)process.exitCode=1;
