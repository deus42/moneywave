import {describe,it,expect} from 'vitest';
import {alternativeCurve,cashInflation,investmentComparisons} from '../../src/server/workspace/investment-comparisons';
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
