import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {webScript} from './support/web-script';

const source=readFileSync('src/web/app.js','utf8');
const chartModule=webScript('capital-chart.js');
const points=[
 {asOf:'2090-01-31',bankMinor:'10000',bankAccountMinor:'9000',cashMinor:'1000',cashValuedCount:1,bankAccountValuedCount:1,cryptoMinor:'30000',cryptoValuedCount:1,knownMinor:'45000',brokerMinor:'5000',valuedCount:4,missingCount:0},
 {asOf:'2090-02-28',bankMinor:'12000',bankAccountMinor:'11000',cashMinor:'1000',cashValuedCount:1,bankAccountValuedCount:1,cryptoMinor:'25000',cryptoValuedCount:1,knownMinor:'42000',brokerMinor:'5000',valuedCount:4,missingCount:0,brokerCarriedForward:true,brokerObservedAt:'2090-01-31'},
 {asOf:'2090-03-05',bankMinor:'11000',bankAccountMinor:'10000',cashMinor:'1000',cashValuedCount:1,bankAccountValuedCount:1,cryptoMinor:'20000',cryptoValuedCount:1,knownMinor:'36000',brokerMinor:'5000',valuedCount:4,missingCount:1,partialMonth:true,cryptoQuoteAt:'2090-03-05T14:05:00Z'},
];
type Series={field:string;label:string;tone:string;count?:string};
type Option={xAxis:unknown;useUTC:boolean;legend:unknown;yAxis:{axisLabel:{formatter:(value:number)=>string}};tooltip:{formatter:(params:object[])=>string};
 series:Array<{id:string;data:unknown;smooth:boolean;connectNulls:boolean;sampling?:string;areaStyle?:object;markPoint:{data:Array<{coord:unknown}>;label:{formatter:string}}}>};
type Chart={
 capitalComponents:Series[];capitalNetWorth:Series;hiddenFields:Set<string>;
 capitalValue:(point:object,series:Series)=>string|null;
 capitalPeaks:(points:object[],series:Series[])=>Array<{field:string;minor:string;asOf:string;index:number}>;
 compactEuro:(value:number)=>string;
 capitalTooltip:(point:object,series:Series[],options:object)=>string;
 capitalAnnouncement:(point:object,series:Series[],options:object)=>string;
 capitalChartOption:(options:object)=>Option;
 placeRecordLabels:(marks:object[],bounds:object,paths?:Array<Array<[number,number]|null>>)=>Array<{id:string;show:boolean;offset:[number,number]}>;
 capitalOverviewCard:()=>string;
};
// shortMonths comes with the chart module's shared format prelude.
const formatters=['euro','date'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name}=`)||line.startsWith(`const ${name} =`))).join('\n');
const chart=runInNewContext(formatters+'\n'+chartModule+'\n({capitalComponents,capitalNetWorth,hiddenFields,capitalValue,capitalPeaks,compactEuro,capitalTooltip,capitalAnnouncement,capitalChartOption,placeRecordLabels,capitalOverviewCard,euro,date})',{}) as Chart&{euro:(minor:unknown,digits?:number)=>string;date:(value:string)=>string};
const format={money:chart.euro,date:chart.date};
const option=(extra:object={})=>chart.capitalChartOption({points,kind:'components',...format,hidden:new Set(),...extra});

describe('capital history values',()=>{
 it('keeps exact minor-unit strings and treats unvalued components as unknown, not zero',()=>{
  const [broker,crypto]=chart.capitalComponents;
  expect(chart.capitalValue(points[0],crypto!)).toBe('30000');
  expect(chart.capitalValue({...points[0],cryptoValuedCount:0},crypto!)).toBeNull();
  expect(chart.capitalValue({...points[0],brokerMinor:null},broker!)).toBeNull();
  const cash=chart.capitalComponents[2]!;
  expect(cash).toMatchObject({field:'bankMinor',label:'Гроші'});
  expect(chart.capitalValue(points[0],cash)).toBe('10000');
  expect(chart.capitalValue({...points[0],bankMinor:'0'},cash)).toBe('0');
  expect(chart.capitalValue({...points[0],bankValuedCount:0},cash)).toBeNull();
 });
 it('selects exact records with earliest ties and skips unknown values without suppressing zero or negatives',()=>{
  const records=chart.capitalPeaks([
   {asOf:'2090-02-02',a:'9007199254740992',b:'-9',c:null},{asOf:'2090-02-01',a:'9007199254740993',b:'-2',c:'0'},{asOf:'2090-01-01',a:'9007199254740993',b:'-2',c:'100',count:0},
  ],[{field:'a',label:'A',tone:'x'},{field:'b',label:'B',tone:'x'},{field:'c',label:'C',tone:'x',count:'count'},{field:'missing',label:'M',tone:'x'}]);
  expect(records.map(p=>[p.field,p.minor,p.asOf])).toEqual([['a','9007199254740993','2090-01-01'],['b','-2','2090-01-01'],['c','0','2090-02-01']]);
 });
 it('formats compact axis amounts with signs and Ukrainian decimals',()=>{
  expect([0,850,12500,250000,1200000,-5000].map(chart.compactEuro)).toEqual(['€0','€850','€12,5k','€250k','€1,2M','−€5k']);
 });
});

describe('capital tooltips',()=>{
 it('shows exact cents for each shown component and the full Net Worth, with compact provenance',()=>{
  const html=chart.capitalTooltip(points[2],chart.capitalComponents.slice(1,3),{...format,total:true});
  expect(html).toContain('5 бер 2090 · 14:05 UTC · пік NEAR');
  expect(html).toContain('Крипто</span><strong>€200,00</strong>');
  expect(html).toContain('Гроші</span><strong>€110,00</strong>');
  expect(html).not.toContain('IBKR<');
  expect(html).toContain('Капітал</span><strong>€360,00</strong>');
  expect(html).toContain('без оцінки: 1');
  expect(chart.capitalTooltip(points[1],chart.capitalComponents,{...format,total:true})).toContain('IBKR на 31 січ 2090');
 });
 it('marks record values, keeps missing values explicit and masks every amount in privacy mode',()=>{
  expect(chart.capitalTooltip(points[0],[chart.capitalComponents[1]!],{...format,records:new Set(['cryptoMinor'])})).toContain('Крипто<em class="capital-tip-record">Рекорд</em>');
  expect(chart.capitalTooltip({...points[0],brokerMinor:null},[chart.capitalComponents[0]!],format)).toContain('IBKR</span><strong>—</strong>');
  const hidden=chart.capitalTooltip(points[0],chart.capitalComponents,{...format,masked:true,total:true});
  expect(hidden).not.toMatch(/€/u);expect(hidden.match(/\*\*\*\*/gu)).toHaveLength(4);
  expect(chart.capitalAnnouncement(points[0],[chart.capitalNetWorth],format)).toBe('31 січ 2090; Капітал €450,00');
 });
});

describe('ECharts options',()=>{
 it('stacks IBKR, cash and crypto into bands whose top edge is the whole capital; an unknown part adds nothing (owner, 2026-10-24)',()=>{
  const day=(d:string)=>Date.parse(`${d}T00:00:00Z`),gap=[...points.slice(0,1),{...points[1],cryptoValuedCount:0},points[2]!];
  const bands=chart.capitalChartOption({points:gap,kind:'components',...format,hidden:new Set()}) as unknown as {xAxis:object;yAxis:object;useUTC:boolean;series:Array<{id:string;stack:string;smooth:boolean;areaStyle?:object;data:unknown;markPoint:{data:Array<{coord:[number,number]}>}}>};
  expect(bands.xAxis).toMatchObject({type:'time',min:day('2090-01-31'),max:day('2090-03-05')});expect(bands.useUTC).toBe(true);
  expect(bands.series.map(s=>s.id)).toEqual(['brokerMinor','bankMinor','cryptoMinor']);
  expect(bands.series.every(s=>s.stack==='capital'&&s.areaStyle&&!s.smooth)).toBe(true);
  expect(bands.series[2]!.data).toEqual([[day('2090-01-31'),300,0],[day('2090-02-28'),0,1],[day('2090-03-05'),200,2]]);
  // End dots sit on each band's top edge: the running total on the last date.
  expect(bands.series.map(s=>s.markPoint.data[0]!.coord[1])).toEqual([50,160,360]);
  // A quiet scale on the right (owner, 2026-10-24: «шкали немає, я б зробив акуратно»): three faint guides and compact amounts from zero.
  expect(bands.yAxis).toMatchObject({min:0,position:'right',splitNumber:3,axisLine:{show:false},axisTick:{show:false},axisLabel:{color:'#9aa6a4',fontSize:11},splitLine:{lineStyle:{color:'#eef2f0'}}});
  expect((bands.yAxis as unknown as {axisLabel:{formatter:(v:number)=>string}}).axisLabel.formatter(150000)).toBe('€150k');
 });
 it('marks records on the single Капітал line only; the bands carry none',()=>{
  expect(JSON.stringify(option().series.map(s=>s.markPoint))).not.toContain('Рекорд');
  const worth=chart.capitalChartOption({points,kind:'net-worth',...format});
  expect(worth.tooltip.formatter([{dataIndex:0,seriesId:'knownMinor'}])).toContain('<strong>€450,00</strong>');
  expect(worth.series).toHaveLength(1);expect(worth.series[0].areaStyle).toBeTruthy();
  expect(worth.series[0].markPoint.label.formatter).toBe('{tag|Рекорд · 31 січ 2090}\n{value|€450}');
 });
 it('leaves the latest value to the headline: no value tag or level line, and a record only where it is not the latest point (UIP-03)',()=>{
  const rising=points.map((p,i)=>({...p,knownMinor:String(30000+i*1000)}));
  const worth=chart.capitalChartOption({points:rising,kind:'net-worth',...format}) as unknown as {series:Array<{markLine?:unknown;markPoint:{data:unknown[];label:{formatter:string}}}>};
  expect(worth.series[0].markLine).toBeUndefined();
  expect(worth.series[0].markPoint.data).toHaveLength(1);expect(worth.series[0].markPoint.label.formatter).toBe('');
  // A record before the latest point stays marked.
  expect(chart.capitalChartOption({points,kind:'net-worth',...format}).series[0].markPoint.data).toHaveLength(2);
 });
 it('drops a hidden Investments band, keeps the tooltip total complete and masks the scale',()=>{
  let shown=-1;const day=(d:string)=>Date.parse(`${d}T00:00:00Z`);
  const investments=(extra:object)=>chart.capitalChartOption({points,kind:'investments',...format,hidden:new Set(['cryptoMinor']),...extra});
  const hidden=investments({masked:true,onPoint:(index:number)=>{shown=index;}});
  expect(hidden.series.map(s=>s.id)).toEqual(['brokerMinor','bankMinor']);expect(hidden.yAxis.axisLabel.formatter(150000)).toBe('****');
  const html=investments({}).tooltip.formatter([{dataIndex:0,seriesId:'brokerMinor',value:[day('2090-01-31'),50,0]}]);
  expect(html).not.toContain('Крипто');expect(html).toContain('Усього');expect(html).toContain('<strong>€450,00</strong>');
  expect(hidden.tooltip.formatter([{dataIndex:2,seriesId:'brokerMinor',value:[day('2090-03-05'),50,2]}])).toContain('****');expect(shown).toBe(2);
 });
});

describe('record label placement',()=>{
 const bounds={left:0,top:0,right:400,bottom:200};
 it('stays inside the plot and keeps labels apart',()=>{
  const places=chart.placeRecordLabels([{id:'a',x:395,y:60,width:80,height:26},{id:'b',x:390,y:66,width:80,height:26}],bounds);
  expect(places.every(p=>p.show)).toBe(true);
  const rect=(p:{offset:[number,number]},m:{x:number;y:number})=>({left:m.x-40+p.offset[0],top:m.y-11.5-26+p.offset[1]});
  const [a,b]=[rect(places[0]!,{x:395,y:60}),rect(places[1]!,{x:390,y:66})];
  expect(a.left+80).toBeLessThanOrEqual(400);expect(b.left+80).toBeLessThanOrEqual(400);
  expect(a.top>=b.top+26||b.top>=a.top+26||a.left>=b.left+80||b.left>=a.left+80).toBe(true);
 });
 it('moves off crossing lines and drops only secondary labels that cannot avoid them',()=>{
  const above=chart.placeRecordLabels([{id:'a',x:200,y:100,width:60,height:20}],bounds,[[[150,70],[250,70]]]);
  expect(above[0]!.offset[1]).toBeGreaterThan(0);
  const lines=[80,100,120].map(y=>[[0,y],[400,y]]) as Array<Array<[number,number]>>;
  const places=chart.placeRecordLabels([{id:'top',x:300,y:100,width:60,height:20},{id:'second',x:100,y:100,width:60,height:20}],bounds,lines);
  expect(places.map(p=>p.show)).toEqual([true,false]);
 });
});

describe('capital history markup',()=>{
 it('renders one stacked overview chart without a switch, toggles or prompt (owner, 2026-10-24)',()=>{
  const card=chart.capitalOverviewCard();
  expect(card.match(/data-capital-chart="[^"]+"/gu)).toEqual(['data-capital-chart="components"']);expect(card).toContain('data-capital-overview');
  for(const part of ['data-capital-toggle','data-capital-mode','capital-empty','capital-legend'])expect(card).not.toContain(part);
  expect(card).toContain('<p class="capital-live" aria-live="polite"></p>');expect(card).not.toContain('capitalHistoryScope');
 });
});

describe('accounts page',()=>{
 it('no longer draws the legacy account history line; the overview chart carries the history (UIP-09)',()=>{
  expect(source).not.toMatch(/function chart\(|function capitalPointDate\(|account-history|Історія рахунків і готівки/u);
  expect(readFileSync('src/web/style.css','utf8')).not.toMatch(/\.(?:chart|months|account-history)(?![\w-])/u);
 });
});
