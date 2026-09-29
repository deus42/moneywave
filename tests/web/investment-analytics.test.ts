import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import * as echarts from 'echarts';
const src=readFileSync('src/web/investment-analytics.js','utf8').replaceAll('export function','function');
const api=runInNewContext(src+'\n({cashChartOption,brokerChartOption,tradeChartOption,cashAnalysisHtml,cashChartPoints,brokerHistoryHtml,withCashAlternatives,cashAnnouncement})',{}) as Record<string,(...args:unknown[])=>Record<string,unknown>>;
const money=(v:string)=>`€${Number(v)/100}`,date=(s:string)=>s.slice(0,10),options={money,date},goals=[{title:'SYNTHETIC reserve',targetMinor:30000,targetMonth:'2091-03'}];
const cash=[{asOf:'2090-01-31',bankMinor:'10000',bankValuedCount:1},{asOf:'2090-02-28',bankMinor:'12000',bankValuedCount:1}];
const broker={from:'2090-01-01',points:[{date:'2090-01-31',actualMinor:'13000',usdMinor:'12500'},{date:'2090-02-28',actualMinor:'15000',usdMinor:'14000'}],flows:[{date:'2090-01-01',executionDate:'2090-01-02',amountMinor:'10000'}]};
const trades=[{symbol:'SYN',name:'Synthetic',assetClass:'Stocks',boughtQuantity:'10',boughtPrice:'10',boughtProceeds:'-100',soldQuantity:'10',soldPrice:'12',soldProceeds:'120'}];
describe('cash and broker charts',()=>{
 it('renders native ECharts options at normal and mobile widths',()=>{
  for(const width of [900,350])for(const masked of [false,true])for(const option of [api.cashChartOption(cash,goals,{...options,masked}),api.brokerChartOption(broker,{...options,masked}),api.tradeChartOption(trades,{masked})]){
   const chart=echarts.init(null,undefined,{renderer:'svg',ssr:true,width,height:380});try{chart.setOption(option);expect(chart.renderToSVGString()).toContain('<svg');}finally{chart.dispose();}
  }
 });
 it('retains exact balances and target labels without adding the goal as wealth',()=>{
  const o=api.cashChartOption(cash,goals,options) as {xAxis:{max:number};series:Array<{id:string;data:unknown[];markLine:{data:Array<{yAxis?:number;xAxis?:number;label:{formatter:()=>string}}>}}>};
  const line=o.series.find(s=>s.id==='cash')!;expect(line.data).toEqual([[Date.parse('2090-01-31'),100],[Date.parse('2090-02-28'),120]]);
  expect(line.markLine.data[0]!.yAxis).toBe(300);expect(line.markLine.data[0]!.label.formatter()).toContain('SYNTHETIC reserve');
  // The deadline closes the axis; the goal stays a level, never a balance.
  expect(line.markLine.data[1]!.xAxis).toBe(Date.parse('2091-03-31'));expect(line.markLine.data[1]!.label.formatter()).toContain('03.2091');expect(o.xAxis.max).toBe(Date.parse('2091-03-31'));
 });
 it('masks cash, goal, trade and alternative labels and tooltip values',()=>{
  const opts=[api.cashChartOption(cash,goals,{...options,masked:true}),api.brokerChartOption(broker,{...options,masked:true}),api.tradeChartOption(trades,{masked:true})] as Array<{tooltip:{formatter:(p:object[])=>string};series:Array<{markLine?:{data:Array<{label:{formatter:()=>string}}>}}>}>;
  for(const o of opts){const text=o.tooltip.formatter([{dataIndex:0,seriesId:'actual'}]);expect(text).toContain('****');expect(text).not.toMatch(/€|\$|12\.00|125\.00/u);}
  expect(opts[0]!.series[0]!.markLine!.data[0]!.label.formatter()).toContain('****');
 });
});

describe('investment card panels (IPF-06)',()=>{
 it('starts the cash chart at the first valued balance and keeps later gaps',()=>{
  const history=[{asOf:'2089-12-31',bankValuedCount:0,bankMinor:'0'},{asOf:'2090-01-31',bankValuedCount:1,bankMinor:'100'},{asOf:'2090-02-28',bankValuedCount:0,bankMinor:'0'},{asOf:'2090-03-31',bankValuedCount:1,bankMinor:'300'},{asOf:'2090-04-30',bankValuedCount:1,bankMinor:'400'}];
  const cashPoints=api.cashChartPoints as unknown as (h:object[],r:{from:string;to:string})=>Array<{asOf:string}>;
  expect(cashPoints(history,{from:'0001-01-01',to:'2090-03-31'}).map(p=>p.asOf)).toEqual(['2090-01-31','2090-02-28','2090-03-31']);
  expect(cashPoints(history,{from:'2090-03-01',to:'2090-12-31'}).map(p=>p.asOf)).toEqual(['2090-03-31','2090-04-30']);
  expect(cashPoints(history.slice(0,1),{from:'0001-01-01',to:'2099-12-31'})).toHaveLength(1);
 });
 it('titles the IBKR panels and keys every plotted mark with a swatch',()=>{
  const html=(api.brokerHistoryHtml as unknown as (t:object,c:object)=>string)({rows:trades,rounding:[]},{...broker,issue:'withdrawal_exceeds_alternative'});
  expect(html.match(/class="near-panel"/gu)).toHaveLength(2);expect(html).toContain('IBKR і S&P 500');expect(html).toContain('Купівлі та продажі за позиціями');
  for(const key of ['near-key-ibkr','near-key-benchmark','near-key-deposit','near-key-withdrawal','near-key-bought','near-key-sold'])expect(html).toContain(key);
  expect(html).not.toMatch(/[●┄↑↓←→]/u);expect(html).toContain('Activity Statement');expect(html).toContain('Лінія CSPX закінчується');
 });
});

describe('one cash chart: inflation, the same euros in the S&P 500 and the projection (IPF-10/11)',()=>{
 const alternatives={points:[{date:'2090-01-31',spxMinor:'10500',realMinor:'9900'},{date:'2090-02-28',spxMinor:'13100',realMinor:'11800'}],issue:null,latest:{date:'2090-02-28',gainMinor:'1100'}};
 const projection={months:6,from:'2089-09-30',through:'2090-02-28',anchor:{date:'2090-02-28',minor:'12000'},points:[{date:'2090-03-31',minor:'20000'},{date:'2091-03-31',minor:'40000'}],goals:[{id:'synthetic-goal',reachDate:'2091-03-31',atDeadlineMinor:'40000',months:13,requiredMonthlyMinor:'1500'}]};
 const goal=[{...goals[0]!,id:'synthetic-goal'}],points=api.withCashAlternatives(cash,alternatives) as unknown as typeof cash;
 it('keeps the plot readable at its shipped desktop and mobile heights',()=>{
  const css=readFileSync('src/web/investments.css','utf8'),heights=[...css.matchAll(/\.investment-cash-chart\{height:(\d+)px\}/gu)].map(m=>Number(m[1]));expect(heights).toHaveLength(2);
  for(const [i,width] of [900,350].entries()){const chart=echarts.init(null,undefined,{renderer:'svg',ssr:true,width,height:heights[i]});try{chart.setOption(api.cashChartOption(points,goal,{...options,projection}));expect(chart.renderToSVGString()).toContain('<svg');}finally{chart.dispose();}}
 });
 it('draws cash, the S&P 500 alternative, cash after inflation and the projection with its goal date',()=>{
  const o=api.cashChartOption(points,goal,{...options,projection}) as {series:Array<{id:string;data:unknown[];markPoint?:{data:Array<{coord:number[];name:string}>}}>;tooltip:{formatter:(p:object[])=>string}};
  expect(o.series.map(s=>s.id)).toEqual(['cash','spx','real','projection']);expect(o.series.find(s=>s.id==='spx')!.data).toEqual([[Date.parse('2090-01-31'),105],[Date.parse('2090-02-28'),131]]);
  expect(o.series.find(s=>s.id==='projection')!.data[0]).toEqual([Date.parse('2090-02-28'),120]);expect(o.series.find(s=>s.id==='projection')!.markPoint!.data[0]).toMatchObject({coord:[Date.parse('2091-03-31'),400],name:'03.2091'});
  const tip=o.tooltip.formatter([{seriesId:'cash',dataIndex:1,axisValue:Date.parse('2090-02-28')}]);expect(tip.match(/capital-tip-row/gu)).toHaveLength(3);for(const text of ['€120','€131','€118','Після інфляції'])expect(tip).toContain(text);
  expect(o.tooltip.formatter([{seriesId:'projection',dataIndex:1,axisValue:Date.parse('2090-06-01')}])).toContain('Прогноз · 03.2090');
  expect((api.cashChartOption(points,goal,{...options,projection,masked:true}) as typeof o).tooltip.formatter([{seriesId:'cash',dataIndex:1}])).not.toContain('€');
  expect(api.cashAnnouncement(points[1],options)).toBe('2090-02-28; кеш €120; S&P 500 €131; після інфляції €118');
  expect(api.withCashAlternatives(cash,null)).toBe(cash);
 });
 it('states the estimates in three short figures, including the monthly saving for 100% of the goal',()=>{
  const lossPoints=[{date:'2090-01-31',lossMinor:'0'},{date:'2090-02-28',lossMinor:'200'}];
  const html=api.cashAnalysisHtml({journal:{goals:goal},comparisons:{cash:{points:lossPoints,from:'2090-01-31',through:'2090-02-28',partial:true,staleRates:true,alternatives,projection}}},{bankNetMinor:'12000'},options) as unknown as string;
  for(const text of ['≈ −€2','часткова історія','є застарілі курси','S&P 500 замість EUR','+€11','Відкладати на місяць','>€15<','100% цілі до 03.2091','за трендом ≈ 03.2091'])expect(html).toContain(text);
  for(const text of ['investment-inflation','Як пораховано','Прогноз на'])expect(html).not.toContain(text);
  const done={...projection,goals:[{...projection.goals[0]!,requiredMonthlyMinor:'0'}]};expect(api.cashAnalysisHtml({journal:{goals:goal},comparisons:{cash:{points:lossPoints,through:'2090-02-28',alternatives,projection:done}}},{bankNetMinor:'1'},options)).toContain('ціль досягнута');expect(html.match(/data-investment-analysis=/gu)).toHaveLength(1);
  expect(api.cashAnalysisHtml({cashPending:true,comparisons:{cash:null}},{bankNetMinor:'1'},options)).toContain('Завантаження');
 });
});
