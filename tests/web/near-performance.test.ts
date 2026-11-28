import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {webScript} from './support/web-script';
import * as echarts from 'echarts';
const source=webScript('near-performance.js');
type Series={id:string;data:unknown[];yAxisIndex?:number;tooltip?:{show?:boolean;formatter:(p:object)=>string};renderItem?:(p:object,api:object)=>object};
type Axis={name:string;scale?:boolean;axisLabel:{formatter:(v:number)=>string}};
type Option={grid:{left:number;right:number};yAxis:Axis;dataZoom?:unknown;series:Series[];tooltip:{formatter:(p:object[])=>string}};
const api=runInNewContext(source+'\n({nearPerformanceHtml,nearChartOption,nearPointText})',{}) as {nearPerformanceHtml:(data:object,options:object)=>string;nearPointText:(p:object,options:object)=>string;nearChartOption:(data:object,options:object)=>Option};
const point=(date:string,valueMinor:string)=>({date,valueMinor,netCostMinor:'10000',profitMinor:(BigInt(valueMinor)-10000n).toString(),quantity:'100',rewardQuantity:'2.50',rewardValueMinor:'350',purchaseCostMinor:'12000',purchasedQuantity:'100',inflowMinor:'12000',outflowMinor:'2000',breakEvenEur:'1',priceEur:'1.5',stakingComplete:true});
const points=[point('2090-01-01','9000'),point('2090-01-02','12000')];
const data={points,latest:points[1],purchases:[{id:'synthetic1',at:'2090-01-01T12:00:00Z',quantity:'60',costMinor:'6000',priceEur:'1'},{id:'synthetic2',at:'2090-01-01T13:00:00Z',quantity:'40',costMinor:'4000',priceEur:'1'}],crossings:[{from:'2090-01-01',to:'2090-01-02',kind:'interval',valueMinor:'10000'}],coverage:{nativeReconciled:false,nativeResidual:'0.25'}};
const money=(v:string)=>`€${(Number(v)/100).toFixed(2)}`,date=(s:string)=>s.slice(0,10),options={money,date};
const chart=(d:object,extra:object={})=>api.nearChartOption(d,{...options,...extra});
const find=(o:Option,id:string)=>o.series.find(s=>s.id===id)!;
const tip=(d:object,index:number,extra:object={})=>chart(d,extra).tooltip.formatter([{seriesId:'value',dataIndex:index}]);
describe('NEAR result chart',()=>{
 it('renders the actual ECharts chart for signed, one-sided, zero and missing values without runtime errors',()=>{
  for(const variant of [data,{...data,points:points.map(p=>({...p,profitMinor:'0'}))},{...data,points:points.map(p=>({...p,profitMinor:'-1000'}))},{...data,points:points.map(p=>({...p,profitMinor:null,quantity:null,valueMinor:null}))}]){
   const c=echarts.init(null,undefined,{renderer:'svg',ssr:true,width:900,height:380});
   try{c.setOption(chart(variant));expect(c.renderToSVGString()).toContain('<svg');}finally{c.dispose();}
  }
 });
 it('draws only the essentials on one money axis: value, net invested, their gain/loss fill and a dot per purchase',()=>{
  const o=chart({...data,currency:'USDT'});
  expect(o.series.map(s=>s.id)).toEqual(['value','cost','difference-area','purchases']);
  // One money axis: a quiet right-hand scale named by its unit (owner, 2026-10-24: «шкали немає, я б зробив акуратно»).
  expect(o.yAxis).toMatchObject({scale:true,name:'USDT',position:'right',splitNumber:3});expect(o.yAxis.axisLabel.formatter(12345)).toBe('12,3k');
  for(const s of o.series)expect(s.yAxisIndex??0).toBe(0);
  // No token axis, zoom slider, labels, crossing marks or staking line.
  expect(o.dataZoom).toBeUndefined();
  for(const gone of ['quantity','rewards','break-even','parity','purchase-labels','selected-purchase'])expect(o.series.map(s=>s.id)).not.toContain(gone);
  // Each purchase sits on that day's value; same-day receipts side by side.
  const dots=find(o,'purchases').data as Array<{value:number[];symbolOffset:number[]}>;
  expect(dots.map(d=>d.value)).toEqual([[Date.parse('2090-01-01'),90],[Date.parse('2090-01-01'),90]]);expect(dots.map(d=>d.symbolOffset)).toEqual([[0,0],[8,0]]);
 });
 it('follows the soft chart design: a quiet scale, a floating tooltip, a thin solid invested line and an end dot (option A, 2026-10-24)',()=>{
  const o=chart(data) as unknown as {yAxis:{axisTick:{show:boolean};axisLabel:{color:string};splitLine:{lineStyle:{color:string;type:number[]}}};xAxis:{axisTick:{show:boolean};axisLabel:{color:string}};tooltip:{extraCssText:string;borderColor:string};series:Array<{id:string;lineStyle?:{color:string;type?:unknown;cap?:string};markPoint?:{data:Array<{coord:number[]}>}}>};
  expect(o.tooltip.extraCssText).toContain('border-radius:12px');expect(o.tooltip.extraCssText).toContain('box-shadow');
  for(const axis of [o.xAxis,o.yAxis])expect(axis.axisTick.show).toBe(false);
  expect(o.xAxis.axisLabel.color).toBe('#7d8e8f');expect(o.yAxis).toMatchObject({axisLabel:{color:'#9aa6a4',fontSize:11},splitLine:{lineStyle:{color:'#eef2f0'}}});
  expect((chart(data,{masked:true}) as unknown as {yAxis:Axis}).yAxis.axisLabel.formatter(10)).toBe('****');
  const by=(id:string)=>o.series.find(s=>s.id===id)!;
  expect(by('value').lineStyle).toMatchObject({color:'#7c5cff',cap:'round',width:2.75});expect(by('cost').lineStyle).toMatchObject({color:'#8d9a97',width:1.5});expect(by('cost').lineStyle).not.toHaveProperty('type');
  expect(by('value').markPoint!.data).toEqual([{coord:[Date.parse('2090-01-02'),120]}]);
  expect(chart({...data,points:points.map(p=>({...p,valueMinor:null}))}).series[0]).not.toHaveProperty('markPoint.data');
 });
 it('uses USDT throughout the NEAR section without changing the EUR aggregate input',()=>{
  const d={...data,currency:'EUR',usdt:{...data,currency:'USDT'}};
  const html=api.nearPerformanceHtml(d,options);expect(html).toContain('USDT');expect(html).not.toContain('€');expect(d.currency).toBe('EUR');
  expect(tip(d.usdt,0)).not.toContain('€');
 });
 it('shows four whole figures without sub-lines, then the chart and its three-item key (IPF-06)',()=>{
  const usdt={...data,currency:'USDT'},benchmark={points:[{date:'2090-01-02',usdtMinor:'19400',parityQuote:'1.94'}],crossings:[]};
  const html=api.nearPerformanceHtml(usdt,{...options,benchmark,quote:{nearUsdt:'2.5',eurPerNear:'2',capturedAt:'2090-01-03T09:05:00.000Z'}});
  expect(html).toContain('class="invest-card near-performance"');expect(html).toContain('id="near-performance-title">NEAR · результат');expect(html).toContain('<span class="mw-title-line">Оцінка · 2090-01-02<button type="button" class="mw-tip"');
  const figures=html.slice(html.indexOf('near-metrics'),html.indexOf('near-chart-legend'));
  expect([...figures.matchAll(/<span>([^<]+)<\/span>/gu)].map(m=>m[1])).toEqual(['Вкладено','Вартість','Результат','Break-even']);
  // Value − net invested = result: 120 − 100 = +20 USDT.
  for(const text of ['<strong data-private>100 USDT</strong>','<strong data-private>120 USDT</strong>','<strong class="near-gain" data-private>+20 USDT</strong>','<strong data-private>1,00 USDT</strong>'])expect(figures).toContain(text);
  expect(figures).not.toContain('<small');expect(html).not.toContain('S&P');expect(html).not.toContain('зараз');expect(html).not.toContain('near-quantity-note');
  const key=html.slice(html.indexOf('near-chart-legend'),html.indexOf('data-near-chart'));
  expect([...key.matchAll(/<\/i>([^<]+)<\/span>/gu)].map(m=>m[1])).toEqual(['Вартість','Вкладено','Покупки']);
  expect(html.match(/data-near-chart/gu)).toHaveLength(1);expect(html).not.toMatch(/[●◇┄]/u);
 });
 it('keeps purchase cost, holdings and staking in the ⓘ beside the date and coverage warnings visible, without an accordion (UIP-08)',()=>{
  const html=api.nearPerformanceHtml(data,options);
  expect(html).not.toMatch(/<details|<summary|Деталі/u);
  const head=html.slice(0,html.indexOf('near-metrics'));
  expect(head).toContain('<span class="mw-title-line">Оцінка · 2090-01-02<button type="button" class="mw-tip" aria-label="Оцінка за середньою ціною дня (UTC).');
  for(const text of ['Куплено · оцінка: €120.00.','У позиції: 100 NEAR.','Ріст від стейкінгу: +2,5 NEAR · €4.','Тільки NEAR'])expect(head).toContain(text);
  // A non-zero ledger residual stays on the card, outside the tip.
  const notes=html.slice(html.indexOf('near-notes'));expect(notes).toContain('незвірену різницю');expect(html).not.toContain('<table');
  expect(api.nearPerformanceHtml({...data,latest:{...points[1],rewardQuantity:null}},options)).not.toContain('Ріст від стейкінгу');
  expect(api.nearPerformanceHtml({...data,coverage:{...data.coverage,nativeReconciled:true,missingFlows:false,unclassifiedInflows:false},latest:{...data.latest,stakingComplete:true}},options)).not.toContain('near-notes');
 });
 it('reads every date with price, value and result, then that day\'s purchases',()=>{
  const usdt={...data,currency:'USDT',points:points.map(p=>({...p,priceQuote:'1.5'}))};
  const day=tip(usdt,1);
  expect(day.match(/capital-tip-row/gu)).toHaveLength(3);for(const text of ['Ціна NEAR','1,50 USDT / NEAR','Вартість','Результат','20,00 USDT'])expect(day).toContain(text);
  for(const text of ['Вкладено','У позиції','Стейкінг','Break-even','Купівля'])expect(day).not.toContain(text);
  const bought=tip(usdt,0);expect(bought.match(/capital-tip-row/gu)).toHaveLength(5);for(const text of ['Купівля · 12:00 UTC','+60 NEAR','Купівля · 13:00 UTC','+40 NEAR'])expect(bought).toContain(text);
 });
 it('draws the result as the gain/loss fill between value and net invested, split at crossings, outside the date readout',()=>{
  const option=chart(data),bands=find(option,'difference-area');expect(bands.data).toHaveLength(2);
  expect(find(option,'value').data).toEqual([[Date.parse('2090-01-01'),90],[Date.parse('2090-01-02'),120]]);
  const fills=(bands.data as number[][]).map(d=>(bands.renderItem!({},{value:(i:number)=>d[i],coord:(p:number[])=>p}) as {style:{fill:string}}).style.fill);
  expect(fills).toEqual(['#b4381f','#0b7a5f']);
  // A crossing vertex falls inside a day; the fill must not capture the date pointer, or that day's readout goes blank.
  expect(bands).toMatchObject({tooltip:{show:false}});
  const c=echarts.init(null,undefined,{renderer:'svg',ssr:true,width:900,height:380});
  try{c.setOption(option);const model=(c as unknown as {getModel:()=>{getSeriesByIndex:(i:number)=>{get:(path:string[],ignoreParent:boolean)=>unknown}}}).getModel();
   expect(model.getSeriesByIndex(option.series.indexOf(bands)).get(['tooltip','show'],true)).toBe(false);}finally{c.dispose();}
 });
 it('anchors the gain/loss fill on its own curve values so the money scale never stretches to zero',()=>{
  const high={...data,points:[{...point('2090-01-01','900000'),netCostMinor:'950000'},{...point('2090-01-02','1000000'),netCostMinor:'950000'}]};
  const ys=(find(chart(high),'difference-area').data as number[][]).map(d=>d[1]!);
  expect(ys.length).toBeGreaterThan(0);for(const y of ys){expect(y).toBeGreaterThanOrEqual(9000);expect(y).toBeLessThanOrEqual(10000);}
 });
 it('inspects each purchase dot with its quantity, time and cost while preserving privacy',()=>{
  const series=find(chart(data),'purchases'),purchaseTip=series.tooltip!.formatter({data:series.data[1]});
  for(const detail of ['Купівля · 2090-01-01 · 13:00 UTC','+40 NEAR','€40.00'])expect(purchaseTip).toContain(detail);
  const spoken=api.nearPointText(points[0],{...options,purchases:data.purchases});
  for(const detail of ['У позиції 100 NEAR','Куплено, накопичено 100 NEAR','Купівля 12:00 UTC: 60 NEAR','Купівля 13:00 UTC: 40 NEAR'])expect(spoken).toContain(detail);
  const markers=find(chart(data,{masked:true}),'purchases');
  const privateText=[markers.tooltip!.formatter({data:markers.data[0]}),tip(data,0,{masked:true}),api.nearPointText(points[0],{...options,masked:true,purchases:data.purchases})].join(' ');
  for(const value of ['60 NEAR','40 NEAR','100 NEAR','€','2,5 NEAR'])expect(privateText).not.toContain(value);
  expect(privateText).toContain('****');
 });
 it('keeps every clustered receipt on the chart as its own dot',()=>{
  const dense={...data,purchases:Array.from({length:40},(_,i)=>({...data.purchases[0],id:`synthetic-dense-${i}`,quantity:String(i+1)}))};
  const markers=find(chart(dense),'purchases');expect(markers.data).toHaveLength(40);
  for(let i=0;i<40;i++)expect(markers.tooltip!.formatter({data:markers.data[i]})).toContain(`+${i+1} NEAR`);
  expect(find(chart({...data,points:[points[1]]}),'purchases').data).toHaveLength(0);
 });
 it('does not fill across missing quotes and leaves a purchase without a value off the chart',()=>{
  const gap={...data,points:[{...points[0],valueMinor:null,profitMinor:null},points[1]]};
  expect(find(chart(gap),'difference-area').data).toHaveLength(0);
  expect((find(chart(gap),'purchases').data as Array<{value:Array<number|null>}>).every(d=>d.value[1]===null)).toBe(true);
 });
});
