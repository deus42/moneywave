import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {afterEach,describe,expect,it,vi} from 'vitest';

const source=readFileSync('src/web/app.js','utf8');
const reads=source.slice(source.indexOf('async function api('),source.indexOf('function formError('));
const loading=source.slice(source.indexOf('let capitalHistoryRequest='),source.indexOf('async function mutate('));
const select=source.slice(source.indexOf('async function selectPeriod(next) {'),source.indexOf('let enterTimer='));
const deferred=()=>{let resolve!:(value:unknown)=>void,reject!:(error:Error)=>void;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const pending=deferred(),render=vi.fn(),request=vi.fn(()=>pending.promise),data={revision:7,cashPending:true};
 const context:Record<string,unknown>={page:'investments',period:'last12',investmentPeriod:'last12|7',investmentData:data,generation:1,capitalHistory:[],view:{},detailPage:{hidden:true},
  readAnalytics:request,render,failure:vi.fn(),window:{scrollY:12,scrollTo:vi.fn()},$:()=>({hidden:true})};
 const api=runInNewContext(loading+';({loadInvestmentCash,loadCapitalHistory,retryInvestmentCash})',context) as {loadInvestmentCash:()=>void;loadCapitalHistory:()=>Promise<void>;retryInvestmentCash:()=>void};
 return {api,context,data,render,request,pending};
}
afterEach(()=>vi.useRealTimers());
describe('recoverable investment analytics loading',()=>{
 it('retries transient read failures and bounds each attempt, but never retries authorization failures',async()=>{
  vi.useFakeTimers();const fetcher=vi.fn().mockRejectedValueOnce(new TypeError('SYNTHETIC offline')).mockResolvedValue(new Response('{"ready":true}'));
  const read=runInNewContext(reads+';readAnalytics',{fetch:fetcher,window:{AbortSignal},setTimeout}) as (path:string)=>Promise<unknown>;
  const pending=read('/api/investments?period=last12');await vi.advanceTimersByTimeAsync(750);
  expect(await pending).toEqual({ready:true});expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls.every(([,options])=>options.signal instanceof AbortSignal)).toBe(true);
  fetcher.mockReset().mockResolvedValue(new Response('{"error":"SESSION_REQUIRED"}',{status:401}));
  await expect(read('/api/capital-history')).rejects.toThrow('SESSION_REQUIRED');expect(fetcher).toHaveBeenCalledOnce();
 });
 it('exhausts three attempts instead of looping indefinitely',async()=>{
  vi.useFakeTimers();const fetcher=vi.fn().mockRejectedValue(new TypeError('SYNTHETIC offline'));
  const read=runInNewContext(reads+';readAnalytics',{fetch:fetcher,window:{AbortSignal},setTimeout}) as (path:string)=>Promise<unknown>;
  const check=expect(read('/api/capital-history')).rejects.toThrow('SYNTHETIC offline');await vi.advanceTimersByTimeAsync(2250);await check;expect(fetcher).toHaveBeenCalledTimes(3);
 });
 it('polls cold analytics beyond one gateway deadline without treating pending as a failure',async()=>{
  vi.useFakeTimers();const fetcher=vi.fn().mockImplementation(async()=>new Response('{"pending":true}',{status:202}));
  const read=runInNewContext(reads+';readAnalytics',{fetch:fetcher,window:{AbortSignal},setTimeout,Date}) as (path:string)=>Promise<unknown>;
  const pending=read('/api/capital-history');await vi.advanceTimersByTimeAsync(140000);
  fetcher.mockResolvedValue(new Response('[{"asOf":"2090-03-12","knownMinor":"12345"}]'));
  await vi.advanceTimersByTimeAsync(1000);expect(await pending).toEqual([{asOf:'2090-03-12',knownMinor:'12345'}]);
  expect(fetcher.mock.calls[0][0]).toBe('/api/capital-history?wait=0');
 });
 it('bounds a persistently pending job to five minutes',async()=>{
  vi.useFakeTimers();const fetcher=vi.fn().mockImplementation(async()=>new Response('{"pending":true}',{status:202}));
  const read=runInNewContext(reads+';readAnalytics',{fetch:fetcher,window:{AbortSignal},setTimeout,Date}) as (path:string)=>Promise<unknown>;
  const check=expect(read('/api/capital-history')).rejects.toThrow('ANALYTICS_TIMEOUT');await vi.advanceTimersByTimeAsync(300000);await check;
 });
 it('starts period and base analytics together and never waits for cash enrichment to render',async()=>{
  const period=deferred(),base=deferred(),requests:string[]=[],el={setAttribute(){},removeAttribute(){},classList:{add(){},remove(){}}};
  const context:Record<string,unknown>={generation:0,page:'investments',workspace:{revision:7},capitalHistoryState:'loading',validPeriod:()=>true,$:()=>el,
   api:(path:string)=>{requests.push(path);return period.promise;},readAnalytics:(path:string)=>{requests.push(path);return base.promise;},render:vi.fn(),failure:vi.fn()};
  const run=runInNewContext(select+';selectPeriod',context) as (period:string)=>Promise<void>;
  const pending=run('last12');expect(requests).toEqual(['/api/period?period=last12','/api/investments?period=last12']);
  period.resolve({revision:7,comparison:{}});base.resolve({revision:7,cashPending:true});await pending;
  expect(context.render).toHaveBeenCalledOnce();expect(context.investmentData).toEqual({revision:7,cashPending:true});
 });
 it('coalesces cash reads even before history arrives and keeps their success through cached chapter switches',async()=>{
  const f=fixture();f.api.loadInvestmentCash();f.api.loadInvestmentCash();expect(f.request).toHaveBeenCalledOnce();
  f.context.generation=3;f.context.page='budget';f.pending.resolve({revision:7,cashPending:false,comparisons:{synthetic:true}});await flush();
  expect(f.context.investmentData).toEqual({revision:7,cashPending:false,comparisons:{synthetic:true}});expect(f.render).not.toHaveBeenCalled();
 });
 it.each(['success','failure'])('ignores obsolete cash %s after a period/revision change',async outcome=>{
  const f=fixture();f.api.loadInvestmentCash();const current={revision:8,cashPending:true};f.context.investmentData=current;f.context.investmentPeriod='2090|8';
  if(outcome==='success')f.pending.resolve({revision:7,cashPending:false});else f.pending.reject(new Error('SYNTHETIC offline'));
  await flush();expect(f.context.investmentData).toBe(current);expect(f.render).not.toHaveBeenCalled();
 });
 it('retains an explicit comparison failure and retries it in place without losing base data',async()=>{
  const f=fixture();f.api.loadInvestmentCash();f.pending.reject(new Error('SYNTHETIC offline'));await flush();
  expect(f.context.investmentData).toEqual({...f.data,cashPending:false,cashError:true});
  f.api.retryInvestmentCash();expect(f.context.investmentData).toEqual({...f.data,cashError:false});
  f.request.mockResolvedValue({revision:7,cashPending:false,comparisons:{synthetic:true}});f.api.loadInvestmentCash();await flush();
  expect(f.context.investmentData).toEqual({revision:7,cashPending:false,comparisons:{synthetic:true}});
 });
 it('recovers failed history with an in-place second request',async()=>{
  const f=fixture(),first=f.api.loadCapitalHistory();f.pending.reject(new Error('SYNTHETIC offline'));await first;
  expect(f.render).toHaveBeenCalled();f.request.mockResolvedValue([{asOf:'2090-03-12',knownMinor:'12345'}]);await f.api.loadCapitalHistory();
  expect(f.context.capitalHistory).toEqual([{asOf:'2090-03-12',knownMinor:'12345'}]);
 });
});
