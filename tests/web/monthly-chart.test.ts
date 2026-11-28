import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {webExports} from './support/web-script';

// UIP-12 (MW-063): «За місяцями» income, spending with taxes and the unspent share, exact and never invented. Synthetic values only.
type Month={month:string;income:number;tax:number;bank:number;fx:number|null;manualOnly?:boolean};
type Point={month:string;incomeMinor:string|null;outflowMinor:string;remainderMinor:string|null;rateTenths:string|null};
type Series={id:string;type:string;yAxisIndex:number;data:(number|null)[];itemStyle?:{opacity:number};lineStyle?:{opacity:number}};
type Option={legend:object;xAxis:{data:string[];axisLabel:{formatter:(m:string)=>string}};yAxis:{axisLabel:{formatter:(v:number)=>string}}[];series:Series[];
 tooltip:{formatter:(params:{dataIndex:number}[])=>string}};
const chart=webExports<{monthlySeries:(months:Month[],spending:(m:Month)=>number|string)=>Point[];rateText:(tenths:string|null)=>string;
 monthlyChartOption:(series:Point[],options:{money:(minor:string)=>string;masked?:boolean;width?:number;onPoint?:(i:number)=>void})=>Option;
 monthlyTooltip:(p:Point,o:{money:(minor:string)=>string;masked?:boolean})=>string;monthlyAnnouncement:(p:Point,o:{money:(minor:string)=>string;masked?:boolean})=>string}>(
 'monthly-chart.js',['monthlySeries','rateText','monthlyChartOption','monthlyTooltip','monthlyAnnouncement'],{Intl,BigInt});
const money=(minor:string)=>`€${minor}`;
const month=(m:string,income:number,tax=0,bank=0,fx:number|null=0,manualOnly=false):Month=>({month:m,income,tax,bank,fx,manualOnly});
const spent:Record<string,number>={'2090-01':300000,'2090-02':150000,'2090-03':20000,'2090-04':90000,'2090-05':10000};
const series=()=>chart.monthlySeries([month('2090-02',500000,40000,1000,null),month('2090-01',500000,50000,2000,3000),month('2090-03',0,0,0,0),month('2090-04',80000,5000,0,0),month('2090-05',0,0,0,0,true)],m=>spent[m.month]);

describe('monthly series (UIP-12)',()=>{
 it('sums each month exactly, oldest first, as the table does',()=>{
  const s=series();
  expect(s.map(p=>p.month)).toEqual(['2090-01','2090-02','2090-03','2090-04','2090-05']);
  expect(s[0]).toEqual({month:'2090-01',incomeMinor:'500000',outflowMinor:'355000',remainderMinor:'145000',rateTenths:'290'});
  // An unestimated FX difference counts as zero, as in the table; it is never guessed.
  expect(s[1]).toEqual({month:'2090-02',incomeMinor:'500000',outflowMinor:'191000',remainderMinor:'309000',rateTenths:'618'});
  // Spending over income gives a negative share, rounded half away from zero.
  expect(s[3]).toEqual({month:'2090-04',incomeMinor:'80000',outflowMinor:'95000',remainderMinor:'-15000',rateTenths:'-188'});
 });
 it('gives no share for a month without income or with manual payments only — never NaN, Infinity or an invented 0 %',()=>{
  const s=series();
  expect(s[2]).toEqual({month:'2090-03',incomeMinor:'0',outflowMinor:'20000',remainderMinor:'-20000',rateTenths:null});
  expect(s[4]).toEqual({month:'2090-05',incomeMinor:null,outflowMinor:'10000',remainderMinor:null,rateTenths:null});
  for(const p of s)expect(p.rateTenths===null||/^-?\d+$/u.test(p.rateTenths)).toBe(true);
 });
 it('stays exact beyond the double range',()=>{
  const [p]=chart.monthlySeries([month('2090-01',Number.MAX_SAFE_INTEGER,1,1,1)],()=>'9007199254740993');
  expect(p.incomeMinor).toBe('9007199254740991');expect(p.outflowMinor).toBe('9007199254740996');expect(p.remainderMinor).toBe('-5');
 });
 it('prints a share with a true minus sign and a dash when there is none',()=>{
  expect(chart.rateText('90071992547409931')).toBe('9 007 199 254 740 993,1%');
  expect(chart.rateText('290')).toBe('29%');expect(chart.rateText('618')).toBe('61,8%');expect(chart.rateText('-188')).toBe('−18,8%');expect(chart.rateText(null)).toBe('—');
 });
});

describe('monthly chart option (UIP-12)',()=>{
 it('draws grouped income and outflow bars and the unspent share on a right percentage axis',()=>{
  const option=chart.monthlyChartOption(series(),{money});
  expect(option.xAxis.data).toEqual(['2090-01','2090-02','2090-03','2090-04','2090-05']);
  expect(option.xAxis.axisLabel.formatter('2090-01')).toBe('{year|2090}');expect(option.xAxis.axisLabel.formatter('2090-02')).toBe('Лют');
  expect(option.series.map(s=>[s.id,s.type,s.yAxisIndex])).toEqual([['income','bar',0],['outflow','bar',0],['rate','line',1]]);
  expect(option.series[0].data).toEqual([5000,5000,0,800,null]);expect(option.series[1].data).toEqual([3550,1910,200,950,100]);
  expect(option.series[2].data).toEqual([29,61.8,null,-18.8,null]);
  expect(option.yAxis[1].axisLabel.formatter(-20)).toBe('−20%');expect(option.yAxis[0].axisLabel.formatter(3600)).toBe('€3,6k');
  expect(option.legend).toBeTruthy();
 });
 it('puts exact figures in the tooltip and the keyboard announcement',()=>{
  const s=series(),seen:number[]=[];
  const tip=chart.monthlyChartOption(s,{money,onPoint:i=>seen.push(i)}).tooltip.formatter([{dataIndex:3}]);
  expect(seen).toEqual([3]);
  expect(tip).toContain('Квітень 2090');expect(tip).toContain('<strong>€80000</strong>');expect(tip).toContain('<strong>€95000</strong>');expect(tip).toContain('<strong>€-15000 · −18,8%</strong>');
  expect(chart.monthlyAnnouncement(s[4],{money})).toBe('Травень 2090: дохід —; витрати й податки €10000; не витрачено —');
 });
 it('hides bars, the line and every figure while amounts are hidden',()=>{
  const s=series(),option=chart.monthlyChartOption(s,{money,masked:true});
  expect(option.series[0].itemStyle?.opacity).toBe(0);expect(option.series[1].itemStyle?.opacity).toBe(0);expect(option.series[2].lineStyle?.opacity).toBe(0);
  expect(option.yAxis[0].axisLabel.formatter(3550)).toBe('****');expect(option.yAxis[1].axisLabel.formatter(20)).toBe('****');
  const tip=option.tooltip.formatter([{dataIndex:0}]);
  expect(tip).not.toMatch(/€|%|5000|355/u);expect(tip).toContain('****');
  expect(chart.monthlyAnnouncement(s[0],{money,masked:true})).toBe('Січень 2090: дохід ****; витрати й податки ****; не витрачено **** · ****');
 });
});

describe('monthly report page (UIP-12)',()=>{
 const app=readFileSync('src/web/app.js','utf8'),module=readFileSync('src/web/monthly-chart.js','utf8');
 it('mounts the chart only with two months and disposes it with the page',()=>{
  expect(app).toContain("const chart=series.length>=2?'<figure class=\"monthly-chart\"><div class=\"monthly-chart-canvas\" data-monthly-chart tabindex=\"0\" role=\"img\"");
  expect(app).toContain('mountMonthlyChart(detailPage,series,{money:exactEuro});');
  expect(app).toContain('function clearDetail(){disposeMonthlyChart();');
  expect(app).toMatch(/function open\(title,html\) \{\n disposeMonthlyChart\(\);/u);
  expect(module).toContain("const el=root?.querySelector('[data-monthly-chart]');if(!el||series.length<2)return;");
  expect(module).toContain('entry.events.abort();entry.resize?.disconnect();entry.privacy?.disconnect();entry.chart?.dispose();');
 });
 it('adds the unspent share under «Не витрачено» only where it exists',()=>{
  expect(app).toContain("${point?.rateTenths!=null?`<small class=\"subline display-block monthly-rate\" data-private>${rateText(point.rateTenths)}</small>`:''}");
 });
});
