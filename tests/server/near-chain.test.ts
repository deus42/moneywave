import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {createVerifiedBackup} from '@/server/db/backup';
import {WorkspaceStore} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {nearLedgerSchema,type NearLedger} from '@/server/workspace/near-ledger';
import {fetchNearSupplement,mergeNearPrices,mergeNearSupplement,nearTokenEvent,nearTransactionEvents,NEAR_RPC_HOSTS,type NearTxStatus} from '@/server/crypto/near-chain';
import {refreshNearLedger} from '../../scripts/near-ledger-refresh';

const account='synthetic.near',pool='pool.poolv1.near',ONE='1000000000000000000000000';
const blockHash=(height:number)=>`BLOCK${height}`;
const header=(height:number,epoch='EPOCH0')=>({height,timestamp_nanosec:String(BigInt(Date.parse('2090-05-10T00:00:00.000Z')+height*1000)*1000000n),epoch_id:epoch});
const block=async(hash:string)=>header(Number(hash.slice(5)));
const outcome=(id:string,height:number,extra:Partial<NearTxStatus['receipts_outcome'][number]['outcome']>={},executor=account)=>({id,block_hash:blockHash(height),outcome:{status:{SuccessValue:''},tokens_burnt:'0',logs:[],executor_id:executor,...extra}});
const transfer=(hash:string,height:number):NearTxStatus=>({
 status:{SuccessValue:''},
 transaction:{hash,signer_id:account,receiver_id:'other.near',actions:[{Transfer:{deposit:ONE}}]},
 transaction_outcome:outcome(hash,height,{tokens_burnt:'200',status:{SuccessReceiptId:`R-${hash}`}}),
 receipts_outcome:[outcome(`R-${hash}`,height+1,{tokens_burnt:'100'}),outcome(`F-${hash}`,height+2)],
 receipts:[
  {receipt_id:`R-${hash}`,predecessor_id:account,receiver_id:'other.near',receipt:{Action:{actions:[{Transfer:{deposit:ONE}}]}}},
  {receipt_id:`F-${hash}`,predecessor_id:'system',receiver_id:account,receipt:{Action:{actions:[{Transfer:{deposit:'50'}}]}}},
 ],
});

describe('NEAR rows from chain data',()=>{
 it('rebuilds transaction, receipt and refund rows with exact yoctoNEAR',async()=>{
  const events=await nearTransactionEvents(account,transfer('TXSYNTHETIC1',100),block);
  expect(events.map(e=>[e.kind,e.method,e.quantity,e.status,e.direction])).toEqual([
   ['transaction','TRANSFER','1','success','out'],['receipt','TRANSFER','1','success','out'],['receipt','TRANSFER','0.00000000000000000000005','success','system'],
  ]);
  expect(events[0]).toMatchObject({id:'TXSYNTHETIC1',fee:'0.0000000000000000000003',block:'100',from:account,to:'other.near'});
  expect(events[1]).toMatchObject({id:'R-TXSYNTHETIC1',block:'101',transaction:'TXSYNTHETIC1'});
  expect(events[2].systemCredit).toBeUndefined();
 });
 it('adds the local receipt that RPC omits for a transaction signed to itself',async()=>{
  const tx:NearTxStatus={status:{SuccessValue:''},transaction:{hash:'TXSYNTHETIC2',signer_id:account,receiver_id:account,actions:[{AddKey:{}}]},transaction_outcome:outcome('TXSYNTHETIC2',5,{status:{SuccessReceiptId:'LOCALSYNTHETIC'}}),receipts_outcome:[outcome('LOCALSYNTHETIC',5)],receipts:[]};
  const events=await nearTransactionEvents(account,tx,block);
  expect(events.map(e=>[e.kind,e.id,e.method,e.direction])).toEqual([['transaction','TXSYNTHETIC2','ADD_KEY','self'],['receipt','LOCALSYNTHETIC','ADD_KEY','self']]);
 });
 it('reads staking events from the pool logs and keeps failed receipts failed',async()=>{
  const call=(method:string,deposit:string)=>({FunctionCall:{method_name:method,deposit}});
  const tx:NearTxStatus={status:{SuccessValue:''},transaction:{hash:'TXSYNTHETIC3',signer_id:account,receiver_id:pool,actions:[call('deposit_and_stake',ONE)]},transaction_outcome:outcome('TXSYNTHETIC3',7,{status:{SuccessReceiptId:'RSYNTHETIC3'}}),
   receipts_outcome:[outcome('RSYNTHETIC3',8,{logs:[`@${account} deposited ${ONE}. New unstaked balance is ${ONE}`,`@${account} staking ${ONE}. Received 5 new staking shares`,'Epoch 1: Contract received total rewards of 9',`@other.near deposited ${ONE}. New unstaked balance is 0`]},pool),outcome('RFAILED0003',9,{status:{Failure:{}}})],
   receipts:[{receipt_id:'RSYNTHETIC3',predecessor_id:account,receiver_id:pool,receipt:{Action:{actions:[call('deposit_and_stake',ONE)]}}},{receipt_id:'RFAILED0003',predecessor_id:pool,receiver_id:account,receipt:{Action:{actions:[call('on_done','0')]}}}]};
  const events=await nearTransactionEvents(account,tx,block);
  expect(events.filter(e=>e.kind==='staking').map(e=>[e.method,e.from,e.to,e.quantity,e.id,e.block])).toEqual([['DEPOSIT',account,pool,'1','TXSYNTHETIC3:0','8'],['STAKE',account,pool,'1','TXSYNTHETIC3:1','8']]);
  expect(events.find(e=>e.id==='RFAILED0003')).toMatchObject({status:'failed',method:'on_done'});
 });
 it('classifies only a successful DeleteAccount payout as a system credit and refuses a pending transaction',async()=>{
  const tx=transfer('TXSYNTHETIC4',100);tx.transaction.actions=[{DeleteAccount:{beneficiary_id:account}}];
  expect((await nearTransactionEvents(account,tx,block)).at(-1)).toMatchObject({from:'system',systemCredit:true});
  tx.status={Failure:{}};
  expect((await nearTransactionEvents(account,tx,block)).at(-1)?.systemCredit).toBeUndefined();
  tx.status={Unknown:null};
  await expect(nearTransactionEvents(account,tx,block)).rejects.toThrow('NEAR_TRANSACTION_PENDING');
 });
 it('maps token rows by sign, with the protocol as the other side of a mint',()=>{
  const row={event_index:'9',affected_account_id:account,involved_account_id:null,delta_amount:'-2500000',cause:'BURN',transaction_hash:'TXSYNTHETIC5',block_timestamp:'3786912000000000000',block:{block_height:12},outcomes:{status:true},ft:{contract:'wrap.near',decimals:6}};
  expect(nearTokenEvent(account,row)).toMatchObject({kind:'token',id:'TXSYNTHETIC5:9',method:'BURN',from:account,to:'system',quantity:'2.5',asset:'wrap.near',direction:'out',status:'success'});
  expect(()=>nearTokenEvent(account,{...row,affected_account_id:'other.near'})).toThrow('NEAR_ACCOUNT_MISMATCH');
 });
});

const price=(date:string,near='5',eur='2',close?:string)=>({date,nearUsdt:near,eurUsdt:eur,...(close?{nearCloseUsdt:close,eurCloseUsdt:eur}:{}),sourceUrl:'https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=1d',evidenceSha256:'a'.repeat(64)});
const candle=(date:string,open:string,close:string,capturedOpen=false)=>[Date.parse(date),open,open,open,close,'1',capturedOpen?Date.parse(date)+86_399_999:Date.parse(date)+86_399_999,'1',1,'1','1','0'];
const kline=(pair:'NEARUSDT'|'EURUSDT',rows:unknown[][])=>({bytes:Buffer.from(JSON.stringify(rows)),url:`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=1d`,pair});

describe('NEAR daily prices',()=>{
 const at='2090-05-12T12:00:00.000Z';
 it('appends new days and completes an open candle only with the same open',()=>{
  const merged=mergeNearPrices([price('2090-05-10'),price('2090-05-09','5','2','6')],[kline('NEARUSDT',[candle('2090-05-09','9','9'),candle('2090-05-10','5','7'),candle('2090-05-11','8','8'),candle('2090-05-12','4','4')]),kline('EURUSDT',[candle('2090-05-09','9','9'),candle('2090-05-10','2','2'),candle('2090-05-11','3','3'),candle('2090-05-12','2','2')])],at,'2090-05-12');
  expect(merged.map(p=>[p.date,p.nearUsdt,p.nearCloseUsdt])).toEqual([['2090-05-09','5','6'],['2090-05-10','5','7'],['2090-05-11','8','8'],['2090-05-12','4',undefined]]);
 });
 it('keeps a prior open day when a later capture disagrees or misses a pair',()=>{
  const prior=[price('2090-05-10')];
  expect(mergeNearPrices(prior,[kline('NEARUSDT',[candle('2090-05-10','6','7')]),kline('EURUSDT',[candle('2090-05-10','2','2')])],at,'2090-05-12')).toEqual(prior);
  expect(mergeNearPrices(prior,[kline('NEARUSDT',[candle('2090-05-11','6','7')])],at,'2090-05-12')).toEqual(prior);
 });
});

const startBlock=100000,firstEnd=startBlock+43200;
const prior=():NearLedger=>nearLedgerSchema.parse({version:1,account,capturedAt:'2090-05-10T00:00:00.000Z',from:'2090-05-01',through:'2090-05-10',precision:'nearblocks_export',
 sources:[{kind:'receipt',sha256:'b'.repeat(64),url:`https://nearblocks.io/address/${account}`},{kind:'staking_epochs',sha256:'c'.repeat(64),url:`https://near-staking.com/user/${account}`}],
 events:[{kind:'transaction',id:'OLDTXSYNTHETIC',transaction:'OLDTXSYNTHETIC',at:'2090-05-01T00:00:00.000Z',block:'10',status:'success',method:'TRANSFER',from:'other.near',to:account,quantity:'10',fee:'0',asset:'NEAR',direction:'in'},
  {kind:'receipt',id:'OLDRECEIPT0001',transaction:'OLDTXSYNTHETIC',at:'2090-05-01T00:00:00.000Z',block:'11',status:'success',method:'TRANSFER',from:'other.near',to:account,quantity:'10',asset:'NEAR',direction:'in'},
  {kind:'staking',id:'OLDTXSYNTHETIC:0',transaction:'OLDTXSYNTHETIC',at:'2090-05-02T00:00:00.000Z',block:'12',status:'success',method:'DEPOSIT',from:account,to:pool,quantity:'1',asset:'NEAR',direction:'out'}],
 prices:[price('2090-05-10')],
 stakingHistory:{precision:2,source:'near-staking.com',observations:[{pool,epoch:String(startBlock-43200),endBlock:String(startBlock),at:'2090-05-09T00:00:00.000Z',staked:'1.00',unstaked:'0.00',reward:'0.00',evidenceSha256:'c'.repeat(64)}]},
 reconciliation:{observedAt:'2090-05-10T00:00:00.000Z',nativeQuantity:'10.001',reconstructedQuantity:'10',residual:'0.001',status:'difference',evidenceSha256:'d'.repeat(64)},
});

/** A synthetic chain behind the real request code: one new transfer, one finished epoch and a live one. */
function chain(options:{balance?:string;throttle?:number}={}){
 const calls:Array<{url:string;init:RequestInit}>=[];let throttle=options.throttle??0;
 const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status});
 const request=vi.fn(async(input:RequestInfo|URL,init:RequestInit={})=>{
  const url=String(input);calls.push({url,init});
  if(url.includes('/txns-only'))return json({txns:[{transaction_hash:'TXSYNTHETIC1',signer_account_id:account,block:{block_height:150000}},{transaction_hash:'OLDTXSYNTHETIC',signer_account_id:'other.near',block:{block_height:10}}]});
  if(url.includes('/receipts'))return json({txns:[{transaction_hash:'TXSYNTHETIC1',predecessor_account_id:account,receipt_block:{block_height:150001}}]});
  if(url.includes('/ft-txns'))return json({txns:[]});
  if(url.includes('klines')){const open=url.includes('NEARUSDT')?'5':'2';return json([candle('2090-05-10',open,open),candle('2090-05-11',open,open)]);}
  if(!(NEAR_RPC_HOSTS as string[]).includes(url))throw new Error('UNEXPECTED_HOST');
  if(throttle>0){throttle--;return json({},429);}
  const {method,params}=JSON.parse(String(init.body)) as {method:string;params:Record<string,unknown>};
  if(method==='EXPERIMENTAL_tx_status')return json({result:transfer(String(params.tx_hash),150000)});
  if(method==='block'){const id=params.block_id;if(params.finality)return json({result:{header:header(firstEnd+500)}});if(typeof id==='string')return json({result:{header:header(Number(id.slice(5)))}});return json({result:{header:header(Number(id),Number(id)>firstEnd?'EPOCH2':Number(id)>startBlock?'EPOCH1':'EPOCH0')}});}
  if(method==='query'&&params.request_type==='view_account')return json({result:{amount:options.balance??'9000999999999999999999700',locked:'0'}});
  if(method==='query'&&params.method_name==='get_account')return json({result:{result:[...Buffer.from(JSON.stringify({staked_balance:'1500000000000000000000000',unstaked_balance:'0'}))]}});
  throw new Error('UNEXPECTED_RPC');
 });
 return {request:request as unknown as typeof fetch,calls};
}
const clock=()=>new Date('2090-05-11T12:00:00.000Z');
const deps=(request:typeof fetch)=>({fetch:request,now:clock,wait:async()=>undefined});

describe('one-click NEAR supplement',()=>{
 it('fetches only what is new, walks finished epochs and passes the balance check',async()=>{
  const {request,calls}=chain(),before=prior(),supplement=await fetchNearSupplement(before,deps(request)),{ledger,changed}=mergeNearSupplement(before,supplement);
  expect(changed).toBe(true);
  expect(ledger.events.slice(0,3)).toEqual(before.events);
  expect(ledger.events.filter(e=>e.id==='OLDTXSYNTHETIC')).toHaveLength(1);
  expect(ledger.events.map(e=>e.id)).toContain('R-TXSYNTHETIC1');
  expect(ledger.stakingHistory?.observations.at(-1)).toMatchObject({pool,epoch:String(startBlock),endBlock:String(firstEnd),staked:'1.50',unstaked:'0.00',reward:'0.50'});
  expect(ledger.stakingHistory?.source).toBe('near-staking.com+archival-rpc');
  expect(ledger.through).toBe('2090-05-11');
  expect(ledger.prices.map(p=>[p.date,p.nearCloseUsdt])).toEqual([['2090-05-10','5'],['2090-05-11',undefined]]);
  expect(ledger.reconciliation).toMatchObject({status:'difference',observedAt:clock().toISOString()});
  expect(supplement.partial).toBe(false);
  // Bounded public reads: no credentials or redirects, no finance in any URL or body, and nothing else is contacted.
  const hosts=new Set(calls.map(c=>new URL(c.url).hostname));
  expect([...hosts].sort()).toEqual(['api.nearblocks.io','archival-rpc.mainnet.fastnear.com','data-api.binance.vision']);
  for(const {init} of calls)expect(init).toMatchObject({redirect:'error',credentials:'omit'});
 });
 it('reports no change when the chain has nothing new',async()=>{
  const first=mergeNearSupplement(prior(),await fetchNearSupplement(prior(),deps(chain().request))).ledger;
  const again=await fetchNearSupplement(first,deps(chain().request));
  const merged=mergeNearSupplement(first,again);
  expect(merged.changed).toBe(false);
  expect(merged.ledger.events).toEqual(first.events);expect(merged.ledger.stakingHistory?.observations).toEqual(first.stakingHistory?.observations);
 });
 it('refuses a result the account balance does not confirm',async()=>{
  const supplement=await fetchNearSupplement(prior(),deps(chain({balance:'99000000000000000000000000'}).request));
  expect(()=>mergeNearSupplement(prior(),supplement)).toThrow('NEAR_RESIDUAL_JUMP');
 });
 it('alternates archives when one limits anonymous clients',async()=>{
  const {request,calls}=chain({throttle:1}),supplement=await fetchNearSupplement(prior(),deps(request));
  expect(supplement.checkpoint.locked).toBe('0');
  expect(calls.slice(0,2).map(c=>c.url)).toEqual(NEAR_RPC_HOSTS);
 });
 it('stops at the time budget with honest partial epochs',async()=>{
  let time=clock().getTime();const {request}=chain();
  const supplement=await fetchNearSupplement(prior(),{...deps(request),now:()=>new Date(time+=20_000),budgetMs:1});
  expect(supplement.partial).toBe(true);expect(supplement.observations).toEqual([]);
 });
});

describe('saving a click',()=>{
 let dir:string,db:EncryptedDatabase,store:WorkspaceStore;const key=Buffer.alloc(32,41);
 const backup=vi.fn(async()=>{await createVerifiedBackup({database:db,key,destinationPath:join(dir,randomUUID()+'.backup'),reason:'manual'});});
 const seed=(nearLedger:NearLedger|undefined)=>store.seed(reportSchema.parse({version:1,coverage:{start:'2090-04-01',end:'2090-05-11',generatedAt:clock().toISOString()},ledgerDigest:'synthetic-stale',sources:[],rows:[],months:[{month:'2090-05',income:0,tax:0,bank:0,fx:0,grossSpending:0,netSpending:0,partial:true}],plan:{},collections:[],...(nearLedger?{nearLedger}:{})}));
 beforeEach(async()=>{
  backup.mockClear();dir=await mkdtemp(join(tmpdir(),'moneywave-near-'));db=await openEncryptedDatabase(join(dir,'db.sqlite'),key);await applyMigrations(db);store=new WorkspaceStore(db,clock);
 });
 afterEach(async()=>{await db.close();await rm(dir,{recursive:true,force:true});});
 it('appends after a verified backup, preserves everything else and is idempotent',async()=>{
  await seed(prior());const before=await store.read();
  const entries=await db.get('SELECT count(*) AS n FROM ledger_entries');
  const result=await refreshNearLedger({database:db,backup,deps:deps(chain().request)});
  expect(result).toMatchObject({status:'updated',partial:false,revision:before.revision+1,previousRevision:before.revision,epochs:1});
  expect(result.events).toBeGreaterThan(0);expect(backup).toHaveBeenCalledOnce();
  const after=await store.read();
  expect(after.state).toEqual(before.state);expect(after.report.ledgerDigest).toBe('synthetic-stale');
  expect({...after.report,nearLedger:undefined}).toEqual({...before.report,nearLedger:undefined});
  expect(after.report.nearLedger?.events.slice(0,3)).toEqual(before.report.nearLedger?.events);
  expect(await db.get('SELECT count(*) AS n FROM ledger_entries')).toEqual(entries);
  const artifact=await db.get<{n:number}>("SELECT count(*) AS n FROM import_artifacts WHERE parser_kind='near_rpc_receipt'");
  expect(artifact?.n).toBeGreaterThan(0);
  const reports=(await db.get<{n:number}>('SELECT count(*) AS n FROM workspace_reports'))?.n;
  const repeat=await refreshNearLedger({database:db,backup,deps:deps(chain().request)});
  expect(repeat).toMatchObject({status:'current',revision:after.revision,events:0,epochs:0});
  expect(backup).toHaveBeenCalledOnce();expect((await db.get<{n:number}>('SELECT count(*) AS n FROM workspace_reports'))?.n).toBe(reports);
 });
 it('keeps one report per button result but never removes the report it started from',async()=>{
  await seed(prior());const original=(await store.read()).digest,tomorrow=()=>new Date('2090-05-12T12:00:00.000Z');
  await refreshNearLedger({database:db,backup,deps:deps(chain().request)});const first=(await store.read()).digest;
  await refreshNearLedger({database:db,backup,deps:{...deps(chain().request),now:tomorrow}});
  const digests=(await db.all<{digest:string}>('SELECT digest FROM workspace_reports')).map(r=>r.digest);
  expect(digests).toContain(original);expect(digests).not.toContain(first);expect(digests).toContain((await store.read()).digest);
 });
 it('changes nothing when the backup fails or the workspace moved meanwhile',async()=>{
  await seed(prior());const before=await store.read();
  await expect(refreshNearLedger({database:db,backup:async()=>{throw new Error('SYNTHETIC_BACKUP');},deps:deps(chain().request)})).rejects.toThrow('SYNTHETIC_BACKUP');
  expect(await store.read()).toEqual(before);
  await expect(refreshNearLedger({database:db,backup:async()=>{await db.run('UPDATE workspace_state SET revision=revision+1 WHERE id=1');},deps:deps(chain().request)})).rejects.toThrow('NEAR_CONCURRENT_CHANGE');
  expect((await store.read()).report).toEqual(before.report);
 });
 it('contacts nobody without a NEAR ledger',async()=>{
  await seed(undefined);const {request,calls}=chain();
  expect(await refreshNearLedger({database:db,backup,deps:deps(request)})).toMatchObject({status:'none',events:0});
  expect(calls).toEqual([]);expect(backup).not.toHaveBeenCalled();
 });
});
