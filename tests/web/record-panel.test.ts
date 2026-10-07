import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it,vi} from 'vitest';

const source=readFileSync('src/web/app.js','utf8');
const switches=source.slice(source.indexOf('function showPanel('),source.indexOf('/** Records listed beside'));
type Panel={type:string;id?:string;category?:string};
function panelFixture(){
 const focus=vi.fn(),remember=vi.fn(),visit=vi.fn(),render=vi.fn(async()=>{}),fingerprint=vi.fn(()=>'saved');
 let pending:(()=>Promise<void>)|undefined;
 const context={activePanel:{type:'row',id:'synthetic-a'},recordPanels:new Set(['row','operationSplit','budget','categories']),
  sidePanel:()=>true,formBaseline:'saved',formFingerprint:fingerprint,detailPage:{querySelector:()=>({focus})},
  $:()=>({focus}),showActivePanel:render,markOpenRecord:vi.fn(),navigation:{remember,visit},
  captureNavigation:()=>({page:'transactions',period:'2090',category:'SYNTHETIC food',query:'SYNTHETIC search',scroll:360}),
  requestLeave:(resume:()=>Promise<void>)=>{pending=resume;},window:{scrollY:360}};
 const functions=runInNewContext(switches+'\n({showPanel,switchRecord})',context) as {showPanel:(p:Panel,fromPage?:boolean)=>Promise<void>;switchRecord:(p:Panel)=>Promise<void>};
 return {...functions,context,focus,remember,visit,render,fingerprint,discard:()=>pending?.()};
}

describe('record panel navigation',()=>{
 it('replaces the open record without another history entry or losing the filtered list',async()=>{
  const t=panelFixture();await t.showPanel({type:'row',id:'synthetic-b'},true);
  expect(t.context.activePanel).toEqual({type:'row',id:'synthetic-b'});
  expect(t.visit).not.toHaveBeenCalled();expect(t.remember).toHaveBeenCalledOnce();
  expect(t.render).toHaveBeenCalledOnce();expect(t.focus).toHaveBeenCalledWith({preventScroll:true});
 });
 it('keeps a dirty record until explicit discard, then replaces it once',async()=>{
  const t=panelFixture();t.fingerprint.mockReturnValue('draft');
  await t.showPanel({type:'row',id:'synthetic-b'},true);
  expect(t.context.activePanel.id).toBe('synthetic-a');expect(t.render).not.toHaveBeenCalled();expect(t.remember).not.toHaveBeenCalled();
  await t.discard();expect(t.context.activePanel.id).toBe('synthetic-b');expect(t.remember).toHaveBeenCalledOnce();
 });
 it('keeps the current draft when its own row is selected again',async()=>{
  const t=panelFixture();t.fingerprint.mockReturnValue('draft');await t.showPanel({type:'row',id:'synthetic-a'},true);
  expect(t.context.activePanel.id).toBe('synthetic-a');expect(t.render).not.toHaveBeenCalled();expect(t.visit).not.toHaveBeenCalled();expect(t.remember).not.toHaveBeenCalled();expect(t.discard()).toBeUndefined();
 });
 it('replaces the budget periods of one category with another and ignores the open one',async()=>{
  const t=panelFixture(),context=t.context as {activePanel:Panel};context.activePanel={type:'budget',category:'SYNTHETIC food'};
  await t.showPanel({type:'budget',category:'SYNTHETIC food'},true);expect(t.render).not.toHaveBeenCalled();expect(t.remember).not.toHaveBeenCalled();
  await t.showPanel({type:'budget',category:'SYNTHETIC travel'},true);
  expect(context.activePanel).toEqual({type:'budget',category:'SYNTHETIC travel'});expect(t.visit).not.toHaveBeenCalled();expect(t.remember).toHaveBeenCalledOnce();
 });
 it('pushes a nested split editor while preserving the list and its scroll',async()=>{
  const t=panelFixture();await t.showPanel({type:'operationSplit',id:'synthetic-a'});
  expect(t.visit).toHaveBeenCalledWith(expect.objectContaining({page:'transactions',period:'2090',category:'SYNTHETIC food',query:'SYNTHETIC search',scroll:360,panel:{type:'operationSplit',id:'synthetic-a'}}));
  expect(t.remember).not.toHaveBeenCalled();
 });
 it('steps only within the visible deduplicated list and disables movement beyond its ends',()=>{
  const switchRecord=vi.fn(),context={document:{querySelectorAll:()=>['synthetic-a','synthetic-a','synthetic-b','synthetic-c'].map(id=>({dataset:{row:id}}))},activePanel:{type:'row',id:'synthetic-a'},switchRecord};
  const block=source.slice(source.indexOf('const listedRecords='),source.indexOf('const recordTrigger='));
  const step=runInNewContext(block+'\nstepRecord',context) as (delta:number)=>void;
  step(-1);expect(switchRecord).not.toHaveBeenCalled();step(1);expect(switchRecord).toHaveBeenLastCalledWith({type:'row',id:'synthetic-b'},'[data-step="1"]:not(:disabled)');
  context.activePanel.id='synthetic-c';switchRecord.mockClear();step(1);expect(switchRecord).not.toHaveBeenCalled();
  context.activePanel.id='synthetic-missing';step(1);expect(switchRecord).not.toHaveBeenCalled();
 });
});

describe('category drill-down context',()=>{
 const contextRenderer=source.slice(source.indexOf('function transactionContext('),source.indexOf('let categoryInsightKey='));
 const declarations=['esc','euro'].map(name=>source.split('\n').find(line=>line.startsWith(`const ${name} =`))).join('\n');
 const difference=source.slice(source.indexOf('function budgetDifference('),source.indexOf('function budgetSummary('));
 function render(category:string,categories:{category:string;actual:number;plan:number}[]){
  return runInNewContext(declarations+'\n'+difference+'\n'+contextRenderer+'\ntransactionContext()',{
   category,view:{categories},currentCategoryInsights:()=>null,renderCategoryComparison:()=>'',categoryName:(value:string)=>value,titlePeriod:()=>'Вересень 2090',
  }) as string;
 }
 it('uses the exact category read-model actual and plan, including refunds, independently of list search',()=>{
  const html=render('SYNTHETIC food',[{category:'SYNTHETIC food',actual:2299,plan:6000},{category:'SYNTHETIC other',actual:9900,plan:10000}]);
  expect(html).toContain('€22,99');expect(html).toContain('€60,00');expect(html).toContain('€37,01');
  expect(html).toContain('Вересень 2090');expect(html).not.toContain('€99');
  // UIP-05: «Лишилось» is signed; no «залишок» or «понад бюджет» words.
  expect(html).toContain('<span>Лишилось</span><strong class="">€37,01</strong>');expect(html).not.toMatch(/залишок|понад бюджет/u);
 });
 it('shows an over-budget difference, keeps missing limits explicit and escapes category labels',()=>{
  expect(render('SYNTHETIC food',[{category:'SYNTHETIC food',actual:8000,plan:6000}])).toContain('<strong class="ci-over">−€20,00</strong>');
  expect(render('SYNTHETIC food',[{category:'SYNTHETIC food',actual:8000,plan:0}])).toContain('<strong>—</strong>');
  const html=render('SYNTHETIC <food>',[]);expect(html).toContain('SYNTHETIC &lt;food&gt;');expect(html).not.toContain('Витрачено');
 });
 it('adds no category block to the ordinary Operations chapter',()=>{expect(render('',[])).toBe('');});
});
