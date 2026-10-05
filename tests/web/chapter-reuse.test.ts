import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

// UIN-08 (owner, 2026-09-30): a chapter, tab or drill-down change keeps the loaded period while the data revision is unchanged.
const source=readFileSync('src/web/app.js','utf8');
const restore=source.slice(source.indexOf('async function restoreNavigation(state){'),source.indexOf('function navigate(patch)'));
type Calls={render:number;select:string[];probes:number;enter:number};
async function run({from,to,revision=7,probe=7,investment=''}:{from:{page:string;period:string};to:{page:string;period:string};revision?:number;probe?:number|'fail';investment?:string}){
 const calls:Calls={render:0,select:[],probes:0,enter:0};
 const el={focus(){},getClientRects:()=>[1]};
 const context:Record<string,unknown>={
  navigationRender:0,page:from.page,period:from.period,view:{},workspace:{revision},investmentPeriod:investment,activePanel:null,waveState:'ready',waveScroll:null,
  sidePanel:()=>false,clearDetail(){},render(){calls.render++;},async selectPeriod(p:string){calls.select.push(p);},enterScreen(){calls.enter++;},
  async showActivePanel(){},recordTrigger:()=>null,renderNavigation(){},$:()=>el,document:{querySelector:()=>el},window:{scrollY:0,scrollTo(){}},
  async api(path:string){calls.probes++;expect(path).toBe('/api/revision');if(probe==='fail')throw new Error('offline');return {revision:probe};},
 };
 runInNewContext(restore+';globalThis.restoreNavigation=restoreNavigation;',context);
 await (context.restoreNavigation as (s:object)=>Promise<void>)({...to,panel:null,scroll:0,focus:null,category:'',query:'',transactionLimit:80,transactionStatus:'all',transactionProvider:'',budgetSort:'actual',budgetSortDirection:'desc',collectionQuery:'',collectionKind:'all',allCollections:false,seasonOnly:false,openCollection:'',waveRoot:''});
 return calls;
}
describe('chapter switches reuse the loaded period',()=>{
 it('renders another chapter of the same period at once when the revision is unchanged, with the cards entering',async()=>{
  expect(await run({from:{page:'overview',period:'last12'},to:{page:'budget',period:'last12'}})).toEqual({render:1,select:[],probes:1,enter:1});
  expect(await run({from:{page:'budget',period:'2090'},to:{page:'events',period:'2090'}})).toEqual({render:1,select:[],probes:1,enter:1});
 });
 it('reads again after a change in another tab, a failed probe or a period change',async()=>{
  expect(await run({from:{page:'overview',period:'last12'},to:{page:'cash',period:'last12'},probe:8})).toEqual({render:0,select:['last12'],probes:1,enter:1});
  expect(await run({from:{page:'overview',period:'last12'},to:{page:'cash',period:'last12'},probe:'fail'})).toEqual({render:0,select:['last12'],probes:1,enter:1});
  expect(await run({from:{page:'overview',period:'last12'},to:{page:'overview',period:'2090'}})).toEqual({render:0,select:['2090'],probes:0,enter:0});
 });
 it('reads Investments unless its data belongs to this period and revision',async()=>{
  expect(await run({from:{page:'overview',period:'all'},to:{page:'investments',period:'all'}})).toEqual({render:0,select:['all'],probes:0,enter:1});
  expect(await run({from:{page:'overview',period:'all'},to:{page:'investments',period:'all'},investment:'all|7'})).toEqual({render:1,select:[],probes:1,enter:1});
  expect(await run({from:{page:'overview',period:'all'},to:{page:'investments',period:'all'},investment:'all|6'})).toEqual({render:0,select:['all'],probes:0,enter:1});
 });
 it('opens and closes a record panel over the same page without a probe',async()=>{
  expect(await run({from:{page:'transactions',period:'last12'},to:{page:'transactions',period:'last12'}})).toEqual({render:1,select:[],probes:0,enter:0});
 });
});
