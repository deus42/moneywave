import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import * as echarts from 'echarts';
const source=readFileSync('src/web/near-performance.js','utf8').replace(/^export /gmu,'');
type Series={id:string;data:unknown[];yAxisIndex?:number;markLine?:{data:Array<{xAxis?:number}>};label?:{formatter:(p:object)=>string};tooltip?:{formatter:(p:object)=>string};renderItem?:(p:object,api:object)=>object};
type Axis={name:string;min?:number;alignTicks?:boolean;scale?:boolean;axisLabel:{formatter:(v:number)=>string}};
type Option={grid:{left:number;right:number};yAxis:Axis[];dataZoom:Array<{start:number;end:number;filterMode:string;xAxisIndex:number}>;series:Series[];tooltip:{formatter:(p:object[])=>string}};
const api=runInNewContext(source+'\n({nearPerformanceHtml,nearChartOption,nearPointText,placePurchaseLabels})',{}) as {placePurchaseLabels:(items:Array<{x:number;y:number;w:number;h:number}>,bounds:{left:number;right:number;top:number;bottom:number})=>Array<{x:number;y:number}>;nearPerformanceHtml:(data:object,options:object)=>string;nearPointText:(p:object,options:object)=>string;nearChartOption:(data:object,options:object)=>Option};
const point=(date:string,valueMinor:string)=>({date,valueMinor,netCostMinor:'10000',profitMinor:(BigInt(valueMinor)-10000n).toString(),quantity:'100',rewardQuantity:'2.50',rewardValueMinor:'350',purchaseCostMinor:'12000',purchasedQuantity:'100',inflowMinor:'12000',outflowMinor:'2000',breakEvenEur:'1',priceEur:'1.5',stakingComplete:true});
const points=[point('2090-01-01','9000'),point('2090-01-02','12000')];
const data={points,latest:points[1],purchases:[{id:'synthetic1',at:'2090-01-01T12:00:00Z',quantity:'60',costMinor:'6000',priceEur:'1'},{id:'synthetic2',at:'2090-01-01T13:00:00Z',quantity:'40',costMinor:'4000',priceEur:'1'}],crossings:[{from:'2090-01-01',to:'2090-01-02',kind:'interval',valueMinor:'10000'}],coverage:{nativeReconciled:false,nativeResidual:'0.25'}};
const money=(v:string)=>`€${(Number(v)/100).toFixed(2)}`,date=(s:string)=>s.slice(0,10),options={money,date};
const chart=(d:object,extra:object={})=>api.nearChartOption(d,{...options,...extra});
const find=(o:Option,id:string)=>o.series.find(s=>s.id===id)!;
const tip=(d:object,index:number,extra:object={})=>chart(d,extra).tooltip.formatter([{seriesId:'value',dataIndex:index}]);
describe('NEAR result chart',()=>{
 it('renders the actual ECharts chart for signed, one-sided, zero and missing values without runtime errors',()=>{
  for(const variant of [data,{...data,points:points.map(p=>({...p,profitMinor:'0'}))},{...data,points:points.map(p=>({...p,profitMinor:'-1000'}))},{...data,points:points.map(p=>({...p,profitMinor:null,quantity:null,valueMinor:null}))}])for(const selectedPurchase of [null,'synthetic2']){
   const c=echarts.init(null,undefined,{renderer:'svg',ssr:true,width:900,height:460});
   try{c.setOption(chart(variant,{selectedPurchase}));expect(c.renderToSVGString()).toContain('<svg');}finally{c.dispose();}
  }
 });
 it('combines money and token units in one chart: money on the left axis, NEAR on the right from zero',()=>{
  const o=chart({...data,currency:'USDT'});
  expect(o.yAxis.map(a=>a.name)).toEqual(['USDT','NEAR']);expect(o.yAxis[0]).toMatchObject({scale:true});expect(o.yAxis[1]).toMatchObject({min:0,alignTicks:true});
  expect(o.series.map(s=>s.id)).toEqual(['value','cost','difference-area','break-even','rewards','quantity','purchases','purchase-labels']);
  for(const id of ['value','cost','difference-area','break-even'])expect(find(o,id).yAxisIndex??0).toBe(0);
  for(const id of ['rewards','quantity','purchases','purchase-labels'])expect(find(o,id).yAxisIndex).toBe(1);
  expect(o.dataZoom).toHaveLength(1);expect(o.dataZoom[0]).toMatchObject({xAxisIndex:0,filterMode:'none'});
  expect(chart(data).yAxis[0]!.name).toBe('EUR');
 });
 it('keeps axis numbers short, unit-free and private',()=>{
  const axis=chart(data).yAxis[0]!.axisLabel.formatter;
  expect([axis(4000),axis(12500),axis(-50000),axis(1.5),axis(2300000)]).toEqual([(4000).toLocaleString('uk-UA'),'12,5k','−50k','1,5','2,3M']);
  expect(chart(data,{masked:true}).yAxis.every(a=>a.axisLabel.formatter(12500)==='****')).toBe(true);
 });
 it('uses USDT throughout the NEAR section without changing the EUR aggregate input',()=>{
  const d={...data,currency:'EUR',usdt:{...data,currency:'USDT'}};
  const html=api.nearPerformanceHtml(d,options);expect(html).toContain('USDT');expect(html).not.toContain('€');expect(d.currency).toBe('EUR');
  expect(tip(d.usdt,0)).not.toContain('€');
 });
 it('shows separate purchase cost, result, staking and break-even with scoped estimate disclosure',()=>{
  // Value − net invested = result: €120 − €100 = +€20; the gross purchases are shown separately.
  const html=api.nearPerformanceHtml(data,options);for(const text of ['<span>Вкладено</span><strong data-private>€100</strong><small data-private>куплено €120</small>','<span>Результат</span><strong class="near-gain" data-private>+€20</strong>','<span>Break-even</span><strong data-private>€1,00</strong><small data-private>2090-01-02: €1,50</small>'])expect(html).toContain(text);
  // «зараз» appears only with today's owner-refreshed quote, never for the last close.
  expect(html).not.toContain('зараз');
  expect(api.nearPerformanceHtml(data,{...options,quote:{nearUsdt:'2.5',eurPerNear:'2',capturedAt:'2090-01-03T09:05:00.000Z'}})).toContain('<small data-private title="Binance · 2090-01-03 09:05 UTC">зараз €2,00</small>');
  expect(api.nearPerformanceHtml({...data,currency:'USDT'},{...options,quote:{nearUsdt:'2.5',eurPerNear:'2',capturedAt:'2090-01-03T09:05:00.000Z'}})).toContain('>зараз 2,50 USDT</small>');for(const text of ['за курсом дня','Після всіх рухів','Курс:'])expect(html).not.toContain(text);
  // Staking growth, once in the note: native units and the value when earned.
  expect(html).toContain('Ріст від стейкінгу: <span data-private>+2,5 NEAR</span>, <span data-private>€4</span> за курсами нарахувань.');
  for(const text of ['У позиції — гаманець, стейкінг і wrapped NEAR.','незвірену різницю','Тільки NEAR'])expect(html).toContain(text);
  expect(html.match(/data-near-chart/gu)).toHaveLength(1);expect(html.match(/<tr>/gu)).toHaveLength(3);
  expect(api.nearPerformanceHtml({...data,latest:{...points[1],rewardQuantity:null}},options)).not.toContain('Ріст від стейкінгу');
 });
 it('lays the section out as one card with one chart and a key grouped by unit (IPF-06)',()=>{
  const usdt={...data,currency:'USDT'},benchmark={points:[{date:'2090-01-02',usdtMinor:'19400',parityQuote:'1.94'}],crossings:[]};
  const html=api.nearPerformanceHtml(usdt,{...options,benchmark});
  expect(html).toContain('class="invest-card near-performance"');expect(html).toContain('id="near-performance-title">NEAR · результат');
  for(const old of ['near-pane','near-figure','near-panel','near-pair','near-chart-small'])expect(html).not.toContain(old);
  const key=html.slice(html.indexOf('near-chart-legend'),html.indexOf('data-near-chart'));
  expect([...key.matchAll(/class="near-unit[^"]*">(\w+)</gu)].map(m=>m[1])).toEqual(['USDT','NEAR']);expect(key.match(/class="near-legend-group"/gu)).toHaveLength(2);
  const order=['near-dot-value','near-dot-cost','near-key-profit','near-key-even','near-key-parity','near-dot-quantity','near-key-purchase','near-key-rewards'].map(k=>key.indexOf(k));
  expect(order.every(i=>i>0)).toBe(true);expect([...order].sort((a,b)=>a-b)).toEqual(order);expect(key.indexOf('near-dot-quantity')).toBeGreaterThan(key.lastIndexOf('near-unit'));
  expect(html).toContain('<span>= S&P 500</span><strong data-private>1,94 USDT</strong>');expect(html).toContain('near-metrics-5');expect(html).toContain('<span>Оцінка · 2090-01-02</span>');
  // EUR data never mixes in the USDT comparison.
  expect(api.nearPerformanceHtml(data,{...options,benchmark})).not.toContain('= S&P 500');
  expect(html).not.toMatch(/[●◇┄]/u);
 });
 it('reads every date once: price, value, result, held and staked NEAR, then that day\'s purchases',()=>{
  const usdt={...data,currency:'USDT',points:points.map(p=>({...p,priceQuote:'1.5',breakEvenQuote:'1.25'})),parity:[{from:'2090-01-02',to:'2090-01-02',kind:'sample',priceQuote:'1.94'}]};
  const day=tip(usdt,1);
  expect(day.match(/capital-tip-row/gu)).toHaveLength(5);for(const text of ['Ціна NEAR','1,50 USDT / NEAR','Вартість NEAR','Профіт','У позиції','100 NEAR','Стейкінг','2,5 NEAR'])expect(day).toContain(text);
  for(const text of ['Вкладено','Break-even','S&P','Купівля'])expect(day).not.toContain(text);
  const bought=tip(usdt,0);for(const text of ['+60 NEAR','+40 NEAR','12:00 UTC','13:00 UTC','Курс дня','Оцінка покупки'])expect(bought).toContain(text);
  expect(tip({...data,points:points.map(p=>({...p,rewardQuantity:null}))},1)).not.toContain('Стейкінг');
  const option=chart(usdt),even=find(option,'break-even'),parity=find(option,'parity');
  expect(even.tooltip!.formatter({data:even.data[0]})).toContain('1,25 USDT / NEAR');expect(parity.tooltip!.formatter({data:parity.data[0]})).toContain('1,94 USDT / NEAR');
  expect(parity.data[0]).toMatchObject({value:[Date.parse('2090-01-02'),120]});expect(parity.yAxisIndex??0).toBe(0);
 });
 it('draws the profit as the gain/loss fill between value and net invested, split at crossings',()=>{
  const option=chart(data);expect(find(option,'break-even').data).toHaveLength(1);
  const bands=find(option,'difference-area');expect(bands.data).toHaveLength(2);
  expect(find(option,'value').data).toEqual([[Date.parse('2090-01-01'),90],[Date.parse('2090-01-02'),120]]);
  const fills=(bands.data as number[][]).map(d=>(bands.renderItem!({},{value:(i:number)=>d[i],coord:(p:number[])=>p}) as {style:{fill:string}}).style.fill);
  expect(fills).toEqual(['#be635d','#087d68']);
 });
 it('anchors the gain/loss fill on its own curve values so the money scale never stretches to zero',()=>{
  const high={...data,points:[{...point('2090-01-01','900000'),netCostMinor:'950000'},{...point('2090-01-02','1000000'),netCostMinor:'950000'}]};
  const ys=(find(chart(high),'difference-area').data as number[][]).map(d=>d[1]!);
  expect(ys.length).toBeGreaterThan(0);for(const y of ys){expect(y).toBeGreaterThanOrEqual(9000);expect(y).toBeLessThanOrEqual(10000);}
 });
 it('masks every tooltip and keyboard amount including purchase price and crossing amounts',()=>{
  const withParity={...data,parity:[{from:'2090-01-01',to:'2090-01-02',kind:'interval',priceQuote:'1.23'}]};
  const masked=tip(withParity,0,{masked:true});expect(masked).not.toContain('€');expect(masked).not.toMatch(/\d{2} NEAR/u);
  const option=chart(withParity,{masked:true});
  for(const id of ['break-even','parity']){const s=find(option,id);const text=s.tooltip!.formatter({data:s.data[0]});expect(text).not.toContain('€');expect(text).not.toContain('1,23');expect(text).toContain('****');}
  expect(find(option,'purchases').tooltip!.formatter({data:find(option,'purchases').data[0]})).not.toContain('€');
  const spoken=api.nearPointText(points[1],{...options,masked:true});expect(spoken).not.toContain('€');expect(spoken).not.toContain('2,5');
 });
 it('distinguishes token holdings from price action and exits without currency conversion',()=>{
  const projected={...data,points:[...points,{...point('2090-01-03','7000'),quantity:'70.25'}, {...point('2090-01-04','6000'),quantity:null}]};
  const option=chart(projected);
  expect(find(option,'quantity').data).toEqual([[Date.parse('2090-01-01'),100],[Date.parse('2090-01-02'),100],[Date.parse('2090-01-03'),70.25],[Date.parse('2090-01-04'),null]]);
  expect(find(option,'rewards').data[0]).toEqual([Date.parse('2090-01-01'),2.5]);
  // Staking is a dotted line in the token colour, without a fill that would compete with the money lines.
  expect(find(option,'rewards')).toMatchObject({lineStyle:{color:'#287f91',type:[2,3]}});expect(find(option,'rewards')).not.toHaveProperty('areaStyle');
  const later=chart({...data,points:[points[1]]});expect(find(later,'purchases').data).toHaveLength(0);
  // Cumulative purchased NEAR stays in the keyboard announcement.
  expect(api.nearPointText(points[0],options)).toContain('Куплено, накопичено 100 NEAR');
 });
 it('labels and inspects every same-day purchase with quantities, times, rate and cost while preserving privacy',()=>{
  const series=find(chart(data),'purchases');
  expect(series.data).toHaveLength(2);
  expect(series.label!.formatter({data:series.data[0]})).toBe('+60');
  const purchaseTip=series.tooltip!.formatter({data:series.data[1]});
  for(const detail of ['+40 NEAR','13:00 UTC','€40.00','100 NEAR','кінець дня'])expect(purchaseTip).toContain(detail);
  const spoken=api.nearPointText(points[0],{...options,purchases:data.purchases});
  for(const detail of ['У позиції 100 NEAR','Купівля 12:00 UTC: 60 NEAR','Купівля 13:00 UTC: 40 NEAR'])expect(spoken).toContain(detail);
  const markers=find(chart(data,{masked:true}),'purchases');
  const privateText=[markers.label!.formatter({data:markers.data[0]}),markers.tooltip!.formatter({data:markers.data[0]}),tip(data,0,{masked:true}),api.nearPointText(points[0],{...options,masked:true,purchases:data.purchases})].join(' ');
  for(const value of ['60 NEAR','40 NEAR','100 NEAR','€','2,5 NEAR'])expect(privateText).not.toContain(value);
  expect(privateText).toContain('****');
 });
 it('keeps clustered receipts on the chart with quantity labels and zoom instead of a purchase grid',()=>{
  const dense={...data,purchases:Array.from({length:40},(_,i)=>({...data.purchases[0],id:`synthetic-dense-${i}`,quantity:String(i+1)}))};
  const option=chart(dense,{zoom:{start:10,end:30}}),markers=find(option,'purchases');
  expect(markers.data).toHaveLength(40);expect(option.dataZoom[0]).toMatchObject({start:10,end:30,filterMode:'none'});
  for(let i=0;i<40;i++)expect(markers.label!.formatter({data:markers.data[i]})).toBe(`+${i+1}`);
  // Every receipt keeps its own label, drawn by a silent series from the markers' positions.
  expect(find(option,'purchase-labels').data).toHaveLength(40);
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
 it('selects the exact same-day receipt with a pin at its true date and marks that day',()=>{
  const option=chart(data,{selectedPurchase:'synthetic2'});
  const pin=find(option,'selected-purchase').data[0] as {purchase:{id:string};value:number[];symbolOffset:number[]};
  expect(pin.purchase.id).toBe('synthetic2');expect(pin.value).toEqual([Date.parse('2090-01-01'),100]);expect(pin.symbolOffset).toEqual([0,0]);
  expect(find(option,'selected-purchase').yAxisIndex).toBe(1);expect(find(option,'selected-purchase').tooltip!.formatter({data:pin})).toContain('+40 NEAR');
  expect(find(option,'purchases').markLine!.data).toEqual([{xAxis:Date.parse('2090-01-01')}]);expect(find(chart(data),'purchases').markLine).toBeUndefined();
  const later={...data,points:[points[1]]};
  expect(chart(later,{selectedPurchase:'synthetic2'}).series.find(s=>s.id==='selected-purchase')).toBeUndefined();
 });
 it('does not fill across missing quotes',()=>{
  const gap={...data,points:[points[0],{...points[1],valueMinor:null,profitMinor:null}]};expect(find(chart(gap),'difference-area').data).toHaveLength(0);
 });
});
