import {afterEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PublicFxQuotes,fxQuoteUrl,validFxQuotes} from '../../scripts/public-fx-quotes';
import {CRYPTO_QUOTE_URL} from '../../scripts/crypto-market-quotes';
import {marketRates} from '@/server/workspace/market-rates';
const dirs:string[]=[];
afterEach(async()=>{await Promise.all(dirs.splice(0).map(p=>rm(p,{recursive:true,force:true})));});
async function fixture(){
 const dir=await mkdtemp(join(tmpdir(),'moneywave-fx-synthetic-'));dirs.push(dir);
 let time=new Date('2090-05-16T12:00:00.000Z');
 const fetcher=vi.fn<typeof fetch>(async url=>new Response(JSON.stringify([{cc:new URL(String(url)).searchParams.get('valcode'),rate:50.125,exchangedate:'16.05.2090'}])));
 const path=join(dir,'fx.json'),store=new PublicFxQuotes(path,fetcher,()=>time);
 return {path,store,fetcher,now:()=>time,tick:(iso='2090-05-16T12:01:00.000Z')=>{time=new Date(iso);}};
}
describe('public overview FX and NEAR',()=>{
 it('reads offline, coalesces fixed public requests and persists across restart',async()=>{
  const f=await fixture();expect(await f.store.read()).toBeNull();expect(f.fetcher).not.toHaveBeenCalled();
  const [a,b]=await Promise.all([f.store.refresh(),f.store.refresh()]);expect(a).toEqual(b);expect(f.fetcher).toHaveBeenCalledTimes(2);
  expect(f.fetcher.mock.calls.map(c=>c[0])).toEqual(['USD','EUR'].map(c=>fxQuoteUrl(c as 'USD'|'EUR','2090-05-16')));
  expect(f.fetcher.mock.calls[0][1]).toMatchObject({redirect:'error',credentials:'omit',headers:{Accept:'application/json'}});
  expect(await new PublicFxQuotes(f.path,f.fetcher,f.now).read()).toEqual(a);expect(await f.store.refresh()).toEqual(a);expect(f.fetcher).toHaveBeenCalledTimes(2);
 });
 it('retains valid cache on malformed, mismatched, duplicate, missing, future, impossible and oversized evidence',async()=>{
  const f=await fixture();await f.store.refresh();const before=await readFile(f.path,'utf8');f.tick();
  for(const row of [[],[{cc:'PRIVATE',rate:1,exchangedate:'16.05.2090'}],[{cc:'USD',rate:0,exchangedate:'16.05.2090'}],[{cc:'USD',rate:1,exchangedate:'17.05.2090'}],[{cc:'USD',rate:1,exchangedate:'31.02.2090'}],[{cc:'USD',rate:1,exchangedate:'16.05.2090'},{cc:'USD',rate:1,exchangedate:'16.05.2090'}],'x'.repeat(9000)]){
   f.fetcher.mockImplementationOnce(async()=>new Response(typeof row==='string'?row:JSON.stringify(row)));
   await expect(f.store.refresh()).rejects.toThrow('FX_QUOTES_UNAVAILABLE');expect(await readFile(f.path,'utf8')).toBe(before);
  }
  f.fetcher.mockRejectedValueOnce(new Error('provider details'));await expect(f.store.refresh()).rejects.toThrow('FX_QUOTES_UNAVAILABLE');expect(await readFile(f.path,'utf8')).toBe(before);
 });
 it('rejects tampered cache and does not label missing/stale evidence current',async()=>{
  const f=await fixture(),fx=await f.store.refresh();
  expect(validFxQuotes({...fx,rates:{...fx.rates,GBP:fx.rates.EUR}},f.now())).toBe(false);
  await writeFile(f.path,JSON.stringify({...fx,capturedAt:'2090-05-17T12:00:00.000Z'}));expect(await f.store.read()).toBeNull();
  const crypto={capturedAt:f.now().toISOString(),sourceUrl:CRYPTO_QUOTE_URL,evidenceSha256:'a'.repeat(64),prices:{NEARUSDT:'3',ETHUSDT:'2000',EURUSDT:'1.25'}};
  const current=marketRates(fx,crypto,f.now());expect(current.items.find(r=>r.base==='NEAR'&&r.quote==='EUR')).toMatchObject({base:'NEAR',quote:'EUR',rate:'2.4',stale:false});
  expect(current.items).toHaveLength(11);
  expect(current.items.find(r=>r.base==='NEAR'&&r.quote==='USDT')).toMatchObject({rate:'3',source:'Binance'});
  const distinctFx={...fx,rates:{...fx.rates,EUR:{...fx.rates.EUR,rate:'60'},USD:{...fx.rates.USD,rate:'40'}}};
  expect(marketRates(distinctFx,crypto,f.now()).items.find(r=>r.base==='EUR'&&r.quote==='USD')).toMatchObject({rate:'1.5',source:'НБУ · крос-курс',asOf:'2090-05-16'});
  const mismatched={...distinctFx,rates:{...distinctFx.rates,USD:{...distinctFx.rates.USD,publicationDate:'2090-05-15'}}};
  expect(marketRates(mismatched,crypto,f.now()).items.find(r=>r.base==='EUR'&&r.quote==='USD')).toMatchObject({rate:null,asOf:null});
  f.tick('2090-05-17T12:00:00.000Z');expect(marketRates(fx,crypto,f.now()).items.slice(0,5).every(r=>r.stale)).toBe(true);
  expect(marketRates(null,null,f.now()).items.every(r=>r.rate===null&&r.asOf===null)).toBe(true);
 });
});
