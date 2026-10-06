import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

const source=readFileSync('src/web/category-insights.js','utf8').replaceAll('export function','function');
const ui=runInNewContext(source+'\n({renderCategoryComparison,renderCategoryInsights})') as {
 renderCategoryComparison:(data:unknown,format:unknown)=>string;
 renderCategoryInsights:(data:unknown,format:unknown)=>string;
};
const money=(c:number,d=0)=>'€'+(c/100).toFixed(d),format={money,title:'SYNTHETIC period',inline:true};
const months=[{month:'2026-05',actual:42100,plan:40000,excess:2100,status:'complete',edge:false},{month:'2026-06',actual:0,plan:0,excess:0,status:'complete',edge:false},{month:'2026-07',actual:null,plan:null,excess:null,status:'missing',edge:false},{month:'2026-08',actual:43200,plan:50000,excess:0,status:'complete',edge:false},{month:'2026-09',actual:50650,plan:50000,excess:650,status:'complete',edge:false},{month:'2026-10',actual:6500,plan:50000,excess:0,status:'partial',edge:false}];
const data={period:'2026-10',months,top:{items:[{rowId:'synthetic-child',rowIds:['synthetic-child'],description:'SYNTHETIC <payment>',date:'2026-10-03',provider:'SYNTHETIC',amount:6500,split:true,findings:[{id:'synthetic-child'}]}],count:4,remaining:1000,partial:true}};
describe('category insights presentation',()=>{
 it('starts phone disclosures collapsed, retains precise facts, rounded ticks and historical excess caps without inline styles',()=>{
  const html=ui.renderCategoryInsights(data,format);
  expect(html).toContain('ci-blocks ci-inline');expect(html.match(/<details[^>]*>/gu)).toHaveLength(2);
  expect(html.match(/<details[^>]* open/gu)).toBeNull();expect(html).toContain('€600');expect(html).not.toContain('€600.00');
  expect(html.match(/class="ci-cap"/gu)).toHaveLength(2);expect(html).toContain('€65.00');expect(html).toContain('€10.00');
  expect(html).toContain('SYNTHETIC &lt;payment&gt;');expect(html).toContain('data-ci-row="synthetic-child"');expect(html).toContain('data-outlier="synthetic-child"');
  expect(html).toContain('частка категорії');expect(html).toContain('aria-pressed="true"');expect(html).toContain('неповні дані');
  expect(html).not.toMatch(/style=|data-period=|data-row=/u);
  const side=ui.renderCategoryInsights(data,{...format,inline:false});
  expect(side).not.toContain('<details');expect(side.match(/<section class="ci-block/gu)).toHaveLength(2);
 });
 it('labels same-day known-payment windows, zero bases and every named tied account without inventing a percentage',()=>{
  const comparison={available:true,basis:'known_payments',current:{from:'2026-10-01',to:'2026-10-03',actual:6500},previous:{from:'2026-09-01',to:'2026-09-03',actual:0},delta:6500,percent:null,
    limiters:['SYNTHETIC A','SYNTHETIC B'].map(name=>({provider:'SYNTHETIC bank',name,currency:'EUR',multiple:true,through:'2026-10-03'}))};
  const html=ui.renderCategoryComparison(comparison,{money});
  expect(html).toContain('1–3 жовт. проти 1–3 вер.');expect(html).toContain('повнота виписок не підтверджена');
  expect(html).toContain('SYNTHETIC A');expect(html).toContain('SYNTHETIC B');expect(html).toContain('href="/accounts"');expect(html).not.toContain('%');
  const unavailable=ui.renderCategoryComparison({available:false,reason:'account_scope_unknown',limiters:[]},{money});
  expect(unavailable).toContain('<strong>—</strong>');expect(unavailable).toContain('не підтверджено, що звіт охоплює всі рахунки');
  expect(ui.renderCategoryComparison({available:false,reason:'monthly_only'},{money})).toBe('');
 });
 it('drops months before the first data, keeps inner gaps and defaults to the latest month with data',()=>{
  const lead=[{month:'2026-03',actual:null,plan:null,excess:null,status:'missing',edge:false},{month:'2026-04',actual:null,plan:40000,excess:null,status:'missing',edge:false},...months];
  const html=ui.renderCategoryInsights({...data,months:lead},format);
  expect(html).not.toContain('data-ci-month="2026-03"');expect(html).not.toContain('data-ci-month="2026-04"');
  expect(html).toContain('data-ci-month="2026-07"');expect(html).toContain('>Тра</span>');expect(html).not.toContain('трав.</span>');
  const selected=html.match(/data-ci-month="([^"]+)" aria-pressed="true"/u)?.[1];
  expect(selected).toBe([...months].reverse().find(p=>p.actual!==null)?.month);
 });
 it('shows missing data and preserves a useful failure/empty state',()=>{
  const html=ui.renderCategoryInsights({...data,top:{items:[],count:0,remaining:0}},format);
  expect(html).toContain('даних немає');expect(html).toContain('не задано');expect(html).toContain('Підтверджених оплат');
  expect(ui.renderCategoryInsights({error:'SYNTHETIC failure'},format)).toContain('Операції залишаються доступними');
 });
});
