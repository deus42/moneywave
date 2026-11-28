import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatDeclarations,webExports,formatScript} from './support/web-script';

// UIN-07 (owner, 2026-09-30): the purchase page in the trip page's grammar, reports in words. Synthetic values only.
const source=readFileSync('src/web/app.js','utf8');
// UIP-12: showMonthly draws its chart through monthly-chart.js; without a page element the chart is skipped.
const monthlyChart=webExports<Record<string,unknown>>('monthly-chart.js',['monthlySeries','rateText','mountMonthlyChart'],{Intl,BigInt});
const declaration=(name:string)=>source.split('\n').find(line=>line.startsWith(`const ${name} =`)||line.startsWith(`const ${name}=`))!;
const slice=(from:string,to:string)=>{const a=source.indexOf(from),b=source.indexOf(to);if(a<0||b<0)throw new Error(`missing ${from} or ${to}`);return source.slice(a,b);};
const plain=(value:string)=>value.replace(/[  ]/gu,' ');
type Row={id:string;date:string;eur:number;description:string;provider:string;currency?:string;splitParentId?:string};
const purchase=(extra:Record<string,unknown>={})=>({id:'synthetic-buy',kind:'purchase',name:'SYNTHETIC ноутбук',start:'2090-03-05',end:'2090-03-05',budget:200000,note:'',rowIds:['p1'],
 purchaseDetails:{category:'Техніка',items:[{id:'i1',name:'SYNTHETIC ноутбук',category:'Техніка',classification:'source',sourceTitle:'SYNTHETIC ноутбук 14',quantity:1,displayedUnitPrice:185000}],sources:[{kind:'workbook',label:'SYNTHETIC таблиця',reference:'syn-ref',amounts:[{label:'Total',eur:189900}]}]},...extra});
function render(c:Record<string,unknown>,rows:Row[],status='matched',extra:Record<string,unknown>={}){
 const net=rows.reduce((n,r)=>n+r.eur,0),paid=rows.filter(r=>r.eur>0).reduce((n,r)=>n+r.eur,0);
 const code=formatDeclarations('esc','shortMonths','fullMonths','providerNames','prettyProvider')+'\n'+['euro','date','dateRange','paymentDate','tripDates','shareBar','pencilIcon','linkIcon'].map(declaration).join('\n')+'\n'
  +slice('function purchaseLinkInfo(','function operationPurchaseLinks(')+slice('function purchaseReference(','function purchaseItemsEdit(')+slice('/** Two cards of a trip or event','function collections(kind) {')+'\npurchasePage(c)';
 return plain(runInNewContext(code,{c,Intl,workspace:{purchaseLinkAudit:{links:{[String(c.id)]:{status,reason:status==='unmatched'?'no_transaction':null,transactionCount:rows.length,amountVerified:true}}}},
  totals:()=>({net,paid,recovered:paid-net,count:rows.length,rows,types:[]}),purchaseRowMoney:(r:Row)=>'€'+(r.eur/100).toFixed(2).replace('.',','),purchaseMoney:(t:Record<string,number>,k:string)=>'€'+(t[k]/100).toFixed(2),nativeAmount:()=>'',
  heading:(title:string,action:string)=>`<h1>${title}</h1>${action}`,budgetTabs:()=>'<nav class="budget-tabs"></nav>',...extra}) as string);
}
describe('purchase page (UIN-07)',()=>{
 it('is a page of the Покупки tab with its actions, spending card, items card and budget card',()=>{
  const html=render(purchase(),[{id:'p1',date:'2090-03-05',eur:189900,description:'SYNTHETIC оплата',provider:'wise'}]);
  expect(html).toContain('<h1>SYNTHETIC ноутбук</h1><nav class="budget-tabs"></nav><div class="trip-actions">');
  expect(html).toContain('data-trip-settings="synthetic-buy" aria-label="Редагувати"');
  // UIP-08: bank payments link from the purchase page as from a trip, between «Редагувати» and «+ Оплата».
  expect(html).toMatch(/aria-label="Редагувати">[\s\S]*?<button type="button" class="chip trip-edit" data-link-payments="synthetic-buy" aria-label="Прив’язати оплату"><svg[\s\S]*?<span>Прив’язати оплату<\/span><\/button><button type="button" class="button budget-add" data-payment="synthetic-buy">/u);expect(html).toMatch(/class="button budget-add" data-payment="synthetic-buy">\+<span class="budget-add-label"> Оплата<\/span>/u);
  expect(html).toContain('<h2 id="purchase-title">SYNTHETIC ноутбук</h2><span>5 бер 2090 · Техніка</span>');
  expect(html).toContain('<strong data-private><span class="ov-currency">€</span>1 899</strong>');
  expect(html).toContain('<button type="button" class="trip-pay" data-row="p1"><i class="ov-dot k-b0" aria-hidden="true"></i><span class="trip-pay-name">SYNTHETIC оплата<small>5 бер 2090 · Wise</small></span><strong class="">€1899,00</strong></button>');
  expect(html).toContain('<section class="ov-card mw-purchase-items"><section class="purchase-items"><h2 title="Ціни товарів наведені з джерела.');
  expect(html).toContain('<h2 id="trip-budget-title">Бюджет покупки</h2></div>');expect(html).toContain('<div class="trip-accent"><span><b>Лишилось</b><small>5% бюджету</small></span><strong>€101</strong></div>');
  // Matched evidence needs no flag.
  expect(html).not.toContain('mw-flag');
 });
 it('flags evidence that needs attention with its reason as the title, and falls back to the source amount without payments',()=>{
  const html=render(purchase({budget:null,rowIds:[],referenceAmount:189900}),[],'unmatched');
  expect(html).toMatch(/<span class="mw-flag" title="Без транзакції Банківську оплату ще не прив’язано\.">без транзакції<\/span>/u);
  expect(html).toContain('<strong data-private><span class="ov-currency">€</span>1 899</strong><span class="mw-of">за джерелом</span>');
  expect(html).toContain('<p class="empty-inline">Оплати ще не прив’язані</p>');
  expect(html).toContain('<span>не задано</span></div><button type="button" class="chip" data-trip-settings="synthetic-buy" data-focus-budget>Додати бюджет</button>');
 });
 it('lists additional payments, keeping deposits and others’ payments marked as outside',()=>{
  const html=render(purchase({payments:[{id:'x1',date:'2090-03-06',eur:5000,description:'SYNTHETIC доставка'},{id:'x2',date:'2090-03-07',eur:3000,description:'SYNTHETIC застава',disposition:'deposit'}]}),[]);
  expect(html).toContain('class="trip-pay" data-payment="synthetic-buy" data-payment-id="x1"');expect(html).toContain('6 бер 2090 · власна оплата');
  expect(html).toContain('class="trip-pay is-outside" data-payment="synthetic-buy" data-payment-id="x2"');expect(html).toContain('7 бер 2090 · депозит');
 });
 it('opens a purchase as a page of its tab; the collection form puts fields and payments in two cards',()=>{
  expect(source).toContain("if(c)await navigate({page:c.kind==='purchase'?'purchases':'events',openCollection:c.id});");
  expect(source).toContain("const purchase=kind==='purchase'&&openCollection?workspace.state.collections.find(c=>c.id===openCollection&&c.kind==='purchase'):null;if(purchase)return purchasePage(purchase);");
  expect(source).not.toContain('function purchaseView(');
  expect(source).toMatch(/<form id="collection-form" data-id="\$\{esc\(c\.id\)\}" data-reference="\$\{c\.referenceAmount\?\?''\}"><div class="mw-form-main">/u);
  expect(source).toMatch(/\(довідково\)\.<\/p>`:''\}<div class="form-actions">.*<\/div><\/div><div class="mw-form-side">\$\{c\.manualPayment\?/u);
 });
});

describe('reports in words (UIN-07)',()=>{
 function monthly(months:Record<string,unknown>[]){
  const html:string[]=[];
  runInNewContext(formatScript+'\n'+['euro','paymentDate','date','dateRange'].map(declaration).join('\n')+'\n'+slice('function showMonthly(','function showCosts(')+'\nshowMonthly()',{Intl,BigInt,view:{months},monthSpending:()=>100,open:(_t:string,body:string)=>html.push(body),...monthlyChart,detailPage:null});
  return plain(html[0]);
 }
 it('names months in words and prints a note shared by every month once, in its column heading',()=>{
  const all=monthly([{month:'2090-01',income:520000,tax:1,bank:1,fx:null},{month:'2090-02',income:520000,tax:1,bank:1,fx:null}]);
  expect(all).toContain('<td>Січень 2090</td>');expect(all).toContain('<td>Лютий 2090</td>');expect(all).not.toContain('<td>2090-01</td>');
  // UIP-01: a note shared by every month moves into the heading's tooltip; a single month keeps its own short note.
  expect(all.match(/Курсову різницю ще не оцінено/gu)?.length).toBeGreaterThan(0);expect(all).toContain('<th>Податки й комісії<button type="button" class="mw-tip"');expect(all).not.toContain('курсова різниця не оцінена');expect(all).toContain('<th>Не витрачено</th>');
  const mixed=monthly([{month:'2090-01',income:1,tax:1,bank:1,fx:null},{month:'2090-02',income:1,tax:1,bank:1,fx:5}]);
  expect(mixed.match(/курсова різниця не оцінена/gu)).toHaveLength(1);expect(mixed).toContain('<th>Податки й комісії</th>');
 });
 it('shows edit reasons in words, with the internal code only as a title',()=>{
  const block=slice('async function showHistory(','function paymentList(');
  expect(block).toContain("wave_history_projection:'Оновлення історії хвиль'");
  expect(block).toContain("<span title=\"${esc(r.action)}\">${esc(labels[r.action]??'Службове оновлення даних')}");
  expect(source).toContain("events:'До поїздок'");expect(source).not.toContain("'До подій'");
 });
});
