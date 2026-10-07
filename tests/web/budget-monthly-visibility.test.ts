import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {changeState,initialState,reportSchema,summary} from '@/server/workspace/model';

const source=readFileSync('src/web/app.js','utf8');
const euro=source.split('\n').find(line=>line.startsWith('const euro ='))!;
const renderers=source.slice(source.indexOf('function budgetSummary('),source.indexOf('function budgetChanges('));
const report=reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-03-31',generatedAt:'2090-04-01'},ledgerDigest:'synthetic',sources:[],rows:[],collections:[],plan:{'SYNTHETIC Books':10000},
 months:['2090-01','2090-03'].map(month=>({month,income:0,tax:0,bank:0,grossSpending:0,netSpending:0,partial:false}))});
const state=changeState(report,initialState(report),{action:'budget',revision:0,category:'SYNTHETIC Books',from:'2090-03',amount:30000});
function render(period:string,cell=false,plan?:number){
 const view=summary(report,state,period,'2090-04-01');
 return runInNewContext(euro+'\n'+renderers+`\n${cell?'budgetMonthlyCell(plan)':'budgetSummary()'}`,{
  view,plan:plan??view.categories[0].plan,budgetPeriodRange:()=>view.availableRange,date:(v:string)=>v,budgetBar:()=>'',infoTip:(text:string)=>`<i data-tip="${text}"></i>`,
 }) as string;
}

describe('monthly budget visibility',()=>{
 it('shows the effective selected-month plan without an average or duplicate period amount',()=>{
  expect(render('2090-03')).toContain('Бюджет на місяць');
  expect(render('2090-03')).not.toContain('Середній');
  expect(render('2090-03',true)).toContain('>€300</span>');
  expect(render('2090-03',true)).not.toContain('title=');
  expect(render('2090-01',true)).toContain('>€100</span>');
 });
 it.each(['all','2090','2090-01..2090-03'])('labels the average for %s using only months included in the protected plan',period=>{
  const html=render(period);
  // UIP-01: one title; the averaging rule moves into the title's tooltip.
  expect(html).toContain('Бюджет на місяць');expect(html).not.toContain('Середній');
  // UIP-04: the monthly plan is a fact of the summary card.
  expect(html).toContain('<h2 id="bg-month-title">Бюджет на місяць</h2><i data-tip="Сума бюджетів за 2 міс., поділена на 2"></i></div><strong class="mw-kpi-value" data-private><span class="ov-currency">€</span>200</strong>');
  expect(html).toContain('data-tip="Сума бюджетів за 2 міс., поділена на 2"');
  const cell=render(period,true);
  // UIP-04: the cell shows the period budget; the monthly average is its title.
  expect(cell).toContain('<span class="bg-limit-label">Бюджет</span>');
  expect(cell).toContain('>€400</span>');
  expect(cell).toContain('title="€200 на місяць"');
  expect(cell).not.toContain('за період');
 });
 it('renders a filtered total from its own plan without changing the monthly denominator',()=>{
  expect(render('all',true,20000)).toContain('>€200</span>');
  expect(render('all',true,20000)).toContain('title="€100 на місяць"');
 });
 it('keeps an unset category budget distinct from spending',()=>{
  expect(render('2090-03',true,0)).toContain('class="bg-monthly-value">—</span>');
  expect(render('all',true,0)).not.toMatch(/NaN|Infinity/u);
 });
});
