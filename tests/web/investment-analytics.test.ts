import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import * as echarts from 'echarts';
const src=readFileSync('src/web/investment-analytics.js','utf8').replaceAll('export function','function');
const api=runInNewContext(src+'\n({cashChartOption,brokerChartOption,tradeChartOption,cashAnalysisHtml,inflationChartOption})',{}) as Record<string,(...args:unknown[])=>Record<string,unknown>>;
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
  const o=api.cashChartOption(cash,goals,options) as {series:Array<{data:unknown[];markLine:{data:Array<{yAxis:number;label:{formatter:()=>string}}>}}>};
  expect(o.series).toHaveLength(1);expect(o.series[0]!.data).toEqual([[Date.parse('2090-01-31'),100],[Date.parse('2090-02-28'),120]]);expect(o.series[0]!.markLine.data[0]!.yAxis).toBe(300);expect(o.series[0]!.markLine.data[0]!.label.formatter()).toContain('03.2091');
 });
 it('masks cash, goal, trade and alternative labels and tooltip values',()=>{
  const opts=[api.cashChartOption(cash,goals,{...options,masked:true}),api.brokerChartOption(broker,{...options,masked:true}),api.tradeChartOption(trades,{masked:true})] as Array<{tooltip:{formatter:(p:object[])=>string};series:Array<{markLine?:{data:Array<{label:{formatter:()=>string}}>}}>}>;
  for(const o of opts){const text=o.tooltip.formatter([{dataIndex:0,seriesId:'actual'}]);expect(text).toContain('****');expect(text).not.toMatch(/€|\$|12\.00|125\.00/u);}
  expect(opts[0]!.series[0]!.markLine!.data[0]!.label.formatter()).toContain('****');
 });
});

describe('inflation chart at its shipped size',()=>{
 const points=[{date:'2090-01-31',openingCashMinor:'100000',inflationPercent:'1.00',monthlyLossMinor:'990',lossMinor:'0'},{date:'2090-02-28',openingCashMinor:'200000',inflationPercent:'0.50',monthlyLossMinor:'995',lossMinor:'10000'},{date:'2090-03-31',openingCashMinor:'300000',inflationPercent:'-0.25',monthlyLossMinor:'-752',lossMinor:'17500'}];
 it('leaves enough plot height and readable Ukrainian axes at actual desktop/mobile heights',()=>{
  const css=readFileSync('src/web/investments.css','utf8'),heights=[...css.matchAll(/\.investment-inflation-chart\{height:(\d+)px\}/gu)].map(m=>Number(m[1]));expect(heights).toHaveLength(2);
  for(const [i,width] of [900,350].entries()){
   const option=api.inflationChartOption(points,{...options,narrow:width<600}) as {xAxis:{axisLabel:{formatter:(v:number)=>string}}};
   const chart=echarts.init(null,undefined,{renderer:'svg',ssr:true,width,height:heights[i]});try{chart.setOption(option);expect(Number(chart.convertToPixel({yAxisIndex:0},0))-Number(chart.convertToPixel({yAxisIndex:0},175))).toBeGreaterThan(140);expect(chart.renderToSVGString()).toContain('<svg');expect(option.xAxis.axisLabel.formatter(Date.parse('2090-03-31'))).toContain('бер');}finally{chart.dispose();}
  }
 });
 it('shows the balance and CPI inputs, masks financial amounts and labels the headline as an estimate',()=>{
  const o=api.inflationChartOption(points,{...options,masked:false}) as {tooltip:{formatter:(p:object[])=>string}};
  const tip=o.tooltip.formatter([{dataIndex:2}]);expect(tip).toContain('€3000');expect(tip).toContain('-0,25%');expect(tip).toContain('€-7.52');
  const hidden=api.inflationChartOption(points,{...options,masked:true}) as typeof o;expect(hidden.tooltip.formatter([{dataIndex:2}])).not.toContain('€');
  const html=api.cashAnalysisHtml({comparisons:{cash:{points,from:points[0]!.date,through:points.at(-1)!.date,partial:true,staleRates:true}}},{bankNetMinor:'1'},options);expect(html).toContain('≈');expect(html).toContain('Часткова історія');expect(html).toContain('Борги не зменшують');expect(html).toContain('останнім відомим курсом');
 });
});
