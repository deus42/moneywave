import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {webExports} from './support/web-script';

// UIP-11 (MW-062): a click on a bank expense's category opens a short list beside it and saves at once. Synthetic rows only.
type Category={key:string;name:string;tone?:string};
type Inline={
 inlineCategoryEligible:(r:object|undefined,bank:object|undefined)=>boolean;
 filterCategories:(c:Category[],q:string)=>Category[];
 inlineRowChange:(override:object|undefined,bank:{id:string;excluded?:boolean},category:string)=>Record<string,unknown>;
 popoverPosition:(a:object,s:object,v:object)=>{left:number;top:number;above:boolean};
 moveIndex:(i:number,d:number,n:number)=>number;
 categoryListHtml:(c:Category[],active:number,current:string)=>string;
 openInlineCategory:(o:object)=>{element:Node;close:(restore?:boolean)=>void};
};
const inline=webExports<Inline>('inline-category.js',['inlineCategoryEligible','filterCategories','inlineRowChange','popoverPosition','moveIndex','categoryListHtml','openInlineCategory']);
const app=readFileSync('src/web/app.js','utf8'),source=readFileSync('src/web/inline-category.js','utf8');
const categories:Category[]=[{key:'Їжа',name:'Їжа',tone:'green'},{key:'Подарунки',name:'Подарунки',tone:'pink'},{key:'Кафе',name:'Кафе та ресторани',tone:'orange'},{key:'Транспорт',name:'Транспорт',tone:'sky'}];

describe('inline category list (UIP-11)',()=>{
 it('is offered only for bank expenses; splits, cash, trips and other operation types keep the record modal',()=>{
  const bank={id:'synthetic-a'},r={id:'synthetic-a',group:'Їжа',source:'synthetic'};
  expect(inline.inlineCategoryEligible(r,bank)).toBe(true);
  expect(inline.inlineCategoryEligible(r,undefined)).toBe(false);
  expect(inline.inlineCategoryEligible({...r,splitParent:true},bank)).toBe(false);
  expect(inline.inlineCategoryEligible({...r,splitParentId:'synthetic-p'},bank)).toBe(false);
  expect(inline.inlineCategoryEligible({...r,source:'manual_cash_expense'},bank)).toBe(false);
  expect(inline.inlineCategoryEligible({...r,trip:'SYNTHETIC trip'},bank)).toBe(false);
  for(const operationType of ['fx','cash_fx','excluded'])expect(inline.inlineCategoryEligible({...r,operationType,excluded:true},bank)).toBe(false);
  expect(inline.inlineCategoryEligible({...r,excluded:true},bank)).toBe(false);
 });
 it('filters by every typed word, prefers names that start with the query and keeps the given order otherwise',()=>{
  expect(inline.filterCategories(categories,'').map(c=>c.key)).toEqual(['Їжа','Подарунки','Кафе','Транспорт']);
  expect(inline.filterCategories(categories,'ТРАН').map(c=>c.key)).toEqual(['Транспорт']);
  expect(inline.filterCategories(categories,'ре').map(c=>c.key)).toEqual(['Кафе']);
  expect(inline.filterCategories(categories,'кафе рест').map(c=>c.key)).toEqual(['Кафе']);
  expect(inline.filterCategories(categories,'а').map(c=>c.key)).toEqual(['Їжа','Подарунки','Кафе','Транспорт']);
  expect(inline.filterCategories(categories,'zzz')).toEqual([]);
 });
 it('saves only the category: the stored name, note, exclusion, type and trip link stay as they are',()=>{
  const bank={id:'synthetic-a',excluded:false};
  expect(inline.inlineRowChange(undefined,bank,'Подарунки')).toEqual({action:'row',id:'synthetic-a',category:'Подарунки',note:'',excluded:false});
  const edited={category:'Їжа',name:'SYNTHETIC renamed',note:'SYNTHETIC note',excluded:false,operationType:'expense'};
  expect(inline.inlineRowChange(edited,bank,'Подарунки')).toEqual({action:'row',id:'synthetic-a',category:'Подарунки',name:'SYNTHETIC renamed',note:'SYNTHETIC note',excluded:false,operationType:'expense'});
  // A legacy note without a name stays a note; no trip field is sent, so the server keeps the link.
  const change=inline.inlineRowChange({category:'Їжа',note:'SYNTHETIC legacy',excluded:false},bank,'Кафе');
  expect(change).toEqual({action:'row',id:'synthetic-a',category:'Кафе',note:'SYNTHETIC legacy',excluded:false});
  expect(Object.hasOwn(change,'name')).toBe(false);expect(Object.hasOwn(change,'tripId')).toBe(false);
 });
 it('opens under its button, flips above near the bottom and never leaves the viewport',()=>{
  const size={width:280,height:300},viewport={width:390,height:844};
  expect(inline.popoverPosition({left:200,top:100,bottom:120},size,viewport)).toEqual({left:102,top:126,above:false});
  expect(inline.popoverPosition({left:20,top:700,bottom:720},size,viewport)).toEqual({left:20,top:394,above:true});
  expect(inline.popoverPosition({left:-40,top:100,bottom:120},size,viewport).left).toBe(8);
  // A viewport too short for either side keeps the list inside it.
  const tight=inline.popoverPosition({left:20,top:150,bottom:170},{width:280,height:500},{width:390,height:520});
  expect(tight.top).toBeGreaterThanOrEqual(8);expect(tight.top+500).toBeLessThanOrEqual(520);
 });
 it('moves the highlight with wrapping arrows and marks the current category',()=>{
  expect(inline.moveIndex(0,1,4)).toBe(1);expect(inline.moveIndex(3,1,4)).toBe(0);expect(inline.moveIndex(0,-1,4)).toBe(3);
  expect(inline.moveIndex(-1,1,4)).toBe(0);expect(inline.moveIndex(-1,-1,4)).toBe(3);expect(inline.moveIndex(0,1,0)).toBe(-1);
  const html=inline.categoryListHtml(categories,1,'Їжа');
  expect(html.match(/role="option"/gu)).toHaveLength(4);
  expect(html).toContain('id="ic-opt-1" class="ic-option mw-tone-pink" data-key="Подарунки" aria-selected="true"');
  expect(html).toContain('class="ic-option mw-tone-green is-current" data-key="Їжа" aria-selected="false"');
  expect(inline.categoryListHtml([{key:'<b>',name:'<b>'}],0,'')).toContain('data-key="&lt;b&gt;"');
  expect(inline.categoryListHtml([],-1,'')).toContain('Нічого не знайдено');
 });
 it('keeps the strict CSP: geometry through the style object, no inline style attributes',()=>{
  expect(source).not.toMatch(/style=/u);expect(source).toContain('pop.style.left=`${left}px`');
  expect(source).toContain('placeholder="Категорія…"');
 });
 it('opens from the category of a bank expense on Операції and leaves the row and other rows to the record modal',()=>{
  expect(app).toContain("import {inlineCategoryEligible,inlineRowChange,openInlineCategory} from './inline-category.js';");
  const click=app.slice(app.indexOf("if(b.matches('#screen .tx-cat')&&openInlinePicker(b))return;"));
  expect(click.indexOf("if(b.dataset.row){await showPanel({type:'row'")).toBeGreaterThan(0);
  const open=app.slice(app.indexOf('function openInlinePicker(button){'),app.indexOf('async function saveInlineCategory('));
  expect(open).toContain('if(!inlineCategoryEligible(r,bank))return false;');
  const save=app.slice(app.indexOf('async function saveInlineCategory('),app.indexOf('/* UIP-11: ⌘K'));
  expect(save).toContain("await api('/api/change',{...inlineRowChange(override,bank,category),revision:workspace.revision});");
  expect(save).toContain("await reload();notice('Збережено',{undo:true});");
 });
});

/** A minimal DOM for the picker: elements with listeners, classes, attributes and a body. */
class El{
 children:El[]=[];parent:El|null=null;attrs=new Map<string,string>();listeners=new Map<string,((e:object)=>void)[]>();style:Record<string,string>={};dataset:Record<string,string>={};
 className='';value='';id='';html='';isConnected=true;focused=false;
 constructor(public tag='div'){}
 set innerHTML(v:string){this.html=v;}
 get innerHTML(){return this.html;}
 setAttribute(k:string,v:string){this.attrs.set(k,v);if(k==='id')this.id=v;}
 getAttribute(k:string){return this.attrs.get(k)??null;}
 removeAttribute(k:string){this.attrs.delete(k);}
 addEventListener(type:string,fn:(e:object)=>void,o?:{signal?:AbortSignal}){const list=this.listeners.get(type)??[];const wrapped=(e:object)=>{if(!o?.signal?.aborted)fn(e);};list.push(wrapped);this.listeners.set(type,list);}
 dispatch(type:string,e:object){for(const fn of this.listeners.get(type)??[])fn(e);}
 append(...nodes:El[]){for(const n of nodes){n.parent=this;this.children.push(n);}}
 remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
 contains(n:unknown){for(let x=n as El|null;x;x=x.parent)if(x===this)return true;return false;}
 focus(){this.focused=true;}
 getBoundingClientRect(){return {left:40,top:200,bottom:220,width:120,height:20};}
 closest(){return null;}
}
function harness(){
 const body=new El('body'),doc=new El('document'),win=new El('window'),anchor=new El('button'),input=new El('input'),list=new El('ul');
 Object.assign(win,{innerHeight:844,AbortController});
 Object.assign(doc,{body,documentElement:{clientWidth:390},createElement:()=>{const pop=new El();Object.assign(pop,{querySelector:(s:string)=>s==='.ic-search'?input:s==='.ic-list'?list:null});input.parent=pop;list.parent=pop;return pop;}});
 Object.assign(list,{querySelector:()=>null});
 return {body,doc,win,anchor,input,list};
}
describe('inline category list interaction (UIP-11)',()=>{
 it('selects with the keyboard, saves a different category only, and Escape closes with focus on the category',()=>{
  const h=harness(),chosen:string[]=[];let closed=0;
  const picker=inline.openInlineCategory({anchor:h.anchor,categories,current:'Їжа',onSelect:(k:string)=>chosen.push(k),onClose:()=>closed++,doc:h.doc,win:h.win});
  const pop=picker.element as unknown as El;
  expect(h.input.focused).toBe(true);expect(pop.style.left).toBe('40px');expect(pop.style.top).toBe('226px');
  expect(h.anchor.getAttribute('aria-expanded')).toBe('true');expect(h.input.getAttribute('aria-activedescendant')).toBe('ic-opt-0');
  const key=(k:string)=>pop.dispatch('keydown',{key:k,preventDefault(){},stopPropagation(){}});
  key('ArrowDown');key('ArrowDown');expect(h.input.getAttribute('aria-activedescendant')).toBe('ic-opt-2');
  key('Enter');expect(chosen).toEqual(['Кафе']);expect(closed).toBe(1);expect(pop.isConnected).toBe(false);
  const again=inline.openInlineCategory({anchor:h.anchor,categories,current:'Їжа',onSelect:(k:string)=>chosen.push(k),doc:h.doc,win:h.win});
  h.anchor.focused=false;(again.element as unknown as El).dispatch('keydown',{key:'Escape',preventDefault(){},stopPropagation(){}});
  expect(chosen).toEqual(['Кафе']);expect(h.anchor.focused).toBe(true);expect(h.anchor.getAttribute('aria-expanded')).toBe('false');
 });
 it('filters while typing and closes without saving on a press outside',()=>{
  const h=harness(),chosen:string[]=[];
  const picker=inline.openInlineCategory({anchor:h.anchor,categories,current:'Їжа',onSelect:(k:string)=>chosen.push(k),doc:h.doc,win:h.win});
  h.input.value='тран';h.input.dispatch('input',{});expect(h.list.innerHTML).toContain('data-key="Транспорт"');expect(h.list.innerHTML).not.toContain('data-key="Їжа"');
  h.doc.dispatch('pointerdown',{target:{closest:()=>null}});
  expect((picker.element as unknown as El).isConnected).toBe(false);expect(chosen).toEqual([]);expect(h.anchor.focused).toBe(true);
 });
});
