import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

const source=readFileSync('src/web/investments.js','utf8').replace(/^import .*;$/gmu,'').replaceAll('export function','function');
const page=runInNewContext(source+'\n({renderInvestments,investmentPoints})',{investmentHistoryHtml:()=>'<figure data-investment-chart></figure>',nearPerformanceHtml:()=>''}) as {
 renderInvestments:(data:object|null,capital:object,options:object)=>string;
 investmentPoints:(history:object[],range:{from:string;to:string},asOf:string)=>object[];
};
const money=(value:string)=>`€${(Number(value)/100).toFixed(2)}`,date=(v:string)=>v.slice(0,10);
const options={money,date,hasHistory:true};

describe('investment presentation',()=>{
 it('renders a private reserve target at month precision without a balance or progress claim',()=>{
  const journal={recordedAt:'2090-03-04',strategy:{trigger:'SYN',core:'SYN',coreNote:'SYN',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYN'},convictions:[],cases:[],insights:[],goals:[{id:'synthetic-goal',title:'SYNTHETIC <target>',targetMonth:'2091-11',currency:'EUR',targetMinor:1234567,note:'SYNTHETIC <img src=x> alternative route'}]};
  const capital={asOf:'2090-03-04',positions:[],crypto:[]};
  const html=page.renderInvestments({journal},capital,options);
  expect(html).toContain('🎯 SYNTHETIC &lt;target&gt;');expect(html).toContain('<time datetime="2091-11">Листопад 2091</time>');
  expect(html).toContain('<strong data-private>€12345.67</strong>');expect(html).toContain('Орієнтир резерву');expect(html).toContain('&lt;img src=x&gt;');
  expect(html).not.toContain('<img');expect(html).not.toContain('<progress');expect(html).not.toContain('2091-11-01');
  expect(page.renderInvestments({journal:{...journal,goals:undefined}},capital,options)).not.toContain('class="invest-goal"');
 });
 it('selects invested dates through the cutoff while preserving server amounts',()=>{
  const points=[{asOf:'2090-01-31',brokerMinor:'100',cryptoValuedCount:0},{asOf:'2090-02-01',brokerMinor:null,cryptoValuedCount:0},{asOf:'2090-02-28',brokerMinor:null,cryptoValuedCount:1,investmentMinor:'999999'},{asOf:'2090-03-04',brokerMinor:'150',cryptoValuedCount:1}];
  expect(page.investmentPoints(points,{from:'2090-02-01',to:'2090-03-31'},'2090-03-04')).toEqual(points.slice(2));
  expect(page.investmentPoints(points,{from:'0001-01-01',to:'2090-03-04'},'2090-03-04')).toEqual([points[0],points[2],points[3]]);
 });
 it('shows only existing holdings, escapes private notes and keeps strategies as plans',()=>{
  const journal={style:'<img src=x>',recordedAt:'2090-03-04',approach:'SYNTHETIC',strategy:{trigger:'SYNTHETIC plan',core:'FUTURE_SYN',coreNote:'Not purchased',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYNTHETIC'},convictions:[{symbol:'UNOWNED_SYN',role:'<script>test</script>',thesis:'SYNTHETIC'}],cases:[],insights:[]};
  const html=page.renderInvestments({journal,broker:null,near:null},{asOf:'2090-03-04',positions:[],crypto:[],investmentMinor:'0'},options);
  expect(html).toContain('На цю дату немає інвестиційних позицій');expect(html).toContain('Намір');expect(html).toContain('FUTURE_SYN');expect(html).toContain('UNOWNED_SYN');expect(html).toContain('&lt;script&gt;');expect(html).not.toContain('<img');expect(html).not.toContain('invest-holding-name');
  expect(page.renderInvestments(null,{},options)).toContain('Завантаження');
 });
 it('shows a concise owner staking plan without calculators or explanation blocks',()=>{
  const journal={style:'SYNTHETIC',recordedAt:'2090-03-04',approach:'SYNTHETIC',strategy:{trigger:'SYN',core:'SYN',coreNote:'SYN',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYN'},convictions:[],cases:[],insights:[],incomePlan:{annualPercent:'6',note:'SYNTHETIC'}};
  const html=page.renderInvestments({journal,near:{stakingBase:{quantity:'2400',observedFrom:'2090-03-01',observedThrough:'2090-03-02'}}},{asOf:'2090-03-04',positions:[],crypto:[]},options);
  expect(html).toContain('6<small>% річних');expect(html).toContain('Винагороди продавати щомісяця');expect(html).toContain('Основні NEAR залишати');expect(html).not.toContain('<input');expect(html).not.toContain('Припущення');expect(html).not.toContain('invest-coverage');
 });
 it('preserves captured native quantity descriptions instead of formatting them as NaN',()=>{
  const html=page.renderInvestments({journal:null,near:null,broker:null},{asOf:'2090-03-04',positions:[],investmentMinor:'20000',crypto:[{chain:'near',eurMinor:'20000',observedAt:'2090-03-04',parts:[{label:'SYNTHETIC wallet',quantity:'120 NEAR + 1 storage',asset:'NEAR'},{label:'SYNTHETIC stake',quantity:'80.25',asset:'NEAR'}]}]},options);
  expect(html).toContain('120 NEAR + 1 storage');expect(html).toContain('80,25 NEAR');expect(html).not.toContain('NaN');expect(html).not.toContain('storage NEAR');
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
 it('defaults to one aggregate curve and one record, independently of hidden components',()=>{
  const total=option({hidden:new Set(['investmentMinor','brokerMinor','cryptoMinor']),allTime:false});
  expect(total.series.map(s=>s.id)).toEqual(['investmentMinor']);expect(total.legend.selected).toEqual({'Усього':true});
  expect(total.series[0].areaStyle).toBeTruthy();expect(total.series[0].markPoint.label.formatter).toContain('Макс · 2090-03-04');
  const tip=total.tooltip.formatter([{dataIndex:0,seriesId:'investmentMinor'}]);
  expect(tip).toContain('€350.99');expect(tip).not.toMatch(/IBKR|Крипто|Net Worth|9999|без оцінки|частково/u);
  expect(option().series[0].markPoint.label.formatter).toContain('ATH');
 });
 it('plots only components and keeps the exact full investment total separate when a line is hidden',()=>{
  const components=option({mode:'components',hidden:new Set(['brokerMinor'])});
  expect(components.series.map(s=>s.id)).toEqual(['brokerMinor','cryptoMinor']);expect(components.legend.selected).toEqual({IBKR:false,'Крипто':true});
  expect(components.series.some(s=>s.areaStyle)).toBe(false);
  const tip=components.tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}]);
  expect(tip).toContain('€250.99');expect(tip).toContain('capital-tip-total');expect(tip).toContain('Усього</span><strong>€350.99');
  expect(tip).not.toMatch(/IBKR|Net Worth|9999/u);
  const spoken=chart.capitalAnnouncement(points[0],chart.capitalInvestments.slice(1),{money,date,total:true,totalSeries:chart.capitalInvestmentTotal,context:false});
  expect(spoken).toBe('2090-01-31; Крипто €250.99; Усього €350.99');
  for(const mode of ['total','components']){
   const masked=option({mode,masked:true});
   const params=masked.series.map(s=>({dataIndex:0,seriesId:s.id}));
   expect(masked.tooltip.formatter(params)).not.toContain('€');
   expect(masked.series.every(s=>s.markPoint.label.formatter.includes('****'))).toBe(true);
  }
 });
 it('renders one plot with exclusive modes, component-only controls and total recovery from all-hidden state',()=>{
  const html=chart.investmentHistoryHtml();
  expect(html.match(/data-capital-chart=/gu)).toHaveLength(1);
  expect(html).toContain('data-investment-mode="total" aria-pressed="true"');expect(html).toContain('data-investment-mode="components" aria-pressed="false"');
  expect(html).toContain('aria-label="Лінії інвестиційного графіка" hidden');
  expect(html).toContain('data-capital-toggle="brokerMinor"');expect(html).toContain('data-capital-toggle="cryptoMinor"');
  expect(html).not.toMatch(/data-capital-toggle="(?:investmentMinor|bankAccountMinor)"/u);
  const hidden=new Set(['brokerMinor','cryptoMinor']);
  const composition=chart.investmentHistoryHtml({mode:'components',hidden});
  expect(composition).toContain('capital-card-investments is-empty');expect(composition).toContain('<p class="capital-empty">Оберіть актив</p>');
  const total=chart.investmentHistoryHtml({mode:'total',hidden});expect(total).not.toContain('is-empty');expect(total).toContain('<p class="capital-empty" hidden>');
 });
});
