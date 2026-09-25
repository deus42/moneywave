import {parseNearExports} from '@/server/crypto/near-import';
import {describe,it,expect} from 'vitest';
import {nearQuantities,nearLedgerSchema,nearMarketValue,withNearLedger,type NearEvent,type NearLedger} from '@/server/workspace/near-ledger';
const at='2090-02-01T00:00:00.000Z',account='synthetic.near';
const event=(id:string,kind:NearEvent['kind'],from:string,to:string,quantity:string,method='TRANSFER',extra:Partial<NearEvent>={}):NearEvent=>({id:id.padEnd(12,'x'),transaction:'syntheticTransaction',kind,at,block:'1234',from,to,quantity,method,status:'success',asset:'NEAR',...extra});
const ledger=(events:NearEvent[]):NearLedger=>({version:1,account,capturedAt:at,from:'2090-02-01',through:'2090-02-02',precision:'nearblocks_export',events,sources:[{kind:'receipt',sha256:'a'.repeat(64),url:'https://nearblocks.io/address/synthetic.near'}],prices:[{date:'2090-02-01',nearUsdt:'5',eurUsdt:'2',sourceUrl:'https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=1d',evidenceSha256:'b'.repeat(64)}],reconciliation:{observedAt:at,nativeQuantity:'0',reconstructedQuantity:'0',residual:'0',status:'matched',evidenceSha256:'c'.repeat(64)}});
describe('NEAR evidence ledger',()=>{
 it('counts receipts once, excludes failed amounts/refunds and retains failed signer fees at export precision',()=>{
  const q=nearQuantities(ledger([
   event('txn','transaction','sender.near',account,'100'),event('r1','receipt','sender.near',account,'100.00000000000000000001'),
   event('r2','receipt',account,'pool.near','30'),event('r3','receipt',account,'target.near','50','TRANSFER',{status:'failed'}),
   event('r4','receipt','system',account,'1'),event('r5','receipt','system',account,'2','TRANSFER',{systemCredit:true}),
   event('tx2','transaction',account,'target.near','0','function',{fee:'0.00000000000000000001',status:'failed'}),
   event('stake1','staking',account,'pool.near','30','DEPOSIT'),event('stake2','staking',account,'pool.near','30','STAKE'),
  ]),'2090-02-01');expect(q).toEqual({native:'72',staking:'30',wrapped:'0'});
 });
 it('does not subtract an unstake twice, realizes withdrawn rewards in wallet and keeps wrapped tokens separately',()=>{
  const events=[event('d','staking',account,'pool.near','20','DEPOSIT'),event('u','staking',account,'pool.near','24','UNSTAKE'),event('w','staking',account,'pool.near','24','WITHDRAW'),event('r','receipt','pool.near',account,'24'),event('ft','token','wrap.near',account,'0.25','MINT',{asset:'wrap.near',direction:'in'})];
  expect(nearQuantities(ledger(events),'2090-02-01')).toEqual({native:'24',staking:'0',wrapped:'0.25'});
 });
 it('rejects duplicates and contradictory reconciliation; does not carry a missing daily quote',()=>{
  const e=event('one','receipt','other.near',account,'1');expect(nearLedgerSchema.safeParse(ledger([e,e])).success).toBe(false);
  const data=ledger([e]);data.reconciliation.residual='1';expect(nearLedgerSchema.safeParse(data).success).toBe(false);
  expect(nearMarketValue(data,'2090-02-01','3')?.eurMinor).toBe('750');expect(nearMarketValue(data,'2090-02-02','3')).toBe(null);
 });
 it('replaces constant history once, keeps actual observations, never backfills before inception and labels partial coverage',()=>{
  const data=ledger([event('r','receipt','other.near',account,'4')]),result=withNearLedger([],data,'2090-02-01');
  expect(result).toHaveLength(1);expect(result[0].eurMinor).toBe('1000');expect('historical' in result[0]&&result[0].historical.quantityBasis).toBe('ledger');
  expect(withNearLedger(result,data,'2090-02-01')).toHaveLength(1);expect(withNearLedger(result,data,'2090-01-31')).toHaveLength(0);
  const observed={...result[0],historical:undefined,source:'Pikespeak' as const,usdMinor:400};delete observed.historical;
  expect(withNearLedger([observed],data,'2090-02-01')[0]).toBe(observed);
 });
});

it('uses FT export direction for a protocol mint and does not mistake it for a gas refund',()=>{
 const b=(s:string)=>Buffer.from(s);
 const data=parseNearExports({account:'synthetic.near',capturedAt:at,through:'2090-02-01',systemCredits:[],quotes:[],checkpoint:{observedAt:at,bytes:b('{"result":{"amount":"1000000000000000000000000","locked":"0"}}')},csvs:[
  {kind:'transaction',bytes:b('Status,Txn Hash,Method,Deposit Value,Txn Fee,From,To,Block,Time\nSuccess,syntheticTransaction,TRANSFER,1,0,sender.near,synthetic.near,123,2090-02-01 00:00:00')},
  {kind:'receipt',bytes:b('Status,Receipt,Txn Hash,Method,Deposit Value,From,To,Block,Time\nSuccess,syntheticReceipt,syntheticTransaction,TRANSFER,1,sender.near,synthetic.near,123,2090-02-01 00:00:00')},
  {kind:'staking',bytes:b('Status,Txn Hash,Account,Contract,Type,Amount,Block,Time\nSuccess,syntheticTransaction,synthetic.near,pool.near,STAKE,1,123,2090-02-01 00:00:00')},
  {kind:'token',bytes:b('Status,Txn Hash,Method,Affected,Involved,Direction,Quantity,Token,Contract,Block,Time\nSuccess,syntheticTransaction,MINT,synthetic.near,system,In,1e-24,wrapped,wrap.near,123,2090-02-01 00:00:00')},
 ]});
 expect(nearQuantities(data,'2090-02-01')).toEqual({native:'1',staking:'0',wrapped:'0.000000000000000000000001'});
 expect(data.reconciliation.status).toBe('matched');
});

it('uses an archival intraday checkpoint only on its date and preserves the component sum',()=>{
 const data=ledger([event('r','receipt','other.near',account,'4')]);data.checkpoints=[{at:'2090-02-01T06:59:59.000Z',block:'999',nativeQuantity:'2',stakingQuantity:'8',wrappedQuantity:'0',nearUsdt:'7',eurUsdt:'2',usdPerUsdt:'1.001',quoteAt:'2090-02-01T07:00:00.000Z',intervalMinutes:5,evidenceSha256:['a'.repeat(64),'b'.repeat(64),'c'.repeat(64)],sourceUrl:'https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=5m'}];
 const position=withNearLedger([],data,'2090-02-01')[0];expect(position.eurMinor).toBe('3500');
 expect('historical' in position&&position.historical.quantityBasis).toBe('ledger_checkpoint');
 expect(position.parts.reduce((n,p)=>n+BigInt(p.eurMinor??0),0n).toString()).toBe(position.eurMinor);
 expect(withNearLedger([],data,'2090-02-02')[0].eurMinor).toBe(null);
});

import {nearStakingAt,presentNearLedger} from '@/server/workspace/near-ledger';
import {parseStakingPages,stakingSourceTime} from '@/server/crypto/near-staking-import';
it('replaces staking principal with earned rewards, applies later movements once and keeps unstaked funds owned',()=>{
 const data=ledger([event('deposit','staking',account,'pool.near','20','DEPOSIT',{block:'10'}),event('withdraw','staking',account,'pool.near','4','WITHDRAW',{block:'30',at:'2090-02-01T18:00:00.000Z'}),event('received','receipt','pool.near',account,'4','TRANSFER',{block:'31',at:'2090-02-01T18:00:01.000Z'})]);
 data.stakingHistory={precision:2,source:'near-staking.com',observations:[{pool:'pool.near',epoch:'1',endBlock:'20',at:'2090-02-01T12:00:00.000Z',staked:'21.00',unstaked:'4.00',reward:'5.00',evidenceSha256:'a'.repeat(64)}]};
 expect(nearStakingAt(data,'2090-02-01')).toMatchObject({quantity:'21',complete:true});
 expect(withNearLedger([],data,'2090-02-01')[0].eurMinor).toBe('6250');
 expect(presentNearLedger(data)?.stakingRewards).toHaveLength(1);expect(data.events).toHaveLength(3);
 expect(nearStakingAt(data,'2090-02-04').complete).toBe(false);
 expect(nearStakingAt(data,'2090-01-31')).toMatchObject({quantity:'0',complete:true});
});
it('requires complete source pagination, preserves epoch-end semantics and converts summer and winter time',()=>{
 const row=(epoch:string,epochDate:string)=>({epoch,epochDate,stakedBalance:'25.12',unstakedBalance:'1.01',rewards:'0.12'});
 const capture={sourceUrl:'https://near-staking.com/user/synthetic.near',pool:'pool.near',capturedAt:'2090-06-03T12:00:00.000Z',precision:2,pages:[{page:'1-2 of 2',rows:[row('43210','2090-06-02 15:00'),row('10','2090-06-01 15:00')]}]};
 const parsed=parseStakingPages(Buffer.from(JSON.stringify(capture)),account,'Europe/Zagreb');
 expect(parsed[0]).toMatchObject({epoch:'10',endBlock:'43210',at:'2090-06-01T13:00:00.000Z',staked:'25.12',unstaked:'1.01'});
 expect(stakingSourceTime('2090-01-02 15:00','Europe/Zagreb')).toBe('2090-01-02T14:00:00.000Z');
 capture.pages[0].page='1-2 of 3';expect(()=>parseStakingPages(Buffer.from(JSON.stringify(capture)),account,'Europe/Zagreb')).toThrow('NEAR_STAKING_PAGE_GAP');
});
it('uses daily closing prices for end-of-day holdings without changing transaction market estimates',()=>{
 const data=ledger([event('one','receipt','sender.near',account,'4')]);data.prices[0].nearCloseUsdt='8';data.prices[0].eurCloseUsdt='2';
 expect(withNearLedger([],data,'2090-02-01')[0].eurMinor).toBe('1600');expect(presentNearLedger(data)?.events[0].marketEurMinor).toBe('1000');
});
