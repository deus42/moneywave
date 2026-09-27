import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {investmentAttributionSchema,investmentJournalSchema,investmentSummary,validateInvestmentBinding} from '@/server/workspace/investments';
import {parseInvestmentAttribution} from '@/server/brokerage/investment-attribution';
import {reportSchema} from '@/server/workspace/model';
import {brokerageSchema,addBrokerageToCapital} from '@/server/workspace/brokerage';
import {addCryptoToCapital} from '@/server/workspace/crypto';
import {nearLedgerSchema} from '@/server/workspace/near-ledger';
import {openEncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore,ledgerFingerprint} from '@/server/workspace/store';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {createWorkspaceServer} from '@/server/workspace/http';

const source={sourceSha256:'a'.repeat(64),start:'2090-01-01',end:'2090-02-20'};
const table=`Performance by Symbol
ETFs
SYNF  SYNTHETIC FUND  Funds  1.00  2.00  3.00  1.00  4.00  Yes
Options
SYNO  SYNTHETIC OPTION  Tech  1.00  2.00  3.00  0.00  -2.00  No
\fPerformance by Symbol (Cont.)
Stocks
SYNS  SYNTHETIC STOCK  Tech  1.00  2.00  3.00  0.00  20.00  No
Cash
USD  US DOLLAR  Cash  1.00  2.00  3.00  0.00  0.00  Yes
Total  100.00  2.00  3.00  1.00  22.00
`;
const journal=()=>investmentJournalSchema.parse({version:1,recordedAt:'2090-03-04',style:'SYNTHETIC STYLE',approach:'SYNTHETIC owner approach',
 strategy:{trigger:'SYNTHETIC future trigger',core:'SYNTHETIC core',coreNote:'Unexecuted plan',horizonMinYears:7,horizonMaxYears:12,satellite:'SYNTHETIC satellite',satelliteNote:'No weight selected'},
 convictions:[{symbol:'SYN',role:'SYNTHETIC role',thesis:'SYNTHETIC owner belief'}],cases:[],insights:[],
 goals:[{id:'synthetic-goal',title:'SYNTHETIC reserve',targetMonth:'2091-11',currency:'EUR',targetMinor:1234567,note:'SYNTHETIC provisional route'}],
 incomePlan:{symbol:'NEAR',annualPercent:'6',withdrawal:'monthly_rewards',principal:'keep_token_quantity',note:'SYNTHETIC income assumption'},attribution:parseInvestmentAttribution(table,source)});
const brokerage=()=>brokerageSchema.parse({...source,provider:'IBKR',accountKey:'synthetic',currency:'USD',observations:[{date:'2090-01-31',precision:'month',source:'statement',nav:10000,cash:5000,equities:5000,fixedIncome:0},{date:source.end,precision:'day',source:'statement',nav:12000,cash:7000,equities:5000,fixedIncome:0}],
 cashFlows:[{date:source.start,amountMinor:15000},{date:source.end,amountMinor:-5000}],
 statistics:{beginningNav:0,endingNav:12000,mtm:2200,netDeposits:10000,dividends:100,interest:-100,fees:-200,other:0,twr:20,drawdown:3,annualReturns:[{year:2090,twr:20}]},fx:{source:'ECB',evidenceSha256:'b'.repeat(64),rates:[{date:source.end,usdPerEur:'2'}]}});
const report=()=>reportSchema.parse({version:2,coverage:{start:source.start,end:'2090-03-04',generatedAt:'2090-03-04'},rows:[],months:[],sources:[],ledgerDigest:'synthetic',plan:{},collections:[],brokerage:brokerage(),investments:journal()});

describe('investment evidence',()=>{
 it('validates optional month-precision reserve targets without inventing funded amounts',()=>{
  const input=journal(),goal=input.goals![0];
  expect(investmentJournalSchema.parse({...input,goals:undefined}).goals).toBeUndefined();
  for(const patch of [{targetMonth:'2091-13'},{targetMonth:'2091-11-01'},{targetMinor:0},{targetMinor:-100},{targetMinor:1.25},{currency:'USD'}]){
   expect(investmentJournalSchema.safeParse({...input,goals:[{...goal,...patch}]}).success).toBe(false);
  }
  expect(investmentJournalSchema.safeParse({...input,goals:[goal,goal]}).success).toBe(false);
  const data=report(),before=investmentSummary(data,'2090-03-04');
  data.investments!.goals=[];
  expect(investmentSummary(data,'2090-03-04').broker).toEqual(before.broker);
  expect(before.journal?.goals).toEqual([goal]);
 });
 it('reconciles source attribution across continued pages without cash or lost option identity',()=>{
  const result=parseInvestmentAttribution(table,source);expect(result.realized).toBe(2200);expect(result.instruments.map(p=>p.assetClass)).toEqual(['ETFs','Options','Stocks']);expect(result.instruments[1].realized).toBe(-200);
  expect(()=>parseInvestmentAttribution(table.replace('20.00  No','21.00  No'),source)).toThrow();
  expect(()=>parseInvestmentAttribution(table.replace('  Tech  1.00',' Tech 1.00'),source)).toThrow();
  expect(()=>parseInvestmentAttribution('Performance by Symbol\n',source)).toThrow('INVESTMENT_ATTRIBUTION_MISSING');
  expect(investmentAttributionSchema.safeParse({...result,instruments:[...result.instruments,result.instruments[0]]}).success).toBe(false);
 });
 it('keeps after-cost cash-flow profit distinct from attribution, market value and TWR',()=>{
  const result=investmentSummary(report(),'2090-03-04');expect(result.broker).toMatchObject({profitMinor:'2000',depositsMinor:'15000',withdrawalsMinor:'5000',costsMinor:'300',twr:20,attribution:{realized:2200}});
  expect(result.journal?.attribution).toBeUndefined();expect(result.broker?.attribution?.instruments[0].symbol).toBe('SYNS');
  expect(investmentSummary(report(),'2090-02-19').broker).toBeNull();
  const missing=report();delete missing.brokerage;delete missing.investments;expect(investmentSummary(missing,'2090-03-04')).toMatchObject({broker:null,near:null,journal:null});
  expect(()=>validateInvestmentBinding(missing,journal())).toThrow('INVESTMENT_SOURCE_MISMATCH');
  expect(()=>validateInvestmentBinding({...report(),brokerage:{...brokerage(),sourceSha256:'f'.repeat(64)}},journal())).toThrow('INVESTMENT_SOURCE_MISMATCH');
 });
 it('sums investments once without banks, liabilities, rewards or planned assets',()=>{
  const base={asOf:'2090-03-04',currency:'EUR' as const,positions:[],knownNetMinor:'5000',knownAssetsMinor:'7000',knownLiabilitiesMinor:'2000',completeNetWorthMinor:null,unvaluedCount:0,carriedForwardCount:0};
  const total=addCryptoToCapital(addBrokerageToCapital(base,brokerage()),[]);
  expect(total).toMatchObject({investmentMinor:'6000',brokerMinor:'6000',knownNetMinor:'11000',knownAssetsMinor:'13000',knownLiabilitiesMinor:'2000'});expect(total.positions).toHaveLength(1);
 });
 it('excludes future rewards, checkpoints and reconciliation from historical reads',()=>{
  const data=report(),point=(day:string,epoch:string,staked:string,reward:string,pool='synthetic.pool.near')=>({pool,at:`2090-02-${day}T12:00:00.000Z`,epoch,endBlock:String(Number(epoch)+1),staked,unstaked:'70',reward,evidenceSha256:'c'.repeat(64)});
  data.nearLedger=nearLedgerSchema.parse({version:1,account:'synthetic.near',capturedAt:'2090-03-04T00:00:00.000Z',from:'2090-02-01',through:'2090-02-28',precision:'nearblocks_export',events:[],prices:[],sources:[{kind:'staking',sha256:'c'.repeat(64),url:'https://near-staking.com/user/synthetic.near'}],
   stakingHistory:{precision:2,source:'near-staking.com',observations:[point('02','1','120','1.25'),point('03','3','122','2'),point('02','1','40','0.25','synthetic.second.near')]},
   checkpoints:[{at:'2090-02-03T06:59:59.000Z',block:'999',nativeQuantity:'2',stakingQuantity:'8',wrappedQuantity:'0',nearUsdt:'7',eurUsdt:'2',usdPerUsdt:'1.001',quoteAt:'2090-02-03T07:00:00.000Z',intervalMinutes:5,evidenceSha256:['a'.repeat(64),'b'.repeat(64),'c'.repeat(64)],sourceUrl:'https://data-api.binance.vision/api/v3/klines?symbol=NEARUSDT&interval=5m'}],
   reconciliation:{observedAt:'2090-02-28T00:00:00.000Z',nativeQuantity:'0',reconstructedQuantity:'0',residual:'0',status:'matched',evidenceSha256:'c'.repeat(64)}});
  expect(investmentSummary(data,'2090-01-31').near).toBeNull();
  expect(investmentSummary(data,'2090-02-02').near).toMatchObject({rewards:'1.50',checkpoint:null,nativeResidual:null,costBasisKnown:false});
  expect(investmentSummary(data,'2090-03-04').near).toMatchObject({rewards:'3.50',through:'2090-02-28',checkpoint:{usdMinor:'7007',eurMinor:'3500'},nativeResidual:'0'});
 });
});

it('preserves the private journal across refresh/reconciliation and serves it only behind the existing session',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'mw-investments-test-')),db=await openEncryptedDatabase(join(dir,'synthetic.db'),Buffer.alloc(32,67));
 let server:ReturnType<typeof createWorkspaceServer>|undefined;
 try{
  await applyMigrations(db);const now=()=>new Date('2090-03-04'),store=new WorkspaceStore(db,now),input=report();await store.seed(input);
  const fingerprint=await ledgerFingerprint(db),initial=(await store.read()).state;
  await store.seed({...input,investments:undefined,coverage:{...input.coverage,generatedAt:'2090-03-04T01:00:00Z'}},true);
  let saved=await store.read();expect(saved.report.investments).toEqual(input.investments);expect(saved.state).toEqual(initial);
  await store.reconcile({...input,investments:undefined,coverage:{...input.coverage,generatedAt:'2090-03-04T02:00:00Z'}},saved.state,saved.revision);
  saved=await store.read();expect(saved.report.investments).toEqual(input.investments);expect(await ledgerFingerprint(db)).toBe(fingerprint);
  await expect(store.seed({...input,investments:undefined,brokerage:{...brokerage(),sourceSha256:'f'.repeat(64)}},true)).rejects.toThrow('INVESTMENT_SOURCE_MISMATCH');
  expect((await store.read()).digest).toBe(saved.digest);
  server=createWorkspaceServer({store,centers:new FinanceCenters(db,now),now,sourceCurrent:true,staticDirectory:resolve('src/web')});await new Promise<void>(done=>server!.listen(0,'127.0.0.1',done));
  const address=server.address();if(!address||typeof address==='string')throw new Error('NO_ADDRESS');const origin=`http://127.0.0.1:${address.port}`;
  expect((await fetch(origin+'/api/investments?period=all')).status).toBe(401);
  const landing=await fetch(origin),headers={Cookie:landing.headers.get('set-cookie')!.split(';')[0]};
  const result=await(await fetch(origin+'/api/investments?period=all',{headers})).json();expect(result).toMatchObject({revision:saved.revision,asOf:'2090-03-04',broker:{profitMinor:'2000'},journal:{style:'SYNTHETIC STYLE',goals:input.investments!.goals}});
  expect((await(await fetch(origin+'/api/investments?period=2090-01',{headers})).json()).broker).toBeNull();
  expect((await store.read()).revision).toBe(saved.revision);expect(await ledgerFingerprint(db)).toBe(fingerprint);
 }finally{if(server)await new Promise<void>(done=>server!.close(()=>done()));await db.close();await rm(dir,{recursive:true,force:true});}
});
