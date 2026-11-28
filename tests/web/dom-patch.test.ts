import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {webExports} from './support/web-script';

// UIP-10: non-destructive screen updates keep a focused search field live (typing, caret and IME composition survive).
type Patch={
 graftKeeping:(container:Node,fresh:Node,keep:Node)=>boolean;
 fillScreen:(screen:Node,html:string,selector?:string)=>boolean;
 keepSearchFocus:(field:object,selector:string,caret:number,root?:object)=>void;
};
const patch=webExports<Patch>('dom-patch.js',['graftKeeping','fillScreen','keepSearchFocus']);
const app=readFileSync('src/web/app.js','utf8');

/** A minimal DOM: tree, siblings, attributes, `matches` by id list and `contains`. */
class Node{
 parentNode:Node|null=null;childNodes:Node[]=[];attrs=new Map<string,string>();ownerDocument:FakeDocument|null=null;html='';
 constructor(public nodeName:string,attributes:Record<string,string>={},children:Node[]=[]){for(const [k,v] of Object.entries(attributes))this.attrs.set(k,v);for(const c of children)this.append(c);}
 get id(){return this.attrs.get('id')??'';}
 get children(){return this.childNodes.filter(n=>n.nodeName!=='#text');}
 get attributes(){return [...this.attrs].map(([name,value])=>({name,value}));}
 get isConnected(){let n=this.parentNode;if(!n)return false;while(n.parentNode)n=n.parentNode;return n.nodeName==='#document';}
 set innerHTML(value:string){this.html=value;for(const c of [...this.childNodes])c.remove();}
 get innerHTML(){return this.html;}
 hasAttribute(name:string){return this.attrs.has(name);} getAttribute(name:string){return this.attrs.get(name)??null;}
 setAttribute(name:string,value:string){this.attrs.set(name,value);} removeAttribute(name:string){this.attrs.delete(name);}
 matches(selector:string){return selector.split(',').some(s=>s.trim()===`#${this.id}`);}
 contains(node:Node|null){for(let n=node;n;n=n.parentNode)if(n===this)return true;return false;}
 get previousSibling():Node|null{const s=this.parentNode?.childNodes;return s?s[s.indexOf(this)-1]??null:null;}
 get nextSibling():Node|null{const s=this.parentNode?.childNodes;return s?s[s.indexOf(this)+1]??null:null;}
 append(...nodes:Node[]){for(const n of nodes){n.remove();n.parentNode=this;this.childNodes.push(n);}}
 remove(){if(this.parentNode){this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this),1);this.parentNode=null;}}
 before(...nodes:Node[]){const p=this.parentNode!;for(const n of nodes){n.remove();n.parentNode=p;p.childNodes.splice(p.childNodes.indexOf(this),0,n);}}
 after(...nodes:Node[]){const p=this.parentNode!;let at=p.childNodes.indexOf(this)+1;for(const n of nodes){n.remove();n.parentNode=p;p.childNodes.splice(at++,0,n);}}
}
/** The document: its active element and a template whose parsed content the test provides. */
class FakeDocument extends Node{
 activeElement:Node|null=null;parsed:Node=new Node('#document-fragment');
 constructor(){super('#document');}
 createElement(){const parsed=():Node=>this.parsed;return {set innerHTML(_value:string){},get content(){return parsed();}};}
 querySelector(selector:string){const find=(n:Node):Node|null=>{if(n.matches(selector))return n;for(const c of n.children){const hit=find(c);if(hit)return hit;}return null;};return find(this);}
}
const el=(name:string,attributes:Record<string,string>={},children:Node[]=[])=>new Node(name,attributes,children);

function screenWithSearch(){
 const doc=new FakeDocument(),field=el('INPUT',{id:'search',value:'syn'}),toolbar=el('DIV',{class:'toolbar'},[el('LABEL',{},[field])]);
 const screen=el('DIV',{id:'screen'},[el('H1',{class:'old'}),toolbar,el('TABLE',{class:'old'})]);
 doc.append(screen);screen.ownerDocument=doc;
 doc.parsed=el('#document-fragment',{},[el('H1',{class:'new'}),el('DIV',{class:'toolbar'},[el('LABEL',{},[el('INPUT',{id:'search',value:'stale','aria-describedby':'count'})])]),el('TABLE',{class:'new'})]);
 return {doc,field,toolbar,screen};
}

describe('DOM patch module (UIP-10)',()=>{
 it('keeps the focused search field live while the markup around it is replaced',()=>{
  const {doc,field,toolbar,screen}=screenWithSearch();doc.activeElement=field;
  expect(patch.fillScreen(screen,'<new markup>','#search,#collection-search')).toBe(true);
  expect(screen.children.map(n=>n.getAttribute('class'))).toEqual(['new','toolbar','new']);
  expect(screen.children[1]).toBe(toolbar);expect(toolbar.children[0]!.children[0]).toBe(field);
  // The typed value stays; other attributes follow the new markup.
  expect(field.getAttribute('value')).toBe('syn');expect(field.getAttribute('aria-describedby')).toBe('count');
  expect(screen.innerHTML).toBe('');
 });
 it('replaces the whole screen when nothing matching is focused or the field moved',()=>{
  const first=screenWithSearch();
  expect(patch.fillScreen(first.screen,'<p>SYNTHETIC</p>','#search')).toBe(false);expect(first.screen.innerHTML).toBe('<p>SYNTHETIC</p>');expect(first.screen.children).toHaveLength(0);
  const other=screenWithSearch();other.doc.activeElement=other.field;
  expect(patch.fillScreen(other.screen,'<p>SYNTHETIC</p>','#collection-search')).toBe(false);expect(other.field.isConnected).toBe(false);
  const moved=screenWithSearch();moved.doc.activeElement=moved.field;moved.doc.parsed=el('#document-fragment',{},[el('INPUT',{id:'search'})]);
  expect(patch.fillScreen(moved.screen,'<input id="search">','#search')).toBe(false);expect(moved.screen.innerHTML).toBe('<input id="search">');
  const outside=screenWithSearch(),loose=el('INPUT',{id:'search'});outside.doc.append(loose);outside.doc.activeElement=loose;
  expect(patch.fillScreen(outside.screen,'<p>SYNTHETIC</p>','#search')).toBe(false);
  expect(patch.graftKeeping(outside.screen,outside.doc.parsed,el('INPUT'))).toBe(false);
 });
 it('gives focus and caret back only to a replaced search field',()=>{
  const {doc,field,screen}=screenWithSearch();doc.activeElement=field;
  const focus=vi.fn(),select=vi.fn(),root={activeElement:field,querySelector:()=>({focus,setSelectionRange:select})};
  patch.keepSearchFocus(field,'#search',2,root);expect(focus).not.toHaveBeenCalled();
  screen.innerHTML='';patch.keepSearchFocus(field,'#search',2,root);expect(focus).toHaveBeenCalledTimes(1);expect(select).toHaveBeenCalledWith(2,2);
  expect(()=>patch.keepSearchFocus({isConnected:false},'#search',1,{activeElement:null,querySelector:()=>null})).not.toThrow();
 });
 it('is the only copy: app.js fills the screen through it',()=>{
  expect(app).toContain("import {fillScreen,keepSearchFocus} from './dom-patch.js';");
  expect(app).not.toMatch(/function (?:graftKeeping|fillScreen|keepSearchFocus)\(/u);
 });
});
