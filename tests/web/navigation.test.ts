import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';

type Snapshot={page:string;period:string;category?:string;transactionStatus?:string;query?:string;scroll?:number;panel?:{type:string;id:string}|null};
type Stamp={kind:string;scope:string;id:string;index:number};
type Options={history:HistoryDouble;listen:(f:(e:{state:Stamp})=>void)=>void;capture:()=>Snapshot;restore:(s:Snapshot)=>void;fallback:()=>Snapshot;url:(s:Snapshot)=>string;dirty:()=>boolean;confirm:(resume:()=>void)=>void;changed:()=>void};
type Navigation={start:(s:Snapshot)=>void;visit:(s:Snapshot,force?:boolean)=>void;remember:()=>void;back:(force?:boolean)=>void;forward:()=>void;canBack:()=>boolean;canForward:()=>boolean;previous:()=>Snapshot|undefined};
type RouteOptions={defaults:Snapshot;pages:Record<string,string>;validPeriod:(value:string|null)=>boolean;validCategory?:(value:string)=>boolean};
const source=readFileSync('src/web/navigation.js','utf8').replaceAll('export function ','function ');
const {createNavigation,navigationUrl,readNavigationUrl,shouldNavigateInPlace}=runInNewContext(source+'\n({createNavigation,navigationUrl,readNavigationUrl,shouldNavigateInPlace})',{crypto,structuredClone,URLSearchParams}) as {
 createNavigation:(o:Options)=>Navigation;
 navigationUrl:(s:Snapshot)=>string;
 readNavigationUrl:(search:string,options:RouteOptions)=>Snapshot;
 shouldNavigateInPlace:(event:object)=>boolean;
};
const routeOptions:RouteOptions={defaults:{page:'overview',period:'all',category:'',query:'',panel:null,scroll:0},pages:{overview:'Overview',investments:'Investments',transactions:'Operations',budget:'Budget',events:'Events',purchases:'Purchases',cash:'Cash'},validPeriod:value=>['2090','all'].includes(value??'')};
class HistoryDouble {
 entries:{state:Stamp;url:string}[]=[];position=-1;listeners:((e:{state:Stamp})=>void)[]=[];
 get state(){return this.entries[this.position]?.state;}
 replaceState(state:Stamp,_unused:string,url:string){if(this.position<0){this.position=0;this.entries.push({state,url});}else this.entries[this.position]={state,url};}
 pushState(state:Stamp,_unused:string,url:string){this.entries.splice(this.position+1);this.entries.push({state,url});this.position++;}
 go(delta:number){const next=this.position+delta;if(next<0||next>=this.entries.length)return;this.position=next;for(const listener of this.listeners)listener({state:this.state});}
 back(){this.go(-1);}forward(){this.go(1);}
}
function setup(history=new HistoryDouble(),search='?page=budget&period=2090'){
 let current:Snapshot=readNavigationUrl(history.entries[history.position]?.url??search,routeOptions),dirty=false,resume:(()=>void)|undefined;
 if(!history.state&&search==='?page=budget&period=2090')current.scroll=400;
 const navigation=createNavigation({history,listen:f=>history.listeners.push(f),capture:()=>structuredClone(current),restore:s=>{current=s;},fallback:()=>readNavigationUrl(history.entries[history.position].url,routeOptions),url:navigationUrl,dirty:()=>dirty,confirm:fn=>{resume=fn;},changed:()=>{}});
 navigation.start(current);
 return {history,navigation,get current(){return current;},edit:(s:Partial<Snapshot>)=>{current={...current,...s};},setDirty:(value:boolean)=>{dirty=value;},confirm:()=>{dirty=false;resume?.();}};
}
describe('private in-memory navigation with browser history',()=>{
 it('returns from operation detail to filtered transactions and then the original scrolled budget',()=>{
  const t=setup();t.navigation.visit({page:'transactions',period:'2090',category:'SYNTHETIC gifts',query:'',scroll:0});
  t.edit({query:'SYNTHETIC private merchant',scroll:160});t.navigation.remember();
  t.navigation.visit({...t.current,panel:{type:'row',id:'synthetic-id'}});
  t.navigation.back();expect(t.current).toMatchObject({page:'transactions',category:'SYNTHETIC gifts',query:'SYNTHETIC private merchant',scroll:160});
  t.navigation.back();expect(t.navigation.canForward()).toBe(true);expect(t.current).toMatchObject({page:'budget',period:'2090',scroll:400,panel:null});
  t.navigation.forward();t.navigation.forward();expect(t.current.panel?.id).toBe('synthetic-id');
 });
 it('persists category/type only in the URL and keeps private filters out of opaque history stamps',()=>{
  const t=setup();t.navigation.visit({page:'transactions',period:'2090',category:'SYNTHETIC sensitive category',query:'SYNTHETIC private description',panel:{type:'row',id:'synthetic-row-id'}});
  const persisted=JSON.stringify(t.history.entries);expect(persisted).not.toMatch(/private|description|panel/);expect(t.history.entries).toHaveLength(2);
  expect(t.history.entries[1].url).toBe('/transactions?period=2090&category=SYNTHETIC+sensitive+category&transaction=synthetic-row-id');
  expect(JSON.stringify(t.history.entries[1].state)).not.toMatch(/synthetic-row-id|sensitive|category|query/);
  t.edit({query:'changed query'});t.navigation.remember();t.navigation.remember();expect(t.history.entries).toHaveLength(2);
 });
 it('bounces browser Back when an edit is dirty and continues only after explicit discard',()=>{
  const t=setup();t.navigation.visit({page:'transactions',period:'2090',panel:{type:'row',id:'synthetic-row'}});t.setDirty(true);
  t.history.back();expect(t.history.position).toBe(1);expect(t.current.panel?.id).toBe('synthetic-row');
  t.confirm();expect(t.history.position).toBe(0);expect(t.current.page).toBe('budget');
 });
 it('guards explicit navigation, supports forced close after save, and cuts stale forward branches',()=>{
  const t=setup();t.setDirty(true);t.navigation.visit({page:'transactions',period:'2090'});expect(t.current.page).toBe('budget');t.confirm();expect(t.current.page).toBe('transactions');
  t.setDirty(true);t.navigation.back(true);expect(t.current.page).toBe('budget');t.setDirty(false);
  t.navigation.visit({page:'events',period:'2090'});t.navigation.forward();expect(t.current.page).toBe('events');expect(t.history.entries).toHaveLength(2);expect(t.navigation.canForward()).toBe(false);
 });
 it('restores category and type after reload/copied link and Back/Forward without persisting search',()=>{
  const first=setup();first.navigation.visit({page:'transactions',period:'2090',category:'SYNTHETIC food',transactionStatus:'expenses',query:'SYNTHETIC private'});
  const copied=first.history.entries[first.history.position].url;first.history.listeners=[];
  const next=setup(first.history),newTab=setup(new HistoryDouble(),copied);
  for(const t of [next,newTab])expect(t.current).toMatchObject({page:'transactions',category:'SYNTHETIC food',transactionStatus:'expenses',query:''});
  expect(next.navigation.canBack()).toBe(true);next.navigation.back();expect(next.current.page).toBe('budget');next.navigation.forward();expect(next.current.category).toBe('SYNTHETIC food');
 });
 it('reopens the selected operation on reload and from a copied URL, without retaining private filters',()=>{
  const first=setup();first.navigation.visit({page:'transactions',period:'2090',query:'SYNTHETIC private merchant',panel:{type:'row',id:'cash:synthetic-id'}});
  const copied=first.history.entries[first.history.position].url;
  first.history.listeners=[];
  const reloaded=setup(first.history),newTab=setup(new HistoryDouble(),copied);
  for(const t of [reloaded,newTab])expect(t.current).toMatchObject({page:'transactions',period:'2090',query:'',panel:{type:'row',id:'cash:synthetic-id'}});
  reloaded.navigation.back();expect(reloaded.current.panel).toBeNull();reloaded.navigation.forward();expect(reloaded.current.panel?.id).toBe('cash:synthetic-id');
 });
 it('removes the operation parameter on list navigation and restores it with browser Back',()=>{
  const t=setup(new HistoryDouble(),'?transaction=synthetic-row');
  expect(t.current).toMatchObject({page:'transactions',period:'all',panel:{type:'row',id:'synthetic-row'}});
  t.navigation.visit({...t.current,panel:null});expect(t.history.entries[t.history.position].url).toBe('/transactions?period=all');
  t.navigation.back();expect(t.current.panel?.id).toBe('synthetic-row');
 });
 it('retains category/type through period and record changes and removes them when reset or cleared',()=>{
  const t=setup();t.navigation.visit({page:'transactions',period:'2090',category:'SYNTHETIC food',transactionStatus:'expenses'});
  t.navigation.visit({...t.current,period:'all',panel:{type:'row',id:'synthetic-row'}});
  const copied=t.history.entries[t.history.position].url;
  expect(setup(new HistoryDouble(),copied).current).toMatchObject({period:'all',category:'SYNTHETIC food',transactionStatus:'expenses',panel:{type:'row',id:'synthetic-row'}});
  t.navigation.visit({...t.current,panel:null});
  expect(t.history.entries[t.history.position].url).toBe('/transactions?period=all&category=SYNTHETIC+food&type=expenses');
  const count=t.history.entries.length;
  t.edit({category:'SYNTHETIC other',transactionStatus:'refunds'});t.navigation.remember();
  expect(t.history.entries[t.history.position].url).toBe('/transactions?period=all&category=SYNTHETIC+other&type=refunds');
  t.edit({category:'',transactionStatus:'all'});t.navigation.remember();
  expect(t.history.entries[t.history.position].url).toBe('/transactions?period=all');expect(t.history.entries).toHaveLength(count);
  t.navigation.back();expect(t.current).toMatchObject({category:'SYNTHETIC food',panel:{type:'row',id:'synthetic-row'}});
  t.navigation.forward();expect(t.current).toMatchObject({category:'',transactionStatus:'all',panel:null});
 });
 it('round-trips exact category identity and allowlisted types without using display aliases',()=>{
  for(const category of ['SYNTHETIC Продукти','SYNTHETIC Здоров’я & краса + / ? = #','SYNTHETIC original']){
   const options={...routeOptions,validCategory:(value:string)=>value===category};
   for(const transactionStatus of ['all','expenses','spending','cash','refunds','cash_fx','excluded','review']){
    const url=navigationUrl({page:'transactions',period:'2090',category,transactionStatus});
    expect(readNavigationUrl(url,options)).toMatchObject({category,transactionStatus,query:''});
   }
   expect(readNavigationUrl(navigationUrl({page:'transactions',period:'2090',category}),options)).toMatchObject({category,transactionStatus:'all'});
  }
  const options={...routeOptions,validCategory:(value:string)=>value==='SYNTHETIC original'};
  for(const category of ['SYNTHETIC alias','unknown','x'.repeat(241),'']){
   const address='/transactions?period=2090&category='+encodeURIComponent(category)+'&type=refunds';
   const parsed=readNavigationUrl(address,options);
   expect(parsed).toMatchObject({category:'',transactionStatus:'all'});expect(navigationUrl(parsed)).toBe('/transactions?period=2090');
  }
  expect(readNavigationUrl('/transactions?category=SYNTHETIC+original&type=unsupported',options)).toMatchObject({category:'SYNTHETIC original',transactionStatus:'all'});
  expect(navigationUrl({page:'transactions',period:'all',category:'x'.repeat(241),transactionStatus:'expenses'})).toBe('/transactions?period=all');
  for(const page of Object.keys(routeOptions.pages).filter(page=>page!=='transactions')){
   expect(navigationUrl({page,period:'2090',category:'SYNTHETIC original',transactionStatus:'expenses'})).toBe(`/${page}?period=2090`);
   expect(readNavigationUrl(`/${page}?period=2090&category=SYNTHETIC+original&type=expenses`,options)).toMatchObject({page,category:'',transactionStatus:'all'});
  }
 });
 it('round-trips composite record IDs, preserves the source section, and ignores extra URL data',()=>{
  for(const id of ['user:synthetic-collection:synthetic-payment','split:synthetic-row:synthetic-part','synthetic/&?=+#']){
   const url=navigationUrl({page:'cash',period:'2090',panel:{type:'row',id}});
   expect(readNavigationUrl(url+'&query=private&category=private',routeOptions)).toMatchObject({page:'cash',period:'2090',query:'',category:'',panel:{type:'row',id}});
  }
  expect(readNavigationUrl('',routeOptions)).toMatchObject({page:'overview',period:'last12'});
  expect(readNavigationUrl('?page=overview&period=all',routeOptions)).toMatchObject({page:'overview',period:'all'});
  expect(readNavigationUrl('?page=overview&period=2090',routeOptions)).toMatchObject({page:'overview',period:'2090'});
  expect(readNavigationUrl('?page=budget',routeOptions)).toMatchObject({page:'budget',period:'all'});
  expect(readNavigationUrl('?page=missing&period=missing&transaction=',routeOptions)).toMatchObject({page:'overview',period:'last12',panel:null});
  expect(navigationUrl({page:'transactions',period:'all',panel:{type:'operationSplit',id:'synthetic-row'}})).toContain('transaction=synthetic-row');
 });
});

it('round-trips all chapter paths, retains safe selections and reads legacy bookmarks',()=>{
 for(const page of Object.keys(routeOptions.pages)){
  const path=navigationUrl({page,period:'2090'});expect(path).toBe(`/${page}?period=2090`);
  expect(readNavigationUrl(path,routeOptions)).toMatchObject({page,period:'2090'});
  expect(readNavigationUrl(`/${page}/?period=all&page=budget`,routeOptions)).toMatchObject({page,period:'all'});
  expect(readNavigationUrl(`/?page=${page}&period=2090`,routeOptions)).toMatchObject({page,period:'2090'});
 }
 expect(readNavigationUrl('/investments',routeOptions)).toMatchObject({page:'investments',period:'all'});
 expect(readNavigationUrl('/overview',routeOptions)).toMatchObject({page:'overview',period:'last12'});
 // Waves live on the overview (owner, 2026-09-27): legacy Waves links open it and keep a valid period.
 const waves=readNavigationUrl('/waves?period=all&view=routes&wave=synthetic-wave',routeOptions);
 expect(waves).toMatchObject({page:'overview',period:'all',panel:null});expect(waves).not.toHaveProperty('waveView');
 expect(navigationUrl(waves)).toBe('/overview?period=all');
 expect(readNavigationUrl('/?page=waves&period=2090',routeOptions)).toMatchObject({page:'overview',period:'2090'});
 expect(readNavigationUrl('/waves',routeOptions)).toMatchObject({page:'overview',period:'last12'});
 const legacy=setup();expect(legacy.history.entries).toHaveLength(1);expect(legacy.history.entries[0].url).toBe('/budget?period=2090');
});
it('intercepts only ordinary primary clicks and keeps native links available before app initialization',()=>{
 expect(shouldNavigateInPlace({button:0})).toBe(true);
 for(const event of [{button:1},{button:2},{button:0,metaKey:true},{button:0,ctrlKey:true},{button:0,shiftKey:true},{button:0,altKey:true},{button:0,defaultPrevented:true}])expect(shouldNavigateInPlace(event)).toBe(false);
 const html=readFileSync('src/web/index.html','utf8'),nav=html.match(/<nav[^>]*>([\s\S]*?)<\/nav>/u)![1];
 // Five header chapters (owner, 2026-09-29, UIV-01); Поїздки and Покупки are rendered as Бюджет tabs.
 for(const page of ['overview','investments','budget','transactions','cash'])expect(nav).toContain(`<a href="/${page}" data-page="${page}">`);
 for(const page of ['events','purchases'])expect(nav).not.toContain(`data-page="${page}"`);
 expect(nav).not.toContain('/waves');
 expect(nav).not.toContain('<button');expect(nav).not.toContain('disabled');
});
