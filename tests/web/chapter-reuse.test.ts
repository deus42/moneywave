import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

// UIN-08 (owner, 2026-09-30): a chapter, tab or drill-down change keeps the loaded period while the data revision is unchanged.
const source=readFileSync('src/web/app.js','utf8');
const restore=source.slice(source.indexOf('async function restoreNavigation(state){'),source.indexOf('function navigate(patch)'));
type Calls={render:number;select:string[];probes:number;enter:number;capital:number};
async function run({from,to,revision=7,probe=7,investment=''}:{from:{page:string;period:string};to:{page:string;period:string};revision?:number;probe?:number|'fail';investment?:string}){
 const calls:Calls={render:0,select:[],probes:0,enter:0,capital:0};
 const el={focus(){},getClientRects:()=>[1],removeAttribute(){},classList:{remove(){}}};
 const context:Record<string,unknown>={
  navigationRender:0,generation:0,page:from.page,period:from.period,view:{},workspace:{revision},investmentPeriod:investment,activePanel:null,palette:null,waveState:'ready',waveScroll:null,
  recordModal:()=>false,clearDetail(){},resetPowerTools(){},render(){calls.render++;},async selectPeriod(p:string){calls.select.push(p);},enterScreen(){calls.enter++;},loadCapitalHistory(){calls.capital++;},
  async showActivePanel(){},recordTrigger:()=>null,renderNavigation(){},$:()=>el,document:{querySelector:()=>el},window:{scrollY:0,scrollTo(){}},
  async api(path:string){calls.probes++;expect(path).toBe('/api/revision');if(probe==='fail')throw new Error('offline');return {revision:probe};},
 };
 runInNewContext(restore+';globalThis.restoreNavigation=restoreNavigation;',context);
 await (context.restoreNavigation as (s:object)=>Promise<void>)({...to,panel:null,scroll:0,focus:null,category:'',query:'',transactionLimit:80,transactionStatus:'all',transactionProvider:'',budgetSort:'actual',budgetSortDirection:'desc',collectionQuery:'',collectionKind:'all',allCollections:false,seasonOnly:false,openCollection:'',waveRoot:''});
 return calls;
}
describe('chapter switches reuse the loaded period',()=>{
 it('renders another chapter of the same period at once when the revision is unchanged, with the cards entering',async()=>{
  expect(await run({from:{page:'overview',period:'last12'},to:{page:'budget',period:'last12'}})).toEqual({render:1,select:[],probes:1,enter:1,capital:0});
  expect(await run({from:{page:'budget',period:'2090'},to:{page:'events',period:'2090'}})).toEqual({render:1,select:[],probes:1,enter:1,capital:0});
 });
 // A changed revision also rereads capital history, so Огляд and Інвестиції never chart the previous report (RRF-07).
 it('reads again after a change in another tab, a failed probe or a period change',async()=>{
  expect(await run({from:{page:'overview',period:'last12'},to:{page:'cash',period:'last12'},probe:8})).toEqual({render:0,select:['last12'],probes:1,enter:1,capital:1});
  expect(await run({from:{page:'overview',period:'last12'},to:{page:'cash',period:'last12'},probe:'fail'})).toEqual({render:0,select:['last12'],probes:1,enter:1,capital:1});
  expect(await run({from:{page:'overview',period:'last12'},to:{page:'overview',period:'2090'}})).toEqual({render:0,select:['2090'],probes:0,enter:0,capital:0});
 });
 it('reads Investments unless its data belongs to this period and revision',async()=>{
  expect(await run({from:{page:'overview',period:'all'},to:{page:'investments',period:'all'}})).toEqual({render:0,select:['all'],probes:0,enter:1,capital:0});
  expect(await run({from:{page:'overview',period:'all'},to:{page:'investments',period:'all'},investment:'all|7'})).toEqual({render:1,select:[],probes:1,enter:1,capital:0});
  expect(await run({from:{page:'overview',period:'all'},to:{page:'investments',period:'all'},investment:'all|6'})).toEqual({render:0,select:['all'],probes:0,enter:1,capital:0});
 });
 it('opens and closes a record panel over the same page without a probe',async()=>{
  expect(await run({from:{page:'transactions',period:'last12'},to:{page:'transactions',period:'last12'}})).toEqual({render:1,select:[],probes:0,enter:0,capital:0});
 });
});

const select=source.slice(source.indexOf('async function selectPeriod(next) {'),source.indexOf('let enterTimer='));
it.each(['overview','budget','citizenship'].flatMap(destination=>['period','investment'].map(phase=>({destination,phase}))))('ignores a superseded $phase success/error after navigating to $destination with loaded data',async({destination,phase})=>{
 for(const fails of [false,true]){
  const attributes=new Set<string>(),classes=new Set<string>(),errors:unknown[]=[],renders:unknown[]=[];
  const el={focus(){},getClientRects:()=>[1],setAttribute:(key:string)=>attributes.add(key),removeAttribute:(key:string)=>attributes.delete(key),classList:{add:(key:string)=>classes.add(key),remove:(key:string)=>classes.delete(key)}};
  let resolve:(value:unknown)=>void=()=>{},reject:(error:Error)=>void=()=>{};
  const pending=new Promise((yes,no)=>{resolve=yes;reject=no;});
  const context:Record<string,unknown>={navigationRender:0,generation:0,page:phase==='investment'?'investments':'overview',period:'last12',view:{marker:'SYNTHETIC loaded'},workspace:{revision:7},investmentPeriod:'last12|7',investmentData:{marker:'SYNTHETIC loaded investment'},capitalHistoryState:'ready',activePanel:null,palette:null,waveState:'ready',waveScroll:null,
   recordModal:()=>false,clearDetail(){},resetPowerTools(){},validPeriod:()=>true,enterScreen(){},renderNavigation(){},showActivePanel:async()=>{},recordTrigger:()=>null,$:()=>el,document:{querySelector:()=>el},window:{scrollY:0,scrollTo(){}},
   normalizeCitizenshipState:(state:unknown)=>state,loadCitizenship:async()=>{},failure:(error:unknown)=>errors.push(error),
   api:(path:string)=>path.startsWith('/api/period?')?(phase==='period'?pending:Promise.resolve({revision:7,comparison:{}})):path.startsWith('/api/investments?')?pending:Promise.resolve({revision:7}),
   render:()=>renders.push({page:context.page,period:context.period,view:context.view}),
  };
  context.readAnalytics=context.api;
  runInNewContext(restore+'\n'+select+'\nglobalThis.restoreNavigation=restoreNavigation;globalThis.selectPeriod=selectPeriod;',context);
  const old=(context.selectPeriod as (period:string)=>Promise<void>)('all');
  await new Promise(resolve=>setTimeout(resolve,0)); // Drain cross-realm promise jobs into the investment read.
  expect(attributes.has('aria-busy')).toBe(true);
  await (context.restoreNavigation as (state:object)=>Promise<void>)({page:destination,period:'last12',panel:null,scroll:0,focus:null});
  expect(attributes.has('aria-busy')).toBe(false);expect(classes.has('loading')).toBe(false);
  const before=JSON.stringify(renders);
  if(fails)reject(new Error('SYNTHETIC superseded failure'));else resolve({revision:7,comparison:{},marker:'SYNTHETIC obsolete'});
  await old;
  expect(context.period).toBe('last12');expect(context.view).toEqual({marker:'SYNTHETIC loaded'});expect(context.page).toBe(destination);
  expect(context.investmentPeriod).toBe('last12|7');expect(context.investmentData).toEqual({marker:'SYNTHETIC loaded investment'});
  expect(JSON.stringify(renders)).toBe(before);expect(errors).toEqual([]);
 }
});
