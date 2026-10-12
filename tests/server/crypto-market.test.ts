import {describe,it,expect} from 'vitest';
import {marketQuantity,savedCryptoQuotes,withCryptoMarket} from '@/server/workspace/crypto-market';
import type {CryptoPosition} from '@/server/workspace/crypto';
import type {CryptoHistory} from '@/server/workspace/crypto-history';
import {CRYPTO_QUOTE_URL,type CryptoQuotes} from '../../scripts/crypto-market-quotes';
const now=new Date('2090-05-16T12:00:00.000Z');
const quotes:CryptoQuotes={capturedAt:now.toISOString(),sourceUrl:CRYPTO_QUOTE_URL,evidenceSha256:'a'.repeat(64),prices:{NEARUSDT:'3',ETHUSDT:'2500',EURUSDT:'1.25'}};
const position=():CryptoPosition=>({chain:'near',account:'synthetic.near',observedAt:'2090-05-14T12:00:00.000Z',source:'Pikespeak',sourceUrl:'https://pikespeak.ai/account/synthetic.near',evidenceSha256:'b'.repeat(64),usdMinor:25000,eurMinor:'20000',fx:{rate:'0.8',source:'ECB',publicationDate:'2090-05-14',stale:false},note:'',parts:[{label:'Synthetic balance',quantity:'4.25 NEAR',usdMinor:1000},{label:'Synthetic LP',quantity:null,usdMinor:24000},{label:'Synthetic NFT',quantity:null,usdMinor:null}]});
describe('current crypto market estimates',()=>{
 it('reprices supported quantities once, retains captured components and preserves source evidence',()=>{
  const p=position(),before=structuredClone(p),[result]=withCryptoMarket([p],undefined,quotes,'2090-05-16',now);
  expect(result).toMatchObject({eurMinor:'20220',usdMinor:25000,observedAt:p.observedAt,market:{refreshed:1,retained:1,unpriced:1,observedEurMinor:'20000'}});
  expect(result.parts.map(p=>p.eurMinor)).toEqual(['1020','19200',null]);
  expect(p).toEqual(before);
 });
 it('never backfills a quote or reprices quantities observed after it; saved older quotes remain eligible',()=>{
  const p=position();
  for(const q of [null,{...quotes,capturedAt:'2090-05-17T12:00:00.000Z'}])expect(withCryptoMarket([p],undefined,q,'2090-05-16',now)).toEqual([p]);
  expect(withCryptoMarket([p],undefined,{...quotes,capturedAt:'2090-05-15T12:00:00.000Z'},'2090-05-16',now)[0].eurMinor).toBe('20220');
  expect(withCryptoMarket([p],undefined,quotes,'2090-05-15',now)).toEqual([p]);
  const later={...p,observedAt:'2090-05-16T13:00:00.000Z'};expect(withCryptoMarket([later],undefined,quotes,'2090-05-16',now)).toEqual([later]);
 });
 it('selects the latest saved quote by cutoff regardless of session or current date',()=>{
  const old={...quotes,capturedAt:'2090-05-15T12:00:00.000Z',prices:{...quotes.prices,NEARUSDT:'2'}};
  expect(savedCryptoQuotes([quotes,old],'2090-05-14',now)).toBeNull();
  expect(savedCryptoQuotes([quotes,old],'2090-05-15',now)).toEqual(old);
  expect(savedCryptoQuotes([old,quotes],'2090-05-16',now)).toEqual(quotes);
  expect(savedCryptoQuotes([quotes,old],'2090-05-17',new Date('2090-05-17'))).toEqual(quotes);
 });
 it('requires explicit asset identity and never guesses from a numeric quantity or arbitrary label',()=>{
  const p=position();p.parts[0].quantity='4.25';
  expect(withCryptoMarket([p],undefined,quotes,'2090-05-16',now)).toEqual([p]);
  const h:CryptoHistory={holdings:[{observation:p,fromMonth:'2090-01',confirmedAt:p.observedAt,quantityBasis:'unknown',assets:['NEAR',null,null]}],prices:[]};
  expect(withCryptoMarket([p],h,quotes,'2090-05-16',now)[0].market?.refreshed).toBe(1);
  p.parts[0].quantity='4.25 ETH';expect(withCryptoMarket([p],h,quotes,'2090-05-16',now)).toEqual([p]);
 });
 it('converts USDT directly through the quoted EUR pair and leaves unknown FX unpriced',()=>{
  const p={...position(),chain:'ethereum' as const,parts:[{label:'Synthetic USDT',quantity:'10 USDT',usdMinor:1000},{label:'Synthetic unknown',quantity:null,usdMinor:500}],fx:null};
  const [r]=withCryptoMarket([p],undefined,quotes,'2090-05-16',now);expect(r.eurMinor).toBe('800');expect(r.market).toMatchObject({refreshed:1,retained:0,unpriced:1});
 });
 it('parses explicit explorer formats without accepting ambiguous commas, units or expressions',()=>{
  expect(marketQuantity('2,345.678','NEAR')).toBe('2345.678');
  expect(marketQuantity('8.5 NEAR + 0.125 storage','NEAR')).toBe('8.625');
  expect(marketQuantity('3 456.125 USDT','USDT')).toBe('3456.125');
  for(const v of ['2,34','2,345,67','8 ETH + 1 storage','2*5','-1','8.5 NEAR + 0.125 USDT'])expect(marketQuantity(v,'NEAR')).toBeNull();
 });
});
