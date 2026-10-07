import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

// UIP-01 (owner, 2026-10-06): one word per concept, no negative definitions, explanations in ⓘ tooltips, dates in words.
const source=readFileSync('src/web/app.js','utf8'),privacy=readFileSync('src/web/privacy.js','utf8'),theme=readFileSync('src/web/theme.css','utf8');
const charts=readFileSync('src/web/capital-chart.js','utf8'),analytics=readFileSync('src/web/investment-analytics.js','utf8'),html=readFileSync('src/web/index.html','utf8');
const slice=(from:string,to:string)=>source.slice(source.indexOf(from),source.indexOf(to));
const declarations=['esc','shortMonths','date','dateRange','infoIcon','infoTip'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name} =`))).join('\n');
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
  expect(charts).not.toMatch(/Net Worth|'Кеш'|'ATH'|Оберіть/u);expect(charts).toContain("['net-worth','Разом']");expect(analytics).not.toContain('Кеш');
 });
 it('writes dates in short words and ranges with an en dash',()=>{
  expect(helpers.date('2090-09-28')).toBe('28 вер 2090');expect(helpers.date('2090-01-05T10:00:00Z')).toBe('5 січ 2090');
  expect(helpers.date('2090-09')).toBe('вер 2090');expect(helpers.date('2090')).toBe('2090');
  expect(helpers.date(null)).toBe('—');expect(helpers.date(undefined)).toBe('—');
  expect(helpers.dateRange('2089-10-01','2090-09-30')).toBe('1 жов 2089 – 30 вер 2090');
 });
 it('moves explanations into a focusable ⓘ with an accessible name and the same text on hover and focus',()=>{
  const tip=helpers.infoTip('Сума бюджетів за 12 міс., поділена на 12 <x>');
  expect(tip).toContain('class="mw-tip" tabindex="0" role="note"');
  expect(tip).toContain('aria-label="Сума бюджетів за 12 міс., поділена на 12 &lt;x&gt;"');
  expect(tip).toContain('data-tip="Сума бюджетів за 12 міс., поділена на 12 &lt;x&gt;"');
  expect(tip).toContain('<svg class="mw-info" viewBox="0 0 24 24" aria-hidden="true">');
  expect(theme).toContain('[data-tip]:hover::after,[data-tip]:focus-visible::after,.mw-tip:focus::after{content:attr(data-tip)');
  // Rows that are buttons keep the explanation for screen readers inside the button.
  expect(source).toContain('${tip?`${infoIcon}<span class="mw-sr">. ${esc(tip)}</span>`:\'\'}');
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
