import {afterEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {MARKET_INDICES,PublicIndexQuotes,indexQuoteUrl,validIndexQuotes} from '../../scripts/public-index-quotes';
import {marketRates} from '@/server/workspace/market-rates';
const dirs:string[]=[];
afterEach(async()=>{await Promise.all(dirs.splice(0).map(p=>rm(p,{recursive:true,force:true})));});
async function fixture(){
 const dir=await mkdtemp(join(tmpdir(),'moneywave-index-synthetic-'));dirs.push(dir);
 let time=new Date('2090-05-16T12:00:00.000Z');
 const payload=(url:unknown)=>({chart:{error:null,result:[{meta:{symbol:decodeURIComponent(new URL(String(url)).pathname.split('/').at(-1)!),instrumentType:'INDEX',regularMarketPrice:110,chartPreviousClose:100,regularMarketTime:Date.parse('2090-05-16T11:40:00.000Z')/1000}}]}});
 const fetcher=vi.fn<typeof fetch>(async url=>new Response(JSON.stringify(payload(url))));
 const path=join(dir,'indices.json'),store=new PublicIndexQuotes(path,fetcher,()=>time);
 return {path,store,fetcher,payload,now:()=>time,tick:()=>{time=new Date(time.getTime()+61000);}};
}
describe('fixed public index quotes',()=>{
 it('uses only six fixed public URLs, coalesces requests and reads persisted evidence offline',async()=>{
  const f=await fixture();expect(await f.store.read()).toBeNull();expect(f.fetcher).not.toHaveBeenCalled();
  const [a,b]=await Promise.all([f.store.refresh(),f.store.refresh()]);expect(a).toEqual({updated:6,total:6});expect(b).toEqual(a);
  expect(f.fetcher.mock.calls.map(c=>c[0])).toEqual(MARKET_INDICES.map(i=>indexQuoteUrl(i.symbol)));
  for(const [,init] of f.fetcher.mock.calls)expect(init).toMatchObject({redirect:'error',credentials:'omit',headers:{Accept:'application/json'}});
  await f.store.refresh();expect(f.fetcher).toHaveBeenCalledTimes(6);
  const quotes=await f.store.read();expect(await new PublicIndexQuotes(f.path,f.fetcher,f.now).read()).toEqual(quotes);
  const items=marketRates(null,null,f.now(),quotes).items;expect(items).toHaveLength(11);
  expect(items.find(i=>i.base==='S&P 500')).toMatchObject({quote:null,rate:'110',changePercent:'10',delayed:true,asOf:'2090-05-16T11:40:00.000Z'});
 });
 it('retains individual old quotes on partial failure and all cache bytes on total failure',async()=>{
  const f=await fixture();await f.store.refresh();const before=await f.store.read();f.tick();
  f.fetcher.mockRejectedValueOnce(new Error('upstream details'));
  expect(await f.store.refresh()).toEqual({updated:5,total:6});const after=await f.store.read();
  expect(after?.['^GSPC']).toEqual(before?.['^GSPC']);expect(after?.['^NDX']?.capturedAt).not.toEqual(before?.['^NDX']?.capturedAt);
  const raw=await readFile(f.path,'utf8');f.tick();f.fetcher.mockRejectedValue(new Error('upstream details'));
  await expect(f.store.refresh()).rejects.toThrow('INDEX_QUOTES_UNAVAILABLE');expect(await readFile(f.path,'utf8')).toBe(raw);
  const calls=f.fetcher.mock.calls.length;await expect(f.store.refresh()).rejects.toThrow('INDEX_QUOTES_UNAVAILABLE');expect(f.fetcher).toHaveBeenCalledTimes(calls);
 });
 it('rejects wrong identities, instruments, invalid prices/times and oversized responses',async()=>{
  const f=await fixture();await f.store.refresh();const raw=await readFile(f.path,'utf8');
  for(const patch of [{symbol:'PRIVATE'}, {instrumentType:'ETF'}, {regularMarketPrice:0}, {chartPreviousClose:-1}, {regularMarketTime:Date.parse('2091-01-01')/1000}]){
   f.tick();f.fetcher.mockImplementation(async url=>{const p=f.payload(url);Object.assign(p.chart.result[0].meta,patch);return new Response(JSON.stringify(p));});
   await expect(f.store.refresh()).rejects.toThrow('INDEX_QUOTES_UNAVAILABLE');expect(await readFile(f.path,'utf8')).toBe(raw);
  }
  f.tick();f.fetcher.mockResolvedValue(new Response('x'.repeat(65537)));await expect(f.store.refresh()).rejects.toThrow('INDEX_QUOTES_UNAVAILABLE');expect(await readFile(f.path,'utf8')).toBe(raw);
  expect(validIndexQuotes({'PRIVATE':{}},f.now())).toBe(false);
  const quotes=await f.store.read();expect(validIndexQuotes({...quotes,'^GSPC':{...quotes!['^GSPC'],sourceUrl:'https://evil.invalid'}},f.now())).toBe(false);
 });
 it('leaves unavailable previous close absent and labels old quote dates as saved',async()=>{
  const f=await fixture();await f.store.refresh();const quotes=await f.store.read();
  const older={...quotes,'^GSPC':{...quotes!['^GSPC']!,previousClose:null,asOf:'2090-05-15T20:00:00.000Z'}};
  expect(marketRates(null,null,f.now(),older).items.find(i=>i.base==='S&P 500')).toMatchObject({changePercent:null,stale:true});
 });
});
