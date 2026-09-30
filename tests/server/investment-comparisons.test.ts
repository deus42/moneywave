import {describe,it,expect} from 'vitest';
import {alternativeCurve,cashAlternatives,cashInflation,cashProjection,investmentComparisons,nearParity} from '../../src/server/workspace/investment-comparisons';
import {parseEtf,parseHicp,parseReferenceFx,PublicInvestmentReferences} from '../../scripts/investment-references';
import {parseBrokerTrades} from '../../scripts/broker-trade-summary';
const etf=[{date:'2090-01-02',value:'100'},{date:'2090-01-03',value:'120'},{date:'2090-01-06',value:'150'}],fx=etf.map(p=>({date:p.date,value:'2'}));
describe('investment alternatives',()=>{
 it('buys fractional units once, preserves pending cash and redeems withdrawals',()=>{
  const r=alternativeCurve([{id:'a',date:'2090-01-02',amountMinor:'10000',currency:'EUR'},{id:'b',date:'2090-01-04',amountMinor:'3000',currency:'USD'},{id:'c',date:'2090-01-06',amountMinor:'6000',currency:'USD'}],['2090-01-02','2090-01-04','2090-01-06'],{etf,fx});
  expect(r.points.map(p=>p.usdMinor)).toEqual(['20000','27000','39000']);expect(r.points.at(-1)?.eurMinor).toBe('19500');expect(r.flows[1]?.executionDate).toBe('2090-01-06');
  const withdrawn=alternativeCurve([{id:'a',date:'2090-01-02',amountMinor:'10000',currency:'USD'},{id:'b',date:'2090-01-03',amountMinor:'-6000',currency:'USD'}],['2090-01-02','2090-01-03','2090-01-06'],{etf,fx});expect(withdrawn.points.at(-1)?.usdMinor).toBe('7500');
 });
 it('retains inception flows when only later points are selected and does not invent borrowing or missing FX',()=>{
  const first={id:'a',date:'2090-01-02',amountMinor:'10000',currency:'USD' as const};
  expect(alternativeCurve([first],['2090-01-06'],{etf,fx}).points[0]?.usdMinor).toBe('15000');
  const exhausted=alternativeCurve([first,{...first,id:'b',date:'2090-01-03',amountMinor:'-20000'}],['2090-01-03','2090-01-06'],{etf,fx});expect(exhausted.issue).toBe('withdrawal_exceeds_alternative');expect(exhausted.points.every(p=>p.usdMinor===null)).toBe(true);
  expect(alternativeCurve([{...first,currency:'EUR'}],['2090-01-06'],{etf,fx:[]}).issue).toBe('missing_flow_fx');
  expect(investmentComparisons({} as never,null,[],null,'2090-01-06').available).toBe(false);
 });
 it('prices the NEAR/USDT level that equals the CSPX alternative and dates flow-free crossings',()=>{
  const days=[{date:'2090-01-02',quantity:'100',valueMinor:'10000',flowCount:1},{date:'2090-01-03',quantity:'100',valueMinor:'9000',flowCount:0},{date:'2090-01-04',quantity:'100',valueMinor:'11000',flowCount:0},{date:'2090-01-05',quantity:'100',valueMinor:'10500',flowCount:0},{date:'2090-01-06',quantity:'100',valueMinor:'12000',flowCount:1}];
  const eur=['10000','10000','10000','10500','11000'],alternative={points:days.map((d,i)=>({date:d.date,usdMinor:'0',eurMinor:eur[i]!})),flows:[],issue:null};
  const r=nearParity(days,alternative,days.map(d=>({date:d.date,eurCloseUsdt:'1.1'})));
  expect(r.crossings).toEqual([{from:'2090-01-02',to:'2090-01-02',kind:'sample',priceQuote:'1.10000000'},{from:'2090-01-03',to:'2090-01-04',kind:'interval',priceQuote:'1.10000000'},{from:'2090-01-05',to:'2090-01-05',kind:'sample',priceQuote:'1.15500000'}]);
  expect(r.points[0]).toMatchObject({usdtMinor:'11000',parityQuote:'1.10000000',actualMinor:'10000'});
  // A sign change on a flow day, an empty position and a missing EUR/USDT rate never produce a price.
  const flowDay=nearParity([{date:'2090-01-02',quantity:'10',valueMinor:'100',flowCount:0},{date:'2090-01-03',quantity:'0',valueMinor:'300',flowCount:1}],{points:[{date:'2090-01-02',usdMinor:'0',eurMinor:'200'},{date:'2090-01-03',usdMinor:'0',eurMinor:'200'}],flows:[],issue:null},[{date:'2090-01-02',eurCloseUsdt:null}]);
  expect(flowDay.crossings).toEqual([]);expect(flowDay.points.map(p=>[p.usdtMinor,p.parityQuote])).toEqual([[null,null],[null,null]]);
 });
 it('applies the stored-euro CSPX alternative and the inflation estimate to the displayed cash on every day',()=>{
  const history=[{asOf:'2090-01-02',bankMinor:'5000',bankAssetsMinor:'5000',bankValuedCount:1},{asOf:'2090-01-31',bankMinor:'10000',bankAssetsMinor:'10000',bankValuedCount:1},{asOf:'2090-02-03',bankMinor:'9000',bankAssetsMinor:'12000',bankValuedCount:1},{asOf:'2090-02-28',bankMinor:'15000',bankAssetsMinor:'15000',bankValuedCount:1}];
  const prices=[{date:'2090-01-31',value:'100'},{date:'2090-02-03',value:'110'},{date:'2090-02-28',value:'120'}],inflation={points:[{date:'2090-01-31',lossMinor:'0'},{date:'2090-02-28',lossMinor:'200'}]} as ReturnType<typeof cashInflation>;
  const r=cashAlternatives(history,inflation,{etf:prices,fx:prices.map(p=>({date:p.date,value:'1'}))},'2090-02-28');
  // Month-end flows +100 then +50 euros; a mid-month debt changes the displayed cash, not the stored euros.
  expect(r.points).toEqual([{date:'2090-01-31',spxMinor:'10000',realMinor:'10000'},{date:'2090-02-03',spxMinor:'10000',realMinor:'9000'},{date:'2090-02-28',spxMinor:'17000',realMinor:'14800'}]);
  expect(r.from).toBe('2090-01-31');expect(r.latest).toEqual({date:'2090-02-28',gainMinor:'2000'});expect(cashAlternatives([],inflation,{etf:prices,fx:[]},'2090-02-28').points).toEqual([]);
 });
 it('names the monthly saving that reaches each target and projects the twelve-month trend to the deadline',()=>{
  const history=Array.from({length:12},(_,i)=>({asOf:new Date(Date.UTC(2090,i+1,0)).toISOString().slice(0,10),bankMinor:String(1000*(i+1)),bankValuedCount:1}));
  const latest=[...history,{asOf:'2091-01-15',bankMinor:'12500',bankValuedCount:1}],goals=[{id:'synthetic-goal',targetMonth:'2091-06',targetMinor:15000}];
  const r=cashProjection(latest,goals,'2091-01-15')!;
  expect(r.monthlyMinor).toBe('1000');expect(r.anchor).toEqual({date:'2091-01-15',minor:'12500'});
  expect(r.points.map(p=>p.date)).toEqual(['2091-01-31','2091-02-28','2091-03-31','2091-04-30','2091-05-31','2091-06-30']);
  expect(r.points.slice(2,4).map(p=>p.minor)).toEqual(['14964','15950']);expect(r.goals).toEqual([{id:'synthetic-goal',reachDate:'2091-04-30',atDeadlineMinor:'17954',months:5,requiredMonthlyMinor:'500',monthlyMinor:null}]);expect(r.method).toBe('linear_12_month_ends');
  // A planned monthly saving replaces the trend: the latest balance plus the plan at each following month end.
  const planned=cashProjection(latest,[{...goals[0]!,monthlyMinor:1000}],'2091-01-15')!;expect(planned).toMatchObject({method:'monthly_plan',planMinor:'1000',monthlyMinor:null});
  expect(planned.points).toEqual([{date:'2091-02-28',minor:'13500'},{date:'2091-03-31',minor:'14500'},{date:'2091-04-30',minor:'15500'},{date:'2091-05-31',minor:'16500'},{date:'2091-06-30',minor:'17500'}]);
  expect(planned.goals[0]).toMatchObject({reachDate:'2091-04-30',atDeadlineMinor:'17500',monthlyMinor:'1000',requiredMonthlyMinor:'500'});
  // Without six month-ends there is no trend, but the saving that reaches 100% stays exact and rounds up to whole euros.
  const short=cashProjection(latest.slice(7),[{...goals[0]!,targetMinor:15001}],'2091-01-15')!;expect(short.points).toEqual([]);expect(short.monthlyMinor).toBeNull();expect(short.goals[0]).toMatchObject({months:5,requiredMonthlyMinor:'600',reachDate:null});
  expect(cashProjection(latest,[{...goals[0]!,targetMinor:12000}],'2091-01-15')!.goals[0]).toMatchObject({reachDate:'2091-01-15',requiredMonthlyMinor:'0'});
  expect(cashProjection(latest,[],'2091-01-15')).toBeNull();expect(cashProjection(latest,[{...goals[0]!,targetMonth:'2090-12'}],'2091-01-15')).toBeNull();
  const falling=cashProjection(history.map((p,i)=>({...p,bankMinor:String(20000-1000*i)})),goals,'2090-12-31')!;expect(falling.goals[0]!.reachDate).toBeNull();
 });
 it('charges only the historical monthly opening exposure and preserves deflation',()=>{
  const history=[{asOf:'2090-01-31',bankMinor:'10000',bankAssetsMinor:'10000',bankValuedCount:1},{asOf:'2090-02-28',bankMinor:'30000',bankAssetsMinor:'30000',bankValuedCount:1},{asOf:'2090-03-31',bankMinor:'50000',bankAssetsMinor:'50000',bankValuedCount:1}],hicp=[{date:'2090-01',value:'100'},{date:'2090-02',value:'125'},{date:'2090-03',value:'100'}];
  const r=cashInflation(history,hicp,'2090-04-02');expect(r.points.map(p=>p.monthlyLossMinor)).toEqual(['2000','-7500']);expect(r.points.at(-1)?.lossMinor).toBe('-5500');expect(r.through).toBe('2090-03-31');
  const partial=cashInflation(history.map(p=>({...p,bankMissingCount:1})),hicp,'2090-04-02');expect(partial.partial).toBe(true);expect(partial.points[0]?.lossMinor).toBe('2000');
  const debt=cashInflation(history.map(p=>({...p,bankMinor:'-9000',bankStaleRateCount:1})),hicp,'2090-04-02');expect(debt.points[0]).toMatchObject({monthlyLossMinor:'2000',openingCashMinor:'10000',inflationPercent:'25.00'});expect(debt.staleRates).toBe(true);
  const indexGap=cashInflation(history,hicp.filter(p=>p.date!=='2090-02'),'2090-04-02');expect(indexGap.points).toHaveLength(2);expect(indexGap.points.every(p=>p.lossMinor===null)).toBe(true);
  const gap=cashInflation(history.filter(p=>p.asOf!=='2090-02-28'),hicp,'2090-04-02');expect(gap.partial).toBe(true);expect(gap.points.at(-1)?.lossMinor).toBeNull();
 });
});
describe('bounded public evidence and PDF summaries',()=>{
 it('requires the exact ETF identity and complete daily closes',()=>{
  const source={chart:{result:[{meta:{symbol:'CSPX.L',currency:'USD',instrumentType:'ETF',dataGranularity:'1d'},timestamp:[Date.parse('2090-01-02')/1000,Date.parse('2090-01-03')/1000],indicators:{adjclose:[{adjclose:[123,125]}]}}]}};
  expect(parseEtf(JSON.stringify(source),'2090-01-03T12:00:00Z')).toEqual([{date:'2090-01-02',value:'123'}]);source.chart.result[0]!.meta.currency='GBP';expect(()=>parseEtf(JSON.stringify(source),'2090-01-04')).toThrow('ETF_IDENTITY');
 });
 it('validates CPI dimensions and skips missing ECB holiday observations',()=>{
  const v={id:['freq','unit','coicop18','geo','time'],size:[1,1,1,1,1],dimension:Object.fromEntries(Object.entries({freq:{M:0},unit:{I25:0},coicop18:{TOTAL:0},geo:{EA21:0},time:{'2090-01':0}}).map(([k,index])=>[k,{category:{index}}])),value:{0:100}};
  expect(parseHicp(JSON.stringify(v))).toEqual([{date:'2090-01',value:'100'}]);const wrong=JSON.stringify(v).replace('EA21','OTHER');expect(()=>parseHicp(wrong)).toThrow('HICP_IDENTITY');
  const raw='KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,OBS_STATUS\nEXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2090-01-02,1.2,A\nEXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2090-01-03,,M';expect(parseReferenceFx(raw)).toEqual([{date:'2090-01-02',value:'1.2'}]);
 });
 it('returns an unavailable cache without fetching on read',async()=>{
  let fetched=false;const source=new PublicInvestmentReferences('/nonexistent/synthetic/reference.json',async()=>{fetched=true;throw new Error('unexpected');});expect(await source.read()).toBeNull();expect(fetched).toBe(false);
 });
 it('retains buy and sell source precision and never invents dated trades',()=>{
  const text='Trade Summary\nStocks (USD)\nSYN  Synthetic Company  Synthetic Sector  12.5  10.00  -125.00  10  13.00  130.00\nTotal  -125.00  130.00\nTotal (All Financial Instruments) in USD  -125.00  130.00\n';const p=parseBrokerTrades(text,'a'.repeat(64));expect(()=>parseBrokerTrades(text.replace('Total  -125.00','Total  -124.00'),'a'.repeat(64))).toThrow('TRADE_SUMMARY_TOTAL_MISMATCH');expect(p.datedTrades).toBe(false);expect(p.rounding).toEqual([]);expect(parseBrokerTrades(text.replace('Total  -125.00','Total  -125.01'),'a'.repeat(64)).rounding).toEqual([{assetClass:'Stocks',boughtMinor:'1',soldMinor:'0'}]);expect(p.rows[0]).toMatchObject({boughtQuantity:'12.5',boughtProceeds:'-125.00',soldProceeds:'130.00'});expect(()=>parseBrokerTrades(text+text,'a'.repeat(64))).toThrow('TRADE_SUMMARY_DUPLICATE_TOTAL');
 });
});
