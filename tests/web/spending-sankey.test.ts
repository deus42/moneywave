import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {webScript} from './support/web-script';
import {init,type EChartsOption} from 'echarts';
import {reportSchema,stateSchema,summary,type ReportRow} from '@/server/workspace/model';

// WAV-27: the fourth Sankey of the Waves card — every spending source → our categories, from the budget's period rows. Synthetic data only.
const source=webScript('wave-sankey.js');
const invoke=(expression:string,args:Record<string,unknown>={})=>runInNewContext(source+'\n'+expression,args);
interface Item {id:string;label:string;color?:string;minor:bigint}
interface Category extends Item {refundMinor:bigint;refundIds:string[]}
interface Link {key:string;source:string;category:string;minor:bigint;rowIds:string[]}
interface Model {key:string;sources:Item[];categories:Category[];links:Link[];rows:Map<string,ReportRow>;drawnMinor:bigint;refundMinor:bigint;netMinor:bigint}
interface Node {name:string;kind:string;ref:string;label:{formatter:string;position:string;width:number};itemStyle:{color:string}}
interface Edge {source:string;target:string;value:number;key:string;lineStyle:{color:string;opacity:number}}
interface Option {spendLayout:{width:number;height:number;narrow:boolean};tooltip:{formatter:(p:unknown)=>string};series:Array<{type:string;orient:string;layoutIterations:number;roam:boolean;draggable:boolean;left:number;right:number;data:Node[];links:Edge[]}>}
const flow=(rows:unknown[],options:Record<string,unknown>={})=>invoke('spendingFlow(rows,options)',{rows,options}) as Model;
const option=(model:Model,options:Record<string,unknown>={})=>invoke('spendingSankeyOption(model,options)',{model,options}) as Option;
const detail=(model:Model,selection:unknown,options:Record<string,unknown>={})=>invoke('renderSpendingDetail(model,selection,options)',{model,selection,options}) as {title:string;html:string;categoryKey:string|null}|null;

const names:Record<string,string>={'Кафе':'Кафе та ресторани'};
const row=(id:string,provider:string,group:string,eur:number,date='2090-03-10',extra:Record<string,unknown>={})=>({id,date,eur,group,description:`SYNTHETIC ${id}`,provider,source:'ledger',sourceRefs:[],excluded:false,unresolved:false,...extra});
/** Every source kind: banks, a split, report rows paid in cash in two currencies, a collection payment, a refund-dominant pair and rows that are not spending.
    A recorded cash expense counts in the budget and so joins the one «Готівка» source (CSH-07). */
function fixture(){
 const report=reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-12-31',generatedAt:'2091-01-01'},ledgerDigest:'synthetic',sources:[],collections:[],plan:{},
  months:[{month:'2090-03',income:500000,tax:0,bank:0,grossSpending:0,netSpending:0,partial:false},{month:'2090-04',income:0,tax:0,bank:0,grossSpending:1500,netSpending:0,partial:false}],
  rows:[row('p1','privatbank','Продукти',12000),row('p2','privatbank','Кафе',3000,'2090-03-11'),row('m1','monobank','Продукти',8000,'2090-03-12'),row('m2','monobank','Кафе',-2500,'2090-04-02'),
   row('e1','erste','Житло',50000,'2090-03-01'),row('w1','wise','Подорожі',7000,'2090-03-05'),row('r1','revolut','Подорожі',4000,'2090-03-06'),row('z1','zen','Кафе',900,'2090-03-07'),
   row('x1','privatbank','Продукти',99999,'2090-03-13',{excluded:true}),row('t1','monobank','Подорожі',1234,'2090-03-14',{reportingScope:'trip_only'}),
   row('s1','monobank','Інше',10000,'2090-03-15',{nativeMinor:'-10000',currency:'EUR'}),
   row('cash:c1','Готівка EUR','Кафе',2000,'2090-03-16'),row('cash:c2','Готівка UAH','Продукти',1000,'2090-03-17',{nativeMinor:'-41000',currency:'UAH'})]});
 const cash=(id:string,currency:'EUR'|'UAH',amountMinor:number,eur:number,category:string,date:string)=>({id,accountId:`cash-${currency}`,date,amountMinor,category,description:'',currency,eur,rate:currency==='EUR'?'1':'41',rateSource:currency==='EUR'?'identity':'NBU',publicationDate:date});
 const state=stateSchema.parse({budgets:[],overrides:{},categoryNames:names,
  operationSplits:{s1:{currency:'EUR',note:'',parts:[{id:'a',name:'SYNTHETIC part A',amountMinor:6000,kind:'expense',category:'Продукти'},{id:'b',name:'SYNTHETIC part B',amountMinor:3000,kind:'expense',category:'Дім'},{id:'c',name:'SYNTHETIC part C',amountMinor:1000,kind:'unresolved',category:'Інше'}]}},
  collections:[{id:'purchase',kind:'purchase',name:'SYNTHETIC purchase',start:'2090-03-20',end:'2090-03-20',budget:null,rowIds:[],manualPayment:{date:'2090-03-20',eur:5000}}],
  cashExpenses:[cash('recorded','EUR',500,500,'Кафе','2090-03-18')]});
 return {report,state};
}
const periodView=()=>{const {report,state}=fixture();return summary(report,state,'2090','2091-01-01');};
const model=()=>{const view=periodView();return flow(view.rows,{refunds:view.refunds,category:(c:string)=>names[c]??c,key:'2090|r1'});};

describe('spending Sankey model',()=>{
 it('draws what every source paid into our categories, with refunds apart and the budget total',()=>{
  const view=periodView(),m=model();
  // paid − refunds is the budget total: the unallocated monthly refunds plus the Mono refund in Кафе.
  expect(m.netMinor).toBe(BigInt(view.net));expect(m.drawnMinor-m.refundMinor).toBe(BigInt(view.net));
  expect(m.refundMinor).toBe(4000n);expect(m.drawnMinor).toBe(102400n);
  // Sources face the categories they pay: Erste pays only the top category, so it leads; ties keep the larger source first.
  expect(m.sources.map(s=>[s.id,s.label,s.minor])).toEqual([['erste','Erste',50000n],['privatbank','Приват',15000n],['monobank','monobank',17000n],['wise','Wise',7000n],['revolut','Revolut',4000n],['cash','Готівка',3500n],['zen','ZEN',900n],['manual','Ручна оплата',5000n]]);
  expect(m.categories.map(c=>[c.id,c.label,c.minor,c.refundMinor])).toEqual([['Житло','Житло',50000n,0n],['Продукти','Продукти',27000n,0n],['Подорожі','Подорожі',11000n,0n],['Кафе','Кафе та ресторани',6400n,2500n],['Покупки, техніка, одяг, подарунки, дім','Покупки, техніка, одяг, подарунки, дім',5000n,0n],['Дім','Дім',3000n,0n]]);
  // A category equals its budget line once its own refunds are subtracted.
  const actual=(category:string)=>view.categories.find(c=>c.category===category)!.actual;
  for(const c of m.categories)expect(c.minor-c.refundMinor).toBe(BigInt(actual(c.id)));
  expect(m.links.some(l=>l.source==='monobank'&&l.category==='Кафе')).toBe(false);
 });
 it('never lets a refund reduce the bank it reached, even when it repays a purchase from another bank',()=>{
  // A recovery reaches Erste for a trip paid by Privat; Erste still shows its own trip payment.
  const m=flow([row('trip','privatbank','Подорожі',10000,'2090-03-01'),row('ticket','erste','Подорожі',3000,'2090-03-02'),row('recovery','erste','Подорожі',-4000,'2090-03-20',{source:'report_adjustment',adjustmentKind:'purchase_recovery',purchaseId:'trip'})]);
  expect(m.links.map(l=>[l.source,l.category,l.minor])).toEqual([['privatbank','Подорожі',10000n],['erste','Подорожі',3000n]]);
  expect(m.sources.map(s=>[s.id,s.minor])).toEqual([['privatbank',10000n],['erste',3000n]]);
  expect(m.categories.map(c=>[c.id,c.minor,c.refundMinor,c.refundIds])).toEqual([['Подорожі',13000n,4000n,['recovery']]]);
  expect([m.drawnMinor,m.refundMinor,m.netMinor]).toEqual([13000n,4000n,9000n]);
 });
 it('puts the payer of the top category opposite it',()=>{
  const m=flow([row('a','privatbank','Продукти',30000),row('b','privatbank','Кафе',20000),row('c','wise','Оренда',40000),row('d','monobank','Продукти',5000)]);
  expect(m.categories.map(c=>c.id)).toEqual(['Оренда','Продукти','Кафе']);
  expect(m.sources.map(s=>s.id)).toEqual(['wise','monobank','privatbank']);
 });
 it('keeps excluded, trip-only, split parents and unresolved parts out, and merges every cash currency',()=>{
  const m=model(),ids=[...m.rows.keys()];
  for(const id of ['x1','t1','s1','split:s1:c'])expect(ids).not.toContain(id);
  expect(ids).toEqual(expect.arrayContaining(['split:s1:a','split:s1:b','cash:c1','cash:c2','cash:recorded','user:purchase']));
  expect(m.links.find(l=>l.source==='cash'&&l.category==='Кафе')!.rowIds).toEqual(['cash:c1','cash:recorded']);
  expect(m.links.find(l=>l.source==='cash'&&l.category==='Продукти')!.rowIds).toEqual(['cash:c2']);
  expect(m.links.find(l=>l.source==='monobank'&&l.category==='Продукти')!.rowIds).toEqual(['m1','split:s1:a']);
  const other=flow([row('a','cash','X',100),row('b','Готівка USD','X',200),row('c','SYNTHETIC-BANK','X',500)]);
  expect(other.sources.map(s=>[s.id,s.label])).toEqual([['SYNTHETIC-BANK','SYNTHETIC-BANK'],['cash','Готівка']]);
  expect(other.links.find(l=>l.source==='cash')!.minor).toBe(300n);
 });
 it('is empty without spending and never draws a refund-only period',()=>{
  const empty=flow([]);expect(empty.links).toEqual([]);expect(empty.netMinor).toBe(0n);
  const refunds=flow([row('r','monobank','Кафе',-700)],{refunds:300});
  expect(refunds.links).toEqual([]);expect(refunds.refundMinor).toBe(1000n);expect(refunds.netMinor).toBe(-1000n);
 });
});

describe('spending Sankey graph',()=>{
 it('has two ordered columns with ribbons coloured by source and exact EUR widths',()=>{
  const m=model(),o=option(m,{viewportWidth:1100}),s=o.series[0]!;
  expect([s.type,s.orient,s.layoutIterations,s.roam,s.draggable]).toEqual(['sankey','horizontal',0,false,false]);
  expect(s.data.map(n=>n.name)).toEqual([...m.sources.map(x=>'s:'+x.id),...m.categories.map(x=>'c:'+x.id)]);
  expect(s.links.every(l=>l.source.startsWith('s:')&&l.target.startsWith('c:'))).toBe(true);
  const mono=s.links.find(l=>l.source==='s:monobank'&&l.target==='c:Продукти')!;
  expect(mono.value).toBe(140);expect(mono.lineStyle.color).toBe(s.data.find(n=>n.name==='s:monobank')!.itemStyle.color);
  expect(new Set(m.sources.map(x=>x.color)).size).toBe(m.sources.length);
  expect(s.data.find(n=>n.name==='s:erste')!.label.formatter).toBe('{n|Erste}  {v|€500}');
  expect(s.data.find(n=>n.name==='c:Кафе')!.label.formatter).toBe('{n|Кафе та ресторани}  {v|€64}');
  expect(s.data.find(n=>n.name==='c:Кафе')!.label.position).toBe('right');
 });
 it('fits the width, stays horizontal on phones and grows with the categories',()=>{
  const m=model(),phone=option(m,{viewportWidth:320}),desk=option(m,{viewportWidth:1100});
  expect(phone.series[0]!.orient).toBe('horizontal');expect(phone.spendLayout).toMatchObject({width:320,narrow:true});
  expect(phone.series[0]!.left+phone.series[0]!.right).toBeLessThan(260);
  expect(phone.series[0]!.data.filter(n=>n.kind==='category').every(n=>n.label.formatter.includes('\n'))).toBe(true);
  expect(phone.series[0]!.data.find(n=>n.name==='s:manual')!.label.formatter).toBe('{n|Ручна}\n{n|оплата}\n{v|€50}');
  expect(desk.series[0]!.data.find(n=>n.name==='s:manual')!.label.formatter).toBe('{n|Ручна оплата}  {v|€50}');
  const many=flow(Array.from({length:20},(_,i)=>row(`r${i}`,'monobank',`C${i}`,1000+i)));
  expect(option(many,{viewportWidth:1100}).spendLayout.height).toBeGreaterThan(desk.spendLayout.height+200);
 });
 it('hides every amount and keeps no monetary geometry when amounts are hidden',()=>{
  const o=option(model(),{hidden:true}),s=o.series[0]!;
  expect(new Set(s.links.map(l=>l.value))).toEqual(new Set([1]));
  for(const n of s.data)expect(n.label.formatter).not.toMatch(/€|\d/u);
  for(const p of [{dataType:'edge',data:s.links[0]},{dataType:'node',data:s.data[0]}])expect(o.tooltip.formatter(p)).not.toMatch(/€|EUR|\d{2}/u);
 });
 it('lights the selected ribbons and names sources, categories and operations in tooltips',()=>{
  const m=model(),key=m.links.find(l=>l.source==='monobank'&&l.category==='Продукти')!.key,o=option(m,{focus:[key]}),s=o.series[0]!;
  expect(s.links.find(l=>l.key===key)!.lineStyle.opacity).toBe(.82);expect(s.links.filter(l=>l.key!==key).every(l=>l.lineStyle.opacity===.1)).toBe(true);
  expect(option(m).series[0]!.links.every(l=>l.lineStyle.opacity===.46)).toBe(true);
  expect(o.tooltip.formatter({dataType:'edge',data:s.links.find(l=>l.key===key)})).toBe('monobank → Продукти\n140,00 EUR\n2 операції\nНатисни — операції');
  expect(o.tooltip.formatter({dataType:'node',data:s.data.find(n=>n.name==='c:Продукти')})).toBe('Продукти\n270,00 EUR\n4 операції\nНатисни — операції');
  // A category names its own refunds beside its payments.
  expect(o.tooltip.formatter({dataType:'node',data:s.data.find(n=>n.name==='c:Кафе')})).toBe('Кафе та ресторани\n64,00 EUR\n4 операції\nПовернення −25,00 EUR\nНатисни — операції');
  const odd=option(flow([row('a','monobank','{n|x}',100)])).series[0]!;
  expect(odd.data.find(n=>n.kind==='category')!.label.formatter).toBe('{n|nx}  {v|€1}');
 });
 it('lays sources and categories out in two columns inside the canvas in amount order',()=>{
  for(const width of [1100,320]){
   const o=option(model(),{viewportWidth:width}),chart=init(null,undefined,{renderer:'svg',ssr:true,width:o.spendLayout.width,height:o.spendLayout.height});
   try{
    chart.setOption(o as unknown as EChartsOption);
    const series=(chart as unknown as {getModel():{getSeriesByIndex(i:number):{layoutInfo:{x:number;y:number;width:number;height:number};getData():{getItemLayout(i:number):{x:number;y:number;dx:number;dy:number}}}}}).getModel().getSeriesByIndex(0);
    const box=series.layoutInfo,nodes=o.series[0]!.data.map((n,i)=>({...n,...series.getData().getItemLayout(i)}));
    const sources=nodes.filter(n=>n.kind==='source'),categories=nodes.filter(n=>n.kind==='category');
    expect(new Set(sources.map(n=>n.x)).size).toBe(1);expect(new Set(categories.map(n=>n.x)).size).toBe(1);expect(sources[0]!.x).toBeLessThan(categories[0]!.x);
    for(const column of [sources,categories])expect(column.map(n=>n.y)).toEqual([...column.map(n=>n.y)].sort((a,b)=>a-b));
    for(const n of nodes){expect(n.y).toBeGreaterThanOrEqual(0);expect(n.y+n.dy).toBeLessThanOrEqual(box.height+.5);expect(box.x+n.x+n.dx).toBeLessThanOrEqual(width);}
    // Server-side text measurement is coarser than the browser's, so only a short label is checked here; the browser checks the rest.
    expect(chart.renderToSVGString()).toContain('Житло');
   }finally{chart.dispose();}
  }
 });
});

describe('spending Sankey card section and details',()=>{
 it('heads with paid − refunds = the budget total, and gives keyboard access to every source and category',()=>{
  const html=invoke('renderSpendingFlow(model)',{model:model()}) as string;
  expect(html).toContain('<section class="wv-flow wv-spending" data-spending-flow aria-labelledby="wave-title-spending">');
  expect(html).toContain('<h3 id="wave-title-spending" class="wv-flow-title">Витрати за категоріями</h3>');
  expect(html).toContain(`<dl class="wv-figures"><div><dt>Сплачено</dt><dd data-private>€${(1024).toLocaleString('uk-UA')}</dd></div><div class="wv-refunds"><dt>Повернення</dt><dd data-private>−€40</dd></div><div><dt>Витрати</dt><dd data-private>€984</dd></div></dl>`);
  expect(invoke('renderSpendingFlow(flow)',{flow:flow([row('a','monobank','X',100)])})).toContain('<dl class="wv-figures"><div><dt>Витрати</dt><dd data-private>€1</dd></div></dl>');
  expect(html).toContain('<button type="button" data-spend-select="source" data-spend-id="erste">Операції: Erste</button>');
  expect(html).toContain('<button type="button" data-spend-select="category" data-spend-id="Кафе">Операції: Кафе та ресторани</button>');
  expect(html).toContain('<p class="wave-chart-empty" hidden>');
  const hostile=invoke('renderSpendingFlow(flow)',{flow:flow([row('a','monobank','<b>"x"',100)])}) as string;
  expect(hostile).toContain('data-spend-id="&lt;b&gt;&quot;x&quot;"');expect(hostile).not.toContain('<b>"x"');
  const empty=invoke('renderSpendingFlow(flow)',{flow:flow([])}) as string;
  expect(empty).toContain('wv-spending is-empty');expect(empty).not.toContain('<dl');expect(empty).toContain('<p class="wave-chart-empty">За цей період витрат немає.</p>');
 });
 it('lists the operations of a ribbon, source or category newest first, 50 at a time',()=>{
  const m=model(),category=detail(m,{kind:'category',id:'Продукти'})!;
  expect(category.title).toBe('Продукти');
  expect([...category.html.matchAll(/data-row="([^"]+)"/gu)].map(x=>x[1])).toEqual(['cash:c2','split:s1:a','m1','p1']);
  expect(category.html).toContain('<p class="wv-spend-total">4 операції · <b data-private>€270,00</b></p>');
  expect(category.html).toContain('<button type="button" class="wv-spend-op" data-row="m1"><time>12 бер 2090</time><span>SYNTHETIC m1<em>monobank</em></span><b data-private>€80,00</b></button>');
  const link=detail(m,{kind:'link',id:m.links.find(l=>l.source==='monobank'&&l.category==='Продукти')!.key})!;
  expect(link.title).toBe('monobank → Продукти');expect(link.html).not.toContain('<em>');
  const bank=detail(m,{kind:'source',id:'privatbank'})!;
  expect(bank.title).toBe('Приват');expect(bank.html).toContain('<em>Кафе та ресторани</em>');
  const paged=detail(m,{kind:'source',id:'monobank'},{limit:2})!;
  expect(paged.html.match(/class="wv-spend-op"/gu)).toHaveLength(2);expect(paged.html).toContain('data-spend-more>Ще · 1</button>');
  expect(detail(m,{kind:'category',id:'Missing'})).toBeNull();expect(detail(m,null)).toBeNull();
  // A category also lists its refunds, received on any bank, so it reconciles with its budget line.
  const cafe=detail(m,{kind:'category',id:'Кафе'})!;
  expect([...cafe.html.matchAll(/data-row="([^"]+)"/gu)].map(x=>x[1])).toEqual(['m2','cash:recorded','cash:c1','p2','z1']);
  expect(cafe.html).toContain('<p class="wv-spend-total">5 операцій · <b data-private>€64,00</b> · повернення <b data-private class="green">−€25,00</b></p>');
  expect(cafe.html).toContain('<span>SYNTHETIC m2<em>monobank</em></span><b data-private class="green">−€25,00</b>');
  expect(detail(m,{kind:'source',id:'monobank'})!.html).not.toContain('data-row="m2"');
 });
 it('marks refunds in a category and escapes descriptions',()=>{
  const m=flow([row('a','monobank','X',1000,'2090-03-01'),row('b','monobank','X',-300,'2090-03-02',{description:'<script>SYNTHETIC</script>'})]),html=detail(m,{kind:'category',id:'X'})!.html;
  expect(html).toContain('<b data-private class="green">−€3,00</b>');expect(html).toContain('&lt;script&gt;SYNTHETIC&lt;/script&gt;');expect(html).not.toContain('<script>');
  expect(html).toContain('2 операції · <b data-private>€10,00</b> · повернення <b data-private class="green">−€3,00</b>');
 });
 it('colours categories by their identity and runs each ribbon from its source to its category (UIN-04)',()=>{
  const rows=[row('a','wise','Кафе',1200),row('b','revolut','Кафе',800),row('c','wise','Житло',500)];
  const plain=option(flow(rows));
  expect(plain.series[0].data.filter(n=>n.kind==='category').map(n=>n.itemStyle.color)).toEqual(['#3f5a67','#3f5a67']);
  expect(plain.series[0].links.every(l=>l.lineStyle.color!=='gradient')).toBe(true);
  const coloured=option(flow(rows,{color:(id:string)=>id==='Кафе'?'#e07b39':'#6f8190'}));
  expect(coloured.series[0].data.filter(n=>n.kind==='category').map(n=>[n.ref,n.itemStyle.color])).toEqual([['Кафе','#e07b39'],['Житло','#6f8190']]);
  expect(coloured.series[0].links.map(l=>l.lineStyle.color)).toEqual(['gradient','gradient','gradient']);
 });
});

describe('folded small categories (design pass, 2026-10-23)',()=>{
 const fold=(model:Model)=>invoke('foldSpending(model)',{model}) as Model&{folded?:Map<string,Category>};
 // SYNTHETIC: two big categories and three under 3 % of the total.
 const rows=[row('a','wise','Житло',90000),row('b','revolut','Кафе',6000),row('c','wise','Кава',1500),row('d','revolut','Кава',500),row('e','wise','Книги',1200),row('f','wise','Квіти',800,'2090-03-11'),row('g','wise','Квіти',-300,'2090-03-12')];
 it('folds categories under 3 % into «Ще N», merging each source\'s ribbons and keeping every total and operation',()=>{
  const base=flow(rows,{key:'2090|r1'}),folded=fold(base);
  expect(base.categories.map(c=>c.id)).toEqual(['Житло','Кафе','Кава','Книги','Квіти']);
  expect(folded.categories.map(c=>c.label)).toEqual(['Житло','Кафе','Ще 3']);
  const more=folded.categories.at(-1)!;
  expect(more).toMatchObject({id:'__more',minor:4000n,refundMinor:300n,refundIds:['g']});
  expect(folded.links.filter(l=>l.category==='__more').map(l=>[l.source,l.minor,l.rowIds.length])).toEqual([['wise',3500n,3],['revolut',500n,1]]);
  expect(folded.drawnMinor).toBe(base.drawnMinor);expect(folded.netMinor).toBe(base.netMinor);
  expect(folded.links.reduce((n,l)=>n+l.minor,0n)).toBe(base.drawnMinor);
  // One small category alone is not folded.
  expect(fold(flow(rows.filter(r=>!['Кава','Книги'].includes(r.group))))).not.toHaveProperty('folded');
 });
 it('opens the folded operations with their categories, and the diagram draws one «Ще N» node',()=>{
  const folded=fold(flow(rows,{key:'2090|r1'})),d=detail(folded,{kind:'category',id:'__more'})!;
  expect(d.title).toBe('Ще 3');for(const name of ['Кава','Книги','Квіти'])expect(d.html).toContain(`<em>${name}</em>`);
  expect(d.html.match(/class="wv-spend-op"/gu)).toHaveLength(5);
  expect(detail(folded,{kind:'source',id:'wise'})!.html).toContain('<em>Книги</em>');
  const o=option(folded);
  expect(o.series[0].data.filter(n=>n.kind==='category').map(n=>n.ref)).toEqual(['Житло','Кафе','__more']);
  expect(o.spendLayout.height).toBeLessThan(option(flow(rows)).spendLayout.height);
 });
});

// UIP-12 (MW-063): a concrete category in the spending Sankey jumps to Операції filtered by it; «Ще N» and sources do not.
describe('spending detail jump to Операції (UIP-12)',()=>{
 const fold=(model:Model)=>invoke('foldSpending(model)',{model}) as Model;
 const rows=[row('a','wise','Житло',90000),row('b','revolut','Кафе',6000),row('c','wise','Кава',1500),row('d','revolut','Кава',500),row('e','wise','Книги',1200),row('f','wise','Квіти',800,'2090-03-11')];
 it('names the category of a category or ribbon selection, and none for «Ще N» or a source',()=>{
  const m=fold(flow(rows,{key:'2090|r1'}));
  expect(detail(m,{kind:'category',id:'Житло'})!.categoryKey).toBe('Житло');
  expect(detail(m,{kind:'link',id:m.links.find(l=>l.source==='revolut'&&l.category==='Кафе')!.key})!.categoryKey).toBe('Кафе');
  expect(detail(m,{kind:'category',id:'__more'})!.categoryKey).toBeNull();
  expect(detail(m,{kind:'link',id:m.links.find(l=>l.category==='__more')!.key})!.categoryKey).toBeNull();
  expect(detail(m,{kind:'source',id:'wise'})!.categoryKey).toBeNull();
 });
 it('renders one explicit «В Операції →» button with the category beside the close button',()=>{
  const module=readFileSync('src/web/wave-sankey.js','utf8');
  expect(module).toContain('<h4 tabindex="-1">${esc(detail.title)}</h4>${detail.categoryKey?`<button type="button" class="link wv-spend-open" data-category="${esc(detail.categoryKey)}">В Операції →</button>`:\'\'}<button type="button" class="wv-close" data-spend-close aria-label="Закрити деталі">✕</button>');
  // The page's click delegation opens Операції filtered by data-category in the selected period.
  const app=readFileSync('src/web/app.js','utf8');
  expect(app).toContain("if(b.dataset.category){await navigate({page:'transactions',category:b.dataset.category,");
 });
});
