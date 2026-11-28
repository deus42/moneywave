import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatDeclarations,webExports} from './support/web-script';

// UIP-01 (owner, 2026-10-06): one word per concept, no negative definitions, explanations in ⓘ tooltips, dates in words.
const source=readFileSync('src/web/app.js','utf8'),privacy=readFileSync('src/web/privacy.js','utf8'),theme=readFileSync('src/web/theme.css','utf8');
const modal=readFileSync('src/web/modal.js','utf8'),charts=readFileSync('src/web/capital-chart.js','utf8'),analytics=readFileSync('src/web/investment-analytics.js','utf8'),html=readFileSync('src/web/index.html','utf8');
const slice=(from:string,to:string)=>source.slice(source.indexOf(from),source.indexOf(to));
const declarations=formatDeclarations('esc','shortMonths','infoIcon','infoTip')+'\n'+['date','dateRange'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name} =`))).join('\n');
const helpers=runInNewContext(declarations+'\n({date,dateRange,infoTip})',{}) as {date:(v?:string|null)=>string;dateRange:(from:string,to:string)=>string;infoTip:(text:string)=>string};
const pages={
 overview:slice('function capitalHoldings(','const capitalTrendPoints')+slice('function flowBar(','function spendComparison(')+slice('function overview(','const wavesKey')+slice('const savingsTip','async function showSavings('),
 budget:slice('function budgetDifference(','function selectedCollections('),
 operations:slice('function transactionList(','function cashMoney(')+slice('function operationTripField(','function updateOperationForm(')+slice('async function fillOperationBudget(','function purchaseLinkInfo('),
 cash:slice('function cash(){','function categoryKeys('),
};

describe('UIP-01 words',()=>{
 it('uses the glossary on the main pages: no replaced terms, internal arrows or negative definitions',()=>{
  for(const [page,code] of Object.entries(pages)){
   expect(code.length,page).toBeGreaterThan(500);
   expect(code,page).not.toMatch(/Net Worth|Кеш|Залишок доходу|Особисті витрати|Чисті витрати|Понад план|понад план|ліміт|Ліміт|FX без оцінки|Велика оплата|Незвична сума|типово|↗|Це не|не є |не гарантує|за період</u);
  }
  expect(source).toContain("accounts:'Виписки'");expect(html).toContain('<span>Виписки</span></a>');expect(html).not.toContain('<span>Рахунки</span></a>');
  expect(charts).not.toMatch(/Net Worth|'Кеш'|'ATH'|Оберіть/u);expect(charts).not.toContain("'Разом'");expect(analytics).not.toContain('Кеш');
 });
 it('writes dates in short words and ranges with an en dash',()=>{
  expect(helpers.date('2090-09-28')).toBe('28 вер 2090');expect(helpers.date('2090-01-05T10:00:00Z')).toBe('5 січ 2090');
  expect(helpers.date('2090-09')).toBe('вер 2090');expect(helpers.date('2090')).toBe('2090');
  expect(helpers.date(null)).toBe('—');expect(helpers.date(undefined)).toBe('—');
  expect(helpers.dateRange('2089-10-01','2090-09-30')).toBe('1 жов 2089 – 30 вер 2090');
 });
 it('moves explanations into a focusable ⓘ with an accessible name and the same text on hover and focus',()=>{
  const tip=helpers.infoTip('Сума бюджетів за 12 міс., поділена на 12 <x>');
  // UIP-08: the mark is a real button, so a tap opens it on phones.
  expect(tip).toMatch(/^<button type="button" class="mw-tip" aria-label=/u);expect(tip).toMatch(/<\/button>$/u);
  expect(tip).toContain('aria-label="Сума бюджетів за 12 міс., поділена на 12 &lt;x&gt;"');
  expect(tip).toContain('data-tip="Сума бюджетів за 12 міс., поділена на 12 &lt;x&gt;"');
  expect(tip).toContain('<svg class="mw-info" viewBox="0 0 24 24" aria-hidden="true">');
  expect(theme).toContain('[data-tip]:not(.mw-tip):hover::after,[data-tip]:not(.mw-tip):focus-visible::after{content:attr(data-tip)');
  expect(theme).toContain('.mw-tip-pop{position:fixed;z-index:120;width:max-content;max-width:min(280px,calc(100vw - 16px));');
  // Rows that are buttons keep the explanation for screen readers inside the button.
  expect(source).toContain('${tip?`${infoIcon}<span class="mw-sr">. ${esc(tip)}</span>`:\'\'}');
 });
 it('opens ⓘ on click or tap and keeps the popover inside the viewport (UIP-08)',()=>{
  const {tipPosition:position}=webExports<{tipPosition:(a:object,s:object,v:object)=>{left:number;top:number;below:boolean}}>('modal.js',['tipPosition']);
  const size={width:200,height:40},viewport={width:390,height:800};
  // Near the left edge it shifts right, near the right edge it shifts left, at the top it flips below.
  expect(position({left:2,width:14,top:300,bottom:314},size,viewport)).toEqual({left:8,top:252,below:false});
  expect(position({left:380,width:14,top:300,bottom:314},size,viewport)).toEqual({left:182,top:252,below:false});
  expect(position({left:180,width:14,top:10,bottom:24},size,viewport)).toEqual({left:87,top:32,below:true});
  // The site binds the one shared popover from modal.js (UIP-10) instead of loose globals in app.js.
  expect(source).toContain('\nconst infoPopovers=bindInfoPopovers();\n');expect(source).not.toMatch(/function (?:mountInfoTips|tipPosition)\(/u);
  const mount=modal.slice(modal.indexOf('export function bindInfoPopovers('));
  expect(mount).toContain("doc.addEventListener('click',event=>{const tip=event.target.closest?.('.mw-tip[data-tip]');");
  expect(mount).toContain("pop.textContent=tip.dataset.tip??''");expect(mount).toContain("doc.body.append(pop)");
 });
 it('masks amounts and shares in tooltips while amounts are hidden',()=>{
  expect(privacy).toContain("attributeFilter:['title','aria-label','data-tip']");
  expect(privacy).toContain("root.querySelectorAll('[title],[aria-label],[data-tip]')");
  expect(privacy).toContain("for (const key of ['title','aria-label','data-tip'])");
 });
 it('signs the budget difference instead of naming it',()=>{
  const difference=runInNewContext(['euro'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name} =`))).join('\n')+'\n'+slice('function budgetDifference(','/** Budget summary')+'\n({budgetDifference})',{}) as {budgetDifference:(c:{plan:number;actual:number})=>string};
  expect(difference.budgetDifference({plan:100000,actual:86320})).toBe('<span class="bg-left">€137</span>');
  expect(difference.budgetDifference({plan:34500,actual:40750}).replace(/[  ]/gu,' ')).toBe('<span class="red">−€63</span>');
  expect(difference.budgetDifference({plan:0,actual:100})).toBe('<span class="muted">—</span>');
 });
 it('shows no partial-data badge beside «Дохід» (owner removed it, 2026-10-06)',()=>{
  expect(source).not.toContain('coverageBadge');expect(source).toContain('<h2>Дохід</h2></div>');expect(theme).not.toContain('.mw-badge');
 });
});
