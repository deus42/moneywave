import {readFileSync,readdirSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it,vi} from 'vitest';
import {webExports} from './support/web-script';

// Site audit, wave 1 (2026-11-28): live functional and visual defects.
const source=readFileSync('src/web/app.js','utf8');
const html=readFileSync('src/web/index.html','utf8');
const style=readFileSync('src/web/style.css','utf8');
const slice=(from:string,to:string)=>{const a=source.indexOf(from),b=source.indexOf(to,a+from.length);if(a<0||b<0)throw new Error(`missing ${from} or ${to}`);return source.slice(a,b);};

/** Every `<button …>` opening tag, read past `${…}` expressions that may contain `>`. */
function buttonTags(text:string){
 const tags:string[]=[];
 for(let i=text.indexOf('<button');i>=0;i=text.indexOf('<button',i+7)){
  if(!/[\s>]/u.test(text[i+7]??''))continue;
  let j=i+7,depth=0;
  for(;j<text.length;j++){if(text.startsWith('${',j)){depth++;j++;continue;}if(depth&&text[j]==='}')depth--;else if(!depth&&text[j]==='>')break;}
  tags.push(text.slice(i,j+1));
 }
 return tags;
}

/** Button tags whose name is chosen at run time (`<${action?'button type="button"':'div'} …`): each quoted `button…` choice. */
function dynamicButtonTags(text:string){
 const tags:string[]=[];
 for(let i=text.indexOf('<${');i>=0;i=text.indexOf('<${',i+3)){
  let j=i+3,depth=1;for(;j<text.length&&depth;j++){if(text[j]==='{')depth++;else if(text[j]==='}')depth--;}
  for(const m of text.slice(i+3,j-1).matchAll(/'(button\b[^']*)'|"(button\b[^"]*)"|`(button\b[^`]*)`/gu))tags.push(m[1]??m[2]??m[3]!);
 }
 return tags;
}

/** A minimal DOM: enough tree, sibling and attribute behaviour for the search-field graft. */
class Node{
 parentNode:Node|null=null;childNodes:Node[]=[];attrs=new Map<string,string>();
 constructor(public nodeName:string,attributes:Record<string,string>={},children:Node[]=[]){for(const [k,v] of Object.entries(attributes))this.attrs.set(k,v);for(const c of children)this.append(c);}
 get id(){return this.attrs.get('id')??'';}
 get children(){return this.childNodes.filter(n=>n.nodeName!=='#text');}
 get attributes(){return [...this.attrs].map(([name,value])=>({name,value}));}
 hasAttribute(name:string){return this.attrs.has(name);} getAttribute(name:string){return this.attrs.get(name)??null;}
 setAttribute(name:string,value:string){this.attrs.set(name,value);} removeAttribute(name:string){this.attrs.delete(name);}
 get previousSibling():Node|null{const s=this.parentNode?.childNodes;return s?s[s.indexOf(this)-1]??null:null;}
 get nextSibling():Node|null{const s=this.parentNode?.childNodes;return s?s[s.indexOf(this)+1]??null:null;}
 append(...nodes:Node[]){for(const n of nodes){n.remove();n.parentNode=this;this.childNodes.push(n);}}
 remove(){if(this.parentNode){this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this),1);this.parentNode=null;}}
 before(...nodes:Node[]){const p=this.parentNode!;for(const n of nodes){n.remove();n.parentNode=p;p.childNodes.splice(p.childNodes.indexOf(this),0,n);}}
 after(...nodes:Node[]){const p=this.parentNode!;let at=p.childNodes.indexOf(this)+1;for(const n of nodes){n.remove();n.parentNode=p;p.childNodes.splice(at++,0,n);}}
}
const el=(name:string,attributes:Record<string,string>={},children:Node[]=[])=>new Node(name,attributes,children);
const text=()=>new Node('#text');

describe('wave 1 live fixes',()=>{
 it('tells the truth about regular cash expenses: they count in the budget (CSH-07)',()=>{
  expect(source).toContain('Списується з готівки щомісяця в день першої оплати й враховується в бюджеті.');
  expect(source).not.toContain('у бюджет не входить');
 });

 it('keeps the running quote strip when its markup is unchanged',()=>{
  let markup='<section>A</section>',writes=0;
  const ticker={set innerHTML(_value:string){writes++;},get innerHTML(){return '';}};
  const context:Record<string,unknown>={$:()=>ticker,marketRateStrip:()=>markup};
  runInNewContext(slice('let marketTickerHtml=null;','function marketTickerKey(')+';globalThis.renderMarketTicker=renderMarketTicker;',context);
  const renderTicker=context.renderMarketTicker as ()=>void;
  renderTicker();renderTicker();renderTicker();expect(writes).toBe(1);
  markup='<section class="is-paused">A</section>';renderTicker();renderTicker();expect(writes).toBe(2);
 });

 it('keeps the search field being typed in while the rest of the screen is replaced',()=>{
  const graft=webExports<{graftKeeping:(container:Node,fresh:Node,keep:Node)=>boolean}>('dom-patch.js',['graftKeeping']).graftKeeping;
  const field=el('INPUT',{id:'search',value:'ol','aria-label':'Пошук операцій'}),label=el('LABEL',{class:'tx-search'},[el('SVG'),field]);
  const toolbar=el('DIV',{class:'toolbar transaction-toolbar'},[label,el('SPAN',{class:'count'})]);
  const screen=el('DIV',{id:'screen'},[el('DIV',{class:'head'}),text(),toolbar,el('TABLE',{class:'old'})]);
  const freshField=el('INPUT',{id:'search',value:'old','aria-label':'Пошук операцій','data-new':'1'}),freshCount=el('SPAN',{class:'count new'}),freshTable=el('TABLE',{class:'new'});
  const fresh=el('#document-fragment',{},[el('DIV',{class:'head new'}),el('DIV',{class:'toolbar transaction-toolbar',hidden:''},[el('LABEL',{class:'tx-search'},[el('SVG',{class:'new'}),freshField]),freshCount]),freshTable]);
  expect(graft(screen,fresh,field)).toBe(true);
  // The same input element stays in the document, with its live value; the results around it are new.
  expect(screen.children.map(n=>n.getAttribute('class'))).toEqual(['head new','toolbar transaction-toolbar','new']);
  expect(screen.childNodes).toHaveLength(3);expect(screen.children[1]).toBe(toolbar);expect(toolbar.getAttribute('hidden')).toBe('');
  expect(toolbar.children[0]).toBe(label);expect(toolbar.children[1]).toBe(freshCount);expect(label.children[0]!.getAttribute('class')).toBe('new');
  expect(label.children[1]).toBe(field);expect(field.getAttribute('value')).toBe('ol');expect(field.getAttribute('data-new')).toBe('1');
  // A page without the field, or with it at another depth, is replaced as a whole.
  const lone=el('INPUT',{id:'search'}),other=el('DIV',{},[el('LABEL',{},[lone])]);
  expect(graft(other,el('#document-fragment',{},[el('P')]),lone)).toBe(false);
  expect(graft(other,el('#document-fragment',{},[el('INPUT',{id:'search'})]),lone)).toBe(false);
  expect(other.children[0]!.children[0]).toBe(lone);
 });

 it('renders the screen through the graft and refocuses only a replaced search field',()=>{
  expect(source).toContain(" fillScreen($('#screen'),{overview,investments:");expect(source).toContain("[page](),'#search,#collection-search');");
  expect(source).toContain("import {fillScreen,keepSearchFocus} from './dom-patch.js';");expect(source).not.toMatch(/function (?:graftKeeping|fillScreen|keepSearchFocus)\(/u);
  expect(source).not.toMatch(/\$\('#screen'\)\.innerHTML=\{overview/u);
  expect(source).not.toMatch(/\$\('#(?:collection-)?search'\)\.setSelectionRange/u);
  expect(source).toContain("render();keepSearchFocus(field,'#search',caret);navigation.remember();");
  expect(source).toContain("render();keepSearchFocus(field,'#collection-search',caret);navigation.remember();");
  const focus=vi.fn(),select=vi.fn(),replacement={focus,setSelectionRange:select},kept={isConnected:true};
  const root={activeElement:kept,querySelector:()=>replacement};
  const keep=webExports<{keepSearchFocus:(field:object,selector:string,caret:number,root:object)=>void}>('dom-patch.js',['keepSearchFocus']).keepSearchFocus;
  keep(kept,'#search',2,root);expect(focus).not.toHaveBeenCalled();
  keep({isConnected:false},'#search',2,root);expect(focus).toHaveBeenCalledTimes(1);expect(select).toHaveBeenCalledWith(2,2);
 });

 it('restarts the notice timer so a quick second notice keeps its full time',()=>{
  const timers=new Map<number,()=>void>();let next=0;
  const notice={textContent:'',hidden:true,className:''};
  const window={setTimeout:(callback:()=>void)=>{timers.set(++next,callback);return next;},clearTimeout:(id:number)=>{timers.delete(id);}};
  const context:Record<string,unknown>={$:()=>notice,window};
  runInNewContext(slice('let noticeTimer=null;','function failure(')+';globalThis.notice=notice;',context);
  const show=context.notice as (message:string)=>void;
  show('SYNTHETIC first');show('SYNTHETIC second');
  expect([...timers.keys()]).toEqual([2]);expect(notice.textContent).toBe('SYNTHETIC second');expect(notice.hidden).toBe(false);
  timers.get(2)!();expect(notice.hidden).toBe(true);
 });

 it('rereads the workspace, period and capital history after a report recalculation (RRF-07)',async()=>{
  expect(source).toContain("onReportRefreshed:refreshAfterReport,onReportState:markReportState});");
  const run=async(periodRevision:number)=>{
   const capital=vi.fn(),inbox=vi.fn(()=>[context.workspace,context.view,context.previous]),context:Record<string,unknown>={syncInbox:inbox,reportRefreshRequest:0,generation:3,period:'last12',workspace:{revision:1},view:{marker:'old'},previous:null,investmentPeriod:'last12|1',categoryInsightKey:'SYNTHETIC',waveKey:'last12|1',waveState:'ready',loadCapitalHistory:capital,probeReportRefresh:vi.fn(),
    api:async(path:string)=>path==='/api/workspace'?{revision:2}:{revision:periodRevision,comparison:{marker:'comparison'},marker:path}};
   runInNewContext(slice('async function refreshAfterReport(){','// Capital history feeds')+';globalThis.refreshAfterReport=refreshAfterReport;',context);
   await (context.refreshAfterReport as ()=>Promise<void>)();
   expect(capital).toHaveBeenCalledTimes(1);
   if(periodRevision===2)expect(inbox.mock.results.map(result=>result.value)).toEqual([[context.workspace,context.view,context.previous]]);
   else expect(inbox).not.toHaveBeenCalled();
   expect([context.investmentPeriod,context.categoryInsightKey,context.waveKey,context.waveState]).toEqual(['','','','idle']);
   return context;
  };
  const fresh=await run(2);
  expect(fresh.workspace).toEqual({revision:2});expect((fresh.view as {marker:string}).marker).toBe('/api/period?period=last12');expect(fresh.previous).toEqual({marker:'comparison'});
  // A period read from another revision leaves the old workspace, so the next chapter switch probes and reads again.
  const raced=await run(3);
  expect(raced.workspace).toEqual({revision:1});expect(raced.view).toEqual({marker:'old'});
 });

 it('discards an older report reread even when both reads resolve within the same navigation',async()=>{
  let finishOld:(value:unknown)=>void=()=>{};
  let workspaceReads=0,periodReads=0;
  const oldPeriod=new Promise(resolve=>{finishOld=resolve;});
  const inbox=vi.fn();
  const context={syncInbox:inbox,reportRefreshRequest:0,generation:3,period:'last12',workspace:{revision:1},view:{},previous:null,
   investmentPeriod:'',categoryInsightKey:'',waveKey:'',waveState:'idle',loadCapitalHistory:vi.fn(),probeReportRefresh:vi.fn(),
   api:async(path:string)=>path==='/api/workspace'?{revision:1+ ++workspaceReads}:++periodReads===1?oldPeriod:{revision:3,comparison:null}};
  const refresh=runInNewContext(slice('async function refreshAfterReport(){','// Capital history feeds')+'\nrefreshAfterReport',context);
  const first=refresh();
  await vi.waitFor(()=>expect(periodReads).toBe(1));
  await refresh();
  finishOld({revision:2,comparison:null});
  await first;
  expect(context.workspace.revision).toBe(3);
  expect(inbox).toHaveBeenCalledTimes(1);
 });

 it('prints the open page from Cmd+P without the removed print preview',()=>{
  expect(html).not.toContain('print-report');
  expect(source).not.toMatch(/printReport|tripPrintReport|tripDetails|print-preview|print-report|type==='print'/u);
  expect(style).not.toMatch(/print-report|print-preview|print-actions|print-title|print-break/u);
  const print=style.match(/@media print\{@page\{size:A4;margin:14mm\}[^@]*/u)?.[0]??'';
  expect(print).toContain('.app{display:block;min-height:0}');
  const hidden=print.match(/\}([^{}]*)\{display:none!important\}/u)?.[1]?.split(',')??[];
  expect(hidden).toEqual(expect.arrayContaining(['#market-ticker','#notice','.app-header','.topbar','.toolbar','.transaction-toolbar','.collection-toolbar','.page-actions']));
  expect(hidden).not.toContain('.app');expect(hidden).not.toContain('#screen');
 });

 it('declares the light-only colour scheme the stylesheet uses',()=>{
  expect(html).toContain('<meta name="color-scheme" content="light">');
  expect(style).toContain(':root{color-scheme:light}');
 });

 it('gives every button an explicit type; only form save buttons submit',()=>{
  const files=[...readdirSync('src/web').filter(f=>f.endsWith('.js')).map(f=>`src/web/${f}`),'src/web/index.html'];
  const tags=files.flatMap(file=>buttonTags(readFileSync(file,'utf8')).map(tag=>({file,tag})));
  expect(tags.length).toBeGreaterThan(100);
  expect(tags.filter(({tag})=>!/\btype="(?:button|submit)"/u.test(tag))).toEqual([]);
  expect(tags.filter(({tag})=>/\btype="submit"/u.test(tag)).every(({file})=>file==='src/web/app.js')).toBe(true);
  for(const file of files)expect(readFileSync(file,'utf8')).not.toMatch(/createElement\(['"]button['"]\)/u);
  const dynamic=files.flatMap(file=>dynamicButtonTags(readFileSync(file,'utf8')).map(tag=>({file,tag})));
  expect(dynamic.length).toBeGreaterThan(0);
  expect(dynamic.filter(({tag})=>!/\btype="button"/u.test(tag))).toEqual([]);
 });
});
