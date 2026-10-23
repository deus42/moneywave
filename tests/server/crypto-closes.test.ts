import {describe,expect,it,vi} from 'vitest';
import {CRYPTO_CLOSE_SOURCE,CRYPTO_PAIRS,PublicCryptoCloses,cryptoCloseUrl,validCloseQuotes,validCryptoCloses,type CryptoCloses} from '../../scripts/crypto-market-quotes';
import {closeQuotes} from '@/server/workspace/crypto-market';

// Synthetic Binance daily candles: [open time, open, high, low, close, volume, close time, …].
const day=86_400_000,now=()=>new Date('2090-05-16T12:00:00.000Z');
const close:Record<string,string>={NEARUSDT:'3.00000000',ETHUSDT:'2500.00000000',EURUSDT:'1.25000000'};
const kline=(date:string,price:string)=>{const open=Date.parse(date+'T00:00:00.000Z');return [open,price,price,price,price,'1.0',open+day-1,'1.0',1,'1.0','1.0','0'];};
const candles=(pair:string,dates=['2090-05-13','2090-05-14','2090-05-15','2090-05-16'])=>dates.map(date=>kline(date,close[pair]!));
const symbol=(url:unknown)=>new URL(String(url)).searchParams.get('symbol')!;
const source=(rows:(pair:string)=>unknown=candles)=>{const fetcher=vi.fn<typeof fetch>(async url=>new Response(JSON.stringify(rows(symbol(url)))));return {fetcher,closes:new PublicCryptoCloses(fetcher,now)};};

describe('fixed public daily closes',()=>{
 it('reads three fixed daily-candle URLs on refresh only, coalesced, and keeps complete UTC days',async()=>{
  const {fetcher,closes}=source();
  expect(fetcher).not.toHaveBeenCalled();
  const [a,b]=await Promise.all([closes.refresh(),closes.refresh()]);expect(a).toEqual(b);
  expect(fetcher.mock.calls.map(([url])=>url)).toEqual(CRYPTO_PAIRS.map(cryptoCloseUrl));
  for(const [,init] of fetcher.mock.calls)expect(init).toMatchObject({redirect:'error',credentials:'omit',headers:{Accept:'application/json'}});
  // The current day has not ended, so its candle is left out.
  expect(a.days.map(d=>d.date)).toEqual(['2090-05-13','2090-05-14','2090-05-15']);
  expect(a.days[0]!.prices).toEqual(close);expect(a.capturedAt).toBe(now().toISOString());expect(validCryptoCloses(a,now())).toBe(true);
 });
 it('keeps only the days every pair has',async()=>{
  const {closes}=source(pair=>candles(pair,pair==='ETHUSDT'?['2090-05-13','2090-05-15']:undefined));
  expect((await closes.refresh()).days.map(d=>d.date)).toEqual(['2090-05-13','2090-05-15']);
 });
 it('fails as a whole on malformed, misaligned, non-positive, oversize or failed responses',async()=>{
  const bad=[
   ()=>({}),
   ()=>[kline('2090-05-13','0')],
   ()=>[kline('2090-05-13','NaN')],
   ()=>[[Date.parse('2090-05-13T01:00:00.000Z'),'3','3','3','3','1',Date.parse('2090-05-14T00:59:59.999Z'),'1',1,'1','1','0']],
   ()=>[[Date.parse('2090-05-13T00:00:00.000Z'),'3','3','3','3','1',Date.parse('2090-05-13T12:00:00.000Z'),'1',1,'1','1','0']],
   ()=>Array.from({length:401},(_,i)=>kline(new Date(Date.parse('2089-01-01T00:00:00.000Z')+i*day).toISOString().slice(0,10),'3')),
   ()=>'x'.repeat(170_000),
  ];
  for(const rows of bad)await expect(source(rows).closes.refresh()).rejects.toThrow('CRYPTO_CLOSES_UNAVAILABLE');
  const failed=vi.fn<typeof fetch>(async()=>new Response('',{status:429}));
  await expect(new PublicCryptoCloses(failed,now).refresh()).rejects.toThrow('CRYPTO_CLOSES_UNAVAILABLE');
  const offline=vi.fn<typeof fetch>(async()=>{throw new Error('secret provider diagnostic');});
  await expect(new PublicCryptoCloses(offline,now).refresh()).rejects.toThrow('CRYPTO_CLOSES_UNAVAILABLE');
 });
 it('validates saved closes and their quote form strictly',async()=>{
  const saved=await source().closes.refresh(),at=now();
  const variants:unknown[]=[
   {...saved,sources:saved.sources.map((s,i)=>i?s:{...s,url:'https://evil.invalid/klines'})},
   {...saved,sources:saved.sources.slice(1)},
   {...saved,days:[...saved.days].reverse()},
   {...saved,days:[{...saved.days[0]!,prices:{...saved.days[0]!.prices,PRIVATE:'1'}}]},
   {...saved,days:[{date:'2090-05-16',prices:saved.days[0]!.prices}]},
   {...saved,capturedAt:'2090-05-17T00:00:00.000Z'},
   {...saved,days:[]},
  ];
  for(const value of variants)expect(validCryptoCloses(value,at)).toBe(false);
  const quotes=closeQuotes([saved]);
  expect(quotes.map(q=>q.capturedAt)).toEqual(['2090-05-13T23:59:59.999Z','2090-05-14T23:59:59.999Z','2090-05-15T23:59:59.999Z']);
  expect(quotes.every(q=>q.sourceUrl===CRYPTO_CLOSE_SOURCE&&q.evidenceSha256===saved.evidenceSha256&&validCloseQuotes(q,at))).toBe(true);
  expect(validCloseQuotes({...quotes[0],capturedAt:'2090-05-13T12:00:00.000Z'},at)).toBe(false);
  // A later save of the same day wins.
  const later:CryptoCloses={...saved,capturedAt:'2090-05-16T12:30:00.000Z',evidenceSha256:'d'.repeat(64),days:[{date:'2090-05-15',prices:{NEARUSDT:'4',ETHUSDT:close.ETHUSDT!,EURUSDT:close.EURUSDT!}}]};
  expect(closeQuotes([later,saved]).find(q=>q.capturedAt.startsWith('2090-05-15'))?.prices.NEARUSDT).toBe('4');
 });
});
