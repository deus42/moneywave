import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {syntheticBranchWaves,syntheticCompleteWaves,syntheticVisualWaves} from '../fixtures/synthetic/waves';
import {groupWaveRoutes} from '../../src/server/workspace/wave-groups';
import type {WavesView} from '../../src/server/workspace/waves';

// Law audit for docs/specs/waves-diagram-laws.md (WAV-11). Synthetic fixtures only.
const source=readFileSync('src/web/waves.js','utf8').replace(/^import .*;$/gm,'').replaceAll('export function','function');
interface Box {id:string;kind:string;x:number;y:number;width:number;height:number;account?:{port?:string|null;type?:string}}
interface Chip extends Box {link:{id:string;routes:Array<{id:string}>;tone:string;conversion:boolean;possible:boolean;rows:unknown[]}}
interface Layout {nodes:Box[];chips:Chip[];edges:Array<{d:string;tone:string;arrow:boolean;back?:boolean;link:{id:string}}>;layers:Array<{kind:string;top:number;height:number;items:Box[]}>;width:number;height:number;available:number}
interface Diagram {wave:{id:string;routeIds:string[]};model:{links:Array<{id:string;from:string[];to:string[];routes:Array<{id:string}>}>};layout:Layout;html:string}
interface Profile {node:{width:number};chip:{width:number;height:number;conversion:number};port:{height:number};gap:{node:number;chip:number;dummy:number}}
const system=runInNewContext(source+'\nwaveDiagramSystem') as {fold:number;wide:Profile;narrow:Profile};
const diagram=(data:WavesView,options:{vertical?:boolean;width?:number}={})=>runInNewContext(source+`
 const wave=data.waves.filter(w=>w.routeIds.length>1).sort((a,b)=>b.routeIds.length-a.routeIds.length)[0];
 const context=waveContext(data),routes=wave.routeIds.map(id=>data.routes.find(r=>r.id===id)),model=waveDiagramModel(wave,routes,context);
 ({wave,model,layout:waveDiagramLayout(model,context,options),html:waveConnectedGraph(wave,routes,context,options)})`,{data,options}) as Diagram;
const call=(data:WavesView,expression:string,extra:Record<string,unknown>={})=>runInNewContext(`${source}\n${expression}`,{data,...extra}) as string;

/** Three identical transfers and one pair on separate paths after an existing branch. */
function syntheticFoldWaves():WavesView {
 const data=syntheticBranchWaves();
 data.accounts.push({id:'synthetic-savings',name:'SYNTHETIC savings',provider:'erste',currency:'EUR',type:'current',scope:'PERSONAL'},{id:'synthetic-two',name:'SYNTHETIC pair target',provider:'zen',currency:'EUR',type:'card',scope:'PERSONAL'});
 const add=(id:string,target:string,amount:string,date:string)=>{
  data.entries.push({...data.entries[0]!,id:`${id}-out`,accountId:'synthetic-revolut',amountMinor:`-${amount}`,reportMinor:`-${amount}`,direction:'debit',date,groupId:id},{...data.entries[1]!,id:`${id}-in`,accountId:target,amountMinor:amount,reportMinor:amount,direction:'credit',date,groupId:id});
  data.routes.push({...data.routes[0]!,id,entryIds:[`${id}-out`,`${id}-in`]});
 };
 for(const day of ['04','05','06'])add(`synthetic-repeat-${day}`,'synthetic-savings','25000',`2090-02-${day}`);
 for(const day of ['04','05'])add(`synthetic-pair-${day}`,'synthetic-two','7000',`2090-02-${day}`);
 data.waves=groupWaveRoutes(data.routes,data.entries);
 return data;
}
const scenarios:Array<[string,()=>WavesView]>=[['visual',syntheticVisualWaves],['branch',syntheticBranchWaves],['complete',syntheticCompleteWaves],['fold',syntheticFoldWaves]];
const profiles:Array<{vertical:boolean;width:number}>=[{vertical:false,width:940},{vertical:false,width:657},{vertical:true,width:354},{vertical:true,width:284}];
const numbers=(d:string)=>(d.match(/-?\d+(?:\.\d+)?/g)??[]).map(Number);
/** Samples every path command so an edge crossing a box interior is detected. */
function samples(d:string){
 const points:Array<[number,number]>=[],tokens=d.match(/[MCVHQ][^MCVHQ]*/g)??[];let x=0,y=0;
 for(const token of tokens){
  const n=numbers(token),command=token[0];
  if(command==='M'){[x,y]=[n[0]!,n[1]!];points.push([x,y]);}
  else if(command==='V'||command==='H'){const to=n[0]!;for(let t=1;t<=20;t++)points.push(command==='V'?[x,y+(to-y)*t/20]:[x+(to-x)*t/20,y]);if(command==='V')y=to;else x=to;}
  else{
   const cubic=command==='C',p=[[x,y],[n[0]!,n[1]!],[n[2]!,n[3]!],...(cubic?[[n[4]!,n[5]!]]:[])];
   for(let t=1;t<=20;t++){const u=t/20,w=cubic?[(1-u)**3,3*u*(1-u)**2,3*u*u*(1-u),u**3]:[(1-u)**2,2*u*(1-u),u*u];points.push([w.reduce((s,k,i)=>s+k*p[i]![0]!,0),w.reduce((s,k,i)=>s+k*p[i]![1]!,0)]);}
   [x,y]=p.at(-1) as [number,number];
  }
 }
 return points;
}
const inside=([x,y]:[number,number],b:Box)=>x>b.x+2&&x<b.x+b.width-2&&y>b.y+2&&y<b.y+b.height-2;

describe('Waves diagram laws (WAV-11)',()=>{
 it('W1: declares one downward axis where only cycle-closing edges return upward',()=>{
  for(const [name,make] of scenarios)for(const profile of profiles){
   const {layout}=diagram(make(),profile);
   for(const edge of layout.edges){
    const n=numbers(edge.d),[startY,endY]=[n[1]!,n.at(-1)!];
    if(edge.back)expect(endY,`${name} return`).toBeLessThan(startY);else expect(endY,`${name} ${edge.link.id}`).toBeGreaterThan(startY);
   }
   expect(layout.edges.filter(e=>e.back).map(e=>e.link.id),name).toEqual(name==='visual'?['synthetic-return']:[]);
  }
 });
 it('W2: sizes boxes by class and never by money',()=>{
  for(const [,make] of scenarios){
   const {layout}=diagram(make());
   for(const node of layout.nodes)if(node.account?.port)expect(node.height).toBe(system.wide.port.height);else expect(node.width).toBe(system.wide.node.width);
   for(const chip of layout.chips){expect(chip.width).toBe(system.wide.chip.width);expect(chip.height).toBe(chip.link.conversion?system.wide.chip.conversion:system.wide.chip.height);}
   for(const layer of layout.layers.filter(l=>l.kind==='row'))expect(new Set(layer.items.filter(i=>i.kind==='node'&&!i.account?.port).map(i=>i.height)).size).toBeLessThanOrEqual(1);
  }
  const box=({id,x,y,width,height}:Box)=>[id,x,y,width,height];
  const geometry=(data:WavesView)=>{const {layout}=diagram(data);return JSON.stringify([layout.nodes.map(box),layout.chips.map(box),layout.edges.map(e=>e.d),layout.width,layout.height]);};
  const scaled=syntheticCompleteWaves();
  for(const e of scaled.entries){e.amountMinor=`${e.amountMinor}000000`;if(e.reportMinor)e.reportMinor=`${e.reportMinor}000000`;}
  for(const r of scaled.routes)if(r.fx)Object.assign(r.fx,{soldMinor:`${r.fx.soldMinor}000000`,receivedMinor:`${r.fx.receivedMinor}000000`});
  expect(geometry(scaled)).toBe(geometry(syntheticCompleteWaves()));
 });
 it('W3: keeps card and chip faces within the information budget',()=>{
  const {html}=diagram(syntheticCompleteWaves()),faces=html.replace(/ title="[^"]*"/g,'');
  expect(faces).not.toMatch(/SYNTHETIC complete path|SYNTHETIC transfer|SOLE_PROPRIETOR|· ФОП/);
  for(const chip of html.match(/<button[^>]*class="wave-route wave-chip[\s\S]*?<\/button>/g)??[]){
   expect((chip.match(/wave-chip-flag/g)??[]).length).toBeLessThanOrEqual(1);
   expect(chip).not.toContain('.2090'); // One-year waves show day.month; the full interval heads the page.
  }
 });
 it('W4/W5: draws accounts and endpoint pills as boxes and every transfer as one chip on its edges',()=>{
  const {model,layout,html}=diagram(syntheticCompleteWaves());
  expect(new Set(layout.nodes.map(n=>n.id)).size).toBe(layout.nodes.length);
  expect(layout.chips.map(c=>c.id).sort()).toEqual(model.links.map(l=>l.id).sort());
  const ports=layout.nodes.filter(n=>n.account?.port);
  expect(ports.map(p=>p.account?.port).sort()).toEqual(['income','recipient']);
  expect((html.match(/class="wave-graph-account is-port"[^>]*><div xmlns="http:\/\/www.w3.org\/1999\/xhtml" class="wave-port/g)??[]).length).toBe(ports.length);
  const tone=(id:string)=>layout.edges.filter(e=>e.link.id===id).map(e=>e.tone);
  expect(tone('entry:synthetic-funding')).toEqual(['external','external']);
  expect(tone('entry:synthetic-unknown-out')).toEqual(['unknown','unknown']);
  expect(tone('synthetic-provider-fx')).toEqual(['hypothesis','confirmed']);
 });
 it('W6: folds three identical paths into one ×N chip that opens its members, without sums',()=>{
  const data=syntheticFoldWaves(),{model,layout,html}=diagram(data);
  const folds=model.links.filter(l=>l.routes.length>1);
  expect(folds).toHaveLength(1);expect(folds[0]!.id.startsWith('fold:')).toBe(true);expect(folds[0]!.routes).toHaveLength(system.fold);
  expect(html.replaceAll(' ',' ')).toContain('<b data-private>3 × 250,00 EUR</b>');expect(html.replaceAll(' ',' ')).not.toContain('750,00');
  expect(layout.chips.filter(c=>c.link.routes.some(r=>r.id.startsWith('synthetic-pair-')))).toHaveLength(2); // Two transfers stay separate.
  const page=call(data,'renderWaveDetail(data,id)',{id:folds[0]!.id});
  for(const day of ['04','05','06'])expect(page).toContain(`data-wave="synthetic-repeat-${day}"`);
  expect(call(data,'waveDetailTitle(data,id)',{id:folds[0]!.id})).toBe('Revolut → Erste · 3 перекази');
  for(const [id,amount] of [['synthetic-repeat-06-out','-26000'],['synthetic-repeat-06-in','26000']] as const)Object.assign(data.entries.find(e=>e.id===id)!,{amountMinor:amount,reportMinor:amount});
  expect(diagram(data).html).toContain('<b>3 перекази</b>');
  data.routes.find(r=>r.id==='synthetic-repeat-06')!.status='hypothesis';
  expect(diagram(data).model.links.filter(l=>l.routes.length>1)).toHaveLength(0); // Statuses never mix in one fold.
 });
 it('W7: keeps measured gaps, no box overlap or edge crossing, inside the available width',()=>{
  for(const [name,make] of scenarios)for(const profile of profiles){
   const {layout}=diagram(make(),profile),S=profile.vertical?system.narrow:system.wide,label=`${name} ${profile.width}`;
   expect(layout.width,label).toBeLessThanOrEqual(profile.width);
   for(const layer of layout.layers)for(let i=1;i<layer.items.length;i++){
    const a=layer.items[i-1]!,b=layer.items[i]!,need=a.kind==='dummy'||b.kind==='dummy'?S.gap.dummy:layer.kind==='row'?S.gap.node:S.gap.chip;
    expect(b.x-(a.x+a.width),label).toBeGreaterThanOrEqual(need);
   }
   const boxes=[...layout.nodes,...layout.chips];
   for(const [i,a] of boxes.entries())for(const b of boxes.slice(i+1))expect(a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height,`${label} ${a.id}/${b.id}`).toBe(false);
   for(const edge of layout.edges)for(const point of samples(edge.d))for(const box of boxes)expect(inside(point,box),`${label} ${edge.link.id} crosses ${box.id}`).toBe(false);
  }
 });
 it('W8: lists exactly the primitives projected in the current view',()=>{
  const labels=(html:string)=>[...html.matchAll(/<li>[\s\S]*?<span>([^<]+)<\/span><\/li>/g)].map(m=>m[1]).sort();
  for(const [name,make] of scenarios){
   const {layout,html}=diagram(make()),expected:string[]=[],tones=new Set(layout.edges.map(e=>e.tone));
   for(const [tone,label] of [['confirmed','Підтверджений переказ'],['hypothesis','Можливий зв’язок'],['external','Зовнішнє надходження'],['unknown','Невідома сторона']] as const)if(tones.has(tone))expected.push(label);
   if(layout.edges.some(e=>e.back))expected.push('Повернення на попередній рахунок');
   const kinds=new Set(layout.nodes.map(n=>n.account?.port??(n.account?.type==='cash'?'cash':'account')));
   if(kinds.has('account'))expected.push('Рахунок');if(kinds.has('cash'))expected.push('Готівка');
   if(kinds.has('income')||kinds.has('refund'))expected.push('Дохід або повернення ззовні');if(kinds.has('fx'))expected.push('Продаж валюти, рахунок невідомий');
   if(kinds.has('source')||kinds.has('recipient'))expected.push('Сторону не встановлено');
   if(layout.chips.some(c=>c.link.routes.length>1))expected.push('Кілька переказів одним шляхом');
   if(layout.chips.some(c=>c.link.conversion&&c.link.routes.length===1))expected.push('Сума списання в іншій валюті');
   expect(labels(html),name).toEqual(expected.sort());
  }
 });
 it('V3: marks list rows by provider without amounts, and renders deterministically',()=>{
  const data=syntheticVisualWaves(),list=call(data,'renderWaves(data,{limit:200})'),wave=data.waves!.find(w=>w.routeIds.length>1)!;
  const row=list.match(new RegExp(`<button[^>]*data-wave="${wave.id}"[\\s\\S]*?</button>`))![0];
  expect((row.match(/class="wave-mark /g)??[]).length).toBe(3); // ПриватБанк once, Revolut and cash.
  expect(row.match(/<span class="wave-marks"[\s\S]*?<\/span><\/span>/)![0]).not.toMatch(/\d{2},\d{2}|EUR/);
  expect(diagram(data).html).toBe(diagram(data).html);
 });
});
