import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

type Row={id:string;provider:string;date:string;description:string;group:string;eur:number;excluded?:boolean;splitParent?:boolean;reportingScope?:string};
const source=readFileSync('src/web/app.js','utf8');
const declarations=['esc','providerNames','prettyProvider'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name}=`)||line.startsWith(`const ${name} =`))).join('\n');
const renderer=source.slice(source.indexOf('function transactions()'),source.indexOf('function cashMoney('));
const row=(id:string,provider:string,extra:Partial<Row>={}):Row=>({id,provider,date:'2090-02-01',description:'SYNTHETIC item',group:'SYNTHETIC books',eur:100,...extra});
function render(rows:Row[],filters:Record<string,unknown>={}){
 let visible:Row[]=[];
 const html=runInNewContext(declarations+'\n'+renderer+'\ntransactions()',{
  allRows:()=>rows,workspace:{report:{rows}},view:{refunds:50},category:'',query:'',transactionProvider:'',transactionStatus:'all',transactionLimit:80,
  inPeriod:(date:string)=>date.startsWith('2090-02'),cashflowRow:(r:Row)=>!r.excluded&&r.reportingScope!=='purchase_only',rowOperationType:(r:Row)=>r.excluded?'excluded':'expense',
  displayName:(r:Row)=>r.description,bankText:()=>null,heading:()=>'',transactionFilterToggle:()=>'',transactionFiltersOpen:false,transactionContext:()=>'',categoryBlocks:()=>'',categoryOptions:()=>'',subscriptionTable:()=>'',euro:(v:number)=>String(v),transactionList:(selected:Row[])=>{visible=selected;return '<div>SYNTHETIC rows</div>';},...filters,
 }) as string;
 return {html,ids:visible.map(r=>r.id)};
}

describe('bank/source operation filter',()=>{
 it('finds another bank before pagination while retaining every bank by default',()=>{
  const rows=[...Array.from({length:85},(_,i)=>row(`synthetic-new-${i}`,'privatbank',{date:'2090-02-20'})),row('synthetic-old','revolut')];
  expect(render(rows).ids).toHaveLength(80);
  const result=render(rows,{transactionProvider:'revolut'});
  expect(result.ids).toEqual(['synthetic-old']);
  expect(result.html).toContain('value="revolut" selected>Revolut</option>');
  expect(result.html).toContain('<strong>100</strong>');
  expect(result.html).not.toContain('transaction-adjustment');
  expect(rows).toHaveLength(86);
 });
 it('combines exact bank identity with period, category, type and search',()=>{
  const rows=[row('synthetic-match','wise'),row('synthetic-other-bank','revolut',{description:'SYNTHETIC wise payment'}),row('synthetic-period','wise',{date:'2090-01-01'}),row('synthetic-category','wise',{group:'SYNTHETIC food'}),row('synthetic-excluded','wise',{excluded:true}),row('synthetic-description','wise',{description:'Elsewhere'})];
  expect(render(rows,{transactionProvider:'wise',category:'SYNTHETIC books',transactionStatus:'expenses',query:'synthetic'}).ids).toEqual(['synthetic-match']);
 });
 it('keeps bank choices available across periods and filters without inventing operations for position-only banks',()=>{
  const {html,ids}=render([row('synthetic-history','revolut',{date:'2089-01-01'}),row('synthetic-cash','Готівка EUR'),row('synthetic-trip','trip-only',{reportingScope:'trip_only'}),row('synthetic-parent','parent-only',{splitParent:true})],{transactionProvider:'revolut',query:'no match'});
  expect(ids).toEqual([]);
  expect(html).toContain('value="revolut" selected');
  expect(html).toContain('value="Готівка EUR"');
  expect(html).not.toContain('value="trip-only"');
  expect(html).not.toContain('value="parent-only"');
  expect(html).toContain('Зміни період або скинь фільтри.');
 });
 it('searches both the displayed bank name and original provider code',()=>{
  const rows=[row('synthetic-privat','privatbank'),row('synthetic-revolut','revolut')];
  for(const query of ['ПриватБанк','PRIVATBANK'])expect(render(rows,{query}).ids).toEqual(['synthetic-privat']);
 });
 it('retains the all-bank legacy refund adjustment but never assigns it to a bank or cash source',()=>{
  const rows=[row('synthetic-bank','revolut'),row('synthetic-refund','revolut',{eur:-20}),row('synthetic-cash','Готівка EUR',{eur:200}),row('synthetic-excluded','revolut',{eur:999,excluded:true})];
  expect(render(rows).html).toContain('<strong>230</strong>');
  expect(render(rows).html).toContain('transaction-adjustment');
  expect(render(rows,{transactionProvider:'revolut'}).html).toContain('<strong>80</strong>');
  expect(render(rows,{transactionProvider:'Готівка EUR'}).html).toContain('<strong>200</strong>');
 });
});
