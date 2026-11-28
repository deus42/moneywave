import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatDeclarations} from './support/web-script';
import type {BudgetOutlier,BudgetOutliers} from '@/server/workspace/budget-outliers';

const source=readFileSync('src/web/app.js','utf8'),css=readFileSync('src/web/style.css','utf8');
const declarations=formatDeclarations('esc','shortMonths','infoIcon','infoTip')+'\n'+['euro','date','dateRange'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name} =`))).join('\n');
const renderers=source.slice(source.indexOf('const outlierPulse='),source.indexOf('function budgetSortValue('));
const item=(id='synthetic-large',cohort:BudgetOutlier['cohort']='description'):BudgetOutlier=>({id,date:'2091-01-10',description:'SYNTHETIC <shop>',category:'SYNTHETIC food',provider:'SYNTHETIC bank',amount:24800,typical:7000,excess:17800,ratio:248/70,cohort,sampleCount:12,monthCount:3,partialHistory:false,from:'2090-10-01',to:'2090-12-04',history:Array.from({length:8},(_,i)=>({id:`synthetic-history-${i}`,date:`2090-12-0${i+1}`,amount:7000}))});
function fixture(data:BudgetOutliers,expanded=false){
 let detail='';
 const functions=runInNewContext(declarations+'\n'+renderers+'\n({budgetOutlierList,showBudgetOutlier})',{
   view:{budgetOutliers:data},budgetOutliersExpanded:expanded,categoryName:(s:string)=>s,prettyProvider:(s:string)=>s,displayName:(o:{description:string})=>o.description,
   categoryTile:()=>'<span class="SYNTHETIC-tile"></span>',open:(_title:string,html:string)=>{detail=html;},
 }) as {budgetOutlierList:()=>string;showBudgetOutlier:(id:string)=>void};
 return {list:functions.budgetOutlierList,show:(id:string)=>{functions.showBudgetOutlier(id);return detail;}};
}

describe('individual expense presentation',()=>{
 it('shows five actual payments, expands the remaining identities and escapes descriptions',()=>{
   const items=Array.from({length:7},(_,i)=>item(`synthetic-${i}`)),data={items,considered:10,comparable:8,insufficient:2};
   const short=fixture(data).list(),expanded=fixture(data,true).list();
   expect(short.match(/data-outlier=/gu)).toHaveLength(5);expect(expanded.match(/data-outlier=/gu)).toHaveLength(7);
   expect(short).toContain('Показати всі 7 оплат');expect(short).toContain('aria-expanded="false"');expect(expanded).toContain('aria-expanded="true"');
   expect(short).toContain('SYNTHETIC &lt;shop&gt;');expect(short).not.toContain('<shop>');expect(short).toContain('Перевірено 8 з 10 оплат; для 2 замало історії');
   // UIP-04: a row shows the payment, its context and the usual amount; the ratio and cohort stay in the detail.
   expect(short).toContain('зазвичай €70,00');expect(short).not.toMatch(/з таким описом|Велика оплата|раза/u);expect(short).not.toMatch(/data-category=|ol-dot|Ріст категорії/u);
 });
 it('explains the description cohort and normal range and links the payment plus history',()=>{
   const o={...item(),normalUpTo:15000},t=fixture({items:[o],considered:1,comparable:1,insufficient:0});
   const detail=t.show(o.id);
   expect(detail).toContain('Оплати з таким самим описом');expect(detail).toContain('12 оплат за 3 місяці');
   expect(detail).toContain('Звичні оплати цієї категорії — до <span data-private>€150,00</span>');
   expect(detail).toContain('1 жов 2090 – 4 гру 2090');expect(detail).toContain('SYNTHETIC &lt;shop&gt;');
   expect(detail.match(/data-row=/gu)).toHaveLength(9);expect(detail).toContain('data-row="synthetic-large"');
   expect(detail).toContain('Відкрити операцію');expect(detail).not.toContain('Бюджет категорії');
 });
 it('distinguishes a first-time category comparison and masks its stricter threshold',()=>{
   const o={...item('synthetic-first','category'),reviewAbove:20000},t=fixture({items:[o],considered:1,comparable:1,insufficient:0});
   const list=t.list(),detail=t.show(o.id);
   expect(list).not.toContain('з таким описом');
   expect(detail).toContain('Окремі попередні оплати цієї категорії в тій самій валюті');
   expect(detail).toContain('поріг — <span data-private>€200,00</span>');
   expect(detail).not.toMatch(/не суму|не гарантує|може бути запланованою/u);
   expect(detail).not.toContain('Оплати з таким самим описом');
   expect(detail.match(/data-row=/gu)).toHaveLength(9);expect(detail).toContain('data-row="synthetic-first"');
 });
 it.each([
   [{items:[],considered:0,comparable:0,insufficient:0},'Немає зіставних витрат'],
   [{items:[],considered:8,comparable:0,insufficient:8},'Замало попередніх оплат'],
   [{items:[],considered:8,comparable:6,insufficient:2},'серед порівняних не знайдено'],
 ] as const)('distinguishes empty and unsupported history', (data,label)=>{
   const html=fixture({...data,items:[]}).list();expect(html).toContain(label);expect(html).not.toContain('data-outlier=');
 });
 it('has no invented fallback payment when a finding is absent',()=>{
   expect(fixture({items:[],considered:1,comparable:1,insufficient:0}).show('synthetic-absent')).toContain('Знахідка більше недоступна');
 });
 it('states limited history explicitly for a signal based on three monthly payments',()=>{
   const o={...item(),sampleCount:3,history:item().history.slice(-3)},t=fixture({items:[o],considered:1,comparable:1,insufficient:0});
   const detail=t.show(o.id);
   expect(detail).toContain('3 оплати за 3 місяці');expect(detail).toContain('Останні 3 оплати');
   expect(detail).toContain('Історія поки невелика — перевір контекст цієї оплати');
   expect(fixture({items:[item()],considered:1,comparable:1,insufficient:0}).show(o.id)).not.toContain('Історія поки невелика');
 });
 it('describes partial coverage without claiming complete monthly history',()=>{
   const o={...item('synthetic-partial','category'),partialHistory:true},t=fixture({items:[o],considered:1,comparable:1,insufficient:0});
   expect(t.list()).toContain('Перевірено 1 з 1 оплат');expect(t.list()).not.toContain('повних місяців');
   const detail=t.show(o.id);
   expect(detail).toContain('Історія має неповні місяці; порівнюємо лише відомі оплати');
   expect(detail).not.toContain('за 3 повні місяці');
   expect(fixture({items:[item()],considered:1,comparable:1,insufficient:0}).show('synthetic-large')).not.toContain('Історія має неповні місяці');
 });
 it('protects financial ratios and charts and uses the existing record navigation',()=>{
   const o=item(),t=fixture({items:[o],considered:1,comparable:1,insufficient:0});
   expect(t.list()).not.toContain('раза');expect(t.show(o.id)).toContain('<span data-private>3,5 раза</span>');
   expect(css).toContain('.amounts-hidden .ol-chart,.amounts-hidden .ol-detail-chart{visibility:hidden}');
   expect(source).toContain("budgetOutlier:()=>showBudgetOutlier(p.id)");expect(source).toContain("'budget','budgetOutlier'");
   expect(source).toContain('budgetOutliersExpanded=false');expect(source).toContain("type:'budgetOutlier',id:b.dataset.outlier");
 });
 it('marks only flagged individual operations and opens their explanations',()=>{
   const renderer=source.slice(source.indexOf('function rowTags('),source.indexOf("/** A row's tile"))+source.slice(source.indexOf('function transactionList('),source.indexOf('/** Full category context'));
   const html=runInNewContext(declarations+'\n'+renderer+"\ntransactionList(rows,[{id:'synthetic-large'}])",{
     workspace:{purchaseLinkAudit:null,state:{collections:[]}},displayName:(r:{description:string})=>r.description,accountLabel:(r:{provider:string})=>r.provider,
     category:'',rows:[{id:'synthetic-large',date:'2091-01-10',description:'SYNTHETIC large',provider:'SYNTHETIC bank',eur:24800},{id:'synthetic-normal',date:'2091-01-10',description:'SYNTHETIC normal',provider:'SYNTHETIC bank',eur:7000}],
     bulkSelectable:()=>false,selectedTxIds:new Set(),rowTile:()=>'',rowTone:()=>'',nativeAmount:()=>null,operationPurchaseLinks:()=>'',cashflowRow:()=>true,rowCategoryLabel:()=>'',prettyProvider:(s:string)=>s,transactionDayLabel:(s:string)=>s,
   }) as string;
   expect(html.match(/data-outlier=/gu)).toHaveLength(1);expect(html).toContain('data-outlier="synthetic-large"');expect(html).not.toContain('data-outlier="synthetic-normal"');
 });
});
