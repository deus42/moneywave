import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatDeclarations} from './support/web-script';

// UIV-04 (owner, 2026-09-29): purchases by year with a budget-style summary, and filters that list only what exists.
const source=readFileSync('src/web/app.js','utf8');
const declaration=(name:string)=>source.split('\n').find(line=>line.startsWith(`const ${name} =`)||line.startsWith(`const ${name}=`))!;
const code=formatDeclarations('esc','shortMonths')+'\n'+['euro','date','dateRange'].map(declaration).join('\n')+'\n'+source.slice(source.indexOf('function selectedCollections('),source.indexOf('const txDayFormat='));
type Item={name:string;sourceTitle:string;category:string};
type Purchase={id:string;kind:string;name:string;start:string;end:string;budget:number|null;note:string;season?:boolean;archived?:boolean;coverageNote?:string;purchaseDetails?:{category:string;paidInCash?:boolean;items:Item[]}};
const purchase=(id:string,start:string,extra:Partial<Purchase>={}):Purchase=>({id,kind:'purchase',name:`SYNTHETIC ${id}`,start,end:start,budget:null,note:'',...extra});
const items=(...names:string[])=>({category:'SYNTHETIC',items:names.map(name=>({name,sourceTitle:name,category:'SYNTHETIC'}))});
const collections:Purchase[]=[
 purchase('bike','2090-06-03',{purchaseDetails:items('SYNTHETIC велосипед','SYNTHETIC замок')}),
 purchase('laptop','2090-04-14',{budget:200000}),
 purchase('sofa','2089-10-22',{budget:100000}),
 purchase('coffee','2089-03-11',{coverageNote:'SYNTHETIC частина'}),
 purchase('gift','2089-12-20',{season:true}),
 purchase('old','2088-01-05',{archived:true}),
 {...purchase('trip','2090-02-01'),kind:'trip'},{...purchase('event','2090-03-01'),kind:'event',season:true},
];
const spent:Record<string,{net:number;count:number;recovered:number}>={bike:{net:74000,count:1,recovered:0},laptop:{net:189900,count:2,recovered:1500},sofa:{net:112000,count:1,recovered:0},coffee:{net:0,count:0,recovered:0},gift:{net:4600,count:1,recovered:0},old:{net:9900,count:1,recovered:0}};
const statuses:Record<string,string>={bike:'matched',laptop:'matched',sofa:'matched',coffee:'review',gift:'unmatched',old:'matched'};
function run(expression:string,{filter='all',query='',list=collections,period='all'}={}) {
 return (runInNewContext(code+'\n'+expression,{Intl,workspace:{state:{collections:list}},view:{range:{from:'2088-01-01',to:'2090-12-31'},categories:[],currentCapital:{asOf:'2090-09-28'}},
  collectionKind:filter==='season'?'all':filter,seasonOnly:filter==='season',collectionQuery:query,period,allCollections:false,page:'purchases',inPeriod:()=>true,
  purchaseLinkInfo:(c:Purchase)=>({status:statuses[c.id]??'matched'}),totals:(c:Purchase)=>({...(spent[c.id]??{net:0,count:0,recovered:0}),rows:[]}),purchaseReference:(c:Purchase)=>c.id==='coffee'?46000:null,
  budgetPeriodRange:()=>({from:'2088-01-01',to:'2090-12-31'}),categoryName:(value:string)=>value,budgetBar:({plan,actual}:{plan:number;actual:number})=>`<bar ${actual}/${plan}>`,
  heading:(title:string,action:string)=>`<h1>${title}</h1>${action}`,budgetTabs:()=>'',addButton:()=>''}) as string);
}
const text=(html:string)=>html.replace(/[  ]/gu,' ');

describe('collection filters',()=>{
 const filters=(kind:string,options={})=>JSON.parse(run(`JSON.stringify(collectionFilters(${JSON.stringify(kind)}).map(f=>[f.value,f.count,f.active]))`,options)) as [string,number,boolean][];
 it('counts purchases by status within the period and offers only the statuses that exist',()=>{
  expect(filters('purchase')).toEqual([['all',5,true],['matched',3,false],['unmatched',1,false],['review',1,false],['season',1,false],['archived',1,false]]);
  // The chosen filter stays listed when the search leaves it empty; the search narrows every count.
  expect(filters('purchase',{filter:'review',query:'bike'})).toEqual([['all',1,false],['review',0,true]]);
 });
 it('renders purchase chips with counts and the review chip apart',()=>{
  const html=run('collectionToolbar("purchase")');
  expect([...html.matchAll(/<button type="button" class="col-chip( is-review)?" data-collection-filter="(\w+)" aria-pressed="(\w+)">([^<]+)<b>(\d+)<\/b>/gu)].map(m=>m.slice(1))).toEqual([
   [undefined,'all','true','Усі','5'],[undefined,'matched','false','З транзакцією','3'],[undefined,'unmatched','false','Без транзакції','1'],[' is-review','review','false','Потребує звірки','1'],[undefined,'season','false','Святкові','1'],[undefined,'archived','false','Архів','1']]);
  expect(html).not.toContain('<select');expect(html).not.toContain('Сплачено готівкою');
 });
 it('hides a filter that would not narrow the list, but always offers the archive',()=>{
  const same=collections.filter(c=>['bike','laptop'].includes(c.id));
  expect(run('collectionToolbar("purchase")',{list:same})).not.toContain('col-chip');
  expect(run('collectionToolbar("purchase")',{list:[...same,collections.find(c=>c.id==='old')!]})).toContain('data-collection-filter="archived"');
  expect(run('collectionToolbar("purchase")',{list:[collections.find(c=>c.id==='old')!]})).toContain('data-collection-filter="archived"');
 });
 it('offers trip kinds as a switch only when there is a choice',()=>{
  expect(filters('trip')).toEqual([['all',2,true],['trip',1,false],['event',1,false],['season',1,false]]);
  const html=run('collectionToolbar("trip")');
  expect([...html.matchAll(/data-collection-filter="(\w+)" aria-pressed="(\w+)">([^<]+)</gu)].map(m=>m.slice(1))).toEqual([['all','true','Усі'],['trip','false','Поїздки'],['event','false','Події'],['season','false','Святкові']]);
  expect(html).toContain('class="capital-modes col-switch"');
  expect(run('collectionToolbar("trip")',{list:collections.filter(c=>c.id==='trip')})).not.toContain('data-collection-filter');
  // Several trips, some seasonal: the kind that matches every trip is not offered, the narrower one is.
  const seasonal=[{...collections.find(c=>c.id==='trip')!,id:'first'},{...collections.find(c=>c.id==='trip')!,id:'second',season:true}];
  expect(filters('trip',{list:seasonal})).toEqual([['all',2,true],['season',1,false]]);
 });
});

describe('purchase list',()=>{
 it('groups purchases by year with the spending of each year and of the list',()=>{
  const html=text(run('collections("purchase")'));
  expect(html).toContain('<span class="bg-kicker">Великі покупки</span><div class="bg-total"><strong>€3 805</strong><span>із €3 000 · бюджет у 2 із 5</span></div>');
  expect(html).toContain('<p class="bg-coverage">5 покупок · 1 січ 2088 – 31 гру 2090</p>');
  expect([...html.matchAll(/<div class="col-year"><h2>(\d{4})<\/h2><strong>([^<]+)<\/strong><\/div><div class="buy-list">(.*?)<\/div><\/section>/gu)].map(m=>[m[1],m[2],[...m[3].matchAll(/data-collection="(\w+)"/gu)].map(x=>x[1])])).toEqual([
   ['2090','€2 639',['bike','laptop']],['2089','€1 166',['gift','sofa','coffee']]]);
 });
 it('shows a row\'s items, budget and refunds, and a status only where evidence needs attention',()=>{
  const html=text(run('collections("purchase")')),row=(id:string)=>html.match(new RegExp(`data-collection="${id}">(.*?)</button>`,'u'))![1];
  expect(row('bike')).toBe('<span class="buy-date">03.06</span><span class="buy-name"><b>SYNTHETIC bike</b><small>SYNTHETIC велосипед · SYNTHETIC замок</small></span><span class="buy-value"><strong>€740</strong></span>');
  expect(row('laptop')).toContain('<strong>€1 899</strong><small>повернуто €15</small><small class="">із €2 000</small>');
  expect(row('sofa')).toContain('<small class="red">із €1 000</small>');
  // No linked payment: the source amount is shown as such and stays out of every total.
  expect(row('coffee')).toContain('<small>Частина витрат</small>');
  expect(row('coffee')).toContain('<strong>€460</strong><small>за джерелом</small><small class="cash-amber">потребує звірки</small>');
  expect(row('gift')).toContain('<small class="cash-amber">без транзакції</small>');
  expect(html.match(/cash-amber/gu)).toHaveLength(2);
 });
 it('adds the remaining budget when every listed purchase has one, and opens the archive across periods',()=>{
  const budgeted=text(run('collections("purchase")',{list:collections.filter(c=>['laptop','sofa'].includes(c.id))}));
  expect(budgeted).toContain('<strong>€3 019</strong><span>із €3 000</span></div><bar 301900/300000>');
  expect(budgeted).toContain('<span class="bg-kicker">Понад бюджет</span><div class="bg-total"><strong class="red">€19</strong>');
  const archive=text(run('collections("purchase")',{filter:'archived',period:'2090-09'}));
  expect(archive).toContain('<h1>Архів покупок</h1>');expect(archive).toContain('<span class="bg-kicker">Архів покупок</span>');
  expect([...archive.matchAll(/class="buy-row" data-collection="(\w+)"/gu)].map(m=>m[1])).toEqual(['old']);
  expect(archive).toContain('<p class="bg-coverage">1 покупка · ');
 });
 it('keeps the source-amount note for cash-only purchases and an empty state with a reset',()=>{
  const cash=run('collections("purchase")',{list:[purchase('cash','2090-01-02',{purchaseDetails:{...items('SYNTHETIC річ'),paidInCash:true}})]});
  expect(cash).toContain('Сплачено готівкою · суми за джерелом');expect(cash).not.toContain('bg-summary');
  const empty=run('collections("purchase")',{query:'SYNTHETIC nothing'});
  expect(empty).toContain('Нічого не знайдено');expect(empty).toContain('data-action="resetCollectionFilters"');expect(empty).not.toContain('bg-summary');
 });
});
