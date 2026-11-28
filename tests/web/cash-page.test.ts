import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatScript,webScript} from './support/web-script';

// CSH-05 (owner, 2026-10-05): Готівка — month-end balances as the truth, regular and one-off cash expenses outside the
// budget, and each month's flow under the balance line. Synthetic values only.
type Flow={change:string;in:string;out:string;recorded:string;unrecorded:string};
type Point={period:string;minor:string;origin:'workbook'|'owner';entryId:string|null;flow:Flow|null};
type Observation={accountId:string|null;currency:string;period:string;amountMinor:string|null;conflicting:boolean;origin?:string;entryId?:string|null;
 changeMinor:string|null;inMinor:string|null;outMinor:string|null;recordedMinor:string|null;unrecordedMinor:string|null};
type Series={id:string;type:string;stack?:string;data:(number|null)[];xAxisIndex:number;yAxisIndex:number;markPoint?:{data:{coord:[number,number];label:{show:boolean;formatter?:string}}[]}};
type Option={grid:object[];xAxis:{data:string[];axisLabel:{show?:boolean;formatter?:(period:string)=>string}}[];yAxis:{axisLabel:{show?:boolean;formatter:(value:number)=>string}}[];
 series:Series[];tooltip:{formatter:(params:{dataIndex:number}[])=>string}};
const chartSource=webScript('cash-chart.js');
const chart=runInNewContext(chartSource+'\n({cashAmount,cashPoints,flowParts,presentParts,cashTooltip,cashAnnouncement,cashChartOption})',{Intl,BigInt}) as {
 cashAmount:(minor:string,currency:string,options?:{digits?:number;signed?:boolean})=>string;
 cashPoints:(observations:Observation[],currency:string)=>Point[];
 flowParts:(flow:Flow|null)=>Record<string,bigint>|null;
 presentParts:(points:Point[])=>{label:string;keys:string[]}[];
 cashTooltip:(point:Point,currency:string,masked?:boolean)=>string;
 cashAnnouncement:(point:Point,currency:string,masked?:boolean)=>string;
 cashChartOption:(input:{points:Point[];currency:string;masked?:boolean;width?:number;animation?:boolean;onPoint?:(index:number)=>void})=>Option;
};
const flowOf=(change:string,inMinor:string,out:string,recorded:string,unrecorded:string)=>({changeMinor:change,inMinor,outMinor:out,recordedMinor:recorded,unrecordedMinor:unrecorded});
const noFlow={changeMinor:null,inMinor:null,outMinor:null,recordedMinor:null,unrecordedMinor:null};
const observation=(period:string,amountMinor:string|null,flow:Partial<Observation>=noFlow,extra:Partial<Observation>={}):Observation=>({accountId:'synthetic-cash',currency:'EUR',period,amountMinor,conflicting:amountMinor===null,origin:'workbook',entryId:null,...noFlow,...flow,...extra});
const plain=(text:string)=>text.replace(/[\u00a0\u202f]/gu,' ');

describe('cash history chart',()=>{
 it('prints native amounts exactly, with the sign after the number',()=>{
  expect(plain(chart.cashAmount('267096','EUR'))).toBe('2 670,96 €');
  expect(plain(chart.cashAmount('-1964','USD',{signed:true}))).toBe('−19,64 $');
  expect(plain(chart.cashAmount('87983','EUR',{signed:true}))).toBe('+879,83 €');
  expect(plain(chart.cashAmount('468848','UAH',{digits:0}))).toBe('4 688 ₴');
 });
 it('keeps one point per observed month, adds accounts of the currency and their flows, and leaves conflicting months out',()=>{
  const points=chart.cashPoints([
   observation('2090-03','30000',flowOf('-500','1000','0','400','-1100'),{origin:'owner',entryId:'synthetic-owner'}),observation('2090-01','10000'),observation('2090-02',null),
   observation('2090-01','2500',noFlow,{accountId:'synthetic-second'}),observation('2090-01','99999',noFlow,{currency:'USD'}),
   observation('2090-03','5000',flowOf('100','0','-200','0','300'),{accountId:'synthetic-second'}),
  ],'EUR');
  expect(points).toEqual([
   {period:'2090-01',minor:'12500',origin:'workbook',entryId:null,flow:null},
   {period:'2090-03',minor:'35000',origin:'owner',entryId:'synthetic-owner',flow:{change:'-400',in:'1000',out:'-200',recorded:'400',unrecorded:'-800'}}]);
  // A month whose accounts do not all have a flow shows none.
  expect(chart.cashPoints([observation('2090-02','1',flowOf('1','0','0','0','1')),observation('2090-02','1',noFlow,{accountId:'synthetic-second'})],'EUR')[0].flow).toBeNull();
 });
 it('splits a flow into signed parts and lists the parts present for the legend',()=>{
  expect(chart.flowParts({change:'-400',in:'1000',out:'-200',recorded:'400',unrecorded:'-800'})).toEqual({in:1000n,unrecordedIn:0n,out:-200n,recorded:-400n,unrecordedOut:-800n});
  expect(chart.flowParts(null)).toBeNull();
  const point=(flow:Flow|null):Point=>({period:'2090-01',minor:'1',origin:'workbook',entryId:null,flow});
  expect(chart.presentParts([point({change:'0',in:'0',out:'0',recorded:'305',unrecorded:'305'}),point(null)])).toEqual([{label:'Без запису',keys:['unrecordedIn']},{label:'Витрати',keys:['recorded']}]);
  expect(chart.presentParts([point({change:'0',in:'10',out:'-10',recorded:'0',unrecorded:'5'}),point({change:'-5',in:'0',out:'0',recorded:'0',unrecorded:'-5'})]).map(l=>[l.label,l.keys])).toEqual([
   ['З рахунків',['in']],['Без запису',['unrecordedIn','unrecordedOut']],['На рахунки',['out']]]);
 });
 it('draws the balance line over same-month flow bars and keeps exact values in the tooltip and announcement',()=>{
  const points:Point[]=[{period:'2089-12',minor:'200000',origin:'workbook',entryId:null,flow:null},
   {period:'2090-01',minor:'190000',origin:'workbook',entryId:null,flow:{change:'-10000',in:'0',out:'-5000',recorded:'4000',unrecorded:'-1000'}},
   {period:'2090-02',minor:'275700',origin:'owner',entryId:'synthetic-owner',flow:{change:'85700',in:'80000',out:'0',recorded:'4000',unrecorded:'9700'}}];
  const seen:number[]=[],option=chart.cashChartOption({points,currency:'EUR',onPoint:index=>seen.push(index)});
  expect(option.grid).toHaveLength(2);expect(option.xAxis.map(a=>a.axisLabel.show!==false)).toEqual([false,true]);
  expect(option.series[0]).toMatchObject({id:'cash',type:'line',data:[2000,1900,2757],xAxisIndex:0});
  expect(option.series.slice(1).map(s=>[s.id,s.stack,s.xAxisIndex,s.data])).toEqual([
   ['in','flow',1,[null,null,800]],['unrecordedIn','flow',1,[null,null,97]],['out','flow',1,[null,-50,null]],['recorded','flow',1,[null,-40,-40]],['unrecordedOut','flow',1,[null,-10,null]]]);
  expect(option.xAxis[1].data.map(option.xAxis[1].axisLabel.formatter!)).toEqual(['Гру','{year|2090}','Лют']);
  expect(plain(option.yAxis[0].axisLabel.formatter(3000))).toBe('€3k');
  // The latest value keeps its halo and tag; no unexplained markers remain.
  expect(option.series[0].markPoint!.data.map(m=>m.label.show?plain(m.label.formatter!):null)).toEqual([null,'2 757 €']);
  const tip=plain(option.tooltip.formatter([{dataIndex:1}]));
  expect(tip).toContain('Січень 2090</div><div class="capital-tip-row"><span>Залишок <small>з таблиці</small></span><strong>1 900,00 €</strong></div><div class="capital-tip-row"><span>Зміна</span><strong>−100,00 €</strong></div>');
  expect(tip).toContain('<span><i class="cash-tip-dot is-out"></i>На рахунки</span><strong>−50,00 €</strong>');
  expect(tip).toContain('<i class="cash-tip-dot is-recorded"></i>Витрати</span><strong>−40,00 €</strong>');
  expect(tip).toContain('<i class="cash-tip-dot is-unrecordedOut"></i>Без запису</span><strong>−10,00 €</strong>');
  expect(tip).not.toContain('З рахунків');
  expect(plain(option.tooltip.formatter([{dataIndex:0}]))).not.toContain('Зміна');expect(seen).toEqual([1,0]);
  expect(plain(chart.cashAnnouncement(points[2],'EUR'))).toBe('Лютий 2090: залишок 2 757,00 € (внесено вручну); зміна +857,00 €; з рахунків +800,00 €; без запису +97,00 €; витрати −40,00 €');
  expect(plain(chart.cashAnnouncement(points[0],'EUR'))).toBe('Грудень 2089: залишок 2 000,00 € (з таблиці)');
  // Without any flow the chart is the balance line alone.
  const single=chart.cashChartOption({points:points.slice(0,1),currency:'EUR'});
  expect(single.grid).toHaveLength(1);expect(single.series).toHaveLength(1);
 });
 it('hides every amount when amounts are masked',()=>{
  const points:Point[]=[{period:'2090-01',minor:'190000',origin:'workbook',entryId:null,flow:{change:'-10000',in:'0',out:'0',recorded:'4000',unrecorded:'-6000'}},{period:'2090-02',minor:'275700',origin:'workbook',entryId:null,flow:null}];
  const option=chart.cashChartOption({points,currency:'USD',masked:true});
  expect(option.yAxis[0].axisLabel.formatter(1000)).toBe('****');expect(option.yAxis[1].axisLabel.show).toBe(false);
  expect(option.series[0].markPoint!.data.filter(m=>m.label.show).map(m=>m.label.formatter)).toEqual(['****']);
  expect(option.tooltip.formatter([{dataIndex:0}]).match(/<strong>[^<]*<\/strong>/gu)).toEqual(['<strong>****</strong>','<strong>****</strong>','<strong>****</strong>','<strong>****</strong>']);
  expect(chart.cashAnnouncement(points[0],'USD',true)).toBe('Січень 2090: залишок **** (з таблиці); зміна ****; витрати ****; без запису ****');
 });
});

describe('cash page',()=>{
 const app=readFileSync('src/web/app.js','utf8');
 const declaration=(name:string)=>app.split('\n').find(line=>line.startsWith(`const ${name} =`)||line.startsWith(`const ${name}=`))!;
 const section=app.slice(app.indexOf('function cashMonth('),app.indexOf('function categoryKeys('));
 // The chart module keeps its own helpers; only the functions the page uses are shared with it.
 const code=`const {cashAmount,cashPoints,presentParts,cashRunRate}=(()=>{${chartSource}\nreturn {cashAmount,cashPoints,presentParts,cashRunRate};})();\n`+formatScript+'\n'+['euro','date','rowOperationType','recordedCash'].map(declaration).join('\n')+'\n'+section+'\ncash()';
 type Position={type:string;accountId:string;currency:string;nativeMinor:string|null;reportMinor:string|null;precision:string;observedAt:string|null;status:string;manualEvidence?:{amountMinor:string|null;origin?:string}|null};
 const position=(currency:string,nativeMinor:string|null,reportMinor:string|null,extra:Partial<Position>={}):Position=>({type:'cash',accountId:`synthetic-${currency.toLowerCase()}`,currency,nativeMinor,reportMinor,precision:'month',observedAt:'2090-08',status:'known',manualEvidence:{amountMinor:nativeMinor},...extra});
 const expense=(n:number,date:string,currency='EUR')=>({id:`cash:synthetic-${n}`,date,eur:1000+n,nativeMinor:String(-(1000+n)*(currency==='EUR'?1:40)),currency,group:'SYNTHETIC група',description:n%2?`SYNTHETIC витрата ${n}`:'SYNTHETIC група',
  source:'manual_cash_expense',reportingScope:'cashflow',operationType:'expense'});
 const occurrence=(month:string)=>({id:`cash-recurring:synthetic-gym:${month}`,date:`${month}-03`,eur:4000,group:'SYNTHETIC спорт',description:'SYNTHETIC зал',source:'manual_cash_recurring',reportingScope:'cashflow',operationType:'expense'});
 const gym={id:'synthetic-gym',accountId:'synthetic-eur',currency:'EUR',amountMinor:4000,category:'SYNTHETIC спорт',description:'SYNTHETIC зал',startDate:'2090-08-03',endMonth:null};
 function render({positions=[position('EUR','267096','267100',{manualEvidence:{amountMinor:'271096'}}),position('USD','58734','50500'),position('UAH','468848','9800')] as Position[],
  rows=[1,2,3,4,5,6,7].map(n=>expense(n,`2090-09-${String(n).padStart(2,'0')}`,n===7?'UAH':'EUR')) as object[],recurring=[] as object[],
  history=[observation('2090-07','200000'),observation('2090-08','275700',flowOf('75700','80000','0','4000','-300')),observation('2090-08','60000',noFlow,{currency:'USD'})],cashCurrency='',asOf='2090-09-28'}={}){
  return plain(runInNewContext(code.replace("let cashCurrency='';",`let cashCurrency=${JSON.stringify(cashCurrency)};`),{Intl,BigInt,period:'2090',
   view:{currentCapital:{asOf,positions},range:{from:'2090-01-01',to:'2090-12-31'}},workspace:{cashHistory:history,state:{cashRecurring:recurring}},
   allRows:()=>rows,inPeriod:(value:string)=>value.startsWith('2090'),rowCategoryLabel:(r:{group:string})=>r.group,categoryName:(c:string)=>c,
   rowTile:()=>'<span class="mw-cat tx-tile is-small" aria-hidden="true"></span>',heading:(title:string)=>`<h1>${title}</h1>`,cashToday:()=>asOf}) as string);
 }
 it('shows current cash by currency with its month basis, parts for several currencies and no cumulative gap',()=>{
  const html=render();
  expect(html).toContain('<h2 id="cash-now-title">Готівка</h2><span>на 28 вер 2090</span></div><button type="button" class="button outline cash-new" data-action="cashBalance">Оновити залишок</button>');
  expect(html).toContain('<strong data-private><span class="ov-currency">€</span>3 274</strong>');
  // UIP-07: each wallet is one row with its currency, own balance, EUR value and share; no separate share tiles.
  expect([...html.matchAll(/<span class="cash-wallet-name">([^<]+)<\/span><span class="cash-native" data-private>[^<]+<\/span><strong>[^<]+<\/strong><span class="cash-share">([^<]*)<\/span>/gu)].map(m=>m.slice(1))).toEqual([['Євро','82%'],['Долар','15%'],['Гривня','3%']]);
  expect(html).not.toContain('class="cash-parts"');
  expect(html.match(/<rect class="k-b\d"/gu)).toHaveLength(3);
  expect(html).not.toContain('не пояснено');
  // EUR has records after the August balance; USD is exactly the August balance.
  expect(html).toContain('<div class="cash-wallet" title="Залишок за серпень 2090 і записами після · з таблиці">');
  // UIP-07: the basis stays in the wallet's title instead of a line under each balance.
  expect(html).toContain('<span class="cash-native" data-private>2 670,96 €</span>');expect(html).toContain('<span class="cash-native" data-private>587,34 $</span>');
  expect(html).not.toContain('<small>за серпень 2090');
  // A single currency needs no parts or bar.
  const single=render({positions:[position('EUR','550000','550000',{manualEvidence:{amountMinor:'550000',origin:'owner'}})]});
  expect(single).not.toContain('class="cash-parts"');expect(single).not.toContain('class="cash-stack"');
  expect(single).toContain('title="Залишок за серпень 2090 · внесено вручну"');
 });
 it('asks for the last ended month when a wallet with month history lacks it',()=>{
  const html=render({positions:[position('EUR','550000','550000',{observedAt:'2090-07'})]});
  expect(html).toContain('<div class="cash-missing-list"><button type="button" class="link cash-missing" data-action="cashBalance" data-cash-account="synthetic-eur" data-cash-period="2090-08">Залишок за серпень 2090 не внесено</button></div>');
  // Another wallet that is up to date adds no currency to the prompt.
  expect(render({positions:[position('EUR','550000','550000',{observedAt:'2090-07'}),position('USD','1','1')]})).toContain('>Залишок за серпень 2090 не внесено</button>');
  // On the last day of September, September itself has ended.
  expect(render({positions:[position('EUR','550000','550000')],asOf:'2090-09-30'})).toContain('data-cash-period="2090-09">Залишок за вересень 2090 не внесено</button>');
  expect(render({positions:[position('EUR','550000','550000',{observedAt:'2090-08'})],asOf:'2090-09-15'})).not.toContain('cash-missing"');
  const several=render({positions:[position('EUR','1','1',{observedAt:'2090-07'}),position('USD','1','1',{observedAt:'2090-07'})],asOf:'2090-09-15'});
  expect(several).toContain('Залишок за серпень 2090 · EUR не внесено');expect(several).toContain('Залишок за серпень 2090 · USD не внесено');
 });
 it('keeps conflicts, unvalued wallets and an empty account list explicit',()=>{
  const html=render({positions:[position('EUR','-500','-500',{status:'conflict',precision:'day',observedAt:'2090-09-02T10:00:00Z'}),position('USD','58734',null,{status:'missing_rate'}),position('UAH',null,null,{observedAt:null,precision:'day',status:'missing_balance'})]});
  expect(html).toContain('<small class="cash-amber">потребує звірки</small>');expect(html).toContain('<small>частина без оцінки</small>');
  expect(html).toContain('title="Залишок за записаними рухами"');expect(html).toContain('<small>немає залишку</small>');
  expect(render({positions:[]})).toContain('Готівкових рахунків ще немає.');
  expect(render({positions:[]})).not.toContain('data-action="cashBalance"');
 });
 it('leaves out an empty wallet, unless every wallet is empty',()=>{
  const wallets=(html:string)=>[...html.matchAll(/<div class="cash-wallet" title="[^"]*"><span class="mw-mono (k-b\d)" aria-hidden="true">[€$₴]<\/span>/gu)].map(m=>m[1]);
  expect(wallets(render({positions:[position('EUR','267096','267100'),position('USD','0','0',{precision:'day'}),position('UAH','0','0',{status:'conflict'})]}))).toEqual(['k-b0','k-b4']);
  expect(wallets(render({positions:[position('EUR','0','0'),position('USD','0','0')]}))).toEqual(['k-b0','k-b2']);
 });
 it('totals one-off and regular cash, now counted in the budget, lists the regular ones and the latest five one-off expenses',()=>{
  const html=render({rows:[...[1,2,3,4,5,6,7].map(n=>expense(n,`2090-09-${String(n).padStart(2,'0')}`,n===7?'UAH':'EUR')),occurrence('2090-08'),occurrence('2090-09')],recurring:[gym,{...gym,id:'synthetic-old',startDate:'2089-01-01',endMonth:'2089-12'}]});
  // CSH-07: recorded cash counts in the budget, so the card no longer says «поза бюджетом».
  expect(html).toContain('<h2 id="cash-spent-title">Витрати готівкою</h2></div>');expect(html).not.toContain('поза бюджетом');
  expect(html).toContain('<strong data-private><span class="ov-currency">€</span>150</strong>');
  // UIP-12: the regular expenses active today add up beside «Щомісяця»; the one that ended in 2089 does not count.
  expect(html).toContain('<div class="cash-regular"><div class="cash-regular-head"><h3>Щомісяця</h3><strong data-private>€40,00 / міс.</strong></div><button type="button" class="cash-regular-row" data-cash-recurring="synthetic-gym">');
  expect(html).toContain('SYNTHETIC зал<small><span data-private>40,00 €</span> щомісяця з сер 2090</small></span><span class="cash-recent-value"><strong>€80,00</strong>');
  expect(html).not.toContain('synthetic-old');
  // A regular expense listed for the period but ended before today adds no run-rate.
  const ended=render({rows:[occurrence('2090-08')],recurring:[{...gym,endMonth:'2090-08'}]});
  expect(ended).toContain('<div class="cash-regular"><div class="cash-regular-head"><h3>Щомісяця</h3></div><button type="button" class="cash-regular-row" data-cash-recurring="synthetic-gym">');expect(ended).not.toContain('/ міс.');
  expect([...html.matchAll(/class="cash-recent-row" data-row="cash:synthetic-(\d)"/gu)].map(m=>m[1])).toEqual(['7','6','5','4','3']);
  expect(html).toContain('<span class="cash-recent-date">7 вер</span>');
  expect(html).toContain('<strong>€10,07</strong><small data-private>402,80 ₴</small>');
  expect(html).toContain('<span class="cash-recent-name">SYNTHETIC група</span>');expect(html).toContain('SYNTHETIC витрата 5<small>SYNTHETIC група</small>');
  expect(html).toContain('<span>9 записів</span><button type="button" class="link" data-action="newRecurring">+ Щомісячна</button><button type="button" class="link" data-action="cashOperations">Усі</button>');
  expect(html).toContain('data-action="newExpense">+ Витрата</button>');
  const empty=render({rows:[]});
  expect(empty).toContain('За цей період витрат готівкою немає.');expect(empty).not.toContain('data-action="cashOperations"');
  expect(empty).toContain('data-action="newExpense"');expect(empty).toContain('data-action="newRecurring"');
  // A regular expense active in the period is listed even before its first occurrence there.
  const upcoming=render({rows:[],recurring:[{...gym,startDate:'2090-12-20'}]});
  expect(upcoming).toContain('data-cash-recurring="synthetic-gym"');expect(upcoming).not.toContain('витрат готівкою немає');
  expect(render({rows:[expense(1,'2090-12-30')],asOf:'2091-01-05'})).toContain('<span class="cash-recent-date">30 гру 2090</span>');
  for(const [count,word] of [[1,'запис'],[2,'записи'],[5,'записів'],[11,'записів'],[21,'запис'],[22,'записи']] as const)
   expect(render({rows:Array.from({length:count},(_,n)=>expense(n,'2090-09-01'))})).toContain(`<span>${count} ${word}</span>`);
 });
 it('charts the currency with the most observed months with its flow legend, offers the others and links currency purchases',()=>{
  const html=render({rows:[{id:'synthetic-fx',date:'2090-05-05',eur:5000,operationType:'cash_fx',excluded:true,source:'synthetic'}]});
  expect([...html.matchAll(/data-cash-currency="(\w+)" aria-selected="(\w+)"/gu)].map(m=>m.slice(1))).toEqual([['EUR','true'],['USD','false']]);
  expect(html).toContain('<figure class="cash-trend has-flow"><div class="cash-trend-chart" data-cash-chart tabindex="0" role="img" aria-label="Залишок готівки EUR на кінець місяця і рух за місяць.');
  expect(html).toContain('<span class="cash-legend"><span><i class="cash-swatch is-in" aria-hidden="true"></i>З рахунків</span><span><i class="cash-swatch is-recorded" aria-hidden="true"></i>Витрати</span><span><i class="cash-swatch is-unrecordedOut" aria-hidden="true"></i>Без запису<button type="button" class="mw-tip" aria-label="Зміна залишку, для якої немає записів" data-tip="Зміна залишку, для якої немає записів">');
  expect(html).toContain('data-action="cashFxOperations">Купівля валюти · 1</button>');
  const usd=render({cashCurrency:'USD'});
  expect(usd).toContain('data-cash-currency="USD" aria-selected="true"');expect(usd).toContain('aria-label="Залишок готівки USD');
  expect(usd).not.toContain('class="cash-legend"');expect(usd).not.toContain('has-flow');expect(usd).not.toContain('cashFxOperations');
 });
 it('names conflicting months and says when the period has no observations',()=>{
  const html=render({history:[observation('2090-07','200000'),observation('2090-08',null)]});
  expect(html).toContain('<span class="cash-amber">Суперечливі дані: Серпень 2090</span>');expect(html).not.toContain('data-cash-currency');
  const none=render({history:[]});
  expect(none).toContain('У цьому періоді немає помісячних залишків.');expect(none).not.toContain('data-cash-chart');
 });
});

describe('cash amount messages (QA, 2026-10-07)',()=>{
 const app=readFileSync('src/web/app.js','utf8');
 it('says what is wrong: a malformed amount, or zero for an expense, while a zero month-end balance stays valid',()=>{
  expect(app).toContain("AMOUNT_INVALID:'Вкажи суму цифрами, наприклад 12,50.',AMOUNT_NOT_POSITIVE:'Вкажи суму, більшу за нуль.'");
  // One-off and regular expenses need a positive amount; a balance may be zero (an empty wallet at month end).
  expect(app.split("if(!Number.isSafeInteger(amountMinor)||amountMinor>1e12)throw new Error('AMOUNT_INVALID');if(amountMinor<=0)throw new Error('AMOUNT_NOT_POSITIVE');")).toHaveLength(3);
  expect(app).toContain("const minor=toCents(text);if(!Number.isSafeInteger(minor)||minor<0||minor>1e12)throw new Error('AMOUNT_INVALID');");
 });
});

// UIP-12 (MW-063): one quiet monthly run-rate of the regular cash expenses active today. Synthetic values only.
describe('cash run-rate (UIP-12)',()=>{
 const {cashRunRate}=runInNewContext(chartSource+'\n({cashRunRate})',{Intl,BigInt}) as {cashRunRate:(recurring:object[],today:string)=>string|null};
 const item=(id:string,amountMinor:number,startDate:string,endMonth:string|null=null,currency='EUR')=>({id,accountId:'synthetic-eur',currency,amountMinor,category:'SYNTHETIC',description:'',startDate,endMonth});
 it('adds the active regular expenses exactly and leaves out ended and future ones',()=>{
  expect(cashRunRate([item('a',4000,'2090-08-03'),item('b',1999,'2090-01-01','2090-09'),item('ended',5000,'2089-01-01','2090-08'),item('future',7000,'2090-10-01')],'2090-09-28')).toBe('5999');
  // Exact beyond the double range.
  expect(cashRunRate([item('a',9007199254740991,'2090-01-01'),item('b',2,'2090-01-01')],'2090-09-28')).toBe('9007199254740993');
  // A start later in the same month is not active yet; the last paid month still is.
  expect(cashRunRate([item('a',100,'2090-09-29'),item('b',300,'2090-01-01','2090-09')],'2090-09-28')).toBe('300');
 });
 it('is unknown without an active expense or with an active one outside EUR',()=>{
  expect(cashRunRate([],'2090-09-28')).toBeNull();
  expect(cashRunRate([item('ended',5000,'2089-01-01','2090-08')],'2090-09-28')).toBeNull();
  expect(cashRunRate([item('a',4000,'2090-08-03'),item('usd',100,'2090-01-01',null,'USD')],'2090-09-28')).toBeNull();
 });
});
