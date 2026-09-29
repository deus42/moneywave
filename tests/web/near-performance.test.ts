import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import * as echarts from 'echarts';
const source=readFileSync('src/web/near-performance.js','utf8').replaceAll('export function','function');
const api=runInNewContext(source+'\n({nearPerformanceHtml,nearChartOption,nearPointText})',{}) as {nearPerformanceHtml:(data:object,options:object)=>string;nearPointText:(p:object,options:object)=>string;nearChartOption:(data:object,kind:string,options:object)=>{dataZoom?:Array<{start:number;end:number;filterMode:string}>;series:Array<{id:string;data:unknown[];label?:{formatter:(p:object)=>string};tooltip?:{formatter:(p:object)=>string};renderItem?:(p:object,api:object)=>object}>;tooltip:{formatter:(p:object[])=>string}}};
const point=(date:string,valueMinor:string)=>({date,valueMinor,netCostMinor:'10000',profitMinor:(BigInt(valueMinor)-10000n).toString(),quantity:'100',rewardQuantity:'2.50',rewardValueMinor:'350',purchaseCostMinor:'12000',purchasedQuantity:'100',inflowMinor:'12000',outflowMinor:'2000',breakEvenEur:'1',priceEur:'1.5',stakingComplete:true});
const points=[point('2090-01-01','9000'),point('2090-01-02','12000')];
const data={points,latest:points[1],purchases:[{id:'synthetic1',at:'2090-01-01T12:00:00Z',quantity:'60',costMinor:'6000',priceEur:'1'},{id:'synthetic2',at:'2090-01-01T13:00:00Z',quantity:'40',costMinor:'4000',priceEur:'1'}],crossings:[{from:'2090-01-01',to:'2090-01-02',kind:'interval',valueMinor:'10000'}],coverage:{nativeReconciled:false,nativeResidual:'0.25'}};
const money=(v:string)=>`€${(Number(v)/100).toFixed(2)}`,date=(s:string)=>s.slice(0,10),options={money,date};
describe('NEAR result charts',()=>{
 it('renders actual ECharts quantity, value, signed/one-sided/zero profit and reward options without runtime errors',()=>{
  for(const variant of [data,{...data,points:points.map(p=>({...p,profitMinor:'0'}))},{...data,points:points.map(p=>({...p,profitMinor:'-1000'}))},{...data,points:points.map(p=>({...p,profitMinor:null,quantity:null}))}])for(const kind of ['quantity','value','profit','rewards']){
   const chart=echarts.init(null,undefined,{renderer:'svg',ssr:true,width:800,height:300});
   try{chart.setOption(api.nearChartOption(variant,kind,{...options,selectedPurchase:'synthetic2'}));expect(chart.renderToSVGString()).toContain('<svg');}finally{chart.dispose();}
  }
 });
 it('uses USDT throughout the NEAR section without changing the EUR aggregate input',()=>{
  const d={...data,currency:'EUR',usdt:{...data,currency:'USDT'}};
  const html=api.nearPerformanceHtml(d,options);expect(html).toContain('USDT');expect(html).not.toContain('€');expect(d.currency).toBe('EUR');
  const o=api.nearChartOption(d.usdt,'value',options);expect(o.tooltip.formatter([{seriesId:'value',dataIndex:0}])).not.toContain('€');
 });
 it('shows separate purchase cost, result, staking and break-even with scoped estimate disclosure',()=>{
  const html=api.nearPerformanceHtml(data,options);expect(html).toContain('Куплено · за курсом дня');expect(html).toContain('€120.00');expect(html).toContain('€20.00');expect(html).toContain('Ріст від стейкінгу');expect(html).toContain('Кількість NEAR');expect(html).toContain('Куплено, накопичено');expect(html).toContain('незвірену різницю');expect(html).toContain('Тільки NEAR');expect(html.match(/data-near-chart=/gu)).toHaveLength(4);expect(html.match(/<tr>/gu)).toHaveLength(3);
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
 it('distinguishes token holdings from price action, exits and cumulative purchases without currency conversion',()=>{
  const projected={...data,points:[...points,{...point('2090-01-03','7000'),quantity:'70.25'}, {...point('2090-01-04','6000'),quantity:null}]};
  const option=api.nearChartOption(projected,'quantity',options);
  expect(option.series.find(s=>s.id==='quantity')!.data).toEqual([[Date.parse('2090-01-01'),100],[Date.parse('2090-01-02'),100],[Date.parse('2090-01-03'),70.25],[Date.parse('2090-01-04'),null]]);
  expect(option.series.find(s=>s.id==='bought')!.data.map(d=>(d as number[])[1])).toEqual([100,100,100,100]);
  const later=api.nearChartOption({...data,points:[points[1]]},'quantity',options);
  expect(later.series.find(s=>s.id==='purchases')!.data).toHaveLength(0);
  expect(later.series.find(s=>s.id==='bought')!.data[0]).toEqual([Date.parse('2090-01-02'),100]);
 });
 it('labels and inspects every same-day purchase with quantities, times, rate and cost while preserving privacy',()=>{
  const option=api.nearChartOption(data,'quantity',options),series=option.series.find(s=>s.id==='purchases')!;
  expect(series.data).toHaveLength(2);
  expect(series.label!.formatter({data:series.data[0]})).toContain('+60 NEAR');
  const purchaseTip=series.tooltip!.formatter({data:series.data[1]});
  for(const detail of ['+40 NEAR','13:00 UTC','€40.00','100 NEAR','кінець дня'])expect(purchaseTip).toContain(detail);
  for(const kind of ['value','quantity']){
   const chart=api.nearChartOption(data,kind,options),tip=chart.tooltip.formatter([{seriesId:kind,dataIndex:0}]);
   for(const detail of ['+60 NEAR','+40 NEAR','12:00 UTC','13:00 UTC','Курс дня','Оцінка покупки','100 NEAR'])expect(tip).toContain(detail);
  }
  const spoken=api.nearPointText(points[0],{...options,purchases:data.purchases});
  for(const detail of ['У позиції 100 NEAR','Куплено, накопичено 100 NEAR','Купівля 12:00 UTC: 60 NEAR','Купівля 13:00 UTC: 40 NEAR'])expect(spoken).toContain(detail);
  const masked=api.nearChartOption(data,'quantity',{...options,masked:true}),markers=masked.series.find(s=>s.id==='purchases')!;
  const privateText=[markers.label!.formatter({data:markers.data[0]}),markers.tooltip!.formatter({data:markers.data[0]}),masked.tooltip.formatter([{seriesId:'quantity',dataIndex:0}]),api.nearPointText(points[0],{...options,masked:true,purchases:data.purchases})].join(' ');
  for(const value of ['60 NEAR','40 NEAR','100 NEAR','€','2,5 NEAR'])expect(privateText).not.toContain(value);
  expect(privateText).toContain('****');
 });
 it('keeps clustered receipts on the chart with quantity labels and zoom instead of a purchase grid',()=>{
  const dense={...data,purchases:Array.from({length:40},(_,i)=>({...data.purchases[0],id:`synthetic-dense-${i}`,quantity:String(i+1)}))};
  const option=api.nearChartOption(dense,'quantity',{...options,zoom:{start:10,end:30}}),markers=option.series.find(s=>s.id==='purchases')!;
  expect(markers.data).toHaveLength(40);expect(option.dataZoom?.[0]).toMatchObject({start:10,end:30,filterMode:'none'});
  for(let i=0;i<40;i++)expect(markers.label!.formatter({data:markers.data[i]})).toBe(`+${i+1} NEAR`);
  const html=api.nearPerformanceHtml(dense,options);expect(html).not.toContain('near-purchase-annotations');expect(html).not.toContain('near-purchase-selection');
 });
 it('selects the exact same-day receipt with a pin at its true date and exposes its own amount',()=>{
  for(const kind of ['quantity','value']){
   const option=api.nearChartOption(data,kind,{...options,selectedPurchase:'synthetic2'});
   const pin=option.series.find(s=>s.id==='selected-purchase')!.data[0] as {purchase:{id:string};value:number[];symbolOffset:number[]};
   expect(pin.purchase.id).toBe('synthetic2');expect(pin.value).toEqual([Date.parse('2090-01-01'),kind==='quantity'?100:90]);expect(pin.symbolOffset).toEqual([0,0]);
   expect(option.series.find(s=>s.id==='selected-purchase')!.tooltip!.formatter({data:pin})).toContain('+40 NEAR');
  }
  const later={...data,points:[points[1]]};
  expect(api.nearChartOption(later,'quantity',{...options,selectedPurchase:'synthetic2'}).series.find(s=>s.id==='selected-purchase')).toBeUndefined();
 });
 it('does not fill across missing quotes and preserves negative profit instead of converting it to a positive area',()=>{
  const gap={...data,points:[points[0],{...points[1],valueMinor:null,profitMinor:null}]};expect(api.nearChartOption(gap,'value',options).series.find(s=>s.id==='difference-area')!.data).toHaveLength(0);
  expect(api.nearChartOption(data,'profit',options).series[0].data).toEqual([[Date.parse('2090-01-01'),-10],[Date.parse('2090-01-02'),20]]);
  expect(api.nearChartOption(data,'rewards',options).series[0].data[0]).toEqual([Date.parse('2090-01-01'),2.5]);
 });
});
