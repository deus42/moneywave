import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

const source=readFileSync('src/web/app.js','utf8');
const euro=source.split('\n').find(line=>line.startsWith('const euro ='))!;
const block=source.slice(source.indexOf('let budgetYearsData='),source.indexOf('\nfunction ',source.indexOf('function renderBudgetYearComparison(')+10));
const years=[
 {year:2089,plan:18000,monthlyPlan:1500,actual:12000,monthlyActual:1000,variance:-6000,complete:true,coveredMonths:12,categories:[{category:'SYNTHETIC Books',plan:18000,actual:12000}]},
 {year:2090,plan:24000,monthlyPlan:2000,actual:6000,monthlyActual:null,variance:null,complete:false,coveredMonths:3,categories:[{category:'SYNTHETIC Books',plan:24000,actual:6000}]},
 {year:2091,plan:36000,monthlyPlan:3000,actual:null,monthlyActual:null,variance:null,complete:false,coveredMonths:0,categories:[{category:'SYNTHETIC Books',plan:36000,actual:null}]},
 {year:2092,plan:0,monthlyPlan:0,actual:null,monthlyActual:null,variance:null,complete:false,coveredMonths:0,categories:[]},
];
async function render(first=2089,second=2090){
 let summary='';const comparison={innerHTML:''};
 const context={workspace:{revision:1,today:'2090-04-01'},activePanel:{firstYear:first,secondYear:second},
  api:async()=>({revision:1,years}),open:(_title:string,html:string)=>{summary=html;},
  $:(selector:string)=>selector==='#budget-year-comparison'?comparison:{value:String(selector==='#budget-year-first'?first:second)},
  navigation:{remember:()=>{}},amountPrivacy:{refresh:()=>{}},budgetBar:()=>'',signedEuro:(n:number)=>String(n),esc:(s:string)=>s,categoryName:(s:string)=>s};
 await runInNewContext(euro+'\n'+block+'\nshowBudgetYears()',context);
 return {summary,comparison:comparison.innerHTML};
}

describe('annual monthly budget visibility',()=>{
 it('shows the full-year monthly plan even for partial and future years, separately from monthly actual',async()=>{
  const {summary}=await render();
  expect(summary).toContain('Бюджет на місяць');expect(summary).toContain('Витрачено на місяць');
  expect(summary).toContain('class="by-monthly-plan">€15</td>');
  expect(summary).toContain('class="by-monthly-plan">€20</td>');
  expect(summary).toContain('class="by-monthly-plan">€30</td>');
  const partial=summary.split('<strong>2090</strong>')[1].split('</tr>')[0];
  expect(partial).toContain('€20');expect(partial).toMatch(/<td><span class="muted">—<\/span><\/td><td><span class="muted">—<\/span><\/td>$/u);
 });
 it.each([[2089,2089,9],[2089,2090,8],[2090,2091,8]])('aligns both category and total monthly plans for %s and %s',async(first,second,columns)=>{
  const {comparison}=await render(first,second);
  expect(comparison.match(/title="Річний бюджет, поділений на 12"/gu)).toHaveLength(2);
  expect(comparison.match(/class="by-monthly-plan"/gu)).toHaveLength(4);
  expect(comparison).toContain('colspan="3"');expect(comparison).toContain(`col span="${columns-1}"`);
  for(const row of comparison.matchAll(/<tr><th class="by-cat">[\s\S]*?<\/tr>/gu))expect(row[0].match(/<td[ >]/gu)).toHaveLength(columns-1);
  expect(comparison).toContain('Бюджет на місяць — річний бюджет, поділений на 12.');
 });
 it('keeps an unset plan as a dash without NaN or fabricated monthly actuals',async()=>{
  const {summary,comparison}=await render(2091,2092);
  expect(summary).toContain('class="by-monthly-plan"><span class="muted">—</span></td>');
  expect(comparison).toContain('class="by-monthly-plan"><span class="muted">—</span></td>');
  expect(summary+comparison).not.toMatch(/NaN|Infinity/u);
 });
});
