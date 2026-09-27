import {describe,it,expect} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openEncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore,ledgerFingerprint} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {cryptoTransfersSchema,projectCryptoTransfers,type CryptoTransfers} from '@/server/workspace/crypto-transfers';
import {buildWaveLineage} from '@/server/workspace/wave-lineage';
import {projectWaveFxCost} from '@/server/workspace/wave-costs';
import type {WaveAccount,WaveEntry,WaveRoute} from '@/server/workspace/waves';
import type {NearLedger} from '@/server/workspace/near-ledger';
const wallet='0x'+'1'.repeat(40),receiver='synthetic.near',receipt='syntheticReceiptHash',at='2090-02-01T01:00:00.000Z';
const source={sha256:'a'.repeat(64),url:'https://etherscan.io/tx/0x'+'2'.repeat(64),kind:'Synthetic captured RPC'};
const fixture=():CryptoTransfers=>({version:1,observations:[
 {id:'syntheticEthereumDebit',chain:'ethereum',account:wallet,direction:'debit',asset:'USDT',decimals:6,contract:'0x'+'3'.repeat(40),amountMinor:'700000001',at,block:'123',transaction:'0x'+'2'.repeat(64),eventId:'7',from:wallet,to:'0x'+'4'.repeat(40),status:'success',sources:[source]},
 {id:'syntheticNearCredit',chain:'near',account:receiver,direction:'credit',asset:'NEAR',decimals:24,contract:null,amountMinor:'800000000000000000000000001',at:'2090-02-01T01:02:00.000Z',block:'456',transaction:'syntheticNearTransaction',eventId:receipt,from:'synthetic-forwarder.near',to:receiver,status:'success',sources:[{...source,url:'https://archival-rpc.mainnet.near.org'}]},
],routes:[{id:'syntheticSwap',debitId:'syntheticEthereumDebit',creditId:'syntheticNearCredit',intermediary:'NEAR Intents',confirmedBy:'owner',confirmedAt:'2090-02-02T00:00:00.000Z',sources:[source]}]});
const near=():NearLedger=>({version:1,account:receiver,capturedAt:at,from:'2090-02-01',through:'2090-02-02',precision:'nearblocks_export',events:[],sources:[source],prices:[{date:'2090-02-01',nearUsdt:'2',eurUsdt:'2',sourceUrl:'https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=1d',evidenceSha256:source.sha256}],reconciliation:{observedAt:at,nativeQuantity:'0',reconstructedQuantity:'0',residual:'0',status:'matched',evidenceSha256:source.sha256}});
const range={from:'2090-02-01',to:'2090-02-28'};
const existing=():WaveEntry=>({id:`near-receipt:${receipt}`,accountId:`near:${receiver}`,amountMinor:'800000000000000000000000000',currency:'NEAR',date:'2090-02-01',occurredAt:'2090-02-01T01:02:00.000Z',reportMinor:'80000',direction:'credit',kind:'unlinked_transfer',groupId:null,groupStatus:null,evidence:null,legKind:null,description:'SYNTHETIC rounded export',sources:[{parser:'NearBlocks receipt',row:1,id:receipt,reference:'syntheticNearTransaction'}],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:true,origin:'SYNTHETIC stale source',counterpartyProvider:'synthetic-old-bank',sourceRoute:['synthetic-old-bank','near'],missing:'SYNTHETIC stale gap'});
const route=(entries:WaveEntry[]):WaveRoute=>({id:'group:crypto-transfer:syntheticSwap',status:'confirmed',entryIds:entries.map(e=>e.id),evidence:'owner_confirmed_chain',via:'third_party',intermediaries:['NEAR Intents'],reasons:[],days:null,differenceMinor:null,comparisonCurrency:null,estimated:false,costs:[],fx:null});

it.each(['refresh','reconcile'] as const)('preserves captured transfers and edits when %s omits them',async method=>{
 const directory=await mkdtemp(join(tmpdir(),'moneywave-crypto-transfer-synthetic-'));
 const db=await openEncryptedDatabase(join(directory,'test.db'),Buffer.alloc(32,71));
 try{
  await applyMigrations(db);
  const store=new WorkspaceStore(db),evidence=fixture();
  const report=reportSchema.parse({version:2,coverage:{start:'2090-02-01',end:'2090-02-28',generatedAt:'2090-03-01'},ledgerDigest:'synthetic',sources:[],rows:[],months:[],plan:{Food:1000},collections:[],cryptoTransfers:evidence});
  await store.seed(report);
  const seeded=await store.read();
  await store.mutate({action:'budget',revision:seeded.revision,from:'2090-02',category:'Food',amount:2000});
  const before=await store.read(),originals=await ledgerFingerprint(db);
  const replacement=reportSchema.parse({...report,coverage:{...report.coverage,generatedAt:'2090-03-02'},cryptoTransfers:undefined});
  const replace=async()=>method==='refresh'?store.seed(replacement,true):store.reconcile(replacement,(await store.read()).state,(await store.read()).revision);
  expect((await replace()).inserted).toBe(true);
  const after=await store.read();
  expect(after.report.cryptoTransfers).toEqual(evidence);
  expect(after.report.coverage.generatedAt).toBe('2090-03-02');
  expect(after.state).toEqual(before.state);
  expect(after.report.ledgerDigest).toBe(before.report.ledgerDigest);
  expect(await ledgerFingerprint(db)).toBe(originals);
  expect((await replace()).inserted).toBe(false);
  expect((await store.read()).revision).toBe(after.revision);
 }finally{await db.close();await rm(directory,{recursive:true,force:true});}
});

describe('captured cross-chain transfer projection',()=>{
 it('reuses a rounded receipt, keeps exact native units, removes stale source claims and does not change raw ledger or NAV',()=>{
  const input=fixture(),ledger=near(),before=JSON.stringify(ledger),entries=[existing()],accounts:WaveAccount[]=[];
  projectCryptoTransfers(entries,accounts,input,ledger,range,'2090-02-02');
  expect(entries).toHaveLength(2);expect(entries[0]).toMatchObject({amountMinor:input.observations[1].amountMinor,assetDecimals:24,groupId:'crypto-transfer:syntheticSwap',reportMinor:'80000'});
  expect(entries[0].origin).toBeUndefined();expect(entries[0].counterpartyProvider).toBeUndefined();expect(entries[0].missing).toBeUndefined();expect(entries[0].sourceRoute).toBeUndefined();
  expect(entries[1]).toMatchObject({amountMinor:'-700000001',assetDecimals:6,reportMinor:'-35000',fundingBasis:'observed_crypto_debit'});
  expect(accounts.map(a=>a.provider).sort()).toEqual(['ethereum','near']);expect(JSON.stringify(ledger)).toBe(before);
  const flow=buildWaveLineage(entries,accounts,[route(entries)],range);
  expect(flow.links).toHaveLength(1);expect(flow.links[0]).toMatchObject({from:`ethereum:${wallet}`,to:`near:${receiver}`,status:'owner_confirmed'});
  expect(flow.roots).toHaveLength(1);expect(flow.roots[0]).toMatchObject({kind:'investment',provenance:'observed_crypto_debit'});
  expect(flow.totals.sourceEurMinor).toBe('0');expect(flow.coverage.fundingGaps).toBe(0);
  for(const e of entries)expect(flow.allocations[e.id].reduce((n,a)=>n+BigInt(a.minor),0n)).toBe(BigInt(e.amountMinor)<0n?-BigInt(e.amountMinor):BigInt(e.amountMinor));
  const fx=route(entries);projectWaveFxCost(fx,entries,[]);expect(fx.fx).toBeNull();expect(fx.costs).toEqual([]);
 });
 it('keeps missing daily valuation explicit and never drops a captured debit at a period boundary',()=>{
  const input=fixture();input.observations[0].at='2090-01-31T23:59:00.000Z';
  const entries:WaveEntry[]=[],accounts:WaveAccount[]=[];projectCryptoTransfers(entries,accounts,input,undefined,range,'2090-02-02');
  expect(entries).toHaveLength(2);expect(entries.every(e=>e.reportMinor===null)).toBe(true);expect(entries.map(e=>e.inPeriod)).toEqual([false,true]);
  expect(buildWaveLineage(entries,accounts,[route(entries)],range).links[0]).toMatchObject({inPeriod:true,eurMinor:null});
 });
 it('rejects duplicate source events, reused routes, non-success and mismatched owned sides',()=>{
  const input=fixture();expect(cryptoTransfersSchema.safeParse(input).success).toBe(true);
  input.observations.push({...input.observations[0],id:'syntheticDuplicate'});expect(cryptoTransfersSchema.safeParse(input).success).toBe(false);
  const reused=fixture();reused.routes.push({...reused.routes[0],id:'second'});expect(cryptoTransfersSchema.safeParse(reused).success).toBe(false);
  for(const patch of [{status:'failed'},{account:'0x'+'f'.repeat(40)},{decimals:18}]){const bad=fixture();Object.assign(bad.observations[0],patch);expect(cryptoTransfersSchema.safeParse(bad).success).toBe(false);}
 });
 it('rejects an already paired or wrongly identified receipt and does not project future evidence',()=>{
  const e=existing();e.groupId='syntheticPriorMatch';expect(()=>projectCryptoTransfers([e],[],fixture(),near(),range,'2090-02-02')).toThrow('CRYPTO_TRANSFER_RECEIPT_CONFLICT');
  e.groupId=null;e.sources[0].reference='differentSyntheticHash';expect(()=>projectCryptoTransfers([e],[],fixture(),near(),range,'2090-02-02')).toThrow('CRYPTO_TRANSFER_RECEIPT_CONFLICT');
  const entries:WaveEntry[]=[];projectCryptoTransfers(entries,[],fixture(),near(),range,'2090-01-31');expect(entries).toEqual([]);
 });
});

it('carries real settlement remainder through the intermediary into a later forwarded receipt',()=>{
 const data=fixture(),first=data.routes[0],out=data.observations[1],transit='synthetic-transit.near';
 out.from=transit;out.amountMinor=(800n*10n**24n).toString();
 const settled={...out,id:'syntheticSettlementOne',eventId:'syntheticSettlementReceiptOne',transaction:'syntheticSettlementTransactionOne',account:transit,to:transit,from:'intents.near',at:'2090-02-01T01:01:00.000Z',amountMinor:(1000n*10n**24n).toString()};
 data.observations.push(settled);first.settlementId=settled.id;first.forwardFeeMinor=(10n**24n).toString();
 const d2={...data.observations[0],id:'syntheticEthereumTwo',transaction:'0x'+'5'.repeat(64),at:'2090-02-02T01:00:00.000Z'};
 const s2={...settled,id:'syntheticSettlementTwo',eventId:'syntheticSettlementReceiptTwo',transaction:'syntheticSettlementTransactionTwo',at:'2090-02-02T01:01:00.000Z',amountMinor:(500n*10n**24n).toString()};
 const c2={...out,id:'syntheticNearCreditTwo',eventId:'syntheticReceiptTwo',transaction:'syntheticTransactionTwo',at:'2090-02-02T01:02:00.000Z',amountMinor:(600n*10n**24n).toString()};
 data.observations.push(d2,s2,c2);data.routes.push({...first,id:'syntheticSwapTwo',debitId:d2.id,creditId:c2.id,settlementId:s2.id});
 const es:WaveEntry[]=[],as:WaveAccount[]=[];projectCryptoTransfers(es,as,data,near(),range,'2090-02-02');
 const groups=[...new Set(es.flatMap(e=>e.groupId?[e.groupId]:[]))].map(id=>({...route(es.filter(e=>e.groupId===id)),id:'group:'+id,evidence:es.find(e=>e.groupId===id)!.evidence}));
 const flow=buildWaveLineage(es,as,groups,range);
 expect(flow.coverage.fundingGaps).toBe(0);expect(flow.allocations['near-receipt:'+c2.eventId]).toHaveLength(2);
 expect(flow.allocations['near-receipt:'+c2.eventId].reduce((n,a)=>n+BigInt(a.minor),0n)).toBe(BigInt(c2.amountMinor));
 expect(es.filter(e=>e.kind==='explicit_fee')).toHaveLength(2);expect(flow.totals.sourceEurMinor).toBe('0');
 expect(flow.links.filter(l=>l.from.startsWith('ethereum:'))).toHaveLength(2);expect(flow.links).toHaveLength(2);
});
