import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

const source=readFileSync('src/web/app.js','utf8');
const declarations=['euro','shortMonths','date','inPeriod','esc'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name}=`)||line.startsWith(`const ${name} =`))).join('\n');
const detail=source.slice(source.indexOf('function capitalPointDate('),source.indexOf('const cryptoValued'));
const chartModule=readFileSync('src/web/capital-chart.js','utf8').replaceAll('export function','function').replaceAll('export const','const');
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
 capitalOverviewCard:(mode:string)=>string;
 capitalModeSwitch:(mode:string)=>string;
};
const formatters=['euro','shortMonths','date'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name}=`)||line.startsWith(`const ${name} =`))).join('\n');
const chart=runInNewContext(formatters+'\n'+chartModule+'\n({capitalComponents,capitalNetWorth,hiddenFields,capitalValue,capitalPeaks,compactEuro,capitalTooltip,capitalAnnouncement,capitalChartOption,placeRecordLabels,capitalOverviewCard,capitalModeSwitch,euro,date})',{}) as Chart&{euro:(minor:unknown,digits?:number)=>string;date:(value:string)=>string};
const format={money:chart.euro,date:chart.date};
const option=(extra:object={})=>chart.capitalChartOption({points,kind:'components',...format,hidden:new Set(),...extra});
function accounts(asOf='2090-03-05',history=points){
 return runInNewContext(declarations+'\n'+detail+'\nchart()',{view:{capital:{asOf},range:{from:'2090-01-01',to:asOf}},capitalHistory:history,selectedCapital:()=>({asOf})}) as string;
}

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
 it('plots IBKR, crypto and cash (bank accounts with physical cash) on a shared calendar axis without inventing values for gaps',()=>{
  const gap=[...points.slice(0,1),{...points[1],cryptoValuedCount:0},points[2]!];
  const components=chart.capitalChartOption({points:gap,kind:'components',...format,hidden:new Set()});
  expect(components.xAxis).toMatchObject({type:'time',min:Date.parse('2090-01-31T00:00:00Z'),max:Date.parse('2090-03-05T00:00:00Z')});
  expect(components.useUTC).toBe(true);
  expect(components.series.map(s=>s.id)).toEqual(['brokerMinor','cryptoMinor','bankMinor']);
  expect(components.series[1].data).toEqual([[Date.parse('2090-01-31T00:00:00Z'),300],[Date.parse('2090-02-28T00:00:00Z'),null],[Date.parse('2090-03-05T00:00:00Z'),200]]);
  expect(components.series.every(s=>!s.smooth&&!s.connectNulls&&!s.sampling)).toBe(true);
  expect(components.series.some(s=>s.areaStyle)).toBe(false);
 });
 it('marks each record at its exact point and switches to a filtered-period label',()=>{
  const full=option();
  expect(full.series[1].markPoint.data[0].coord).toEqual([Date.parse('2090-01-31T00:00:00Z'),300]);
  expect(full.series[1].markPoint.label.formatter).toBe('{tag|Рекорд} {value|€300}');
  expect(full.series[2].markPoint.data[0].coord).toEqual([Date.parse('2090-02-28T00:00:00Z'),120]);
  expect(option({allTime:false}).series[1].markPoint.label.formatter).toBe('{tag|Макс} {value|€300}');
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
 it('keeps legend state, masks axis and record amounts, and keeps the tooltip total complete',()=>{
  let shown=-1;
  const hidden=option({hidden:new Set(['cryptoMinor']),masked:true,onPoint:(index:number)=>{shown=index;}});
  expect(hidden.legend).toMatchObject({show:false,selected:{IBKR:true,'Крипто':false,'Гроші':true}});
  expect(hidden.yAxis.axisLabel.formatter(250000)).toBe('****');
  expect(hidden.series[0].markPoint.label.formatter).toBe('{tag|Рекорд} {value|****}');
  const html=option({hidden:new Set(['cryptoMinor'])}).tooltip.formatter([{dataIndex:0,seriesId:'brokerMinor'},{dataIndex:0,seriesId:'bankMinor'}]);
  expect(html).not.toContain('Крипто');expect(html).toContain('<strong>€450,00</strong>');
  expect(html).toContain('Капітал<em class="capital-tip-record">Рекорд</em></span><strong>€450,00</strong>');
  hidden.tooltip.formatter([{dataIndex:2,seriesId:'brokerMinor'}]);expect(shown).toBe(2);
  expect(option().yAxis.axisLabel.formatter(250000)).toBe('€250k');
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
 it('renders one overview chart host with a Net Worth / composition switch, the legend belonging to the composition',()=>{
  const card=chart.capitalOverviewCard('net-worth'),modes=chart.capitalModeSwitch('net-worth');
  expect(card.match(/data-capital-chart="[^"]+"/gu)).toEqual(['data-capital-chart="net-worth"']);expect(card).toContain('data-capital-overview');
  expect(card).toContain('<div class="capital-legend" role="group" aria-label="Лінії на графіку" hidden>');
  expect(card.match(/data-capital-toggle="(\w+)"/gu)).toEqual(['data-capital-toggle="brokerMinor"','data-capital-toggle="cryptoMinor"','data-capital-toggle="bankMinor"']);
  expect(card).toContain('<p class="capital-live" aria-live="polite"></p>');expect(card).not.toContain('capitalHistoryScope');
  expect(modes).toContain('data-capital-mode="net-worth" aria-pressed="true"');expect(modes).toContain('data-capital-mode="components" aria-pressed="false"');
  expect(chart.capitalModeSwitch('components')).toContain('data-capital-mode="components" aria-pressed="true"');
 });
 it('shows the pressed-state legend and the all-hidden prompt for the composition',()=>{
  const mix=chart.capitalOverviewCard('components');
  expect(mix).toContain('data-capital-chart="components"');expect(mix).toContain('<div class="capital-legend" role="group" aria-label="Лінії на графіку">');
  for(const field of ['brokerMinor','cryptoMinor','bankMinor'])expect(mix).toContain(`data-capital-toggle="${field}" aria-pressed="true"`);
  expect(mix).toContain('<p class="capital-empty" hidden>');
  for(const field of ['brokerMinor','cryptoMinor','bankMinor'])chart.hiddenFields.add(field);
  const empty=chart.capitalOverviewCard('components');
  expect(empty).toContain('capital-card-overview is-empty');expect(empty).toContain('<p class="capital-empty">Обери актив</p>');
  expect(chart.capitalOverviewCard('net-worth')).not.toContain('is-empty');
  chart.hiddenFields.clear();
 });
});

describe('account history chart',()=>{
 it('labels the unfinished current month and omits later points from a historical selection',()=>{
  expect(accounts()).toContain('<title>5 бер 2090 · місяць не завершено: €110</title>');
  const historical=accounts('2090-02-28');
  expect(historical).toContain('28 лют 2090');expect(historical).not.toContain('5 бер 2090');expect(historical).not.toContain('місяць не завершено');
  expect(accounts('2090-03-05',[points[2]!])).toBe('');
 });
});
