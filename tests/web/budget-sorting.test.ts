import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatDeclarations} from './support/web-script';

const source=readFileSync('src/web/app.js','utf8');
const helpers=source.slice(source.indexOf('function budgetSortValue('),source.indexOf('function selectedCollections('));
const declarations=formatDeclarations('esc')+'\n'+['euro'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name} =`))).join('\n');
const rows=[{category:'SYNTHETIC Б',actual:30000,plan:60000},{category:'SYNTHETIC А',actual:20000,plan:10000},{category:'SYNTHETIC В',actual:40000,plan:0}];
function context(key='spent',direction='desc'){
 return {rows:structuredClone(rows),budgetSort:key,budgetSortDirection:direction,period:'2090',view:{months:[{},{}],categories:rows,refunds:500,net:89500},previous:{net:80000,categories:[{category:rows[0].category,actual:40000},{category:rows[1].category,actual:10000}]},categoryName:(c:string)=>c,
 heading:()=>'',budgetTabs:()=>'',budgetSummary:()=>'',budgetBar:()=>'',budgetDifference:()=>'',budgetMonthlyCell:()=>'<td></td>',budgetComparisonLabel:()=>'Порівняння',periodIcon:()=>'',pencilIcon:'',signedEuro:(v:number)=>String(v),categoryTile:()=>'<span class="mw-cat" aria-hidden="true"></span>'};
}
function sort(key:string,direction='desc',extra:Record<string,unknown>={}){
 return runInNewContext(declarations+'\n'+helpers+'\nrows.sort(compareBudgetRows).map(c=>c.category)',{...context(key,direction),...extra}) as string[];
}
describe('budget column sorting',()=>{
 it.each([
  ['name',['В','Б','А'],['А','Б','В']],
  ['spent',['В','Б','А'],['А','Б','В']],
  ['usage',['А','Б','В'],['Б','А','В']],
  ['plan',['Б','А','В'],['А','Б','В']],
  // UIP-04: the column reads «Лишилось» (budget − spent), so the most left comes first in descending order.
  ['difference',['Б','А','В'],['А','Б','В']],
  ['comparison',['В','А','Б'],['Б','А','В']],
 ])('sorts %s in both directions with missing limits last',(key,desc,asc)=>{
  expect(sort(key as string)).toEqual((desc as string[]).map(c=>'SYNTHETIC '+c));
  expect(sort(key as string,'asc')).toEqual((asc as string[]).map(c=>'SYNTHETIC '+c));
 });
 it('uses current category names, deterministic ties and unavailable comparisons without inventing values',()=>{
  expect(sort('name','asc',{categoryName:(c:string)=>c===rows[2].category?'0':c})[0]).toBe(rows[2].category);
  for(const direction of ['asc','desc'])expect(sort('comparison',direction,{previous:null})).toEqual([rows[1].category,rows[0].category,rows[2].category]);
  expect(rows[0].category).toBe('SYNTHETIC Б');
 });
 it('renders accessible headings and keeps refunds and totals outside every sorted order',()=>{
  for(const key of ['name','spent','usage','plan','difference','comparison']){
   const html=runInNewContext(declarations+'\n'+helpers+'\nbudget()',context(key)) as string;
   expect(html.match(/data-budget-sort=/gu)).toHaveLength(6);
   expect(html.match(/aria-sort="descending"/gu)).toHaveLength(1);
   expect(html).toContain('type="button" class="bg-sort"');
   // No filters; the only list is the phone sort (design pass, 2026-10-23).
   expect(html).not.toMatch(/data-budget-filter/u);expect(html.match(/<select/gu)).toEqual(['<select']);expect(html).toContain('<select class="bg-sort-select"');
   expect(html.indexOf('class="bg-refund"')).toBeGreaterThan(html.lastIndexOf('data-category='));
   expect(html).toContain('<tfoot><tr><th class="bg-name">Разом</th>');
  }
 });
 it('returns to default spending order when a full-history period hides comparison',()=>{
  const result=runInNewContext(declarations+'\n'+helpers+'\nconst html=budget();({html,budgetSort,budgetSortDirection})',{...context('comparison','asc'),period:'all'});
  expect(result.budgetSort).toBe('spent');
  expect(result.budgetSortDirection).toBe('desc');
  expect(result.html).not.toContain('data-budget-sort="comparison"');
 });
});
