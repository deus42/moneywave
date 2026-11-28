import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {webExports} from './support/web-script';

// UIP-10: the centered record modal shell and the shared ⓘ popover live in modal.js.
type Rect={left:number;top:number;width:number;height:number;bottom:number};
type Modal={
 tipPosition:(a:object,s:object,v:object)=>{left:number;top:number;below:boolean};
 syncModalInert:(dialog:object,doc:object)=>void;openModalShell:(dialog:object,html:string,modal:boolean,doc:object,win:object)=>void;
 closeModalShell:(dialog:object,doc:object,win:object)=>void;lockPageScroll:(on:boolean,doc:object,win:object)=>void;
 bindModalBackdrop:(backdrop:object|null,dismiss:()=>void)=>void;
 bindInfoPopovers:(doc:object,win:object)=>{popover:Part;showTip:(tip:object,pin:boolean)=>void;hideTip:()=>void;owner:()=>unknown;dispose:()=>void};
 MODAL_BACKGROUND:string[];PAGE_PARTS:string[];
};
const modal=webExports<Modal>('modal.js',['tipPosition','syncModalInert','openModalShell','closeModalShell','lockPageScroll','bindModalBackdrop','bindInfoPopovers','MODAL_BACKGROUND','PAGE_PARTS'],{AbortController});
const source=readFileSync('src/web/modal.js','utf8'),app=readFileSync('src/web/app.js','utf8');

/** A page part: enough state for the shell (hidden, inert, classes, attributes, dataset, style). */
class Part{
 hidden=false;inert=false;innerHTML='';scrollTop=40;textContent='';dataset:Record<string,string>={};style:Record<string,string>={};attrs=new Map<string,string>();classes=new Set<string>();removed=false;
 rect:Rect={left:0,top:0,width:0,height:0,bottom:0};
 classList={contains:(c:string)=>this.classes.has(c),remove:(c:string)=>{this.classes.delete(c);},toggle:(c:string,on:boolean)=>{if(on)this.classes.add(c);else this.classes.delete(c);}};
 setAttribute(k:string,v:string){this.attrs.set(k,v);} removeAttribute(k:string){this.attrs.delete(k);} getAttribute(k:string){return this.attrs.get(k)??null;}
 getBoundingClientRect(){return this.rect;} remove(){this.removed=true;}
}
function page(){
 const parts=Object.fromEntries(['#market-ticker','.app-header','.masthead','#screen','#page-aside','#periods','#page-heading','.topbar','#record-backdrop'].map(s=>[s,new Part()])) as Record<string,Part>;
 const body=new Part(),root=Object.assign(new Part(),{clientWidth:1425}),dialog=new Part(),listeners:{type:string;fn:(e:object)=>void;signal?:AbortSignal}[]=[];
 const on=(type:string,fn:(e:object)=>void,options?:{signal?:AbortSignal})=>{listeners.push({type,fn,signal:options?.signal});};
 const created:Part[]=[];
 const doc={body:Object.assign(body,{append:(p:Part)=>created.push(p)}),documentElement:root,querySelector:(s:string)=>parts[s]??null,addEventListener:on,createElement:()=>{const p=new Part();return p;}};
 const win={innerWidth:1440,innerHeight:800,matchMedia:()=>({matches:true}),addEventListener:on,AbortController};
 const fire=(type:string,event:object)=>{for(const l of listeners)if(l.type===type&&!l.signal?.aborted)l.fn(event);};
 return {parts,body,root,dialog,doc,win,fire,listeners,created};
}

describe('record modal shell (UIP-08, UIP-10)',()=>{
 it('opens a record modal over the page: page parts stay, the rest turns inert, the dialog is labelled',()=>{
  const {parts,body,root,dialog,doc,win}=page();dialog.dataset.layout='wide';dialog.hidden=true;parts['.topbar']!.hidden=false;
  modal.openModalShell(dialog,'<h1>SYNTHETIC</h1>',true,doc,win);
  expect(dialog.innerHTML).toBe('<h1>SYNTHETIC</h1>');expect(dialog.dataset.layout).toBeUndefined();expect(dialog.hidden).toBe(false);expect(dialog.scrollTop).toBe(0);
  expect(dialog.classes.has('record-modal')).toBe(true);expect(body.classes.has('has-record-modal')).toBe(true);
  for(const s of modal.PAGE_PARTS)expect(parts[s]!.hidden,s).toBe(false);
  for(const s of modal.MODAL_BACKGROUND)expect(parts[s]!.inert,s).toBe(true);
  expect(parts['#record-backdrop']!.hidden).toBe(false);expect(parts['.topbar']!.hidden).toBe(true);
  expect(dialog.getAttribute('role')).toBe('dialog');expect(dialog.getAttribute('aria-modal')).toBe('true');
  // The page had a scrollbar, so its gutter stays while scrolling is locked.
  expect(root.style.scrollbarGutter).toBe('stable');
 });
 it('shows a full-page detail in place of the page, without a backdrop or dialog role',()=>{
  const {parts,body,root,dialog,doc,win}=page();
  modal.openModalShell(dialog,'<p>SYNTHETIC report</p>',false,doc,win);
  for(const s of modal.PAGE_PARTS)expect(parts[s]!.hidden,s).toBe(true);
  for(const s of modal.MODAL_BACKGROUND)expect(parts[s]!.inert,s).toBe(false);
  expect(body.classes.has('has-record-modal')).toBe(false);expect(dialog.classes.has('record-modal')).toBe(false);
  expect(parts['#record-backdrop']!.hidden).toBe(true);expect(dialog.getAttribute('role')).toBeNull();expect(root.style.scrollbarGutter).toBe('');
 });
 it('closes back to an interactive page and keeps no gutter without a scrollbar',()=>{
  const {parts,body,root,dialog,doc,win}=page();
  modal.openModalShell(dialog,'<h1>SYNTHETIC</h1>',true,doc,win);modal.closeModalShell(dialog,doc,win);
  expect(dialog.hidden).toBe(true);expect(dialog.innerHTML).toBe('');expect(dialog.classes.size).toBe(0);expect(body.classes.has('has-record-modal')).toBe(false);
  for(const s of [...modal.PAGE_PARTS,...modal.MODAL_BACKGROUND])expect([parts[s]!.hidden,parts[s]!.inert],s).toEqual([false,false]);
  expect(parts['#record-backdrop']!.hidden).toBe(true);expect(dialog.getAttribute('aria-modal')).toBeNull();expect(root.style.scrollbarGutter).toBe('');
  modal.lockPageScroll(true,{documentElement:root},{innerWidth:1425});expect(root.style.scrollbarGutter).toBe('');
 });
 it('dismisses from the backdrop through the given guard',()=>{
  let click:(()=>void)|undefined;const dismiss=vi.fn();
  modal.bindModalBackdrop({addEventListener:(type:string,fn:()=>void)=>{if(type==='click')click=fn;}},dismiss);click!();expect(dismiss).toHaveBeenCalledTimes(1);
  expect(()=>modal.bindModalBackdrop(null,dismiss)).not.toThrow();
 });
 it('is the only modal shell: app.js opens and clears records through it',()=>{
  expect(app).toContain("import {bindInfoPopovers,bindModalBackdrop,openModalShell,closeModalShell,MODAL_BACKGROUND} from './modal.js';");
  expect(app).not.toMatch(/function (?:syncModalInert|lockPageScroll|mountInfoTips|tipPosition)\(/u);
  expect(source).not.toMatch(/\bstyle=/u);
 });
});

describe('ⓘ popover runtime (UIP-08, UIP-10)',()=>{
 class Tip extends Part{closest(s:string){return s.startsWith('.mw-tip')?this:null;} contains(n:unknown){return n===this;} matches(){return true;}}
 const tip=(text:string,rect:Rect)=>{const t=new Tip();t.rect=rect;t.dataset.tip=text;return t;};
 it('keeps the popover inside the viewport on every edge',()=>{
  const size={width:200,height:40},viewport={width:390,height:800};
  expect(modal.tipPosition({left:2,width:14,top:300,bottom:314},size,viewport)).toEqual({left:8,top:252,below:false});
  expect(modal.tipPosition({left:380,width:14,top:300,bottom:314},size,viewport)).toEqual({left:182,top:252,below:false});
  expect(modal.tipPosition({left:180,width:14,top:10,bottom:24},size,viewport)).toEqual({left:87,top:32,below:true});
  // Wider than the screen: pinned to the left margin.
  expect(modal.tipPosition({left:100,width:14,top:300,bottom:314},{width:500,height:40},viewport).left).toBe(8);
 });
 it('opens on tap, pins, closes on a second tap, outside click, Escape and scroll, then disposes cleanly',()=>{
  const {doc,win,fire,created}=page(),mark=tip('SYNTHETIC explanation',{left:1420,width:14,top:300,bottom:314,height:14});
  const tips=modal.bindInfoPopovers(doc,win),pop=created[0]!;
  expect(pop).toBe(tips.popover);expect(pop.hidden).toBe(true);expect(pop.getAttribute('aria-hidden')).toBe('true');
  pop.rect={left:0,top:0,width:200,height:40,bottom:40};
  const prevent=vi.fn(),click={target:mark,preventDefault:prevent};
  fire('click',click);
  expect(pop.hidden).toBe(false);expect(pop.textContent).toBe('SYNTHETIC explanation');expect(mark.getAttribute('aria-expanded')).toBe('true');expect(prevent).toHaveBeenCalled();
  // Clamped to the 1425px document width, above the mark.
  expect([pop.style.left,pop.style.top,pop.dataset.side]).toEqual(['1217px','252px','above']);
  fire('click',click);expect(pop.hidden).toBe(true);expect(mark.getAttribute('aria-expanded')).toBe('false');
  fire('click',click);fire('click',{target:{closest:()=>null}});expect(pop.hidden).toBe(true);
  fire('click',click);const stop=vi.fn();fire('keydown',{key:'Escape',stopPropagation:stop,preventDefault:vi.fn()});expect(pop.hidden).toBe(true);expect(stop).toHaveBeenCalled();
  // Escape without an open popover is left to the modal and the picker.
  const untouched=vi.fn();fire('keydown',{key:'Escape',stopPropagation:untouched,preventDefault:untouched});expect(untouched).not.toHaveBeenCalled();
  fire('click',click);fire('scroll',{});expect(pop.hidden).toBe(true);
  tips.showTip(mark,false);expect(tips.owner()).toBe(mark);
  tips.dispose();expect(pop.removed).toBe(true);expect(pop.hidden).toBe(true);
  fire('click',click);expect(pop.hidden).toBe(true);
 });
 it('previews on hover with a fine pointer and keeps a pinned popover',()=>{
  const {doc,win,fire,created}=page(),mark=tip('SYNTHETIC hover',{left:100,width:14,top:300,bottom:314,height:14});
  modal.bindInfoPopovers(doc,win);const pop=created[0]!;
  fire('mouseover',{target:mark});expect(pop.hidden).toBe(false);
  fire('mouseout',{target:mark,relatedTarget:null});expect(pop.hidden).toBe(true);
  fire('click',{target:mark,preventDefault:()=>{}});fire('mouseout',{target:mark,relatedTarget:null});expect(pop.hidden).toBe(false);
 });
});
