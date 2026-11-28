import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatDeclarations} from './support/web-script';

// UIV-01 (owner, 2026-09-29): Поїздки and Покупки are tabs of Бюджет with their own paths.
const app=readFileSync('src/web/app.js','utf8');
const navigation=readFileSync('src/web/navigation.js','utf8').replaceAll('export function ','function ');
const {chapterCurrent,navigationUrl}=runInNewContext(navigation+'\n({chapterCurrent,navigationUrl})',{URLSearchParams}) as {
 chapterCurrent:(chapter:string,page:string)=>string|null;
 navigationUrl:(state:{page:string;period:string})=>string;
};
const line=(start:string)=>app.split('\n').find(l=>l.startsWith(start))!;
function render(page:string,period='2090') {
 const code=[formatDeclarations('esc'),line('function budgetTabs('),line('const addButton=')].join('\n');
 return runInNewContext(code+'\n({tabs:budgetTabs(),trip:addButton("trip","Поїздка"),purchase:addButton("purchase","Покупка")})',{navigationUrl,page,period}) as {tabs:string;trip:string;purchase:string};
}
const links=(html:string)=>[...html.matchAll(/<a id="budget-tab-(\w+)" href="([^"]+)" data-page="(\w+)"([^>]*)>([^<]+)<\/a>/gu)].map(m=>({id:m[1],href:m[2],page:m[3],attrs:m[4],label:m[5]}));
const text=(html:string)=>html.replace(/<[^>]+>/gu,'');

describe('Бюджет tabs',()=>{
 it.each(['budget','events','purchases'])('renders three real links with the period and marks only %s current',page=>{
  const tabs=links(render(page,'2090-01..2090-03').tabs);
  expect(tabs.map(t=>[t.page,t.label,t.href])).toEqual([
   ['budget','Категорії','/budget?period=2090-01..2090-03'],
   ['events','Поїздки','/events?period=2090-01..2090-03'],
   ['purchases','Покупки','/purchases?period=2090-01..2090-03'],
  ]);
  expect(tabs.every(t=>t.id===t.page)).toBe(true);
  expect(tabs.filter(t=>t.attrs.includes('aria-current="page"')).map(t=>t.page)).toEqual([page]);
  expect(tabs.filter(t=>t.attrs.includes('class="active"')).map(t=>t.page)).toEqual([page]);
 });
 it('keeps Бюджет the current header chapter on every tab and no other chapter',()=>{
  expect(['budget','events','purchases'].map(page=>chapterCurrent('budget',page))).toEqual(['page','true','true']);
  for(const page of ['overview','investments','transactions','cash'])expect(chapterCurrent('budget',page)).toBeNull();
  for(const chapter of ['overview','investments','transactions','cash']){
   expect(chapterCurrent(chapter,chapter)).toBe('page');
   for(const page of ['budget','events','purchases'])expect(chapterCurrent(chapter,page)).toBeNull();
  }
 });
 it('keeps the full accessible text of the add actions when the phone layout shows only the plus',()=>{
  const {trip,purchase}=render('events');
  expect(text(trip)).toBe('+ Поїздка');expect(text(purchase)).toBe('+ Покупка');
  expect(trip).toContain('data-new="trip"');expect(purchase).toContain('data-new="purchase"');
  expect(readFileSync('src/web/style.css','utf8')).toContain('.budget-add-label{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%)');
 });
 it('shows the switch on all three pages, also for a period without budget data',()=>{
  expect(app).toContain("return heading('Бюджет',budgetTabs())+periodEmpty();");
  expect(app).toContain("return heading('Бюджет',budgetTabs()+`<div class=\"budget-heading-actions\"");
  expect(app).toContain("heading('Поїздки',budgetTabs()+addButton('trip','Поїздка'))");
  expect(app).toContain("heading(collectionKind==='archived'?'Архів покупок':'Покупки',budgetTabs()+addButton('purchase','Покупка'))");
 });
});
