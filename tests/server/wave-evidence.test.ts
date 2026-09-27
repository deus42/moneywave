import {describe,it,expect} from 'vitest';
import {expandOwnerWaveEvidence} from '@/server/workspace/wave-owner-evidence';
import {investmentWaveEvidence} from '@/server/workspace/wave-investments';
import {initialState,reportSchema} from '@/server/workspace/model';
import type {NearEvent,NearLedger} from '@/server/workspace/near-ledger';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';
import {buildWaveLineage} from '@/server/workspace/wave-lineage';
const report=()=>reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-03-31',generatedAt:'2090-04-01'},ledgerDigest:'synthetic',sources:[],rows:[],months:[],plan:{},collections:[]});
const range={from:'2090-02-01',to:'2090-02-28'};
describe('owner and investment evidence projections',()=>{
 it('uses a receipt action inside multisig without losing its debit or hiding a plain transfer',()=>{
  const r=report(),account='synthetic.near',at='2090-02-02T00:00:00.000Z';
  const event=(id:string,kind:NearEvent['kind'],method:string,quantity:string,extra:Partial<NearEvent>={}):NearEvent=>({id,transaction:'synthetic-wrapper',kind,from:account,to:'synthetic-contract.near',at,block:'100',quantity,status:'success',method,asset:'NEAR',...extra});
  const events=[event('synthetic-funding','receipt','TRANSFER','20',{from:'synthetic-source.near',to:account,at:'2090-02-01T00:00:00.000Z'}),event('synthetic-wrapper','transaction','confirm','0',{to:account}),event('synthetic-storage','receipt','storage_deposit','1'),event('synthetic-claim','receipt','claim','2'),event('synthetic-proposal','receipt','add_proposal','3'),event('synthetic-transfer','receipt','TRANSFER','4',{to:'synthetic-recipient.near'})];
  r.nearLedger={version:1,account,capturedAt:at,from:'2090-02-01',through:'2090-02-28',precision:'nearblocks_export',events,sources:[],prices:[],reconciliation:{observedAt:at,nativeQuantity:'10',reconstructedQuantity:'10',residual:'0',status:'matched',evidenceSha256:'a'.repeat(64)}};
  const out=investmentWaveEvidence(r,range,'2090-03-01'),activity=out.entries.filter(e=>e.provenance==='chain_contract_activity'),flow=buildWaveLineage(out.entries,out.accounts,[],range);
  expect(activity).toHaveLength(3);
  for(const e of activity){expect(e).toMatchObject({transferLike:false,presentation:'account_detail'});expect(e.missing).toBeUndefined();expect(flow.allocations[e.id]?.reduce((n,a)=>n+BigInt(a.minor),0n)).toBe(-BigInt(e.amountMinor));expect(flow.links.some(l=>l.entryIds.includes(e.id))).toBe(false);}
  expect(out.details.filter(d=>activity.some(e=>e.id===d.entryId)).every(d=>d.role==='internal_position')).toBe(true);
  expect(out.entries.find(e=>e.sources[0]?.id==='synthetic-transfer')).toMatchObject({transferLike:true,amountMinor:'-4000000000000000000000000'});
  expect(out.coverage[0]?.flows).toBe(2);expect(flow.coverage.fundingGaps).toBe(0);expect(flow.links).toHaveLength(2);
 });
 it('retains token sale and custody evidence without double-counting wrapping or assuming a stablecoin price',()=>{
  const r=report(),account='synthetic.near',at='2090-02-03T12:00:00.000Z';
  const event=(id:string,kind:NearEvent['kind'],from:string,to:string,quantity:string,extra:Partial<NearEvent>={}):NearEvent=>({id,transaction:'synthetic-'+id,kind,from,to,at,block:'100',quantity,status:'success',method:'TRANSFER',asset:'NEAR',...extra});
  const events=[event('wrap','receipt',account,'wrap.near','30'),event('mint','token','system',account,'30',{method:'MINT',asset:'wrap.near'}),event('swap','token',account,'synthetic-dex.near','30',{asset:'wrap.near'}),event('proceeds','token','synthetic-dex.near',account,'123.456789',{asset:'synthetic-usdc',direction:'in'}),event('custody','token',account,'synthetic-exchange','123.456789',{asset:'synthetic-usdc',direction:'out'}),event('spam','token','synthetic-spam',account,'123456789012345678901234567890',{asset:'synthetic-spam',direction:'in'})];
  r.nearLedger={version:1,account,capturedAt:at,from:'2090-02-01',through:'2090-02-28',precision:'nearblocks_export',events,sources:[],prices:[],reconciliation:{observedAt:at,nativeQuantity:'0',reconstructedQuantity:'0',residual:'0',status:'matched',evidenceSha256:'b'.repeat(64)}};
  const out=investmentWaveEvidence(r,range,'2090-03-01',{exchangePeers:['synthetic-exchange'],assets:[{id:'synthetic-usdc',symbol:'USDC',decimals:6}]});
  expect(out.entries.map(e=>e.amountMinor)).toEqual(['123456789','-123456789']);
  expect(out.entries.map(e=>e.assetDecimals)).toEqual([6,6]);
  expect(out.entries[0]).toMatchObject({purpose:'investment_return',presentation:'account_detail',reportMinor:null});
  expect(out.entries[1]).toMatchObject({transferLike:true,counterpartyProvider:'binance',reportMinor:null});
  expect(out.details).toHaveLength(events.length);expect(out.details.find(d=>d.event.id==='spam')?.role).toBe('unclassified_token');
  expect(buildWaveLineage(out.entries,out.accounts,[],range).coverage.fundingGaps).toBe(0);
 });
 it('uses observed portfolio performance without inventing an external deposit or a funding gap on withdrawal',()=>{
  const r=report();r.brokerage={provider:'IBKR',accountKey:'synthetic',currency:'USD',sourceSha256:'a'.repeat(64),start:'2090-01-01',end:'2090-02-28',cashFlows:[{date:'2090-01-05',amountMinor:10000},{date:'2090-02-05',amountMinor:-12000}],observations:[{date:'2090-01-31',precision:'month',source:'statement',nav:16000,cash:16000,equities:0,fixedIncome:0},{date:'2090-02-28',precision:'month',source:'statement',nav:4000,cash:4000,equities:0,fixedIncome:0}],statistics:{twr:60,drawdown:0,beginningNav:0,endingNav:4000,mtm:6000,netDeposits:-2000,dividends:0,interest:0,fees:0,other:0,annualReturns:[]},fx:{source:'ECB',evidenceSha256:'b'.repeat(64),rates:[{date:'2090-01-05',usdPerEur:'2'},{date:'2090-01-31',usdPerEur:'2'},{date:'2090-02-05',usdPerEur:'2'}]}};
  const out=investmentWaveEvidence(r,range,'2090-03-01'),flow=buildWaveLineage(out.entries,out.accounts,[],range);
  expect(out.entries.filter(e=>e.sources[0]?.reference==='cashFlows')).toHaveLength(2);
  expect(out.entries.find(e=>e.kind==='portfolio_result')).toMatchObject({amountMinor:'6000',presentation:'account_detail',purpose:'investment_return'});
  expect(flow.coverage.fundingGaps).toBe(0);expect(flow.roots.some(r=>r.kind==='investment')).toBe(true);expect(flow.totals.sourceEurMinor).toBe('0');
 });
 it('preserves confirmed receipt and conversion dates and keeps the source difference separate from fees',()=>{
  const data=syntheticFlow(),e=data.entries.find(e=>e.id==='c1')!;e.ownerMoney={currency:'USD',sentMinor:'2300',receivedMinor:'2100'};e.ownerDate='2090-01-30';e.origin='SYNTHETIC intermediary';e.provenance='owner_confirmed';
  const entries=[e],costs=expandOwnerWaveEvidence(entries,data.accounts,initialState(report()),[{date:'2090-01-30',currency:'USD',rate:'0.9'},{date:'2090-02-03',currency:'USD',rate:'0.1'}],range);
  expect(entries).toHaveLength(3);expect(entries[1]).toMatchObject({date:'2090-01-30',amountMinor:'2100',reportMinor:'1890',inPeriod:false,provenance:'owner_confirmed'});
  expect(entries[2]).toMatchObject({date:'2090-02-02',amountMinor:'-2100',reportMinor:'-1890',direction:'debit'});
  expect(costs).toEqual([{groupId:'owner-fx:c1',method:'unexplained_gap',minor:'200',currency:'USD',date:'2090-01-30'}]);
  expect(e.date).toBe('2090-02-02');expect(e.ownerDate).toBeUndefined();
  expect(expandOwnerWaveEvidence(entries,data.accounts,initialState(report()),[],range)).toEqual([]);
 });
 it('never creates native cash proceeds from the EUR valuation of a cash purchase',()=>{
  const data=syntheticFlow(),e=data.entries.find(e=>e.id==='d1')!,state=initialState(report());state.overrides[e.id]={operationType:'cash_fx',category:'SYNTHETIC',note:'SYNTHETIC',excluded:true};
  const entries=[e];expandOwnerWaveEvidence(entries,data.accounts,state,[],range);expect(entries).toHaveLength(1);expect(e.groupId).toBeNull();expect(e.missing).toContain('сума отриманої валюти');
 });
 it('connects the confirmed compensation to receipt before conversion, retaining each actual date',()=>{
  const data=syntheticFlow(),credit=data.entries.find(e=>e.id==='c1')!,debit=data.entries.find(e=>e.id==='d1')!;
  credit.ownerMoney={currency:'USD',sentMinor:'2300',receivedMinor:'2100'};credit.ownerDate='2090-01-30';credit.compensationEntryId=debit.id;
  debit.date='2090-01-29';const entries=[credit,debit];expandOwnerWaveEvidence(entries,data.accounts,initialState(report()),[],range);
  const receipt=entries.find(e=>e.id==='owner-receipt:c1')!;
  expect(receipt.groupId).toBe(debit.groupId);expect(receipt.groupId).not.toBe(credit.groupId);
  expect(receipt.kind).toBe('transfer_in');expect(receipt.date).toBe('2090-01-30');expect(debit.date).toBe('2090-01-29');expect(credit.date).toBe('2090-02-02');
 });
 it('links a refund to its original purchase without replacing either bank amount',()=>{
  const data=syntheticFlow(),credit=data.entries.find(e=>e.id==='c1')!,debit=data.entries.find(e=>e.id==='d1')!;
  const before=[credit.amountMinor,debit.amountMinor];credit.refundDebitId=debit.id;expandOwnerWaveEvidence([credit,debit],data.accounts,initialState(report()),[],range);
  expect(credit.groupId).toBe(debit.groupId);expect(credit.evidence).toBe('owner_refund');expect([credit.amountMinor,debit.amountMinor]).toEqual(before);
 });
 it('counts receipt principal and failed transaction fees once, excluding staking/token duplicates',()=>{
  const r=report(),account='synthetic.near',at='2090-02-01T00:00:00.000Z';
  const event=(id:string,kind:NearEvent['kind'],from:string,to:string,quantity:string,extra:Partial<NearEvent>={}):NearEvent=>({id,transaction:'syntheticTransaction',kind,from,to,at,block:'100',quantity,status:'success',method:'TRANSFER',asset:'NEAR',...extra});
  const n:NearLedger={version:1,account,capturedAt:at,from:'2090-02-01',through:'2090-02-28',precision:'nearblocks_export',events:[event('tx','transaction','sender.near',account,'12'),event('receipt','receipt','sender.near',account,'12'),event('pool-receipt','receipt',account,'pool.near','4'),event('stake','staking',account,'pool.near','4',{method:'DEPOSIT'}),event('token','token','wrap.near',account,'2'),event('fail','receipt',account,'other.near','99',{status:'failed'}),event('fee','transaction',account,'other.near','99',{status:'failed',fee:'0.01'}),event('return','receipt','pool.near',account,'4')],sources:[],prices:[{date:'2090-02-01',nearUsdt:'5',eurUsdt:'2',sourceUrl:'https://example.test/synthetic',evidenceSha256:'a'.repeat(64)}],reconciliation:{observedAt:at,nativeQuantity:'0',reconstructedQuantity:'0',residual:'0',status:'matched',evidenceSha256:'b'.repeat(64)}};
  n.events.push(event('contractTransaction','transaction',account,'synthetic-app.near','2',{method:'add_liquidity'}),event('contractDeposit','receipt',account,'synthetic-app.near','2',{transaction:'contractTransaction'}),event('contractRefund','receipt','synthetic-app.near',account,'1',{transaction:'contractTransaction'}));
  r.nearLedger=n;const out=investmentWaveEvidence(r,range,'2090-03-01');expect(out.entries).toHaveLength(2);expect(out.entries[0]).toMatchObject({amountMinor:'12000000000000000000000000',reportMinor:'3000'});expect(out.entries[1]).toMatchObject({amountMinor:'-10000000000000000000000',transferLike:false,kind:'explicit_fee'});expect(out.entries[0]!.sources[0]!.id).toBe('receipt');expect(out.coverage[0]!.flows).toBe(1);
 });
 it('uses the owner-constrained NEAR source set without fabricating an exact funding route',()=>{
  const r=report(),account='synthetic.near',at='2090-02-01T00:00:00.000Z';
  r.nearLedger={version:1,account,capturedAt:at,from:'2090-02-01',through:'2090-02-28',precision:'nearblocks_export',events:[{id:'synthetic-receipt',transaction:'synthetic-tx',kind:'receipt',from:'synthetic-peer',to:account,at,block:'100',quantity:'10',status:'success',method:'TRANSFER',asset:'NEAR'}],sources:[],prices:[],reconciliation:{observedAt:at,nativeQuantity:'0',reconstructedQuantity:'0',residual:'0',status:'matched',evidenceSha256:'a'.repeat(64)}};
  const out=investmentWaveEvidence(r,range,'2090-03-01',{fundingSources:['privat_old_balance','IBKR']});
  expect(out.entries[0]).toMatchObject({origin:'Приват (старий баланс) або IBKR',purpose:'investment_contribution',provenance:'owner_source_constraint'});
  expect(out.entries[0]!.sourceRoute).toBeUndefined();
  expect(out.entries[0]!.missing).toContain('не зіставлені');
  const flow=buildWaveLineage(out.entries,out.accounts,[],range);
  expect(flow.roots.some(root=>root.kind==='investment'&&root.label.includes('або IBKR'))).toBe(true);
  expect(flow.totals.sourceEurMinor).toBe('0');
 });
});
