import {createHash} from 'node:crypto';
import {describe,it,expect} from 'vitest';
import {nearDailyAverages,nearPerformance,type NearDailyAverage} from '@/server/workspace/near-performance';
import {nearLedgerSchema,type NearLedger,type NearEvent} from '@/server/workspace/near-ledger';
import {reportSchema} from '@/server/workspace/model';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {openEncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore,ledgerFingerprint} from '@/server/workspace/store';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {createWorkspaceServer} from '@/server/workspace/http';
const account='synthetic.near',pool='synthetic.pool.near';
const day=(n:number)=>`2090-01-${String(n).padStart(2,'0')}`;
const event=(id:string,n:number,from:string,to:string,quantity:string,extra:Partial<NearEvent>={}):NearEvent=>({id:id.padEnd(12,'_'),transaction:id.padEnd(14,'_'),at:day(n)+'T12:00:00.000Z',block:String(n*100),status:'success',method:'TRANSFER',from,to,quantity,kind:'receipt',asset:'NEAR',...extra});
function fixture(){
 const prices=Array.from({length:6},(_,i)=>({date:day(i+1),nearUsdt:'2',eurUsdt:'2',nearCloseUsdt:['2','1','4','1','4','3'][i],eurCloseUsdt:'2',sourceUrl:'https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=1d',evidenceSha256:'a'.repeat(64)}));
 const ledger=nearLedgerSchema.parse({version:1,account,capturedAt:day(7)+'T00:00:00.000Z',from:day(1),through:day(6),precision:'nearblocks_export',events:[event('funding',1,'synthetic.exchange.near',account,'100'),event('funding2',1,'synthetic.exchange.near',account,'20')],sources:[{kind:'receipt',url:'https://nearblocks.io/address/synthetic.near',sha256:'a'.repeat(64)}],prices,reconciliation:{observedAt:day(6)+'T23:00:00.000Z',nativeQuantity:'120',reconstructedQuantity:'120',residual:'0',status:'matched',evidenceSha256:'a'.repeat(64)}});
 const report=reportSchema.parse({version:2,coverage:{start:day(1),end:day(6),generatedAt:day(7)},rows:[],months:[],sources:[],ledgerDigest:'synthetic',plan:{},collections:[],nearLedger:ledger});
 const averages=new Map<string,NearDailyAverage>(prices.map(p=>[p.date,{date:p.date,nearUsdt:'2',eurUsdt:'2',eurPerNear:'1'}]));
 return {report,ledger:report.nearLedger!,evidence:{averages,policy:{exchangePeers:['synthetic.exchange.near']}}};
}
function artifact(ledger:NearLedger,kind:string,volume='10',quoteVolume='20',closeOffset=0){
 const open=Date.parse(day(1)+'T00:00:00Z'),bytes=Buffer.from(JSON.stringify([[open,'1','5','1','3',volume,open+86399999+closeOffset,quoteVolume,12,'5','10','0']]));
 const source={kind,sha256:createHash('sha256').update(bytes).digest('hex'),url:`https://data-api.binance.vision/api/v3/klines?symbol=${kind}&interval=1d`};ledger.sources.push(source);return {source,bytes};
}
describe('NEAR investment daily averages',()=>{
 it('uses volume weighted prices and same-day EUR conversion, not open/close or USDT parity',()=>{
  const {ledger}=fixture(),near=artifact(ledger,'NEARUSDT','10','60'),eur=artifact(ledger,'EURUSDT','20','40');
  expect(nearDailyAverages(ledger,[near,eur]).get(day(1))).toMatchObject({nearUsdt:'6',eurUsdt:'2',eurPerNear:'3'});
  expect(nearDailyAverages(ledger,[{...near,bytes:Buffer.from('[]')},eur]).size).toBe(0);
 });
 it('rejects incomplete, non-daily, zero volume and conflicting evidence without substituting a price',()=>{
  const {ledger}=fixture(),near=artifact(ledger,'NEARUSDT'),eur=artifact(ledger,'EURUSDT');
  const conflict=artifact(ledger,'NEARUSDT','10','30');expect(nearDailyAverages(ledger,[near,eur,conflict,near]).size).toBe(0);
  expect(nearDailyAverages({...ledger,capturedAt:day(1)+'T14:00:00.000Z'},[near,eur]).size).toBe(0);
  expect(nearDailyAverages(ledger,[artifact(ledger,'NEARUSDT','0'),eur]).size).toBe(0);
  expect(nearDailyAverages(ledger,[artifact(ledger,'NEARUSDT','10','20',-100),eur]).size).toBe(0);
  expect(nearDailyAverages(ledger,[{...near,source:{...near.source,url:near.source.url.replace('1d','5m')}},eur]).size).toBe(0);
 });
 it('lets a refreshed capture of a day replace one taken while the day was open, in either order, and keeps real conflicts a gap',()=>{
  const {ledger}=fixture(),open=Date.parse(day(1)+'T00:00:00Z');
  const candle=(high:string,low:string,volume:string,quoteVolume:string,trades:number)=>{
   const bytes=Buffer.from(JSON.stringify([[open,'1',high,low,'3',volume,open+86399999,quoteVolume,trades,'5','10','0']]));
   const source={kind:'NEARUSDT',sha256:createHash('sha256').update(bytes).digest('hex'),url:'https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=1d'};ledger.sources.push(source);return {source,bytes};
  };
  const early=candle('4','1','10','20',12),final=candle('5','0.9','30','90',40),eur=artifact(ledger,'EURUSDT','20','40');
  expect(nearDailyAverages(ledger,[early,final,eur]).get(day(1))?.nearUsdt).toBe('3');
  expect(nearDailyAverages(ledger,[final,early,eur]).get(day(1))?.nearUsdt).toBe('3');
  // Neither capture contains the other (lower high with more trades): no price is chosen.
  expect(nearDailyAverages(ledger,[early,candle('3','1','30','90',40),eur]).size).toBe(0);
  expect(nearDailyAverages(ledger,[final,candle('5','0.9','30','60',40),eur]).size).toBe(0);
 });
});
describe('NEAR investment result',()=>{
 it('values USDT independently from historical EUR while preserving token quantities',()=>{
  const {report,evidence}=fixture(),eur=nearPerformance(report,day(6),evidence)!,usdt=nearPerformance(report,day(6),evidence,'USDT')!;
  expect(usdt.currency).toBe('USDT');expect(usdt.latest).toMatchObject({purchaseCostMinor:'24000',valueMinor:'36000',profitMinor:'12000',quantity:eur.latest!.quantity});
  for(const p of report.nearLedger!.prices)delete p.eurCloseUsdt;
  for(const [date,p] of evidence.averages)evidence.averages.set(date,{...p,eurUsdt:null,eurPerNear:null});
  expect(nearPerformance(report,day(6),evidence,'USDT')!.latest!.profitMinor).toBe('12000');expect(nearPerformance(report,day(6),evidence)!.latest!.profitMinor).toBeNull();
  expect(usdt.purchases[0]!.priceQuote).toBe('2');expect(eur.purchases[0]!.priceQuote).toBe('1');expect(eur.latest!.valueMinor).toBe('18000');
 });
 it('keeps same-day purchases once and gives exact negative/positive profit with crossing intervals',()=>{
  const {report,evidence}=fixture(),before=JSON.stringify(report),p=nearPerformance(report,day(6),evidence)!;
  expect(p.purchases).toHaveLength(2);expect(p.latest).toMatchObject({purchaseCostMinor:'12000',valueMinor:'18000',netCostMinor:'12000',profitMinor:'6000',breakEvenEur:'1',rewardQuantity:null});
  expect(p.points[1].profitMinor).toBe('-6000');expect(p.crossings).toContainEqual({from:day(2),to:day(3),kind:'interval',valueMinor:'12000'});
  expect(JSON.stringify(report)).toBe(before);expect(nearPerformance(report,'2089-12-31',evidence)).toBeNull();
  expect(nearPerformance(report,day(1),evidence)!.purchases).toHaveLength(2);
 });
 it('excludes duplicate transaction, pool, wrapping and failed receipt layers; counts earned rewards after withdrawal and signer fees once',()=>{
  const {report,ledger,evidence}=fixture();
  ledger.events.push(event('txn',1,'synthetic.exchange.near',account,'100',{kind:'transaction'}),event('stakeR',1,account,pool,'60'),event('stake',1,account,pool,'60',{kind:'staking',method:'DEPOSIT'}),event('stakeAction',1,account,pool,'60',{kind:'staking',method:'STAKE'}),event('fee',2,account,account,'0',{kind:'transaction',fee:'1',status:'failed'}),event('refund',2,'system',account,'1'),event('fail',2,account,'synthetic.exchange.near','100',{status:'failed'}),event('wrapR',2,account,'wrap.near','10'),event('mint',2,'system',account,'10',{kind:'token',asset:'wrap.near',method:'MINT',direction:'in'}),event('unstake',3,account,pool,'65',{kind:'staking',method:'UNSTAKE'}),event('withdraw',3,account,pool,'65',{kind:'staking',method:'WITHDRAW'}),event('withdrawR',3,pool,account,'65'));
  ledger.stakingHistory={source:'near-staking.com',precision:2,observations:[{pool,at:day(2)+'T18:00:00.000Z',epoch:'100',endBlock:'250',staked:'65',unstaked:'0',reward:'5',evidenceSha256:'a'.repeat(64)}]};
  const p=nearPerformance(report,day(3),evidence)!;
  expect(p.purchases).toHaveLength(2);expect(p.latest).toMatchObject({quantity:'124',purchaseCostMinor:'12000',netCostMinor:'12000',valueMinor:'24800',profitMinor:'12800',rewardQuantity:'5.00',rewardValueMinor:'500'});
  expect(nearPerformance(report,day(1),evidence)!.latest!.rewardQuantity).toBe('0.00');
 });
 it('values all boundary transfers and swaps separately from original purchases and handles recovered capital',()=>{
  const {report,ledger,evidence}=fixture();ledger.events.push(event('out',2,account,'synthetic.exchange.near','20'),event('wrapR',3,account,'wrap.near','10'),event('mint',3,'system',account,'10',{kind:'token',asset:'wrap.near',method:'MINT',direction:'in'}),event('swap',3,account,'synthetic.dex.near','10',{kind:'token',asset:'wrap.near',direction:'out'}));
  const p=nearPerformance(report,day(3),evidence)!;expect(p.latest).toMatchObject({purchaseCostMinor:'12000',netCostMinor:'9000',quantity:'90',valueMinor:'18000',profitMinor:'9000',outflowMinor:'3000',breakEvenEur:'1'});
  evidence.averages.set(day(2),{date:day(2),nearUsdt:'20',eurUsdt:'2',eurPerNear:'10'});
  const recovered=nearPerformance(report,day(3),evidence)!;expect(recovered.latest).toMatchObject({recovered:true,breakEvenEur:'0'});
  expect(p.crossings.some(c=>c.to===day(3))).toBe(false);
 });
 it('propagates missing flow quotes but retains known quantities and purchase markers; does not bridge missing daily closes',()=>{
  const {report,ledger,evidence}=fixture();evidence.averages.delete(day(1));const p=nearPerformance(report,day(6),evidence)!;
  expect(p.latest).toMatchObject({purchaseCostMinor:null,netCostMinor:null,profitMinor:null,breakEvenEur:null,quantity:'120'});expect(p.purchases).toHaveLength(2);expect(p.coverage.missingPurchases).toBe(2);expect(p.crossings).toHaveLength(0);
  const fresh=fixture();delete fresh.ledger.prices[1].nearCloseUsdt;delete fresh.ledger.prices[1].eurCloseUsdt;
  expect(nearPerformance(fresh.report,day(3),fresh.evidence)!.points[1].valueMinor).toBeNull();expect(nearPerformance(fresh.report,day(3),fresh.evidence)!.crossings.some(c=>c.kind==='interval')).toBe(false);
  ledger.capturedAt=day(6)+'T14:00:00.000Z';expect(nearPerformance(report,day(6),evidence)!.through).toBe(day(5));
 });
 it('does not silently call an unknown incoming transfer a purchase or produce positive break-even with no holdings',()=>{
  const {report,evidence}=fixture();evidence.policy.exchangePeers=[];
  const p=nearPerformance(report,day(2),evidence)!;expect(p.purchases).toHaveLength(0);expect(p.coverage.unclassifiedInflows).toBe(2);
  report.nearLedger!.events.push(event('exit',2,account,'synthetic.exchange.near','120'));
  expect(nearPerformance(report,day(2),evidence)!.latest!.breakEvenEur).toBeNull();
 });
});

it('loads encrypted evidence through protected HTTP without writes, while preserving the whole report and overlay',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'mw-near-result-')),db=await openEncryptedDatabase(join(dir,'synthetic.db'),Buffer.alloc(32,76));
 let server:ReturnType<typeof createWorkspaceServer>|undefined;
 try{
  await applyMigrations(db);const {report,ledger,evidence}=fixture();const artifacts=[artifact(ledger,'NEARUSDT','10','60'),artifact(ledger,'EURUSDT','20','40')];
  for(const {source,bytes} of artifacts)await db.run('INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES(?,?,?,?,?,?)',[source.sha256,source.sha256,bytes,bytes.length,'near_daily_price','1']);
  await db.run("INSERT INTO audit_events(id,event_code,entity_type,entity_id,safe_details_json) VALUES(?,?,?,?,?)",['synthetic-policy','WAVE_OWNER_SOURCE_POLICY','investment','near',JSON.stringify(evidence.policy)]);
  const now=()=>new Date(day(7)),store=new WorkspaceStore(db,now);await store.seed(report);
  const before=await store.read(),fingerprint=await ledgerFingerprint(db);
  server=createWorkspaceServer({store,centers:new FinanceCenters(db,now),now,sourceCurrent:true,staticDirectory:resolve('src/web')});await new Promise<void>(done=>server!.listen(0,'127.0.0.1',done));
  const address=server.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;
  expect((await fetch(origin+'/api/investments?period=all')).status).toBe(401);
  const landing=await fetch(origin),headers={Cookie:landing.headers.get('set-cookie')!.split(';')[0]};
  const result=await(await fetch(origin+'/api/investments?period=all',{headers})).json();
  expect(result.nearPerformance.latest).toMatchObject({purchaseCostMinor:'36000',valueMinor:'18000',profitMinor:'-18000'});expect(result.nearPerformance.purchases).toHaveLength(2);
  expect((await fetch(origin+'/near-performance.js',{headers})).status).toBe(200);
  expect(await store.nearPerformance(report,'2089-12-31')).toBeNull();
  expect(await store.read()).toEqual(before);expect(await ledgerFingerprint(db)).toBe(fingerprint);
 }finally{if(server)await new Promise<void>(done=>server!.close(()=>done()));await db.close();await rm(dir,{recursive:true,force:true});}
});
