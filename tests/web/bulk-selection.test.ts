import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatDeclarations} from './support/web-script';

// UIP-11 (MW-062): choosing operations on Операції for one bulk edit; nothing new shows at rest. Synthetic rows only.
const app=readFileSync('src/web/app.js','utf8'),theme=readFileSync('src/web/theme.css','utf8');
const slice=(from:string,to:string)=>{const a=app.indexOf(from),b=app.indexOf(to,a);if(a<0||b<0)throw new Error(`SLICE_MISSING:${from}`);return app.slice(a,b);};
const declarations=formatDeclarations('esc');
const bar=slice('const operationsWord=','async function bulkChange(');

function barContext(selected:string[]){
 const classes=new Set<string>();let html='';
 const screen={querySelector:()=>html?{contains:()=>false,set outerHTML(v:string){html=v;},remove(){html='';},querySelector:()=>({set textContent(_v:string){/* count */}})}:null,insertAdjacentHTML:(_where:string,v:string)=>{html=v;}};
 const context:Record<string,unknown>={
  page:'transactions',selectedTxIds:new Set(selected),
  workspace:{state:{collections:[{id:'synthetic-old',kind:'trip',name:'SYNTHETIC old trip',start:'2089-05-01'},{id:'synthetic-new',kind:'event',name:'SYNTHETIC new event',start:'2090-05-01'},{id:'synthetic-buy',kind:'purchase',name:'SYNTHETIC purchase',start:'2090-06-01'}]}},
  categoryKeys:()=>['Їжа','Подарунки'],categoryName:(c:string)=>c==='Їжа'?'Продукти':c,tripDates:(c:{start:string})=>c.start,
  $:()=>screen,document:{body:{classList:{toggle:(c:string,on:boolean)=>{if(on)classes.add(c);else classes.delete(c);},remove:(c:string)=>classes.delete(c)}},activeElement:null,querySelectorAll:()=>[]},
 };
 runInNewContext(declarations+'\n'+bar+'\nglobalThis.bulkBarHtml=bulkBarHtml;globalThis.syncBulkBar=syncBulkBar;globalThis.operationsWord=operationsWord;',context);
 return {context,classes,html:()=>html};
}

describe('bulk selection bar (UIP-11)',()=>{
 it('does not exist with nothing chosen and appears once an operation is chosen',()=>{
  const none=barContext([]);(none.context.syncBulkBar as ()=>void)();
  expect(none.html()).toBe('');expect(none.classes.has('has-tx-selection')).toBe(false);
  const two=barContext(['synthetic-a','synthetic-b']);(two.context.syncBulkBar as ()=>void)();
  expect(two.classes.has('has-tx-selection')).toBe(true);
  const html=two.html();
  expect(html).toContain('<div class="tx-bulk-bar" role="region" aria-label="Масові дії">');
  expect(html).toContain('Обрано 2');
  expect(html).toContain('<select class="select" data-bulk-category aria-label="Змінити категорію"><option value="" selected>Категорія…</option><option value="Їжа">Продукти</option><option value="Подарунки">Подарунки</option></select>');
  // Trips and events, newest first; purchases are not trips. Removing the link is the last choice.
  expect(html).toContain('<option value="" selected>Поїздка…</option><option value="synthetic-new">SYNTHETIC new event · 2090-05-01</option><option value="synthetic-old">SYNTHETIC old trip · 2089-05-01</option><option value="" data-remove-trip>Прибрати з поїздки</option>');
  expect(html).not.toContain('synthetic-buy');
  expect(html).toContain('<button type="button" class="tx-bulk-clear" data-action="clearTxSelection" aria-label="Скасувати вибір" title="Скасувати вибір">×</button>');
  expect(html.match(/<button(?![^>]*type="button")/gu)).toBeNull();
  // No helper text or summary in the bar: a count, two choices and the clear button.
  expect(html.replace(/<option[^>]*>[^<]*<\/option>/gu,'').replace(/<[^>]+>/gu,'').trim()).toBe('Обрано 2×');
 });
 it('names the count in Ukrainian plural forms',()=>{
  const word=barContext([]).context.operationsWord as (n:number)=>string;
  expect([1,2,4,5,11,12,21,22,25,101,111].map(word)).toEqual(['операцію','операції','операції','операцій','операцій','операцій','операцію','операції','операцій','операцію','операцій']);
 });
 it('gives a checkbox only to report rows that are not split or recorded cash, labelled with the row name',()=>{
  const renderer=slice('function transactionList(','/** Full category context');
  const report=new Set(['synthetic-a','synthetic-b']);
  const html=runInNewContext(declarations+'\nconst recordedCash=r=>r.source===\'manual_cash_expense\';const bulkSelectable=r=>!r.splitParent&&!r.splitParentId&&!recordedCash(r)&&report.has(r.id);\n'+renderer+'\ntransactionList(rows)',{
   report,selectedTxIds:new Set(['synthetic-b']),category:'',workspace:{},displayName:(r:{description:string})=>r.description,accountLabel:()=>'SYNTHETIC bank',rowTags:()=>'',
   rowTile:()=>'<span class="mw-cat tx-tile"></span>',rowTone:()=>'gray',nativeAmount:()=>null,cashflowRow:()=>true,rowCategoryLabel:()=>'Їжа',transactionDayLabel:(s:string)=>s,
   euro:(v:number)=>`€${v}`,
   rows:[{id:'synthetic-a',date:'2090-01-10',description:'SYNTHETIC A',eur:100},{id:'synthetic-b',date:'2090-01-10',description:'SYNTHETIC B',eur:200},
    {id:'split:synthetic-c:1',splitParentId:'synthetic-c',date:'2090-01-09',description:'SYNTHETIC part',eur:50},{id:'cash:synthetic-d',source:'manual_cash_expense',date:'2090-01-08',description:'SYNTHETIC cash',eur:20},
    {id:'user:synthetic-e',date:'2090-01-07',description:'SYNTHETIC manual payment',eur:30}],
  }) as string;
  expect(html.match(/class="tx-select"/gu)).toHaveLength(2);
  expect(html).toContain('<input type="checkbox" class="tx-select" data-tx-select="synthetic-a" aria-label="Обрати: SYNTHETIC A">');
  expect(html).toContain('<li class="tx-row is-selected"><input type="checkbox" class="tx-select" data-tx-select="synthetic-b" aria-label="Обрати: SYNTHETIC B" checked><span class="mw-cat tx-tile"></span>');
  expect(html).not.toMatch(/data-tx-select="(?:split|cash|user):/u);
 });
 it('submits one bulkRow edit, clears the choice and offers one undo',()=>{
  const change=slice("if(event.target.matches?.('[data-tx-select]')){","if(event.target.matches?.('.bg-sort-select'))");
  expect(change).toContain("if(box.checked&&selectedTxIds.size>=200){box.checked=false;notice('Можна обрати до 200 операцій');return;}");
  expect(change).toContain("if(event.target.value)await bulkChange({category:event.target.value});");
  expect(change).toContain("if(option?.hasAttribute('data-remove-trip'))await bulkChange({tripId:null});else if(event.target.value)await bulkChange({tripId:event.target.value});");
  const submit=slice('async function bulkChange(','/* UIP-11: one click');
  expect(submit).toContain("await api('/api/change',{action:'bulkRow',ids,...patch,revision:workspace.revision});");
  expect(submit).toContain('if(started===navigationRender)for(const id of ids)selectedTxIds.delete(id);');
  expect(submit).toContain("notice(`Оновлено ${ids.length} ${operationsWord(ids.length)}`,{undo:true});");

  expect(app).toContain("bulkRow:'Масова правка операцій'");
 });
 it('restores the controls and keeps the selected rows when the bulk edit fails',async()=>{
  const controls=[{tagName:'SELECT',disabled:false,selectedIndex:2},{tagName:'BUTTON',disabled:false}];
  const selectedTxIds=new Set(['synthetic-a','synthetic-b']),failures:unknown[]=[];
  const context={bulkSaving:false,selectedTxIds,reportRow:()=>true,window:{scrollY:0},navigationRender:1,
   document:{querySelectorAll:()=>controls},workspace:{revision:1},failure:(error:unknown)=>failures.push(error),
   api:async()=>{expect(controls.every(control=>control.disabled)).toBe(true);throw new Error('LINK_INELIGIBLE');}};
  const submit=runInNewContext(slice('async function bulkChange(','/* UIP-11: one click')+'\nbulkChange',context);
  await submit({tripId:'synthetic-trip'});
  expect(failures).toHaveLength(1);
  expect(selectedTxIds.size).toBe(2);
  expect(controls.every(control=>!control.disabled)).toBe(true);
  expect(controls[0].selectedIndex).toBe(0);
  expect(context.bulkSaving).toBe(false);
 });
 it('forgets the choice on a chapter or period change and on Escape',()=>{
  expect(slice('async function restoreNavigation(state){','function navigate(patch)')).toContain('resetPowerTools(samePage);');
  expect(app).toContain("function resetPowerTools(samePage){inlinePicker?.close(false);if(!samePage){selectedTxIds.clear();document.body.classList.remove('has-tx-selection');$('#screen>.tx-bulk-bar')?.remove();}}");
  expect(app).toContain("if(event.key==='Escape'&&page==='transactions'&&selectedTxIds.size&&detailPage.hidden&&!inlinePicker){event.preventDefault();clearTxSelection();}");
  expect(app).toContain('clearTxSelection:()=>clearTxSelection(),commandPalette:openPalette');
 });
 it('keeps rows clean at rest: the checkbox lies over the icon, hover shows it only on pointer screens, and the bar clears the phone tabs',()=>{
  expect(theme).toContain('.tx-select{grid-area:tile;z-index:1;justify-self:center;align-self:center;width:18px;height:18px;margin:0;accent-color:var(--mw-brand);cursor:pointer;opacity:0;');
  expect(theme).toContain('.tx-select:is(:checked,:focus-visible),.has-tx-selection .tx-select{opacity:1}');
  expect(theme).toContain('@media(hover:hover){.tx-row:hover .tx-select{opacity:1}.tx-row:hover .tx-select+.tx-tile{opacity:0}}');
  expect(theme).toMatch(/\.tx-bulk-bar\{position:fixed;left:0;right:0;bottom:calc\(20px \+ env\(safe-area-inset-bottom\)\);z-index:45;/u);
  expect(theme).toContain(' .tx-bulk-bar{left:12px;right:12px;bottom:calc(66px + env(safe-area-inset-bottom));width:auto;max-width:none;');
 });
});
