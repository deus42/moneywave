import {afterEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PublicCryptoQuotes,CRYPTO_PAIRS,CRYPTO_QUOTE_URL,validCryptoQuotes} from '../../scripts/crypto-market-quotes';
const dirs:string[]=[];
afterEach(async()=>{await Promise.all(dirs.splice(0).map(p=>rm(p,{recursive:true,force:true})));});
async function file(){const p=await mkdtemp(join(tmpdir(),'moneywave-public-quotes-'));dirs.push(p);return join(p,'quotes.json');}
const rows=()=>CRYPTO_PAIRS.map(symbol=>({symbol,price:symbol==='EURUSDT'?'1.25':'3.00'}));
describe('fixed public crypto quote cache',()=>{
 it('makes no network calls on reads; fetches public symbols only, coalesces and persists across restart',async()=>{
  const path=await file(),now=()=>new Date('2090-05-16T12:00:00.000Z'),fetcher=vi.fn<typeof fetch>(async()=>new Response(JSON.stringify(rows()))),store=new PublicCryptoQuotes(path,fetcher,now);
  expect(await store.read()).toBeNull();expect(fetcher).not.toHaveBeenCalled();
  const [a,b]=await Promise.all([store.refresh(),store.refresh()]);expect(a).toEqual(b);expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe(CRYPTO_QUOTE_URL);expect(fetcher.mock.calls[0][1]).toMatchObject({redirect:'error',credentials:'omit',headers:{Accept:'application/json'}});
  expect(await new PublicCryptoQuotes(path,fetcher,now).read()).toEqual(a);expect(await store.refresh()).toEqual(a);expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('retains last successful cache on malformed, duplicate, missing, negative, oversize and provider failures',async()=>{
  const path=await file();let time=new Date('2090-05-16T12:00:00.000Z');const fetcher=vi.fn<typeof fetch>(async()=>new Response(JSON.stringify(rows()))),store=new PublicCryptoQuotes(path,fetcher,()=>time);
  await store.refresh();const before=await readFile(path,'utf8');time=new Date('2090-05-16T12:01:00.000Z');
  for(const bad of [[],rows().slice(1),[rows()[0],rows()[0],rows()[2]],rows().map(r=>({...r,price:'0'})),rows().map(r=>({...r,price:'NaN'})),'x'.repeat(9000)]){
   fetcher.mockImplementationOnce(async()=>new Response(typeof bad==='string'?bad:JSON.stringify(bad)));
   await expect(store.refresh()).rejects.toThrow('CRYPTO_QUOTES_UNAVAILABLE');expect(await readFile(path,'utf8')).toBe(before);
  }
  fetcher.mockRejectedValueOnce(new Error('secret provider diagnostic'));await expect(store.refresh()).rejects.toThrow('CRYPTO_QUOTES_UNAVAILABLE');expect(await readFile(path,'utf8')).toBe(before);
  fetcher.mockImplementationOnce(async()=>new Response('',{status:429}));await expect(store.refresh()).rejects.toThrow('CRYPTO_QUOTES_UNAVAILABLE');
 });
 it('ignores invalid/future cache values and disallows extra caller-selected symbols/URLs',async()=>{
  const path=await file(),now=()=>new Date('2090-05-16T12:00:00.000Z'),store=new PublicCryptoQuotes(path,async()=>new Response(JSON.stringify(rows())),now),q=await store.refresh();
  expect(validCryptoQuotes({...q,sourceUrl:'https://evil.invalid'},now())).toBe(false);
  expect(validCryptoQuotes({...q,prices:{...q.prices,PRIVATE:'1'}},now())).toBe(false);
  await writeFile(path,JSON.stringify({...q,capturedAt:'2090-05-17T00:00:00.000Z'}));expect(await store.read()).toBeNull();
 });
});
