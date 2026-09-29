import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

const source=readFileSync('src/web/investments.js','utf8').replace(/^import .*;$/gmu,'').replaceAll('export function','function');
const page=runInNewContext(source+'\n({renderInvestments,investmentPoints,withBenchmarks})',{investmentHistoryHtml:()=>'<figure data-investment-chart></figure>',nearPerformanceHtml:()=>'',cashAnalysisHtml:()=>'<div data-cash-chart></div>',brokerHistoryHtml:()=>''}) as {
 renderInvestments:(data:object|null,capital:object,options:object)=>string;
 investmentPoints:(history:object[],range:{from:string;to:string},asOf:string)=>object[];
 withBenchmarks:(points:object[],comparisons:object|null)=>Array<{brokerSpxMinor?:string|null;nearSpxMinor?:string|null}>;
};
const money=(value:string)=>`€${(Number(value)/100).toFixed(2)}`,date=(v:string)=>v.slice(0,10);
const options={money,date,hasHistory:true};

describe('investment presentation',()=>{
 it('removes standalone reserve cards while retaining a cash-chart surface',()=>{
  const journal={recordedAt:'2090-03-04',strategy:{trigger:'SYN',core:'SYN',coreNote:'SYN',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYN'},convictions:[],cases:[],insights:[],goals:[{id:'synthetic-goal',title:'SYNTHETIC target',targetMonth:'2091-11',currency:'EUR',targetMinor:1234567,note:'SYNTHETIC'}]};
  const html=page.renderInvestments({journal},{asOf:'2090-03-04',positions:[],crypto:[]},options);
  expect(html).toContain('data-cash-chart');expect(html).not.toContain('invest-goal');
 });
 it('selects invested dates through the cutoff while preserving server amounts',()=>{
  const points=[{asOf:'2090-01-31',brokerMinor:'100',cryptoValuedCount:0},{asOf:'2090-02-01',brokerMinor:null,cryptoValuedCount:0},{asOf:'2090-02-28',brokerMinor:null,cryptoValuedCount:1,investmentMinor:'999999'},{asOf:'2090-03-04',brokerMinor:'150',cryptoValuedCount:1}];
  expect(page.investmentPoints(points,{from:'2090-02-01',to:'2090-03-31'},'2090-03-04')).toEqual(points.slice(2));
  expect(page.investmentPoints(points,{from:'0001-01-01',to:'2090-03-04'},'2090-03-04')).toEqual([points[0],points[2],points[3]]);
 });
 it('shows only existing holdings and keeps the private journal off the page',()=>{
  const journal={style:'<img src=x>',recordedAt:'2090-03-04',approach:'SYNTHETIC',strategy:{trigger:'SYNTHETIC plan',core:'FUTURE_SYN',coreNote:'Not purchased',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYNTHETIC'},convictions:[{symbol:'UNOWNED_SYN',role:'<script>test</script>',thesis:'SYNTHETIC'}],cases:[],insights:[]};
  const html=page.renderInvestments({journal,broker:null,near:null},{asOf:'2090-03-04',positions:[],crypto:[],investmentMinor:'0'},options);
  expect(html).toContain('На цю дату немає інвестиційних позицій');for(const text of ['Намір','FUTURE_SYN','Мій план','Мій підхід','SYNTHETIC plan'])expect(html).not.toContain(text);expect(html).not.toContain('UNOWNED_SYN');expect(html).not.toContain('Моя карта крипто');expect(html).not.toContain('<img');expect(html).not.toContain('invest-holding-name');
  expect(page.renderInvestments(null,{},options)).toContain('Завантаження');
 });
 it('removes the rejected staking-intent block',()=>{
  const journal={style:'SYNTHETIC',recordedAt:'2090-03-04',approach:'SYNTHETIC',strategy:{trigger:'SYN',core:'SYN',coreNote:'SYN',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYN'},convictions:[],cases:[],insights:[],incomePlan:{annualPercent:'6',note:'SYNTHETIC'}};
  const html=page.renderInvestments({journal,near:{stakingBase:{quantity:'2400',observedFrom:'2090-03-01',observedThrough:'2090-03-02'}}},{asOf:'2090-03-04',positions:[],crypto:[]},options);
  expect(html).not.toContain('6<small>% річних');expect(html).not.toContain('Винагороди продавати щомісяця');expect(html).not.toContain('Основні NEAR залишати');expect(html).not.toContain('<input');expect(html).not.toContain('Припущення');expect(html).not.toContain('invest-coverage');
 });
 it('retains eligible IBKR history at a historical cutoff without leaking later source-period results',()=>{
  const html=page.renderInvestments({journal:null,broker:null,comparisons:{broker:{points:[{date:'2090-01-31'}]}}},{asOf:'2090-01-31',positions:[],crypto:[]},options);
  expect(html).toContain('IBKR · історія');expect(html).not.toContain('Прибуток після витрат');
 });
 it('preserves captured native quantity descriptions instead of formatting them as NaN',()=>{
  const html=page.renderInvestments({journal:null,near:null,broker:null},{asOf:'2090-03-04',positions:[],investmentMinor:'20000',knownNetMinor:'20000',crypto:[{chain:'near',eurMinor:'20000',observedAt:'2090-03-04',parts:[{label:'SYNTHETIC wallet',quantity:'120 NEAR + 1 storage',asset:'NEAR'},{label:'SYNTHETIC stake',quantity:'80.25',asset:'NEAR'}]}]},options);
  expect(html).toContain('120 NEAR + 1 storage');expect(html).toContain('80,25 NEAR');expect(html).not.toContain('NaN');expect(html).not.toContain('storage NEAR');
 });
});

describe('investment page cards (IPF-06)',()=>{
 const uk=(v:string,digits=2)=>`${Number(v)<0?'−':''}€${(Math.abs(Number(v))/100).toLocaleString('uk-UA',{minimumFractionDigits:digits,maximumFractionDigits:digits})}`;
 const capital={asOf:'2090-03-04',knownNetMinor:'1234567',brokerMinor:'100000',cryptoMinor:'200000',bankNetMinor:'300000',
  positions:[{type:'brokerage',name:'SYNTHETIC broker',currency:'USD',reportMinor:'100000',nativeMinor:'110000',observedAt:'2090-03-04',source:'broker'},{type:'bank',name:'SYNTHETIC bank',reportMinor:'300000'}],
  crypto:[{chain:'near',eurMinor:'200000',observedAt:'2090-03-04',parts:[{label:'SYNTHETIC wallet',quantity:'12',asset:'NEAR'}]}]};
 const journal={recordedAt:'2090-03-04',approach:'SYNTHETIC approach',strategy:{trigger:'SYN',core:'SYN core',coreNote:'SYN',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYN'},convictions:[],cases:[],insights:[{kind:'strength',title:'SYN',body:'SYN'}]};
 it('keeps every subject in a titled card; the plan and notes are no longer shown',()=>{
  const html=page.renderInvestments({journal,broker:null,comparisons:{broker:{points:[{date:'2090-01-31'}]}}},capital,{...options,money:uk});
  for(const title of ['Інвестиційний капітал','IBKR · історія'])expect(html).toMatch(new RegExp(`<h2 id="[a-z-]+">${title}</h2>`,'u'));
  expect(html.match(/<section class="invest-card /gu)).toHaveLength(2);expect(html).toContain('на 2090-03-04');
  for(const text of ['Мій план','Розбір підходу','Мій підхід','invest-strategy','SYNTHETIC approach'])expect(html).not.toContain(text);
  expect(html.indexOf('invest-holdings')).toBeLessThan(html.indexOf('data-investment-chart'));
 });
 it('joins the same-flow S&P 500 alternatives to capital dates by exact date, without arithmetic',()=>{
  const history=[{asOf:'2090-01-31',brokerMinor:'1'},{asOf:'2090-02-01',brokerMinor:'2'},{asOf:'2090-02-28',brokerMinor:'3'}];
  const merged=page.withBenchmarks(history,{broker:{points:[{date:'2090-01-31',eurMinor:'100'},{date:'2090-02-28',eurMinor:null}]},near:{points:[{date:'2090-02-01',eurMinor:'250'}]}});
  expect(merged.map(p=>[p.brokerSpxMinor,p.nearSpxMinor])).toEqual([['100',null],[null,'250'],[null,null]]);
  expect(page.withBenchmarks(history,{broker:null,near:null})).toBe(history);expect(page.withBenchmarks(history,null)).toBe(history);
 });
 it('splits the exact headline for display and keys the chart components with unchanged server subtotals',()=>{
  const html=page.renderInvestments({journal:null},capital,{...options,money:uk});
  const whole=(12345).toLocaleString('uk-UA');
  expect(html).toContain(`<div class="invest-capital" data-private><span class="invest-currency">€</span>${whole}<span class="invest-cents">,67</span></div>`);
  // The key repeats server subtotals; it never derives them from the headline.
  for(const [label,value] of [['IBKR','100000'],['Крипто','200000'],['Кеш','300000']])expect(html).toContain(`${label}</span><strong data-private>${uk(value,0)}</strong>`);
  const unvalued=page.renderInvestments({journal:null},{...capital,crypto:[{...capital.crypto[0],eurMinor:null}]},{...options,money:uk});
  expect(unvalued).toContain('Крипто</span><strong data-private>—</strong>');
  expect(readFileSync('src/web/investments.css','utf8')).toContain('.amounts-hidden .invest-cents{display:none}');
 });
});

describe('investment history views',()=>{
 const chartSource=readFileSync('src/web/capital-chart.js','utf8').replaceAll('export function','function').replaceAll('export const','const');
 const chart=runInNewContext(chartSource+'\n({capitalChartOption,investmentHistoryHtml,capitalAnnouncement,capitalInvestments,capitalInvestmentTotal})',{}) as {
  capitalChartOption:(options:object)=>{legend:{selected:Record<string,boolean>};series:Array<{id:string;data:unknown;areaStyle?:object;markPoint:{label:{formatter:string}}}>;tooltip:{formatter:(params:object[])=>string}};
  investmentHistoryHtml:(options?:object)=>string;
  capitalAnnouncement:(point:object,series:object[],options:object)=>string;
  capitalInvestments:object[];capitalInvestmentTotal:object;
 };
 const points=[{asOf:'2090-01-31',investmentMinor:'35099',brokerMinor:'10000',cryptoMinor:'25099',cryptoValuedCount:1,knownMinor:'999999',missingCount:16,cryptoUnpricedCount:2},{asOf:'2090-03-04',investmentMinor:'42000',brokerMinor:'12000',cryptoMinor:'30000',cryptoValuedCount:1,knownMinor:'888888'}];
 const option=(extra:object={})=>chart.capitalChartOption({points,kind:'investments',money,date,...extra});
 it('defaults to component lines plus an independently hidden total, including cash',()=>{
  const o=option();expect(o.series.map(s=>s.id)).toEqual(['brokerMinor','cryptoMinor','bankMinor','knownMinor']);
  expect(o.legend.selected).toEqual({IBKR:true,'Крипто':true,'Кеш':true,'Усього':false});
  expect(o.series.some(s=>s.areaStyle)).toBe(false);
  const enabled=option({hidden:new Set()});expect(enabled.legend.selected['Усього']).toBe(true);
  const tip=enabled.tooltip.formatter([{dataIndex:0,seriesId:'knownMinor'}]);expect(tip.match(/Усього/gu)).toHaveLength(1);expect(tip).toContain('€9999.99');
 });
 it('preserves the complete source total when components are hidden and masks values',()=>{
  const o=option({hidden:new Set(['brokerMinor','knownMinor'])}),tip=o.tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}]);
  expect(tip).toContain('€250.99');expect(tip).toContain('capital-tip-total');expect(tip).toContain('€9999.99');expect(tip).not.toContain('IBKR');
  expect(option({masked:true}).tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}])).not.toContain('€');
 });
 it('draws dashed same-flow S&P 500 twins after their components under one chip, never as records (IPF-11)',()=>{
  const twinPoints=points.map((p,i)=>({...p,brokerSpxMinor:i===0?'9000':null,nearSpxMinor:['20000','41000'][i]}));
  const make=(extra:object={})=>chart.capitalChartOption({points:twinPoints,kind:'investments',money,date,hidden:new Set(['knownMinor']),...extra}) as unknown as {legend:{selected:Record<string,boolean>};series:Array<{id:string;lineStyle:{type:unknown};connectNulls:boolean;markPoint?:object}>;tooltip:{formatter:(params:object[])=>string}};
  const o=make();expect(o.series.map(s=>s.id)).toEqual(['brokerMinor','cryptoMinor','bankMinor','knownMinor','brokerSpxMinor','nearSpxMinor']);
  expect(o.legend.selected).toMatchObject({'IBKR у S&P 500':true,'NEAR у S&P 500':true});
  const twin=o.series.find(s=>s.id==='brokerSpxMinor')!;expect(twin.lineStyle.type).toEqual([5,4]);expect(twin.connectNulls).toBe(true);expect(twin.markPoint).toBeUndefined();
  const tip=o.tooltip.formatter([{dataIndex:0,seriesId:'brokerMinor'},{dataIndex:0,seriesId:'cryptoMinor'}]);
  expect(tip.indexOf('IBKR у S&amp;P 500')).toBeGreaterThan(tip.indexOf('IBKR<'));expect(tip.indexOf('Крипто')).toBeGreaterThan(tip.indexOf('IBKR у S&amp;P 500'));expect(tip.indexOf('NEAR у S&amp;P 500')).toBeGreaterThan(tip.indexOf('Крипто'));
  expect(tip).toContain('€90.00');expect(tip).toContain('€200.00');expect(tip).toContain('capital-twin');
  // The broker alternative has ended by the second date: no row rather than a dash.
  expect(o.tooltip.formatter([{dataIndex:1,seriesId:'brokerMinor'},{dataIndex:1,seriesId:'cryptoMinor'}])).not.toContain('IBKR у S&amp;P 500');
  const off=make({hidden:new Set(['knownMinor','spx'])});expect(off.legend.selected).toMatchObject({'IBKR у S&P 500':false,'NEAR у S&P 500':false});expect(off.tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}])).not.toContain('S&amp;P');
  const noBroker=make({hidden:new Set(['knownMinor','brokerMinor'])});expect(noBroker.legend.selected['IBKR у S&P 500']).toBe(false);expect(noBroker.legend.selected['NEAR у S&P 500']).toBe(true);
  expect(make({masked:true}).tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}])).not.toContain('€');
  expect(chart.capitalChartOption({points:twinPoints,kind:'components',money,date}).series.map(s=>s.id)).not.toContain('nearSpxMinor');
  expect(chart.investmentHistoryHtml({benchmark:true})).toContain('data-capital-toggle="spx" aria-pressed="true"');expect(chart.investmentHistoryHtml()).not.toContain('data-capital-toggle="spx"');
 });
 it('uses chips with total off initially, no exclusive switch and a real all-hidden state',()=>{
  const html=chart.investmentHistoryHtml();expect(html.match(/data-capital-chart=/gu)).toHaveLength(1);expect(html).not.toContain('data-investment-mode');
  expect(html).toContain('data-capital-toggle="knownMinor" aria-pressed="false"');expect(html).toContain('data-capital-toggle="bankMinor" aria-pressed="true"');
  expect(chart.investmentHistoryHtml({hidden:new Set(['brokerMinor','cryptoMinor','bankMinor','knownMinor'])})).toContain('capital-card-investments is-empty');
  expect(chart.investmentHistoryHtml({hidden:new Set(['brokerMinor','cryptoMinor','bankMinor'])})).not.toContain('is-empty');
 });
});
