import {readdirSync,readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it,vi} from 'vitest';
import {formatDeclarations} from './support/web-script';

// UIP-08 (owner, 2026-11-17): no side panels, sheets or accordions; one control language; quiet status marks.
const source=readFileSync('src/web/app.js','utf8'),updates=readFileSync('src/web/account-updates.js','utf8'),theme=readFileSync('src/web/theme.css','utf8');
const slice=(from:string,to:string)=>{const start=source.indexOf(from),end=source.indexOf(to,start);if(start<0||end<0)throw Error(`SLICE_MISSING:${from}`);return source.slice(start,end);};
const modules=readdirSync('src/web').filter(file=>file.endsWith('.js'));

describe('no accordions (UIP-08)',()=>{
 it('renders no <details> or <summary> in any page module',()=>{
  for(const file of modules)expect(readFileSync(`src/web/${file}`,'utf8'),file).not.toMatch(/<details|<summary|\.open=true/u);
 });
 it('shows the accounts list flat and keeps the NEAR ledger notes in an ⓘ with a visible unmatched residual',()=>{
  const accounts=slice('function showAccounts(','const savingsCache=');
  expect(accounts).toContain('<div class="account-detail"><div class="account-detail-head">');expect(accounts).toContain('<p class="quiet">');
  const ledger=slice('function nearLedgerTable(){','function cryptoBox()');
  expect(ledger).toContain('<div class="mw-title-line"><h2>Леджер NEAR</h2>${infoTip(sources)}</div>');
  expect(ledger).toContain("${ledger.reconciliation.status==='matched'?'':`<p class=\"near-residual\" role=\"note\">Різниця звірки гаманця:");
 });
});

describe('tab lists for the Waves and Cash switchers (UIP-08)',()=>{
 it('marks both switchers as tab lists with one selected tab in the Tab order',()=>{
  expect(source).toContain('<div class="mw-seg" role="tablist" aria-label="Діаграма">');
  expect(source).toContain('`<button type="button" role="tab" data-wave-show="${id}"${extra} aria-selected="${selected}" tabindex="${selected?0:-1}">${label}</button>`');
  expect(source).toContain('<div class="mw-seg ov-wave-sub" role="tablist" aria-label="${groupLabel}">');
  expect(source).toContain('<div class="capital-modes cash-switch" role="tablist" aria-label="Валюта графіка">');
  expect(source).toContain('<button type="button" role="tab" data-cash-currency="${esc(c.currency)}" aria-selected="${c.currency===trend.currency}" tabindex="${c.currency===trend.currency?0:-1}">');
  expect(theme).toContain('.mw-seg button:is([aria-pressed=true],[aria-selected=true])');
 });
 it('moves with ArrowLeft/ArrowRight/Home/End, wrapping, and selects like a click',()=>{
  const tabKey=runInNewContext(slice('function tabKey(event){',"document.addEventListener('keydown',tabKey);")+'\ntabKey',{}) as (event:object)=>void;
  const list:{querySelectorAll:()=>unknown[]}={querySelectorAll:()=>tabs};
  const tab=(name:string)=>{const t={name,click:vi.fn(),focus:vi.fn(),isConnected:true,parentElement:list,closest:()=>t};return t;};
  const tabs=[tab('a'),tab('b'),tab('c')];
  const press=(target:ReturnType<typeof tab>,key:string)=>{const preventDefault=vi.fn();tabKey({key,target,preventDefault});return preventDefault;};
  press(tabs[0],'ArrowRight');expect(tabs[1].click).toHaveBeenCalledOnce();expect(tabs[1].focus).toHaveBeenCalledOnce();
  press(tabs[0],'ArrowLeft');expect(tabs[2].click).toHaveBeenCalledOnce();
  press(tabs[1],'Home');expect(tabs[0].click).toHaveBeenCalledOnce();
  press(tabs[0],'End');expect(tabs[2].click).toHaveBeenCalledTimes(2);
  expect(press(tabs[0],'Enter')).not.toHaveBeenCalled();
 });
});

describe('save toast with «Скасувати» (UIP-08)',()=>{
 it('adds the undo button to a reversible save and gives it a longer time',()=>{
  let delay=0;const html:string[]=[];
  const notice={textContent:'',hidden:true,className:'',insertAdjacentHTML:(_where:string,value:string)=>{html.push(value);}};
  const context:Record<string,unknown>={$:()=>notice,window:{setTimeout:(_callback:()=>void,ms:number)=>{delay=ms;return 1;},clearTimeout:()=>{}}};
  runInNewContext(slice('let noticeTimer=null;','function failure(')+';globalThis.notice=notice;',context);
  const show=context.notice as (message:string,options?:{undo?:boolean})=>void;
  show('Збережено',{undo:true});
  expect(html).toEqual([' <button type="button" class="toast-undo" data-action="undo">Скасувати</button>']);expect(delay).toBe(6000);
  html.length=0;show('Збережено');expect(html).toEqual([]);expect(delay).toBe(4500);
 });
 it('offers undo after every change except an undo, and closes only an open form',async()=>{
  const calls:unknown[]=[],close=vi.fn();
  const context:Record<string,unknown>={detailPage:{hidden:true,querySelectorAll:()=>[]},workspace:{revision:7},api:async()=>({}),reload:async()=>{},close,formError:vi.fn(),notice:(...args:unknown[])=>{calls.push(args);}};
  runInNewContext(slice('async function mutate(change) {','function titlePeriod()')+';globalThis.mutate=mutate;',context);
  const mutate=context.mutate as (change:object)=>Promise<void>;
  await mutate({action:'row'});await mutate({action:'undo'});
  expect(calls).toEqual([['Збережено',{undo:true}],['Збережено',{undo:false}]]);expect(close).not.toHaveBeenCalled();
  (context.detailPage as {hidden:boolean}).hidden=false;await mutate({action:'row'});expect(close).toHaveBeenCalledWith(true);
 });
});

describe('stale report mark on the Виписки icon (UIP-08, RRF-07)',()=>{
 const run=(response:()=>Promise<unknown>)=>{
  const link={dataset:{} as Record<string,string>,attributes:{} as Record<string,string>,title:'',setAttribute(key:string,value:string){this.attributes[key]=value;}};
  const context:Record<string,unknown>={$:(selector:string)=>selector==='.app-header a[data-page="accounts"]'?link:null,fetch:vi.fn(response)};
  runInNewContext(slice('function markReportState(stale){','/** RRF-07: a recalculated report')+';globalThis.probe=probeReportRefresh;globalThis.mark=markReportState;',context);
  return {link,context,probe:context.probe as ()=>Promise<void>,mark:context.mark as (stale:boolean)=>void};
 };
 it('sets and clears the dot with a matching name',async()=>{
  const t=run(async()=>({ok:true,json:async()=>({required:true,running:false})}));
  await t.probe();expect(t.context.fetch).toHaveBeenCalledWith('/api/report-refresh');
  expect(t.link.dataset.stale).toBe('true');expect(t.link.attributes['aria-label']).toBe('Виписки · звіт потребує перерахунку');expect(t.link.title).toBe('Виписки · звіт потребує перерахунку');
  t.mark(false);expect(t.link.dataset.stale).toBeUndefined();expect(t.link.attributes['aria-label']).toBe('Виписки');
 });
 it('stays silent when the route is unavailable',async()=>{
  const t=run(async()=>({ok:false,json:async()=>({})}));await t.probe();expect(t.link.dataset.stale).toBeUndefined();expect(t.link.attributes['aria-label']).toBeUndefined();
  const failed=run(async()=>{throw new Error('OFFLINE');});await expect(failed.probe()).resolves.toBeUndefined();
 });
 it('probes on load, after imports and recalculations',()=>{
  expect(source).toContain('if(workspace){loadCapitalHistory();void probeReportRefresh();}');
  expect(slice('async function refreshAfterReport(){','investmentPeriod=')).toContain('void probeReportRefresh();');
  expect(updates).toContain('reportRequired=data.required;reportState(reportRequired);');expect(updates).toContain('reportRequired=false;reportState(false);');
  expect(theme).toContain('.header-tools .account-page-link[data-stale=true]::after{');
 });
});

describe('cash category picker (UIP-08)',()=>{
 const block=slice("const otherCategory='__other';",'let savingCash=false;');
 const helpers=runInNewContext(formatDeclarations('esc')+'\n'+block+'\n({cashCategoryField,cashCategoryValue,syncCashCategory})',{categoryKeys:()=>['food','home'],categoryName:(c:string)=>({food:'Їжа',home:'Дім <x>'})[c]??c}) as {
  cashCategoryField:(name:string,selected:string)=>string;cashCategoryValue:(data:{get:(k:string)=>string|null},name:string)=>string;syncCashCategory:(select:object)=>void};
 it('lists the existing categories in a select with «Інша категорія…» and no datalist',()=>{
  const html=helpers.cashCategoryField('cashCategory','Їжа');
  expect(html).toContain('<select id="cashCategory-choice" name="cashCategory" data-cash-category required><option value="" disabled >Обери категорію</option><option value="Їжа" selected>Їжа</option><option value="Дім &lt;x&gt;" >Дім &lt;x&gt;</option><option value="__other" >Інша категорія…</option></select>');
  expect(html).toContain('<input name="cashCategoryOther" aria-label="Назва категорії" placeholder="Назва категорії" maxlength="240" value="" hidden disabled>');
  expect(source).not.toMatch(/list="cash-categories"|<datalist/u);
  expect(helpers.cashCategoryField('cashCategory','')).toContain('<option value="" disabled selected>Обери категорію</option>');
 });
 it('preselects «Інша категорія…» with the typed name for a category outside the list',()=>{
  const html=helpers.cashCategoryField('recurringCategory','SYNTHETIC own');
  expect(html).toContain('<option value="__other" selected>Інша категорія…</option>');expect(html).toContain('name="recurringCategoryOther" aria-label="Назва категорії" placeholder="Назва категорії" maxlength="240" value="SYNTHETIC own" required>');
 });
 it('submits the chosen or the typed name, trimmed, as the free-text field did',()=>{
  const data=(values:Record<string,string>)=>({get:(key:string)=>values[key]??null});
  expect(helpers.cashCategoryValue(data({cashCategory:'Їжа'}),'cashCategory')).toBe('Їжа');
  expect(helpers.cashCategoryValue(data({cashCategory:'__other',cashCategoryOther:'  SYNTHETIC own '}),'cashCategory')).toBe('SYNTHETIC own');
  expect(helpers.cashCategoryValue(data({cashCategory:'__other'}),'cashCategory')).toBe('');
 });
 it('reveals, enables and focuses the name field only for «Інша категорія…»',()=>{
  const input={hidden:true,disabled:true,required:false,focus:vi.fn()},select={name:'cashCategory',value:'__other',form:{elements:{cashCategoryOther:input}}};
  helpers.syncCashCategory(select);expect(input).toMatchObject({hidden:false,disabled:false,required:true});expect(input.focus).toHaveBeenCalledOnce();
  select.value='Їжа';helpers.syncCashCategory(select);expect(input).toMatchObject({hidden:true,disabled:true,required:false});
  expect(source).toContain("if(event.target.matches?.('[data-cash-category]')){syncCashCategory(event.target);return;}");
 });
});

describe('one filter control for Поїздки and Покупки (UIP-08)',()=>{
 it('uses the segmented switch on both pages and keeps no pill chips',()=>{
  expect(source).toContain('<div class="capital-modes col-switch col-switch-counts" role="group" aria-label="Фільтр покупок">');
  expect(source).toContain('<div class="capital-modes col-switch" role="group" aria-label="Фільтр поїздок">');
  expect(source).not.toContain('class="col-chips"');expect(readFileSync('src/web/style.css','utf8')).not.toMatch(/\.col-chips?\{/u);
 });
 it('keeps the budget pencil faintly visible at rest',()=>{
  expect(theme).toContain('.bg-table .bg-edit-button{opacity:.42;');expect(theme).not.toContain('.bg-table .bg-edit-button{opacity:0;');
 });
});
