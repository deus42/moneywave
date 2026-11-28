import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatDeclarations} from './support/web-script';

// UIV-04 (owner, 2026-09-29): trip cards with a budget bar, and a trip as a page of the Поїздки tab. Synthetic values only.
const source=readFileSync('src/web/app.js','utf8');
const declaration=(name:string)=>source.split('\n').find(line=>line.startsWith(`const ${name} =`)||line.startsWith(`const ${name}=`))!;
const helpers=source.slice(source.indexOf('const purchasesWord='),source.indexOf('function collectionFilters('));
const pages=source.slice(source.indexOf('/** Two cards of a trip or event'),source.indexOf('function collections(kind) {'));
type Row={id:string;date:string;eur:number;description:string;provider:string;spendingType?:string;purchaseValue:{eur:number;estimated:boolean}};
type Payment={id:string;date:string;eur:number;description:string;payer?:string;payerName?:string;disposition?:string};
type Trip={id:string;kind:string;name:string;start:string;end:string;budget:number|null;note:string;coverageNote?:string;dateLabel?:string;payments?:Payment[]};
type Totals={net:number;paid:number;recovered:number;count:number;bankNet:number;types:{type:string;eur:number}[];rows:Row[]};
const row=(id:string,date:string,eur:number,spendingType:string,price=eur,estimated=false):Row=>({id,date,eur,description:`SYNTHETIC ${id}`,provider:'wise',spendingType,purchaseValue:{eur:price,estimated}});
const trip=(extra:Partial<Trip>={}):Trip=>({id:'synthetic-trip',kind:'trip',name:'SYNTHETIC місто',start:'2090-05-09',end:'2090-05-16',budget:180000,note:'',...extra});
function evaluate(expression:string,totals:Totals,extra:object={}) {
 const code=formatDeclarations('esc','shortMonths','fullMonths','providerNames','prettyProvider')+'\n'+['euro','date','dateRange','paymentDate','tripTypes','tripDates','pencilIcon'].map(declaration).join('\n')+'\n'+helpers+pages+'\n'+expression;
 // Number formatting uses no-break spaces; the assertions read them as plain spaces.
 return (runInNewContext(code,{Intl,totals:()=>totals,view:{currentCapital:{asOf:'2090-09-28'}},heading:(title:string,action:string)=>`<h1>${title}</h1>${action}`,budgetTabs:()=>'<nav class="budget-tabs"></nav>',...extra}) as string).replace(/[\u00a0\u202f]/gu,' ');
}
const spending:Totals={net:108800,paid:111300,recovered:2500,count:4,bankNet:110100,
 types:[{type:'lodging',eur:61000},{type:'transport',eur:37000},{type:'food',eur:10800}],
 rows:[row('hotel','2090-05-09',62300,'lodging',61000),row('flight','2090-03-02',39500,'transport'),row('refund','2090-05-20',-2500,'transport'),row('dinner','2090-05-11',10800,'food',10800,true)]};
const none:Totals={net:0,paid:0,recovered:0,count:0,bankNet:0,types:[],rows:[]};

describe('trip card',()=>{
 const card=(c:Trip,totals:Totals)=>evaluate('tripCard(c)',totals,{c});
 it('shows spending against the trip budget with a bar that turns red when exceeded',()=>{
  const within=card(trip(),spending);
  expect(within).toContain('data-collection="synthetic-trip"');expect(within).toContain('<strong>€1 088</strong>');expect(within).toContain('<small class="">із €1 800</small>');
  expect(within).toMatch(/<svg class="trip-bar" [^>]*>.*<rect class="trip-bar-fill" width="60\.44"/u);
  const over=card(trip({budget:60000}),spending);
  expect(over).toContain('<small class="red">із €600</small>');expect(over).toMatch(/<svg class="trip-bar is-over" [^>]*>.*width="100\.00"/u);
 });
 it('marks a trip that has not started, keeps partial coverage visible and draws no bar without a budget',()=>{
  const planned=card(trip({start:'2090-10-17',end:'2090-10-19',budget:40000,coverageNote:'SYNTHETIC частина'}),none);
  expect(planned).toContain('<em>заплановано</em>');expect(planned).toContain('<strong>—</strong>');expect(planned).toContain(' · Частина витрат');expect(planned).toContain('width="0.00"');
  const open=card(trip({budget:null}),spending);
  expect(open).not.toContain('заплановано');expect(open).not.toContain('trip-bar');expect(open).not.toContain('із €');
 });
});

describe('trip page',()=>{
 const cards=(c:Trip,totals:Totals)=>evaluate('tripCards(c)',totals,{c});
 it('lists own payments at the purchase price so that they add up to the headline',()=>{
  const html=cards(trip(),spending);
  expect(html).toContain('<h2 id="trip-title">SYNTHETIC місто</h2><span>9 тра 2090 – 16 тра 2090 · 8 днів</span>');
  expect(html).toContain('<strong data-private><span class="ov-currency">€</span>1 088</strong>');
  const lines=[...html.matchAll(/class="trip-pay" data-row="(\w+)"><i class="ov-dot (k-b\d)"[^>]*><\/i><span class="trip-pay-name">[^<]*<small>([^<]*)<\/small><\/span><strong class="(\w*)">([^<]+)<\/strong>/gu)].map(m=>m.slice(1));
  expect(lines).toEqual([
   ['flight','k-b1','2 бер 2090 · Wise','','€395,00'],
   ['hotel','k-b0','9 тра 2090 · Wise','','€610,00'],
   ['dinner','k-b2','11 тра 2090 · Wise · історична оцінка','','€108,00'],
   ['refund','k-b1','20 тра 2090 · Wise','green','−€25,00'],
  ]);
  expect(61000+39500-2500+10800).toBe(spending.net);
  // Shares of the positive spending, largest first, in the payments' colours.
  expect([...html.matchAll(/<div><span><i class="ov-dot (k-b\d)" aria-hidden="true"><\/i>([^<]+)<\/span><strong>([^<]+)<\/strong><\/div>/gu)].slice(0,3).map(m=>m.slice(1))).toEqual([['k-b0','Проживання','56%'],['k-b1','Транспорт','34%'],['k-b2','Їжа й ресторани','10%']]);
  expect(html.match(/<rect class="k-b\d"/gu)).toHaveLength(3);
 });
 it('states paid, refunded and the bank estimate only when they add information',()=>{
  const html=cards(trip(),spending);
  expect(html).toContain('<div><dt>Сплачено</dt><dd class="">€1 113,00</dd></div><div><dt>Повернуто</dt><dd class="green">€25,00</dd></div><div><dt>За списаннями банку</dt><dd class="">€1 101,00</dd></div>');
  const plain=cards(trip(),{...spending,recovered:0,paid:108800,bankNet:108800});
  expect(plain).not.toContain('trip-facts');
 });
 it('keeps payments by others and deposits outside the spending and editable',()=>{
  const html=cards(trip({payments:[{id:'friend',date:'2090-05-10',eur:12000,description:'SYNTHETIC вечеря',payer:'other',payerName:'SYNTHETIC друг'},{id:'deposit',date:'2090-05-09',eur:30000,description:'SYNTHETIC депозит',disposition:'deposit'},{id:'own',date:'2090-05-12',eur:500,description:'SYNTHETIC власна'}]}),spending);
  expect([...html.matchAll(/class="trip-pay is-outside" data-payment="synthetic-trip" data-payment-id="(\w+)">.*?<small>([^<]*)<\/small><\/span><strong>([^<]+)<\/strong>/gu)].map(m=>m.slice(1))).toEqual([
   ['friend','10 тра 2090 · SYNTHETIC друг · поза витратами','€120,00'],['deposit','9 тра 2090 · депозит · поза витратами','€300,00']]);
 });
 it('shows the budget with the spent share and the remainder, or the excess in red',()=>{
  const within=cards(trip(),spending);
  expect(within).toContain('<h2 id="trip-budget-title">Бюджет поїздки</h2></div>');
  expect(within).toContain('<strong data-private><span class="ov-currency">€</span>1 800</strong>');
  expect(within).toContain('Витрачено</span><strong>60%</strong>');expect(within).toContain('Лишилось</span><strong>40%</strong>');
  expect(within).toContain('<div class="trip-accent"><span><b>Лишилось</b><small>40% бюджету</small></span><strong>€712</strong></div>');
  const over=cards(trip({budget:100000}),spending);
  expect(over).toContain('<div class="trip-accent is-over"><span><b>Понад бюджет</b><small>9% бюджету</small></span><strong>€88</strong></div>');
  expect(over).toContain('class="trip-bar is-over"');
 });
 it('offers to add a budget, keeps notes and uses the debit for an event',()=>{
  const open=cards(trip({budget:null,note:'SYNTHETIC нотатка',coverageNote:'SYNTHETIC покриття'}),spending);
  expect(open).toContain('<span>не задано</span>');expect(open).toContain('data-trip-settings="synthetic-trip" data-focus-budget>Додати бюджет</button>');
  expect(open).toContain('<div class="trip-note"><span>Частина витрат</span><p>SYNTHETIC покриття</p></div><div class="trip-note"><span>Нотатки</span><p>SYNTHETIC нотатка</p></div>');
  const event=cards(trip({kind:'event',dateLabel:'SYNTHETIC свято'}),spending);
  expect(event).toContain('Бюджет події');expect(event).toContain('<span>SYNTHETIC свято</span>');
  expect(event).toContain('<strong class="">€623,00</strong>');expect(event).not.toContain('історична оцінка');expect(event).not.toContain('За списаннями банку');
  expect(cards(trip(),none)).toContain('Оплат ще немає.');
  expect(cards(trip({start:'2090-05-09',end:'2090-05-09'}),spending)).toContain('9 тра 2090 · 1 день');
 });
 it('keeps the Бюджет tabs and offers edit and add-payment beside them',()=>{
  const html=evaluate('tripPage(c)',spending,{c:trip()});
  expect(html).toContain('<h1>SYNTHETIC місто</h1><nav class="budget-tabs"></nav><div class="trip-actions">');
  expect(html).toContain('class="chip trip-edit" data-trip-settings="synthetic-trip" aria-label="Редагувати">');
  expect(html).toMatch(/class="button budget-add" data-link-payments="synthetic-trip">\+<span class="budget-add-label"> Прив’язати оплату<\/span>/u);
 });
});

describe('open trip in tab memory',()=>{
 it('travels with navigation snapshots but never enters the URL',()=>{
  expect(source).toMatch(/function captureNavigation\(\)\{return \{[^}]*openCollection,/u);
  expect(source).toMatch(/const navigationDefaults=\{[^}]*openCollection:'',/u);
  const navigation=readFileSync('src/web/navigation.js','utf8');
  expect(navigation).not.toContain('openCollection');
 });
});

describe('trip dates (COL-01, QA 2026-10-07)',()=>{
 const line=source.split('\n').find(l=>l.startsWith('function collectionDates('))!;
 const {collectionDates}=runInNewContext(line+'\n({collectionDates})',{}) as {collectionDates:(form:object)=>void};
 const form=(start:string,end:string)=>{const messages:string[]=[];const f={elements:{start:{value:start},end:{value:end,min:'',setCustomValidity:(m:string)=>messages.push(m)}}};return {f,messages};};
 it('marks an end before the start on the field before sending, and keeps the picker from offering earlier days',()=>{
  const reversed=form('2090-08-10','2090-08-01');collectionDates(reversed.f);
  expect(reversed.f.elements.end.min).toBe('2090-08-10');expect(reversed.messages).toEqual(['Дата завершення раніше за початок. Вибери пізнішу дату.']);
  for(const [start,end] of [['2090-08-01','2090-08-01'],['2090-08-01','2090-08-05'],['','2090-08-05'],['2090-08-01','']]){const ok=form(start,end);collectionDates(ok.f);expect(ok.messages).toEqual(['']);}
  expect(source).toContain('<input name="end" type="date" value="${c.end}" min="${c.start}" required>');
  expect(source).toContain("['start','end'].includes(event.target.name)){collectionDates(event.target.form);");
 });
});
