import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import * as echarts from 'echarts';
const source=readFileSync('src/web/near-performance.js','utf8').replaceAll('export function','function');
const api=runInNewContext(source+'\n({nearPerformanceHtml,nearChartOption,nearPointText})',{}) as {nearPerformanceHtml:(data:object,options:object)=>string;nearPointText:(p:object,options:object)=>string;nearChartOption:(data:object,kind:string,options:object)=>{series:Array<{id:string;data:unknown[];tooltip?:{formatter:(p:object)=>string};renderItem?:(p:object,api:object)=>object}>;tooltip:{formatter:(p:object[])=>string}}};
const point=(date:string,valueMinor:string)=>({date,valueMinor,netCostMinor:'10000',profitMinor:(BigInt(valueMinor)-10000n).toString(),quantity:'100',rewardQuantity:'2.50',rewardValueMinor:'350',purchaseCostMinor:'12000',purchasedQuantity:'100',inflowMinor:'12000',outflowMinor:'2000',breakEvenEur:'1',priceEur:'1.5',stakingComplete:true});
const points=[point('2090-01-01','9000'),point('2090-01-02','12000')];
const data={points,latest:points[1],purchases:[{id:'synthetic1',at:'2090-01-01T12:00:00Z',quantity:'60',costMinor:'6000',priceEur:'1'},{id:'synthetic2',at:'2090-01-01T13:00:00Z',quantity:'40',costMinor:'4000',priceEur:'1'}],crossings:[{from:'2090-01-01',to:'2090-01-02',kind:'interval',valueMinor:'10000'}],coverage:{nativeReconciled:false,nativeResidual:'0.25'}};
const money=(v:string)=>`€${(Number(v)/100).toFixed(2)}`,date=(s:string)=>s.slice(0,10),options={money,date};
describe('NEAR result charts',()=>{
 it('renders actual ECharts value, signed/one-sided/zero profit and reward options without runtime errors',()=>{
  for(const variant of [data,{...data,points:points.map(p=>({...p,profitMinor:'0'}))},{...data,points:points.map(p=>({...p,profitMinor:'-1000'}))},{...data,points:points.map(p=>({...p,profitMinor:null}))}])for(const kind of ['value','profit','rewards']){
   const chart=echarts.init(null,undefined,{renderer:'svg',ssr:true,width:800,height:300});
   try{chart.setOption(api.nearChartOption(variant,kind,options));expect(chart.renderToSVGString()).toContain('<svg');}finally{chart.dispose();}
  }
 });
 it('shows separate purchase cost, result, staking and break-even with scoped estimate disclosure',()=>{
  const html=api.nearPerformanceHtml(data,options);expect(html).toContain('Куплено · за курсом дня');expect(html).toContain('€120.00');expect(html).toContain('€20.00');expect(html).toContain('Ріст від стейкінгу');expect(html).toContain('незвірену різницю');expect(html).toContain('Тільки NEAR');expect(html.match(/data-near-chart=/gu)).toHaveLength(3);expect(html.match(/<tr>/gu)).toHaveLength(3);
 });
 it('renders every same-day purchase independently and splits gain/loss fills at intersections',()=>{
  const option=api.nearChartOption(data,'value',options);expect(option.series.find(s=>s.id==='purchases')!.data).toHaveLength(2);expect(option.series.find(s=>s.id==='break-even')!.data).toHaveLength(1);expect(option.series.find(s=>s.id==='difference-area')!.data).toHaveLength(2);
  expect(option.series.find(s=>s.id==='value')!.data).toEqual([[Date.parse('2090-01-01'),90],[Date.parse('2090-01-02'),120]]);
  const p=(option.series.find(s=>s.id==='purchases')!.data as Array<object>)[1];expect(option.series.find(s=>s.id==='purchases')!.tooltip!.formatter({data:p})).toContain('€40.00');
 });
 it('masks every tooltip and keyboard amount including purchase price and crossing amounts',()=>{
  const option=api.nearChartOption(data,'value',{...options,masked:true});expect(option.tooltip.formatter([{seriesId:'value',dataIndex:1}])).not.toContain('€');
  for(const id of ['purchases','break-even']){const s=option.series.find(s=>s.id===id)!;expect(s.tooltip!.formatter({data:s.data[0]})).not.toContain('€');}
  const spoken=api.nearPointText(points[1],{...options,masked:true});expect(spoken).not.toContain('€');expect(spoken).not.toContain('2,5');
 });
 it('does not fill across missing quotes and preserves negative profit instead of converting it to a positive area',()=>{
  const gap={...data,points:[points[0],{...points[1],valueMinor:null,profitMinor:null}]};expect(api.nearChartOption(gap,'value',options).series.find(s=>s.id==='difference-area')!.data).toHaveLength(0);
  expect(api.nearChartOption(data,'profit',options).series[0].data).toEqual([[Date.parse('2090-01-01'),-10],[Date.parse('2090-01-02'),20]]);
  expect(api.nearChartOption(data,'rewards',options).series[0].data[0]).toEqual([Date.parse('2090-01-01'),2.5]);
 });
});
