import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

// UIN-05 / UIN-06 (owner, 2026-09-30): Budget summary cards and the Operations layout. Synthetic values only.
const source=readFileSync('src/web/app.js','utf8'),theme=readFileSync('src/web/theme.css','utf8'),html=readFileSync('src/web/index.html','utf8');
const euro=source.split('\n').find(line=>line.startsWith('const euro ='))!;
const identity=readFileSync('src/web/identity.js','utf8').replaceAll('export function','function').replaceAll('export const','const');
const plain=(value:string)=>value.replace(/[  ]/gu,' ');
type Category={category:string;actual:number;plan:number};
function summary(categories:Category[],net:number,plan:number){
 const renderers=source.slice(source.indexOf('function budgetSummary('),source.indexOf('function budgetMonthlyCell('));
 const view={categories,net,plan,months:[{partial:false},{partial:false}]};
 return plain(runInNewContext(euro+'\n'+renderers+'\nbudgetSummary()',{view,budgetPeriodRange:()=>({from:'2090-01-01',to:'2090-02-28'}),date:(v:string)=>v,budgetBar:()=>'<span class="ov-budget-bar"></span>',infoTip:(text:string)=>`<i data-tip="${text}"></i>`}) as string);
}
describe('Budget summary cards (UIN-05)',()=>{
 it('adds the categories over plan with their excess, the same figures as the difference column',()=>{
  const html=summary([{category:'A',actual:45000,plan:18000},{category:'B',actual:40000,plan:36000},{category:'C',actual:16000,plan:53000},{category:'D',actual:9000,plan:0}],110000,107000);
  // UIP-04: one card of facts; the excess fact equals the categories over budget, the count agrees with its noun.
  expect(html).toContain('<div class="mw-kpi is-over"><div class="mw-title-line"><h2 id="bg-over-title">Понад бюджет</h2></div><strong class="mw-kpi-value" data-private><span class="ov-currency">€</span>310</strong><span class="mw-kpi-sub">2 категорії з 3</span></div>');
  expect(45000-18000+40000-36000).toBe(31000);
  expect(html).toContain('<h2 id="bg-spent-title">Витрачено</h2>');expect(html).toContain('<span class="mw-kpi-sub">з €1 070</span>');
  // The whole budget is exceeded too: «Лишилось» is signed and red, like the table's column.
  expect(html).toContain('<div class="mw-kpi is-over"><div class="mw-title-line"><h2 id="bg-left-title">Лишилось</h2></div><strong class="mw-kpi-value" data-private><span class="ov-currency">−€</span>30</strong></div>');
  expect(html).toContain('<h2 id="bg-month-title">Бюджет на місяць</h2><i data-tip="Сума бюджетів за 2 міс., поділена на 2"></i>');
 });
 it('shows the used share and the remainder, and no accent while every category is within its plan',()=>{
  const html=summary([{category:'A',actual:10000,plan:18000}],10000,18000);
  expect(html).toContain('<span class="ov-budget-bar"></span>');expect(html).toContain('<h2 id="bg-left-title">Лишилось</h2></div><strong class="mw-kpi-value" data-private><span class="ov-currency">€</span>80</strong>');
  expect(html).not.toContain('Понад бюджет');expect(html.match(/class="mw-kpi"/gu)).toHaveLength(3);
  // Without a budget there is no bar and no «Лишилось».
  const none=summary([{category:'A',actual:100,plan:0}],100,0);expect(none).not.toContain('ov-budget-bar');expect(none).not.toContain('Лишилось');
 });
});

describe('Operations rows and summary (UIN-03, UIN-06)',()=>{
 const block=source.slice(source.indexOf('const rowTone='),source.indexOf('function transactionList('));
 const aside=source.slice(source.indexOf('let transactionSummary=null;'),source.indexOf('function transactions() {'));
 const context=(extra:Record<string,unknown>={})=>{const c:Record<string,unknown>={categoryName:(c:string)=>c,esc:(v:string)=>v,titlePeriod:()=>'SYNTHETIC період',page:'transactions',category:'',
  rowOperationType:(r:{type:string})=>r.type,...extra};runInNewContext(identity+'\n'+euro+'\n'+source.slice(source.indexOf('function heroMoney('),source.indexOf('function budgetMonthlyCell('))+'\n'+block+aside,c);return c;};
 it('gives expense rows their category tile and tone, other operation types a neutral movement icon',()=>{
  const c=context();
  const tile=runInNewContext('rowTile({type:"expense",group:"Продукти"})',c) as string,fx=runInNewContext('rowTile({type:"cash_fx",group:"Продукти"})',c) as string,out=runInNewContext('rowTile({type:"excluded",group:"Продукти"})',c) as string;
  expect(tile).toMatch(/^<span class="mw-cat mw-tone-green tx-tile is-small" aria-hidden="true"><svg class="mw-icon"/u);
  expect(fx).toMatch(/^<span class="mw-cat mw-tone-gray tx-tile is-small" aria-hidden="true">/u);expect(fx).not.toBe(out);
  expect(runInNewContext('rowTone({type:"expense",group:"Кафе та ресторани"})+"/"+rowTone({type:"fx",group:"x"})',c)).toBe('orange/gray');
  // UIP-05: the category is a text button named after the row's display name; phones show the account before it.
  expect(source).toContain('<button type="button" class="tx-cat mw-tone-${rowTone(r)}" data-row="${esc(r.id)}" aria-label="Змінити категорію: ${esc(name)}"><span class="tx-cat-acc">${esc(account)} · </span><i aria-hidden="true"></i><span class="tx-cat-label" title="${esc(rowCategoryLabel(r))}">${esc(rowCategoryLabel(r))}</span></button>');
  // Inside a category drill-down every row has the same category, so the chip is omitted there.
  expect(source).toContain("${category?'':`<button type=\"button\" class=\"tx-cat mw-tone-");
  // The selection amount repeats the category card's «Витрачено» until filters narrow the list.
  expect(source).toContain('sameAsCategory=!!context&&!cashOnly&&Math.round(total)===Math.round(context.actual)');
  expect(source).toContain("${sameAsCategory?'':`<span class=\"transaction-total\">");
 });
 it('summarises the current selection beside the list, with refunds only when present',()=>{
  const c=context();
  runInNewContext("transactionSummary={count:341,total:1256337,refunds:2500,label:'Чисті витрати'}",c);
  const html=plain(runInNewContext('transactionAside()',c) as string);
  expect(html).toContain('<h2 id="tx-aside-title">Чисті витрати</h2><span>SYNTHETIC період</span>');
  expect(html).toContain('<strong class="mw-hero" data-private><span class="ov-currency">€</span>12 563</strong>');
  expect(html).toContain('<div><span>Операцій</span><strong>341</strong></div><div><span>Повернення без категорії</span><strong class="green">−€25,00</strong></div>');
  runInNewContext("transactionSummary={count:2,total:500,refunds:0,label:'Сума вибірки'}",c);
  expect(runInNewContext('transactionAside()',c)).not.toContain('Повернення');
  expect(runInNewContext("page='budget';transactionAside()",c)).toBe('');
 });
 it('keeps the list column fixed from 1180 px: the aside and the record panel share the right column and rows keep their layout',()=>{
  expect(html).toContain('<aside id="page-aside" aria-label="Підсумок" hidden></aside>\n    <section id="detail-page"');
  expect(source).toContain(" document.body.dataset.page=page;");
  expect(theme).toMatch(/body\[data-page=transactions\] \.workspace,body\[data-page=transactions\]\.has-record-panel \.workspace\{display:grid;grid-template-columns:minmax\(0,1fr\) 400px;/u);
  expect(theme).toMatch(/body\[data-page=transactions\]\.has-record-panel #detail-page\.record-panel\{position:sticky;top:72px;grid-column:2;grid-row:2;/u);
  expect(theme).toContain('body[data-page=transactions].has-record-panel .tx-row{grid-template-columns:20px minmax(0,1fr) auto 168px 150px;grid-template-areas:"tile main links cat amount";gap:0 12px;padding:0 10px}');
  // Phones: a bottom sheet over a dimmed page; the chapter capsule steps aside.
  expect(theme).toMatch(/\.has-record-panel #detail-page\.record-panel\{top:auto;bottom:0;height:auto;max-height:88vh;/u);
  expect(theme).toContain('.has-record-panel .app::after{content:"";position:fixed;inset:0;z-index:79;');expect(theme).toContain('body.has-record-panel .app-header .nav{display:none}');
 });
 it('keeps the operation name readable: a note tag shortens first, then the account column (QA, 2026-10-07)',()=>{
  expect(theme).toContain('.tx-main>.mw-tag{display:block;flex:0 1000 auto;min-width:4.5em;overflow:hidden;line-height:20px;text-overflow:ellipsis}');
  expect(theme).toContain('.tx-meta{display:block;flex:0 1 112px;min-width:56px;margin:0 0 0 auto;');
  // A phone category view stacks the row, where a flex basis would become a height.
  expect(theme).toContain(' .tx-list.no-cat .tx-meta{display:block;flex:none;width:auto;margin:0;font-size:12.5px}');
  // The trip tag carries its full name in the title for the shortened case.
  expect(source).toContain('r.trip?`<span class="mw-tag" title="Поїздка: ${esc(r.trip)}">${esc(r.trip)}</span>`');
 });
});
