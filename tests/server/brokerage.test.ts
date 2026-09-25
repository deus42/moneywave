import {describe,it,expect} from 'vitest';
import {parsePortfolioAnalyst} from '@/server/brokerage/portfolio-analyst';
import {brokerageSchema,brokeragePosition,addBrokerageToCapital} from '@/server/workspace/brokerage';
import type {CapitalView} from '@/server/read-model/finance-centers';
const text=`Account Overview Analysis Period: January 1, 2090 - February 20, 2090
ACCOUNT: U0000000
PERFORMANCE MEASURE TWR
BASE CURRENCY
USD
10.00% 0.00%
CUMULATIVE RETURN
Max Drawdown 5.00%
Beginning NAV 0.00
MTM 20.00
Deposits & Withdrawals 100.00
Dividends 3.00
Interest -1.00
Fees & Commissions -2.00
Other 0.00
Ending NAV 120.00
\fAllocation by Asset Class
Jan 2090 60.00 10.00 30.00 100.00
Feb 2090 70.00 10.00 40.00 120.00
\fHistorical Performance Benchmark Comparison (Cont.)
 2089
Year 1.00 2.00 3.00 9.50
`;
const fixture=()=>{const parsed=parsePortfolioAnalyst(text);return brokerageSchema.parse({provider:'IBKR',accountKey:'synthetic',currency:'USD',sourceSha256:'a'.repeat(64),...parsed,observations:[...parsed.observations,{date:'2090-03-04',precision:'day',source:'owner',nav:25000,cash:25000,equities:0,fixedIncome:0}],fx:{source:'ECB',evidenceSha256:'b'.repeat(64),rates:[{date:'2090-01-30',usdPerEur:'2'},{date:'2090-02-20',usdPerEur:'1.5'}]}});};
const base=(asOf:string):CapitalView=>({asOf,currency:'EUR',positions:[],knownNetMinor:'1000',knownAssetsMinor:'1400',knownLiabilitiesMinor:'400',completeNetWorthMinor:null,unvaluedCount:2,carriedForwardCount:0});
describe('brokerage evidence',()=>{
 it('parses exact NAV, dated cutoff and source statistics',()=>{const p=parsePortfolioAnalyst(text);expect(p.observations.map(o=>[o.date,o.nav])).toEqual([['2090-01-31',10000],['2090-02-20',12000]]);expect(p.observations[1].precision).toBe('day');expect(p.statistics.annualReturns).toEqual([{year:2089,twr:9.5}]);});
 it('preserves negative time-weighted returns',()=>{expect(parsePortfolioAnalyst(text.replace('10.00% 0.00%','-10.00% 0.00%')).statistics.twr).toBe(-10);});
 it('rejects missing months, duplicates, invalid components and mismatched ending NAV',()=>{
  for(const t of [text.replace('Jan 2090 60.00 10.00 30.00 100.00\n',''),text.replace('Feb 2090','Jan 2090'),text.replace('70.00 10.00','75.00 10.00'),text.replace('Ending NAV 120.00','Ending NAV 121.00')])expect(()=>parsePortfolioAnalyst(t)).toThrow();
 });
 it('rejects an unreconciled performance bridge',()=>{const data=fixture();data.statistics.mtm++;data.statistics.mtm+=10;expect(()=>brokerageSchema.parse(data)).toThrow();});
 it('never leaks later cash, components or FX into past net worth',()=>{const data=fixture();expect(brokeragePosition(data,'2090-01-15')).toBeNull();expect(brokeragePosition(data,'2090-01-31')).toMatchObject({nativeMinor:'10000',reportMinor:'5000',source:'IBKR PortfolioAnalyst'});expect(brokeragePosition(data,'2090-03-04')).toMatchObject({nativeMinor:'25000',reportMinor:'16667',source:'owner_cash_confirmation'});expect(brokeragePosition(data,'2090-03-03')?.nativeMinor).toBe('12000');});
 it('includes NAV once and keeps liabilities, missing rates and carried dates explicit',()=>{
  const data=fixture(),c=addBrokerageToCapital(base('2090-02-20'),data);expect(c.knownNetMinor).toBe('9000');expect(c.knownAssetsMinor).toBe('9400');expect(c.knownLiabilitiesMinor).toBe('400');expect(c.positions).toHaveLength(1);
  expect(brokeragePosition(data,'2090-03-03')).toMatchObject({carriedForward:true,observedAt:'2090-02-20',rateStale:true});
  data.fx.rates=[];expect(addBrokerageToCapital(base('2090-02-20'),data)).toMatchObject({knownNetMinor:'1000',unvaluedCount:3});
  expect(()=>addBrokerageToCapital(c,data)).toThrow('DUPLICATE_BROKER_POSITION');
 });
});

import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {openEncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {createWorkspaceServer} from '@/server/workspace/http';
it('retains brokerage across refresh and serves historical and current net worth with exact matching totals',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'mw-broker-test-')),db=await openEncryptedDatabase(join(dir,'synthetic.db'),Buffer.alloc(32,64));
 let server:ReturnType<typeof createWorkspaceServer>|undefined;
 try{
  await applyMigrations(db);const now=()=>new Date('2090-03-04'),store=new WorkspaceStore(db,now);
  const brokerage=brokerageSchema.parse(JSON.parse(JSON.stringify(fixture()).replaceAll('2090-01','2080-01').replaceAll('2090-02','2080-02')));
  const report=reportSchema.parse({version:2,coverage:{start:'2089-01-01',end:'2090-03-04',generatedAt:'2090-03-04'},rows:[],months:[],sources:[],ledgerDigest:'synthetic',plan:{},collections:[],brokerage});
  await store.seed(report);const before=(await store.read()).state;
  await store.seed({...report,brokerage:undefined,coverage:{...report.coverage,generatedAt:'2090-03-04T01:00:00Z'}},true);
  expect((await store.read()).report.brokerage).toEqual(brokerage);expect((await store.read()).state).toEqual(before);
  server=createWorkspaceServer({store,centers:new FinanceCenters(db,now),now,sourceCurrent:true,staticDirectory:resolve('src/web')});
  await new Promise<void>(done=>server!.listen(0,'127.0.0.1',done));const a=server.address();if(!a||typeof a==='string')throw new Error('NO_ADDRESS');
  const origin=`http://127.0.0.1:${a.port}`,landing=await fetch(origin),headers={Cookie:landing.headers.get('set-cookie')!.split(';')[0]};
  const history=await(await fetch(origin+'/api/capital-history',{headers})).json();
  expect(history[0]).toMatchObject({asOf:'2080-01-31',knownMinor:'5000',brokerMinor:'5000',bankValuedCount:0});
  for(const point of history){
   const period=point.asOf==='2090-03-04'?'all':point.asOf.slice(0,7);
   const result=await(await fetch(origin+`/api/period?period=${period}`,{headers})).json();
   expect(result.capital.knownNetMinor).toBe(point.knownMinor);
   expect(result.capital.bankNetMinor).toBe(point.bankMinor);expect(result.capital.brokerMinor).toBe(point.brokerMinor);
  }
  const workspace=await(await fetch(origin+'/api/workspace',{headers})).json();
  expect(workspace.calendar.months).toContain('2080-01');expect(workspace.report.months).toEqual([]);
  expect((await db.get<{n:number}>('SELECT count(*) n FROM ledger_entries'))!.n).toBe(0);
 }finally{if(server)await new Promise<void>(done=>server!.close(()=>done()));await db.close();await rm(dir,{recursive:true,force:true});}
});

it('applies dated cash flows between NAV observations once and reconciles source totals',()=>{
 const parsed=parsePortfolioAnalyst(text+'\fDeposits and Withdrawals\n01/01/2090 Deposit Synthetic funding 150.00\n02/10/2090 Withdrawal Synthetic transfer -50.00\n');
 expect(parsed.cashFlows).toEqual([{date:'2090-01-01',amountMinor:15000},{date:'2090-02-10',amountMinor:-5000}]);
 const data=fixture();data.cashFlows=parsed.cashFlows;
 expect(brokerageSchema.safeParse(data).success).toBe(true);
 expect(brokeragePosition(data,'2090-02-09')?.nativeMinor).toBe('10000');
 expect(brokeragePosition(data,'2090-02-10')?.nativeMinor).toBe('5000');
 expect(brokeragePosition(data,'2090-02-20')?.nativeMinor).toBe('12000');
 expect(()=>parsePortfolioAnalyst(text+'\fDeposits and Withdrawals\n01/01/2090 Deposit Synthetic funding 90.00\n')).toThrow('BROKER_CASHFLOW_MISMATCH');
});
