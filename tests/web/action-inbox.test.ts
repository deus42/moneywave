import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {webExports} from './support/web-script';

// UIP-12 (MW-063): the quiet action inbox — only deterministic facts, nothing at zero, one flat list of jumps. Synthetic values only.
type Item={id:string;kind:string;title:string;count:number|null;meta:string;actionPayload:Record<string,unknown>};
type Input={reportStale?:boolean;reviewRowsCount?:number;missingCashBalances?:{accountId:string;currency:string;period:string;monthLabel:string}[];purchaseReviewCount?:number;unmatchedRetailerCount?:number};
const inbox=webExports<{buildActionInbox:(input?:Input)=>Item[];renderActionInboxModal:(items:Item[])=>string;inboxLabel:(n:number)=>string}>('action-inbox.js',['buildActionInbox','renderActionInboxModal','inboxLabel']);
const app=readFileSync('src/web/app.js','utf8'),html=readFileSync('src/web/index.html','utf8'),theme=readFileSync('src/web/theme.css','utf8');
const wallet=(accountId:string,currency:string)=>({accountId,currency,period:'2090-08',monthLabel:'серпень 2090'});

describe('action inbox items (UIP-12)',()=>{
 it('is empty when nothing needs attention, including zero, negative and non-integer counts',()=>{
  expect(inbox.buildActionInbox()).toEqual([]);
  expect(inbox.buildActionInbox({reportStale:false,reviewRowsCount:0,missingCashBalances:[],purchaseReviewCount:0,unmatchedRetailerCount:0})).toEqual([]);
  expect(inbox.buildActionInbox({reviewRowsCount:-2,purchaseReviewCount:Number.NaN,unmatchedRetailerCount:1.5})).toEqual([]);
  // Only an explicit true marks the report stale.
  expect(inbox.buildActionInbox({reportStale:'true' as unknown as boolean})).toEqual([]);
 });
 it('lists a stale report first with a jump to Виписки',()=>{
  expect(inbox.buildActionInbox({reportStale:true})).toEqual([{id:'report',kind:'report',title:'Звіт потребує перерахунку',count:null,meta:'',actionPayload:{page:'accounts'}}]);
 });
 it('counts operations without an assignment and opens Операції filtered to them',()=>{
  expect(inbox.buildActionInbox({reviewRowsCount:3})).toEqual([{id:'review',kind:'review',title:'Операції без призначення',count:3,meta:'',actionPayload:{page:'transactions',transactionStatus:'review'}}]);
 });
 it('asks for each missing month-end cash balance and opens its form for that wallet and month',()=>{
  const one=inbox.buildActionInbox({missingCashBalances:[wallet('synthetic-eur','EUR')]});
  expect(one).toEqual([{id:'cash:synthetic-eur:2090-08',kind:'cash',title:'Залишок готівки за серпень 2090',count:null,meta:'',
   actionPayload:{page:'cash',panel:{type:'cashBalance',id:null,accountId:'synthetic-eur',period:'2090-08'}}}]);
  // With several wallets behind each names its currency, as on Готівка.
  const two=inbox.buildActionInbox({missingCashBalances:[wallet('synthetic-eur','EUR'),wallet('synthetic-usd','USD')]});
  expect(two.map(i=>i.title)).toEqual(['Залишок готівки за серпень 2090 · EUR','Залишок готівки за серпень 2090 · USD']);
  // A malformed entry is never turned into an item.
  expect(inbox.buildActionInbox({missingCashBalances:[{accountId:'',currency:'EUR',period:'2090-08',monthLabel:'x'},{accountId:'a',currency:'EUR',period:'2090',monthLabel:'x'}]})).toEqual([]);
 });
 it('combines purchases and Amazon payments to reconcile into one item with a clear split',()=>{
  const both=inbox.buildActionInbox({purchaseReviewCount:2,unmatchedRetailerCount:3})[0];
  expect(both).toEqual({id:'purchases',kind:'purchases',title:'Покупки потребують звірки',count:5,meta:'2 покупки · 3 оплати без покупки',actionPayload:{page:'purchases',collectionKind:'review'}});
  expect(inbox.buildActionInbox({purchaseReviewCount:1})[0].meta).toBe('1 покупка');
  expect(inbox.buildActionInbox({purchaseReviewCount:11})[0].meta).toBe('11 покупок');
  // Payments alone open the purchases list: the review filter would be empty.
  const payments=inbox.buildActionInbox({unmatchedRetailerCount:1})[0];
  expect(payments.meta).toBe('1 оплата без покупки');expect(payments.actionPayload).toEqual({page:'purchases',collectionKind:'all'});
 });
 it('keeps the four kinds in a fixed order',()=>{
  const items=inbox.buildActionInbox({reportStale:true,reviewRowsCount:1,missingCashBalances:[wallet('synthetic-eur','EUR')],purchaseReviewCount:1,unmatchedRetailerCount:0});
  expect(items.map(i=>i.kind)).toEqual(['report','review','cash','purchases']);
  expect(inbox.inboxLabel(items.length)).toBe('Потребує уваги · 4');
 });
});

describe('action inbox modal (UIP-12)',()=>{
 it('renders one flat list of explicit jump buttons, without details, filler or amounts',()=>{
  const items=inbox.buildActionInbox({reportStale:true,reviewRowsCount:12,purchaseReviewCount:1,unmatchedRetailerCount:1});
  const body=inbox.renderActionInboxModal(items);
  expect(body).not.toMatch(/<details|<summary|<p(?! class="empty)/u);
  expect(body.match(/<button /gu)).toHaveLength(3);expect(body.match(/<button type="button" /gu)).toHaveLength(3);
  expect(body).toContain('<li><button type="button" class="inbox-item" data-inbox="report"><i class="inbox-dot is-report" aria-hidden="true"></i><span class="inbox-title">Звіт потребує перерахунку</span><span class="inbox-go" aria-hidden="true">→</span></button></li>');
  expect(body).toContain('<span class="inbox-title">Операції без призначення</span><b class="inbox-count">12</b>');
  expect(body).toContain('<span class="inbox-title">Покупки потребують звірки<small>1 покупка · 1 оплата без покупки</small></span><b class="inbox-count">2</b>');
  expect(body).not.toMatch(/€|data-private/u);
 });
 it('escapes item text and says once when nothing is left',()=>{
  expect(inbox.renderActionInboxModal([{id:'a"b',kind:'cash',title:'<x>',count:null,meta:'',actionPayload:{}}])).toContain('data-inbox="a&quot;b"');
  expect(inbox.renderActionInboxModal([{id:'a',kind:'cash',title:'<x>',count:null,meta:'',actionPayload:{}}])).toContain('&lt;x&gt;');
  expect(inbox.renderActionInboxModal([])).toBe('<p class="empty-inline">Нічого не потребує уваги.</p>');
 });
});

describe('action inbox in the page (UIP-12)',()=>{
 it('adds one hidden header button and hides it on Громадянство',()=>{
  expect(html).toContain('<button type="button" id="action-inbox" class="inbox-button" data-action="actionInbox" hidden>');
  expect(html.match(/id="action-inbox"/gu)).toHaveLength(1);
  expect(theme).toContain('.header-tools .inbox-button[hidden]{display:none}');
  expect(theme).toContain('body[data-page=citizenship] #action-inbox{display:none!important}');
 });
 it('shows the button only with items, names it with the count and opens the centered modal',()=>{
  expect(app).toContain("button.hidden=!items.length;");
  expect(app).toContain("const label=inboxLabel(items.length);button.setAttribute('aria-label',label);button.title=label;");
  expect(app).toContain("function showInbox(){open('Потребує уваги',renderActionInboxModal(inboxItems()));}");
  expect(app).toContain("(activePanel.type==='inbox'||!['overview','investments'].includes(page))");
  expect(app).toContain("if(b.dataset.action==='actionInbox'){await showPanel({type:'inbox'});return;}");
  expect(app).toContain("if(item)await navigate({...chapterReset,...item.actionPayload});");
 });
 it('reads only loaded facts that match the lists its jumps open',()=>{
  const read=app.slice(app.indexOf('function inboxItems(){'),app.indexOf('function syncInbox(){'));
  expect(read).toContain("reviewRowsCount:allRows().filter(r=>!r.splitParent&&r.reportingScope!=='trip_only'&&inPeriod(r.date)&&reviewRow(r)).length");
  expect(read).toContain('missingCashBalances:cashBehind()');
  expect(read).toContain("purchaseReviewCount:audit?selectedCollections('purchase','review',{search:'',all:false}).length:0");
  expect(read).not.toMatch(/api\(|fetch\(/u);
  // Операції and Готівка use the same predicates.
  expect(app).toContain("transactionStatus==='review'?reviewRow(r):");
  expect(app).toContain('const behind=cashBehind();');
 });
 it('leads the quick search actions while something needs attention',()=>{
  expect(app).toContain("if(inbox)actions.unshift(action(inboxLabel(inbox),{type:'inbox'},'потребує уваги звірка'));");
  expect(app).toContain("else if(run.type==='inbox')await showPanel({type:'inbox'});");
 });
});
