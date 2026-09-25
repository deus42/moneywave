import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

const source=readFileSync('src/web/app.js','utf8');
const declarations=['euro','date','inPeriod'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name}=`)||line.startsWith(`const ${name} =`))).join('\n');
const detail=source.slice(source.indexOf('function capitalPointDate('),source.indexOf('function capitalGaps('));
const trends=source.slice(source.indexOf('function plotAxis('),source.indexOf('function monthSpending('));
const points=[
 {asOf:'2090-01-31',bankMinor:'10000',cryptoMinor:'30000',investmentMinor:'35000',knownMinor:'45000',brokerMinor:'5000',valuedCount:3,missingCount:0},
 {asOf:'2090-02-28',bankMinor:'12000',cryptoMinor:'25000',investmentMinor:'30000',knownMinor:'42000',brokerMinor:'5000',valuedCount:3,missingCount:0},
 {asOf:'2090-03-05',bankMinor:'11000',cryptoMinor:'20000',investmentMinor:'25000',knownMinor:'36000',brokerMinor:'5000',valuedCount:3,missingCount:0,partialMonth:true},
];
function render(asOf='2090-03-05',history=points){
 return runInNewContext(declarations+'\n'+detail+trends+'\n({overview:capitalTrend(view.capital),accounts:chart()})',{
  view:{capital:{asOf},range:{from:'2090-01-01',to:asOf}},capitalHistory:history,capitalFullHistory:true,
  selectedCapital:()=>({asOf}),crypto:{randomUUID:()=> 'synthetic-gradient'},
 }) as {overview:string;accounts:string};
}

describe('current capital chart point',()=>{
 it('renders both refreshed endpoints and labels the unfinished month in headers and tooltips',()=>{
  const {overview,accounts}=render();
  expect(overview.match(/Поточна оцінка · місяць не завершено/gu)).toHaveLength(3);
  expect(overview).toContain('<title>Разом · Net Worth · 05.03.2090 · місяць не завершено: €360 · 3 оцінено, 0 без оцінки</title>');
  expect(overview).toContain('31.01.2090 — 05.03.2090');
  expect(overview).toContain('<title>IBKR і крипто · 05.03.2090 · місяць не завершено: €250</title>');
  expect(overview).toContain('<title>Банки й готівка · 05.03.2090 · місяць не завершено: €110</title>');
  expect(accounts).toContain('<title>05.03.2090 · місяць не завершено: €110</title>');
 });
 it('keeps the current point and its label out of a historical selection',()=>{
  const {overview,accounts}=render('2090-02-28');
  for(const html of [overview,accounts]){
   expect(html).toContain('28.02.2090');expect(html).not.toContain('05.03.2090');expect(html).not.toContain('місяць не завершено');
  }
  expect(overview).toContain('<title>IBKR і крипто · 28.02.2090: €300</title>');
 });
 it('does not mark a completed month or draw a trend from just one point',()=>{
  expect(render('2090-03-31',[...points.slice(0,2),{...points[2],asOf:'2090-03-31',partialMonth:false}]).overview).not.toContain('місяць не завершено');
  expect(render('2090-03-05',[points[2]])).toEqual({overview:'',accounts:''});
 });
});
