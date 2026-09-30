import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import * as echarts from 'echarts';
const source=readFileSync('src/web/near-performance.js','utf8').replaceAll('export function','function');
const api=runInNewContext(source+'\n({nearPerformanceHtml,nearChartOption,nearPointText,placePurchaseLabels})',{}) as {placePurchaseLabels:(items:Array<{x:number;y:number;w:number;h:number}>,bounds:{left:number;right:number;top:number;bottom:number})=>Array<{x:number;y:number}>;nearPerformanceHtml:(data:object,options:object)=>string;nearPointText:(p:object,options:object)=>string;nearChartOption:(data:object,kind:string,options:object)=>{dataZoom?:Array<{start:number;end:number;filterMode:string}>;series:Array<{id:string;data:unknown[];label?:{formatter:(p:object)=>string};tooltip?:{formatter:(p:object)=>string};renderItem?:(p:object,api:object)=>object}>;tooltip:{formatter:(p:object[])=>string}}};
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
  // Value − net invested = result: €120 − €100 = +€20; the gross purchases are shown separately.
  const html=api.nearPerformanceHtml(data,options);for(const text of ['<span>Вкладено</span><strong data-private>€100</strong><small data-private>куплено €120</small>','<span>Результат</span><strong class="near-gain" data-private>+€20</strong>','<span>Break-even</span><strong data-private>€1,00</strong><small data-private>2090-01-02: €1,50</small>'])expect(html).toContain(text);
  // «зараз» appears only with today's owner-refreshed quote, never for the last close.
  expect(html).not.toContain('зараз');
  expect(api.nearPerformanceHtml(data,{...options,quote:{nearUsdt:'2.5',eurPerNear:'2',capturedAt:'2090-01-03T09:05:00.000Z'}})).toContain('<small data-private title="Binance · 2090-01-03 09:05 UTC">зараз €2,00</small>');
  expect(api.nearPerformanceHtml({...data,currency:'USDT'},{...options,quote:{nearUsdt:'2.5',eurPerNear:'2',capturedAt:'2090-01-03T09:05:00.000Z'}})).toContain('>зараз 2,50 USDT</small>');for(const text of ['за курсом дня','Після всіх рухів','Курс:'])expect(html).not.toContain(text);expect(html).toContain('Ріст від стейкінгу');expect(html).toContain('Кількість NEAR');expect(html).toContain('Куплено, накопичено');expect(html).toContain('незвірену різницю');expect(html).toContain('Тільки NEAR');expect(html.match(/data-near-chart=/gu)).toHaveLength(4);expect(html.match(/<tr>/gu)).toHaveLength(3);
 });
 it('lays the section out as one card of chart panels with swatch legends (IPF-06)',()=>{
  const usdt={...data,currency:'USDT'},benchmark={points:[{date:'2090-01-02',usdtMinor:'19400',parityQuote:'1.94'}],crossings:[]};
  const html=api.nearPerformanceHtml(usdt,{...options,benchmark});
  expect(html).toContain('class="invest-card near-performance"');expect(html).toContain('id="near-performance-title">NEAR · результат');
  expect(html.match(/class="near-panel"/gu)).toHaveLength(4);expect(html.match(/class="near-pair"/gu)).toHaveLength(1);expect(html).toContain('Вартість і вкладення');
  for(const key of ['near-key-purchase','near-key-even','near-key-parity'])expect(html).toContain(key);expect(html).not.toContain('near-key-benchmark');
  expect(html).toContain('<span>= S&P 500</span><strong data-private>1,94 USDT</strong>');expect(html).toContain('near-metrics-5');expect(html).toContain('<span>Оцінка · 2090-01-02</span>');
  // EUR data never mixes in the USDT comparison.
  expect(api.nearPerformanceHtml(data,{...options,benchmark})).not.toContain('= S&P 500');
  expect(html).not.toMatch(/[●◇┄]/u);expect(html.indexOf('data-near-chart="profit"')).toBeLessThan(html.indexOf('data-near-chart="rewards"'));
 });
 it('renders every same-day purchase independently and splits gain/loss fills at intersections',()=>{
  const option=api.nearChartOption(data,'value',options);expect(option.series.find(s=>s.id==='break-even')!.data).toHaveLength(1);expect(option.series.find(s=>s.id==='difference-area')!.data).toHaveLength(2);
  expect(option.series.map(s=>s.id)).toEqual(['difference-area','value','cost','break-even']);
  expect(option.series.find(s=>s.id==='value')!.data).toEqual([[Date.parse('2090-01-01'),90],[Date.parse('2090-01-02'),120]]);
  const quantity=api.nearChartOption(data,'quantity',options),p=(quantity.series.find(s=>s.id==='purchases')!.data as Array<object>)[1];expect(quantity.series.find(s=>s.id==='purchases')!.tooltip!.formatter({data:p})).toContain('€40.00');
 });
 it('masks every tooltip and keyboard amount including purchase price and crossing amounts',()=>{
  const withParity={...data,parity:[{from:'2090-01-01',to:'2090-01-02',kind:'interval',priceQuote:'1.23'}]};
  const option=api.nearChartOption(withParity,'value',{...options,masked:true});expect(option.tooltip.formatter([{seriesId:'value',dataIndex:1}])).not.toContain('€');
  for(const id of ['break-even','parity']){const s=option.series.find(s=>s.id===id)!;const tip=s.tooltip!.formatter({data:s.data[0]});expect(tip).not.toContain('€');expect(tip).not.toContain('1,23');expect(tip).toContain('****');}
  const quantity=api.nearChartOption(data,'quantity',{...options,masked:true}),purchases=quantity.series.find(s=>s.id==='purchases')!;expect(purchases.tooltip!.formatter({data:purchases.data[0]})).not.toContain('€');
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
  expect(series.label!.formatter({data:series.data[0]})).toBe('+60');
  const purchaseTip=series.tooltip!.formatter({data:series.data[1]});
  for(const detail of ['+40 NEAR','13:00 UTC','€40.00','100 NEAR','кінець дня'])expect(purchaseTip).toContain(detail);
  const tip=api.nearChartOption(data,'quantity',options).tooltip.formatter([{seriesId:'quantity',dataIndex:0}]);
  for(const detail of ['+60 NEAR','+40 NEAR','12:00 UTC','13:00 UTC','Курс дня','Оцінка покупки','100 NEAR'])expect(tip).toContain(detail);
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
  for(let i=0;i<40;i++)expect(markers.label!.formatter({data:markers.data[i]})).toBe(`+${i+1}`);
  // Every receipt keeps its own label, drawn by a silent series from the markers' positions.
  const labels=option.series.find(s=>s.id==='purchase-labels')!;expect(labels.data).toHaveLength(40);
  const html=api.nearPerformanceHtml(dense,options);expect(html).not.toContain('near-purchase-annotations');expect(html).not.toContain('near-purchase-selection');
 });
 it('places every purchase label inside the plot without overlap, even in a dense cluster',()=>{
  const bounds={left:40,right:1200,top:10,bottom:250},items=Array.from({length:14},(_,i)=>({x:45+i*6,y:245-i,w:50+(i%3)*14,h:17})).concat([{x:1195,y:40,w:70,h:17},{x:600,y:120,w:60,h:17}]);
  const spots=api.placePurchaseLabels(items,bounds),rects=spots.map((p,i)=>({...p,w:items[i]!.w,h:items[i]!.h}));
  expect(spots).toHaveLength(items.length);
  for(const r of rects){expect(r.x).toBeGreaterThanOrEqual(bounds.left);expect(r.x+r.w).toBeLessThanOrEqual(bounds.right);expect(r.y).toBeGreaterThanOrEqual(bounds.top);expect(r.y+r.h).toBeLessThanOrEqual(bounds.bottom);}
  for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++){const a=rects[i]!,b=rects[j]!;expect(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y).toBe(true);}
  // A free marker keeps its label right above it.
  expect(spots.at(-1)).toEqual({x:570,y:94});
 });
 it('selects the exact same-day receipt with a pin at its true date and exposes its own amount',()=>{
  const option=api.nearChartOption(data,'quantity',{...options,selectedPurchase:'synthetic2'});
  const pin=option.series.find(s=>s.id==='selected-purchase')!.data[0] as {purchase:{id:string};value:number[];symbolOffset:number[]};
  expect(pin.purchase.id).toBe('synthetic2');expect(pin.value).toEqual([Date.parse('2090-01-01'),100]);expect(pin.symbolOffset).toEqual([0,0]);
  expect(option.series.find(s=>s.id==='selected-purchase')!.tooltip!.formatter({data:pin})).toContain('+40 NEAR');
  expect(api.nearChartOption(data,'value',{...options,selectedPurchase:'synthetic2'}).series.find(s=>s.id==='selected-purchase')).toBeUndefined();
  const later={...data,points:[points[1]]};
  expect(api.nearChartOption(later,'quantity',{...options,selectedPurchase:'synthetic2'}).series.find(s=>s.id==='selected-purchase')).toBeUndefined();
 });
 it('keeps the value tooltip to price, value and result and prices each crossing in NEAR/USDT',()=>{
  const usdt={...data,currency:'USDT',points:points.map(p=>({...p,priceQuote:'1.5',breakEvenQuote:'1.25'})),parity:[{from:'2090-01-02',to:'2090-01-02',kind:'sample',priceQuote:'1.94'}]};
  const option=api.nearChartOption(usdt,'value',options),tip=option.tooltip.formatter([{seriesId:'value',dataIndex:1}]);
  expect(tip.match(/capital-tip-row/gu)).toHaveLength(3);for(const text of ['Ціна NEAR','1,50 USDT / NEAR','Вартість NEAR','Профіт'])expect(tip).toContain(text);
  for(const text of ['Вкладено','Break-even','S&P','У позиції','Купівля'])expect(tip).not.toContain(text);
  const even=option.series.find(s=>s.id==='break-even')!,parity=option.series.find(s=>s.id==='parity')!;
  expect(even.tooltip!.formatter({data:even.data[0]})).toContain('1,25 USDT / NEAR');expect(parity.tooltip!.formatter({data:parity.data[0]})).toContain('1,94 USDT / NEAR');
  expect(parity.data[0]).toMatchObject({value:[Date.parse('2090-01-02'),120]});
  expect(api.nearChartOption(data,'profit',options).tooltip.formatter([{seriesId:'profit',dataIndex:1}]).match(/capital-tip-row/gu)).toHaveLength(2);
 });
 it('does not fill across missing quotes and preserves negative profit instead of converting it to a positive area',()=>{
  const gap={...data,points:[points[0],{...points[1],valueMinor:null,profitMinor:null}]};expect(api.nearChartOption(gap,'value',options).series.find(s=>s.id==='difference-area')!.data).toHaveLength(0);
  expect(api.nearChartOption(data,'profit',options).series[0].data).toEqual([[Date.parse('2090-01-01'),-10],[Date.parse('2090-01-02'),20]]);
  expect(api.nearChartOption(data,'rewards',options).series[0].data[0]).toEqual([Date.parse('2090-01-01'),2.5]);
 });
});
