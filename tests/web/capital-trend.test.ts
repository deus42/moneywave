import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

const source=readFileSync('src/web/app.js','utf8');
const declarations=['euro','date','inPeriod','esc'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name}=`)||line.startsWith(`const ${name} =`))).join('\n');
const detail=source.slice(source.indexOf('function capitalPointDate('),source.indexOf('const cryptoValued'));
const trends=source.slice(source.indexOf('function capitalScale('),source.indexOf('function showCapitalTooltip('));
const points=[
 {asOf:'2090-01-31',bankMinor:'10000',bankAccountMinor:'9000',cashMinor:'1000',cashValuedCount:1,bankAccountValuedCount:1,cryptoMinor:'30000',investmentMinor:'35000',knownMinor:'45000',brokerMinor:'5000',valuedCount:4,missingCount:0},
 {asOf:'2090-02-28',bankMinor:'12000',bankAccountMinor:'11000',cashMinor:'1000',cashValuedCount:1,bankAccountValuedCount:1,cryptoMinor:'25000',investmentMinor:'30000',knownMinor:'42000',brokerMinor:'5000',valuedCount:4,missingCount:0},
 {asOf:'2090-03-05',bankMinor:'11000',bankAccountMinor:'10000',cashMinor:'1000',cashValuedCount:1,bankAccountValuedCount:1,cryptoMinor:'20000',investmentMinor:'25000',knownMinor:'36000',brokerMinor:'5000',valuedCount:4,missingCount:0,partialMonth:true},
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
  expect(overview).not.toContain('Поточна оцінка · місяць не завершено');
  expect(overview).toContain('Разом · Net Worth: €360,00');
  expect(overview).toContain('31.01.2090 — 05.03.2090');
  expect(overview).toContain('05.03.2090\nIBKR: €50,00\nКрипто: €200,00\nБанки: €100,00\nГотівка: €10,00\nNet Worth: €360,00');
  for(const field of ['brokerMinor','cryptoMinor','bankAccountMinor','cashMinor'])expect(overview).toContain(`data-capital-series="${field}"`);
  expect(overview).toContain('data-capital-tick="2090-01-31"');
  expect(overview).toContain('data-capital-tick="2090-03-05"');
  expect(accounts).toContain('<title>05.03.2090 · місяць не завершено: €110</title>');
 });
 it('keeps the current point and its label out of a historical selection',()=>{
  const {overview,accounts}=render('2090-02-28');
  for(const html of [overview,accounts]){
   expect(html).toContain('28.02.2090');expect(html).not.toContain('05.03.2090');expect(html).not.toContain('місяць не завершено');
  }
  expect(overview).toContain('28.02.2090\nIBKR: €50,00\nКрипто: €250,00\nБанки: €110,00\nГотівка: €10,00\nNet Worth: €420,00');
 });
 it('does not mark a completed month or draw a trend from just one point',()=>{
  expect(render('2090-03-31',[...points.slice(0,2),{...points[2],asOf:'2090-03-31',partialMonth:false}]).overview).not.toContain('місяць не завершено');
  expect(render('2090-03-05',[points[2]])).toEqual({overview:'',accounts:''});
 });
});

it('places irregular observations on calendar time and leaves unknown components disconnected',()=>{
 const history=[{...points[0],asOf:'2090-01-31'},{...points[1],asOf:'2090-02-01',cryptoMinor:null,cryptoValuedCount:0},{...points[2],asOf:'2090-07-31'}];
 const html=render('2090-07-31',history as typeof points).overview;
 const bank=/data-capital-series="bankAccountMinor" d="([^"]+)"/u.exec(html)![1];
 const middle=Number(/L([\d.]+),/u.exec(bank)![1]);expect(middle).toBeGreaterThan(0);expect(middle).toBeLessThan(1);
 const crypto=/data-capital-series="cryptoMinor" d="([^"]+)"/u.exec(html)![1];
 expect(crypto.match(/M/gu)).toHaveLength(2);expect(crypto).not.toContain('L');
 expect(html).toContain('Крипто: —');
});

it('retains cents in point tooltips and exposes focus targets for arrow navigation',()=>{
 const html=render('2090-02-28',[points[0],{...points[1],brokerMinor:'5123',knownMinor:'42123'}]).overview;
 expect(html).toContain('IBKR: €51,23');expect(html).toContain('Net Worth: €421,23');
 expect(html).not.toContain('style="left:');expect(html).toContain('data-capital-tip=');expect(html).toContain('role="tooltip" hidden');expect(html).toContain('tabindex="0"');
});

it('keeps signed values inside evenly spaced round ticks including zero',()=>{
 for(const values of [[0,0],[12345,56789],[-25432,-123],[-30123,70123],[]]){
  const scale=runInNewContext(trends+';capitalScale(values)',{values}) as {lo:number;hi:number;ticks:number[]};
  expect(scale.lo).toBeLessThanOrEqual(Math.min(0,...values));
  expect(scale.hi).toBeGreaterThanOrEqual(Math.max(0,...values));
  expect(scale.hi).toBeGreaterThan(scale.lo);
  expect(scale.ticks).toContain(0);
  const differences=scale.ticks.slice(1).map((n,i)=>scale.ticks[i]-n);
  expect(new Set(differences).size).toBe(1);
 }
});

it('does not fill through missing observations or replace the original line points',()=>{
 const history=Array.from({length:5},(_,i)=>({...points[0],asOf:`2090-01-0${i+1}`,knownMinor:i===2?null:String((i+1)*10000),valuedCount:i===2?0:4}));
 const html=render('2090-01-05',history as unknown as typeof points).overview;
 const area=/<path class="capital-area"[^>]* d="([^"]+)"/u.exec(html)![1];
 const line=/data-capital-series="knownMinor" d="([^"]+)"/u.exec(html)![1];
 expect(area.match(/M/gu)).toHaveLength(2);expect(area.match(/Z/gu)).toHaveLength(2);
 expect(line.match(/M/gu)).toHaveLength(2);expect(line.match(/L/gu)).toHaveLength(2);
 expect(line).not.toMatch(/[CQ]/u);
 expect(html).toContain('data-capital-y=');
});

it('builds compact tooltip rows from exact values and escapes source text',()=>{
 const html=runInNewContext(declarations+'\n'+trends+';capitalTooltipContent(text,["ibkr","crypto"])',{
  text:'01.01.2090\nIBKR: €51,23\nКрипто: —\nNet Worth: €51,23\n2 оцінено\n<img src=x>',
 }) as string;
 expect(html).toContain('<strong>€51,23</strong>');expect(html).toContain('<strong>—</strong>');
 expect(html).toContain('capital-tip-total');expect(html).not.toContain('<img');expect(html).toContain('&lt;img');
});
