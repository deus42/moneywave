import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {webExports} from './support/web-script';

// UIP-11 (MW-062): ⌘K / Ctrl+K quick search over the loaded page state, without requests of its own. Synthetic data only.
type Item={label:string;search?:string;meta?:string;amount?:string;tone?:string;run:Record<string,unknown>;group?:string};
type Group={key:string;title:string;items:Item[]};
type Palette={
 foldText:(v:string)=>string;matchScore:(i:Item,q:string)=>number;paletteResults:(q:string,s:Record<string,Item[]>)=>Group[];
 prepareSources:(s:Record<string,Item[]>)=>Record<string,Item[]>;flatOptions:(g:Group[])=>Item[];moveActive:(i:number,d:number,n:number)=>number;
 paletteHtml:(g:Group[],active:number)=>string;isPaletteShortcut:(e:object)=>boolean;
 openCommandPalette:(o:object)=>{element:unknown;close:(restore?:boolean)=>void};
};
const palette=webExports<Palette>('command-palette.js',['foldText','matchScore','paletteResults','prepareSources','flatOptions','moveActive','paletteHtml','isPaletteShortcut','openCommandPalette']);
const app=readFileSync('src/web/app.js','utf8'),source=readFileSync('src/web/command-palette.js','utf8'),html=readFileSync('src/web/index.html','utf8');
const sources=()=>palette.prepareSources({
 chapters:['Огляд','Інвестиції','Бюджет','Поїздки','Покупки','Операції','Готівка','Виписки','Громадянство'].map(label=>({label,search:'розділ',run:{type:'page',page:label}})),
 actions:[{label:'+ Витрата готівкою',search:'дія',run:{type:'panel'}},{label:'Історія правок',search:'дія',run:{type:'history'}},{label:'Скасувати останню правку',search:'дія',run:{type:'undo'}}],
 categories:[{label:'Кафе та ресторани',search:'Кафе',tone:'orange',run:{type:'category',key:'Кафе'}},{label:'Подарунки',tone:'pink',run:{type:'category',key:'Подарунки'}}],
 collections:[{label:'SYNTHETIC Lisbon trip',meta:'Поїздка · 1 тра 2090',run:{type:'collection',id:'synthetic-trip'}},{label:'SYNTHETIC laptop',meta:'Покупка · 2 тра 2090',run:{type:'collection',id:'synthetic-purchase'}}],
 rows:Array.from({length:12},(_,i)=>({label:`SYNTHETIC Cafe ${i}`,meta:`${i+1} тра 2090 · SYNTHETIC bank`,amount:`€${i+1},00`,search:`SYNTHETIC CAFE RAW ${i} 2090-05-${String(i+1).padStart(2,'0')}`,run:{type:'row',id:`synthetic-${i}`}})),
 countries:[{label:'Ірландія',meta:'IE',search:'IE',run:{type:'country',code:'IE'}},{label:'Нідерланди',meta:'NL',search:'NL',run:{type:'country',code:'NL'}}],
});
const titles=(q:string)=>palette.paletteResults(q,sources()).map(g=>g.title);

describe('quick search results (UIP-11)',()=>{
 it('shows chapters and actions before typing, and groups typed matches in a fixed order',()=>{
  expect(titles('')).toEqual(['Розділи','Дії']);
  expect(palette.paletteResults('',sources())[0].items.map(i=>i.label)).toEqual(['Огляд','Інвестиції','Бюджет','Поїздки','Покупки','Операції','Готівка','Виписки','Громадянство']);
  expect(titles('кафе')).toEqual(['Категорії']);expect(titles('cafe')).toEqual(['Операції']);
  expect(titles('synthetic')).toEqual(['Поїздки й покупки','Операції']);
  expect(titles('ірл')).toEqual(['Країни']);expect(titles('nl')).toEqual(['Країни']);
  expect(titles('zzz-no-match')).toEqual([]);
 });
 it('needs two characters for operations and returns at most eight in their order',()=>{
  expect(titles('c')).not.toContain('Операції');
  const rows=palette.paletteResults('cafe',sources()).find(g=>g.key==='rows')!;
  expect(rows.items).toHaveLength(8);expect(rows.items.map(i=>i.run.id)).toEqual(Array.from({length:8},(_,i)=>`synthetic-${i}`));
  // Bank text and the date also match.
  expect(palette.paletteResults('raw 11 05-12',sources()).find(g=>g.key==='rows')!.items.map(i=>i.run.id)).toEqual(['synthetic-11']);
  expect(palette.paletteResults('2090-05-03',sources()).find(g=>g.key==='rows')!.items.map(i=>i.run.id)).toEqual(['synthetic-2']);
 });
 it('ranks a label that starts with the query above a word start, above any other match',()=>{
  const item=(label:string,search='')=>({label,search,run:{}});
  expect(palette.matchScore(item('Поїздки'),'поїз')).toBe(4);
  expect(palette.matchScore(item('+ Поїздка'),'поїз')).toBe(3);
  expect(palette.matchScore(item('Транспорт'),'спорт')).toBe(2);
  expect(palette.matchScore(item('Кафе','restaurant'),'restau')).toBe(1);
  expect(palette.matchScore(item('Кафе'),'кафе бар')).toBe(0);
  expect(palette.matchScore(item('Пʼятниця'),"п'ят")).toBe(4);
  const groups=palette.paletteResults('поїз',palette.prepareSources({chapters:[item('Огляд поїздок'),item('Поїздки')],actions:[item('+ Поїздка')]}));
  expect(groups[0].items.map(i=>i.label)).toEqual(['Поїздки','Огляд поїздок']);
 });
 it('marks amounts private, escapes text and links the active option for screen readers',()=>{
  const groups=palette.paletteResults('cafe 1',sources()),markup=palette.paletteHtml(groups,0);
  expect(markup).toContain('<span class="cp-amount" data-private>€1,00</span>');
  expect(markup.match(/class="cp-amount"/gu)?.length).toBe(markup.match(/class="cp-amount" data-private/gu)?.length);
  expect(markup).toContain('role="group" aria-labelledby="cp-group-0"');expect(markup).toContain('id="cp-opt-0" class="cp-option" data-index="0" aria-selected="true"');
  expect(palette.paletteHtml([{key:'x',title:'<i>',items:[{label:'<script>',run:{}}]}],0)).not.toContain('<script>');
  expect(palette.paletteHtml([],-1)).toContain('Нічого не знайдено');
  expect(palette.paletteHtml(palette.paletteResults('кафе',sources()),-1)).toContain('<i class="cp-dot mw-tone-orange" aria-hidden="true"></i>');
 });
 it('cycles the highlight and recognises ⌘K and Ctrl+K on any layout',()=>{
  expect(palette.moveActive(0,1,3)).toBe(1);expect(palette.moveActive(2,1,3)).toBe(0);expect(palette.moveActive(0,-1,3)).toBe(2);expect(palette.moveActive(-1,1,0)).toBe(-1);
  expect(palette.isPaletteShortcut({metaKey:true,key:'k',code:'KeyK'})).toBe(true);
  expect(palette.isPaletteShortcut({ctrlKey:true,key:'K',code:'KeyK'})).toBe(true);
  expect(palette.isPaletteShortcut({metaKey:true,key:'л',code:'KeyK'})).toBe(true);
  expect(palette.isPaletteShortcut({key:'k',code:'KeyK'})).toBe(false);
  expect(palette.isPaletteShortcut({metaKey:true,shiftKey:true,key:'k',code:'KeyK'})).toBe(false);
  expect(palette.isPaletteShortcut({ctrlKey:true,key:'j',code:'KeyJ'})).toBe(false);
 });
 it('searches without requests, in a centered modal dialog with one header trigger',()=>{
  expect(source).not.toMatch(/fetch\(|XMLHttpRequest|\bapi\(|style=/u);
  expect(source).toContain("dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true')");
  expect(html).toContain('<button type="button" id="command-trigger" class="command-button" data-action="commandPalette" aria-label="Швидкий пошук (⌘K)" title="Швидкий пошук (⌘K)">');
  expect(html.indexOf('id="command-trigger"')).toBeGreaterThan(html.indexOf('<div class="header-tools">'));
  // Five icons still leave the period label its words from 360 px (measured at 360–700 px in the synthetic check).
  const theme=readFileSync('src/web/theme.css','utf8');
  expect(theme).toContain('@media(max-width:700px){\n .app-header .header-inner{column-gap:6px}\n .header-tools{gap:0}\n .header-tools :is(.history-button,.privacy-button,.command-button),.header-tools .account-page-link{width:30px}\n .app-header .period-trigger{gap:4px;padding:0 8px}\n}');
  expect(theme).toContain('@media(max-width:380px){\n .header-tools :is(.history-button,.privacy-button,.command-button),.header-tools .account-page-link{width:28px}');
  const sourcesFn=app.slice(app.indexOf('function paletteSources(){'),app.indexOf('function openPalette(){'));
  expect(sourcesFn).not.toMatch(/\bapi\(|fetch\(|readAnalytics\(/u);
  expect(sourcesFn).toContain("amount:euro(r.eur,2)");
  // An open form with unsaved edits keeps the keyboard.
  expect(app).toContain('if(!detailPage.hidden&&formBaseline!==formFingerprint())return;\n infoPopovers.hideTip();inlinePicker?.close(true);closePeriodPicker(true);');
  expect(app).toContain("if(isPaletteShortcut(event)){if(detailPage.hidden||formBaseline===formFingerprint()){event.preventDefault();openPalette();}return;}");
 });
});

class El{
 children:El[]=[];parent:El|null=null;attrs=new Map<string,string>();listeners=new Map<string,((e:object)=>void)[]>();classes=new Set<string>();
 className='';id='';value='';html='';isConnected=true;focused=false;inert=false;
 classList={add:(c:string)=>this.classes.add(c),remove:(c:string)=>this.classes.delete(c)};
 set innerHTML(v:string){this.html=v;}get innerHTML(){return this.html;}
 setAttribute(k:string,v:string){this.attrs.set(k,v);}getAttribute(k:string){return this.attrs.get(k)??null;}removeAttribute(k:string){this.attrs.delete(k);}
 addEventListener(type:string,fn:(e:object)=>void,o?:{signal?:AbortSignal}){const list=this.listeners.get(type)??[];list.push(e=>{if(!o?.signal?.aborted)fn(e);});this.listeners.set(type,list);}
 dispatch(type:string,e:object){for(const fn of this.listeners.get(type)??[])fn(e);}
 append(...nodes:El[]){for(const n of nodes){n.parent=this;n.isConnected=true;this.children.push(n);}}
 remove(){this.isConnected=false;}
 focus(){this.focused=true;}
}
describe('quick search dialog (UIP-11)',()=>{
 it('opens with chapters, moves with arrows, runs with Enter, makes the page inert and gives everything back',()=>{
  const body=new El(),opener=new El(),screen=new El(),detail=new El(),input=new El(),list=new El(),ran:Item[]=[];detail.inert=true;
  const doc=Object.assign(new El(),{body,activeElement:opener,createElement:()=>{const el=new El();Object.assign(el,{querySelector:(s:string)=>s==='#command-input'?input:s==='#command-list'?list:null});return el;}});
  Object.assign(list,{querySelector:()=>null});
  const win={AbortController};
  const p=palette.openCommandPalette({sources:()=>({chapters:[{label:'Огляд',run:{type:'page',page:'overview'}},{label:'Бюджет',run:{type:'page',page:'budget'}}],actions:[{label:'Історія правок',run:{type:'history'}}]}),onRun:(i:Item)=>ran.push(i),background:[screen,detail],doc,win});
  expect(input.focused).toBe(true);expect(screen.inert).toBe(true);expect(body.classes.has('has-command-palette')).toBe(true);
  expect(input.getAttribute('aria-activedescendant')).toBe('cp-opt-0');
  const dialog=p.element as El,key=(k:string)=>dialog.dispatch('keydown',{key:k,preventDefault(){}});
  key('ArrowDown');key('ArrowDown');expect(input.getAttribute('aria-activedescendant')).toBe('cp-opt-2');
  key('ArrowDown');expect(input.getAttribute('aria-activedescendant')).toBe('cp-opt-0');
  key('ArrowUp');key('Enter');
  expect(ran.map(i=>i.label)).toEqual(['Історія правок']);
  expect(screen.inert).toBe(false);expect(detail.inert).toBe(true);expect(body.classes.has('has-command-palette')).toBe(false);
 });
 it('closes on Escape before the page sees the key and returns focus to the opener',()=>{
  const body=new El(),opener=new El(),input=new El(),list=new El();
  const doc=Object.assign(new El(),{body,activeElement:opener,createElement:()=>{const el=new El();Object.assign(el,{querySelector:(s:string)=>s==='#command-input'?input:s==='#command-list'?list:null});return el;}});
  Object.assign(list,{querySelector:()=>null});
  const p=palette.openCommandPalette({sources:()=>({chapters:[{label:'Огляд',run:{}}]}),onRun:()=>{throw new Error('NOT_EXPECTED');},doc,win:{AbortController}});
  let stopped=false;doc.dispatch('keydown',{key:'Escape',preventDefault(){},stopPropagation(){stopped=true;}});
  expect(stopped).toBe(true);expect(opener.focused).toBe(true);expect((p.element as El).isConnected).toBe(false);
 });
});
