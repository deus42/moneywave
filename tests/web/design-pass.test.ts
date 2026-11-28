import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {webScript} from './support/web-script';

// Design pass of 2026-10-23 (owner: «роби в цьому порядку»). Each case names the review item it settles.
const app=readFileSync('src/web/app.js','utf8'),theme=readFileSync('src/web/theme.css','utf8'),style=readFileSync('src/web/style.css','utf8');
const formatters=['euro','shortMonths','date'].map(name=>app.split('\n').find(line=>line.startsWith(`const ${name}=`)||line.startsWith(`const ${name} =`))).join('\n');
const chartModule=webScript('capital-chart.js');
type Option={series:Array<{id:string;name:string;data:Array<Array<number|null>>;tooltip?:{show:boolean};lineStyle:{type?:number[]}}>;tooltip:{formatter:(params:object[])=>string}};
const chart=runInNewContext(formatters+'\n'+chartModule+'\n({capitalGaps,capitalChartOption,euro,date})',{}) as {capitalGaps:(times:number[])=>Set<number>;capitalChartOption:(o:object)=>Option;euro:(v:unknown)=>string;date:(v:string)=>string};
const day=(d:string)=>Date.parse(`${d}T00:00:00Z`);
// SYNTHETIC daily capital: ten days, then 23 days without points.
const daily=[...Array.from({length:10},(_,i)=>`2090-09-${String(21+i).padStart(2,'0')}`),'2090-10-23'].map((asOf,i)=>({asOf,bankMinor:String(10000+i*100),bankAccountMinor:String(9000+i*100),cashMinor:'1000',cashValuedCount:1,bankAccountValuedCount:1,cryptoMinor:'30000',cryptoValuedCount:1,knownMinor:String(45000+i*100),brokerMinor:'5000',valuedCount:4,missingCount:0}));

describe('design pass 2026-10-23',()=>{
 it('keeps one comparison with the previous period: a one-line column, «було» in its title, no separate card (item 3)',()=>{
  expect(app).toContain('return `<td class="bg-cmp" title="було ${euro(before)}"><span class="${delta>0?\'red\':delta<0?\'green\':\'muted\'}">${delta===0?\'без змін\':signedEuro(delta)}</span></td>`;');
  expect(app).not.toMatch(/budgetChanges|bg-changes/u);expect(theme+style).not.toMatch(/\.bg-change|\.bg-baseline|\.bg-diverge/u);
 });
 it('ends a long operation category with an ellipsis and keeps its full name in the title (item 12)',()=>{
  expect(app).toContain('<i aria-hidden="true"></i><span class="tx-cat-label" title="${esc(rowCategoryLabel(r))}">${esc(rowCategoryLabel(r))}</span></button>');
  expect(theme).toContain('.tx-cat-label{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}');
 });
 it('breaks the capital line at missing days and joins the known points with a dashed segment (item 8)',()=>{
  expect([...chart.capitalGaps(daily.map(p=>day(p.asOf)))]).toEqual([10]);
  // Month-end history and sparse samples stay solid.
  expect(chart.capitalGaps(['2090-01-31','2090-02-28','2090-03-31','2090-04-30'].map(day)).size).toBe(0);
  expect(chart.capitalGaps(['2090-01-31','2090-02-28','2090-03-05'].map(day)).size).toBe(0);
  expect(chart.capitalGaps(['2090-12-31','2091-01-31','2091-02-01','2091-02-02'].map(day)).size).toBe(0);
  // After daily points, sparse refresh days keep every missing stretch dashed; month-end history resuming stays solid.
  expect([...chart.capitalGaps(['2090-09-28','2090-09-29','2090-09-30','2090-10-12','2090-10-19','2090-10-20','2090-10-21','2090-10-23'].map(day))]).toEqual([3,4]);
  expect(chart.capitalGaps(['2090-06-14','2090-06-15','2090-06-30','2090-07-31','2090-08-31'].map(day)).size).toBe(0);
  // The single Капітал line keeps the break; the stacked bands (2026-10-24) run straight across missing days.
  const o=chart.capitalChartOption({points:daily,kind:'net-worth',money:chart.euro,date:chart.date});
  const line=o.series.find(s=>s.id==='knownMinor')!,join=o.series.find(s=>s.id==='knownMinor-gap')!;
  expect(line.data[10]).toEqual([(day('2090-09-30')+day('2090-10-23'))/2,null,-1]);expect(line.data[11]).toEqual([day('2090-10-23'),460,10]);
  expect(join).toMatchObject({name:line.name,tooltip:{show:false},lineStyle:{type:[4,4]}});
  expect(join.data).toEqual([[day('2090-09-30'),459],[day('2090-10-23'),460],[day('2090-10-23')+1,null]]);
  // The tooltip reads the point's own index, not the shifted data index; the break shows nothing.
  expect(o.tooltip.formatter([{seriesId:'knownMinor',dataIndex:11,value:[day('2090-10-23'),460,10]}])).toContain('23 жов 2090');
  expect(o.tooltip.formatter([{seriesId:'knownMinor',dataIndex:10,value:[0,null,-1]}])).toBe('');
  // Without gaps the data keeps its plain form; the bands never break.
  expect(chart.capitalChartOption({points:daily.slice(0,10),kind:'net-worth',money:chart.euro,date:chart.date}).series.some(s=>s.id.endsWith('-gap'))).toBe(false);
  expect(chart.capitalChartOption({points:daily,kind:'components',money:chart.euro,date:chart.date,hidden:new Set()}).series.some(s=>s.id.endsWith('-gap'))).toBe(false);
 });
 it('lets cards side by side keep their own height (item 7)',()=>{
  const invest=readFileSync('src/web/investments.css','utf8');
  // UIP-09 (2026-11-28) supersedes item 7 for the overview only: Капітал and Дохід share one row at equal height and Рахунки spans the next.
  expect(theme).toContain('.ov-dashboard.mw-overview{grid-template-columns:minmax(0,1.45fr) minmax(320px,1fr);grid-template-rows:none;gap:16px;align-items:stretch}');
  expect(theme).toContain('.mw-overview>.mw-accounts{grid-column:1/-1}');
  expect(style).toContain('.cash-dash{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:20px;align-items:start');
  expect(invest).toContain('.invest-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr));gap:16px}');
 });
 it('makes the Investments pair equally tall with aligned figures, keys and charts; NEAR warnings lengthen only NEAR (owner, 2026-10-23; UIP-08)',()=>{
  const invest=readFileSync('src/web/investments.css','utf8'),analytics=readFileSync('src/web/investment-analytics.js','utf8');
  expect(invest).toContain('.invest-pair>section{display:grid;grid-row:span 5;grid-template-rows:subgrid;align-items:start}');
  expect(invest).not.toContain('near-method');
  // Both cards show their figures two per row, so the figure rows match.
  expect(invest).toContain('.invest-pair .near-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}');
  expect(invest).not.toContain('cash-metrics{grid-template-columns:repeat(3');
  // The cash x-axis sits on the NEAR chart's line.
  expect(analytics).toContain('grid:{left:8,right:16,top:30,bottom:4,containLabel:true}');
 });
 it('gives a phone budget row two lines and one sort list instead of six header buttons (item 2)',()=>{
  const fn=app.slice(app.indexOf('function budgetSortSelect('),app.indexOf('function budgetSortHeading('));
  const select=(sort:string,direction:string,compare:boolean)=>runInNewContext(fn+'\nbudgetSortSelect(compare)',{esc:(v:string)=>v,budgetSort:sort,budgetSortDirection:direction,compare,budgetComparisonLabel:()=>'До попередніх 12 місяців'}) as string;
  const html=select('spent','desc',true);
  expect(html).toContain('<select class="bg-sort-select" aria-label="Сортувати категорії">');
  expect(html.match(/<option/gu)).toHaveLength(12);expect(html).toContain('<option value="spent:desc" selected>Витрачено ↓</option>');
  expect(html).toContain('<option value="name:asc">Категорія А–Я</option>');expect(html).toContain('До попередніх 12 місяців ↑');
  const byName=select('name','desc',false);
  expect(byName).toContain('<option value="name:desc" selected>Категорія Я–А</option>');expect(byName.match(/<option/gu)).toHaveLength(10);
  expect(app).toContain("if(event.target.matches?.('.bg-sort-select')){const [key,direction]=event.target.value.split(':');budgetSort=key;budgetSortDirection=direction;render();");
  expect(theme).toContain(' table.data.bg-table tr{grid-template-columns:minmax(0,1fr) auto auto auto;grid-template-areas:"name spent limit edit" "bar bar diff diff";gap:6px 8px;padding:12px 0}');
  expect(theme).toContain(' table.data.bg-table thead{display:none}');expect(theme).toContain(' table.data.bg-table .bg-monthly-value::before{content:"з "}');
 });
 it("keeps the phone operations search and one «Фільтри» button in a row, the lists opening under it (item 4)",()=>{
  const fn=app.slice(app.indexOf("function transactionFilterToggle("),app.indexOf("function budgetSortSelect("));
  const toggle=(open:boolean,provider:string,status:string,category:string)=>runInNewContext(fn+"\ntransactionFilterToggle(category)",{transactionFiltersOpen:open,transactionProvider:provider,transactionStatus:status,category}) as string;
  expect(toggle(false,"","all","")).toBe('<button type="button" class="tx-filter-toggle" data-action="transactionFilters" aria-expanded="false" aria-controls="tx-filters">Фільтри</button>');
  expect(toggle(true,"wise","spending","SYNTHETIC")).toContain('aria-expanded="true" aria-controls="tx-filters">Фільтри · 3</button>');
  expect(app).toContain('${transactionFilterToggle(category)}<div class="tx-filters" id="tx-filters" data-open="${transactionFiltersOpen}"><select class="select" id="bank-filter"');
  expect(theme).toContain(".tx-filters{display:contents}");expect(theme).toContain(" .tx-filters[data-open=true]{display:flex;flex-wrap:wrap;gap:8px;flex:1 1 100%}");
 });
 it("gives every chapter one page width (item 5) and five phone tabs with «Громадянство» as a header icon (item 6)",()=>{
  const citizenship=readFileSync("src/web/citizenship.css","utf8"),updates=readFileSync("src/web/account-updates.css","utf8"),html=readFileSync("src/web/index.html","utf8");
  // Громадянство keeps a wide page for its 20-column table and scales it to fit narrower screens (owner: no horizontal scroller).
  expect(citizenship).toContain("body[data-page=citizenship] .workspace:has(.cit-m){max-width:1920px}");
  expect(updates).not.toContain("max-width:1040px");
  const tools=html.slice(html.indexOf('<div class="header-tools">'),html.indexOf('class="history-button"'));
  expect(tools).toContain('<a class="account-page-link citizenship-page-link" href="/citizenship" data-page="citizenship" aria-label="Громадянство" title="Громадянство">');
  // The period label keeps its words from 360 px: no calendar mark on phones, slimmer icons and padding on the narrowest.
  expect(theme).toContain("@media(max-width:430px){.app-header .period-trigger .period-icon{display:none}}");
  expect(theme).toContain("@media(max-width:380px){.header-tools :is(.history-button,.privacy-button),.header-tools .account-page-link{width:30px}.app-header .period-trigger{padding:0 6px}}");
  // Desktop keeps «Громадянство» as a visible chapter tab; phones keep five money tabs in the bottom bar and the header globe icon.
  expect(theme).toContain(".app-header .citizenship-page-link{display:none}");expect(theme).toContain(" .app-header .nav a[data-page=citizenship]{display:none}");
  expect(html.slice(html.indexOf('<nav class="nav"'),html.indexOf('</nav>'))).toContain('data-page="citizenship"');
 });
 it('draws prettier charts: plain legend toggles instead of pills and the investments history across the whole card (owner, 2026-10-23)',()=>{
  const legend=style.slice(style.indexOf('.capital-legend-item{'),style.indexOf('.capital-legend-item[aria-pressed=false]'));
  expect(legend).toContain('border:0');expect(legend).toContain('background:none');expect(legend).not.toContain('999px');
  expect(style).not.toContain('.capital-legend-item[aria-pressed=true]{border-color');
  expect(chartModule).toContain("investments:{left:8,right:54,top:24,bottom:30}");
 });
 it("scales a citizenship table wider than its card to fit instead of scrolling, down to 70 % (owner, 2026-10-23)",()=>{
  const source=readFileSync("src/web/citizenship.js","utf8"),fn=source.slice(source.indexOf("export function fitCitizenshipTables("),source.indexOf("let fitWatch=")).replace("export function","function");
  const fit=runInNewContext(fn+"\nfitCitizenshipTables",{}) as (root:object)=>void;
  const box=(natural:number,room:number)=>{const table={style:{zoom:"x"},getBoundingClientRect:()=>({width:natural})};return {clientWidth:room,querySelector:()=>table,table};};
  const wide=box(1616,1367),fits=box(1200,1367),tablet=box(1616,960);
  fit({querySelectorAll:()=>[wide,fits,tablet]});
  expect(wide.table.style.zoom).toBe("0.845");expect(fits.table.style.zoom).toBe("");expect(tablet.table.style.zoom).toBe("");
  expect(source).toContain("fitCitizenshipTables(root);fitWidth=root.clientWidth;");
 });
});
