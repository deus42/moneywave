import {isIntegrationId,type IntegrationSource} from '../integrations/types';
import {citizenshipCatalog} from './citizenship/catalog';
import {randomUUID} from 'node:crypto';
import type {StatementProgress} from '../../../scripts/statement-processing';
import {investmentComparisons,type CashHistoryPoint} from './investment-comparisons';
import type {InvestmentReferenceSource} from '../../../scripts/investment-references';
import type {BrokerTradeSource} from '../../../scripts/broker-trade-summary';
import {validAdvice,type CitizenshipAdviceSource} from '../../../scripts/citizenship-advice';
import {withNearLedger,presentNearLedger} from './near-ledger';
import {investmentSummary} from './investments';
import {addBrokerageToCapital,brokeragePosition} from './brokerage';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { isIPv4 } from 'node:net';
import type { WorkspaceStore } from './store';
import {purchaseLinkAudit} from './purchase-links';
import { annualComparison, annualComparisonSchema, collectionTotals, comparisonFor, effectiveRows, purchaseValue, reportingCoverage, summary, workspaceCalendar } from './model';
import {cashFacts} from './cash-ledger';
import {withCryptoHistory} from './crypto-history';
import {closeQuotes,currentCryptoQuotes,savedCryptoQuotes,withCryptoMarket} from './crypto-market';
import Decimal from 'decimal.js';
import {marketRates} from './market-rates';
import type {IndexQuoteSource} from '../../../scripts/public-index-quotes';
import type {FxQuoteSource} from '../../../scripts/public-fx-quotes';
import type {CryptoCloseSource,CryptoCloses,CryptoQuoteSource} from '../../../scripts/crypto-market-quotes';
import type {NearLedgerSource} from '../../../scripts/near-ledger-refresh';
import type {ReportRefreshSource} from '../../../scripts/report-refresh-job';
import { includeNetWorthPosition } from './capital';
import { savingsView } from './savings';
import { budgetYears } from './budget-years';
import {budgetOutliers} from './budget-outliers';
import type {WorkspaceWavesReader} from './waves';
import { addCryptoToCapital, type CryptoStore } from './crypto';
import { capitalCashBreakdown, type FinanceCenters } from '@/server/read-model/finance-centers';
import { monthEnd } from '@/server/manual/position-workbook';
import {STATEMENT_LIMIT,type AccountStatementSource,type StatementInput} from '../../../scripts/account-statements';

// Owner-requested chart framework (MW-043): the pinned package's prebuilt bundle, served same-origin.
const chartLibrary=join(dirname(createRequire(import.meta.url).resolve('echarts')),'echarts.min.js');

function same(a: string | undefined, b: string): boolean {
  return typeof a === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
function reply(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}
async function body(req: IncomingMessage): Promise<unknown> {
  let count = 0; const chunks: Buffer[] = [];
  for await (const part of req) { const chunk = Buffer.from(part); count += chunk.length; if(count <= 128_000) chunks.push(chunk); }
  if(count > 128_000) throw new Error('BODY_TOO_LARGE');
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function createWorkspaceServer(options: {store:WorkspaceStore; statements?:AccountStatementSource; integrations?:IntegrationSource; centers:Pick<FinanceCenters,'capital'|'capitalHistory'>&Partial<Pick<FinanceCenters,'capitalReads'>>; waves?:Pick<WorkspaceWavesReader,'read'>; crypto?:Pick<CryptoStore,'positions'>&Partial<Pick<CryptoStore,'positionsForDates'>>; cryptoQuotes?:CryptoQuoteSource;cryptoCloses?:CryptoCloseSource; nearLedger?:NearLedgerSource; reportRefresh?:ReportRefreshSource; backupCryptoRefresh?:()=>Promise<void>; fxQuotes?:FxQuoteSource; indexQuotes?:IndexQuoteSource; investmentReferences?:InvestmentReferenceSource;citizenshipAdvice?:CitizenshipAdviceSource; brokerTrades?:BrokerTradeSource; now?:()=>Date; staticDirectory:string; sourceCurrent:boolean; release?:string; refreshAnswerAfterMs?:number;warmCapitalHistoryAfterMs?:number;rewarmCapitalHistoryMs?:number; tailscale?:{origin:string;login:string;proxyAddress?:string}}) {
  const remote = options.tailscale ? new URL(options.tailscale.origin) : undefined;
  if (remote && (remote.protocol !== 'https:' || !remote.hostname.endsWith('.ts.net')
    || remote.origin !== options.tailscale!.origin || !options.tailscale!.login.trim()
    || (options.tailscale!.proxyAddress!==undefined&&!isIPv4(options.tailscale!.proxyAddress)))) throw new Error('TAILSCALE_CONFIG_INVALID');
  const session = randomBytes(32).toString('hex'), csrf = randomBytes(32).toString('hex');
  const pages=new Set(['/','/overview','/investments','/waves','/budget','/events','/purchases','/transactions','/cash','/accounts','/citizenship']);
  const assets: Record<string,{file:string;type:string;path?:string}> = {
    '/':{file:'index.html',type:'text/html'},'/app.js':{file:'app.js',type:'text/javascript'},'/navigation.js':{file:'navigation.js',type:'text/javascript'},'/format.js':{file:'format.js',type:'text/javascript'},'/privacy.js':{file:'privacy.js',type:'text/javascript'},'/capital-chart.js':{file:'capital-chart.js',type:'text/javascript'},'/style.css':{file:'style.css',type:'text/css'},
    '/moneywave-mark.png':{file:'moneywave-mark.png',type:'image/png'},
    '/vendor/echarts.min.js':{file:'echarts.min.js',path:chartLibrary,type:'text/javascript'},
    '/wave-sankey.js':{file:'wave-sankey.js',type:'text/javascript'},
    '/wave-banks.js':{file:'wave-banks.js',type:'text/javascript'},
    '/investments.js':{file:'investments.js',type:'text/javascript'},
    '/investments.css':{file:'investments.css',type:'text/css'},'/theme.css':{file:'theme.css',type:'text/css'},'/identity.js':{file:'identity.js',type:'text/javascript'},
    '/investment-analytics.js':{file:'investment-analytics.js',type:'text/javascript'},
    '/near-performance.js':{file:'near-performance.js',type:'text/javascript'},
    '/cash-chart.js':{file:'cash-chart.js',type:'text/javascript'},
    '/account-updates.js':{file:'account-updates.js',type:'text/javascript'},
    '/account-updates.css':{file:'account-updates.css',type:'text/css'},
    '/category-insights.js':{file:'category-insights.js',type:'text/javascript'},
    '/category-insights.css':{file:'category-insights.css',type:'text/css'},
    '/merchant-name.js':{file:'merchant-name.js',type:'text/javascript'},
    '/dom-patch.js':{file:'dom-patch.js',type:'text/javascript'},
    '/modal.js':{file:'modal.js',type:'text/javascript'},
    '/period-picker.js':{file:'period-picker.js',type:'text/javascript'},
    '/inline-category.js':{file:'inline-category.js',type:'text/javascript'},
    '/command-palette.js':{file:'command-palette.js',type:'text/javascript'},
    '/action-inbox.js':{file:'action-inbox.js',type:'text/javascript'},
    '/monthly-chart.js':{file:'monthly-chart.js',type:'text/javascript'},
    '/citizenship.js':{file:'citizenship.js',type:'text/javascript'},
    '/citizenship-tax.js':{file:'citizenship-tax.js',type:'text/javascript'},
    '/citizenship-model.js':{file:'citizenship-model.js',type:'text/javascript'},
    '/citizenship-model-ui.js':{file:'citizenship-model-ui.js',type:'text/javascript'},
    '/citizenship.css':{file:'citizenship.css',type:'text/css'},
  };
  // Capital history values the capital at every observation date (thousands of ledger reads), so the last result stays in
  // memory under a key covering its inputs: the day and store change stamp, including saved crypto quotes. A failed run is dropped.
  // The bank base (observation dates and days carried between them) stays with it, so a refresh that saved only price
  // evidence revalues from the first day that evidence reaches instead of rebuilding the whole history.
  type CapitalBasePoint=Awaited<ReturnType<FinanceCenters['capitalHistory']>>[number];
  type CapitalBase={report:Awaited<ReturnType<WorkspaceStore['read']>>['report'];points:CapitalBasePoint[];basePoints:CapitalBasePoint[];bankDates:Map<string,string>};
  let capitalHistoryCache:{key:string;value:Promise<unknown[]>;base:Promise<CapitalBase>}|null=null;
  async function capitalHistory():Promise<unknown[]> {
    const currentDate=(options.now?.()??new Date()).toISOString().slice(0,10);
    const key=[currentDate,await options.store.version()].join('|');
    if(capitalHistoryCache?.key!==key){
      const base=capitalBase(currentDate);
      cacheCapitalHistory(key,base,base.then(value=>valueCapitalHistory(value,currentDate)));
    }
    return capitalHistoryCache!.value;
  }
  function cacheCapitalHistory(key:string,base:Promise<CapitalBase>,computed:Promise<unknown[]>){
    const value=computed.then(async points=>{
      if([(options.now?.()??new Date()).toISOString().slice(0,10),await options.store.version()].join('|')!==key)throw new Error('DATA_CHANGED');
      return points;
    });
    capitalHistoryCache={key,value,base};
    base.catch(()=>undefined);value.catch(()=>{if(capitalHistoryCache?.value===value)capitalHistoryCache=null;});
  }
  /** After a refresh whose transaction saved only quotes or daily closes (store stamps before/after it), keep the cached
      bank base and the days before `from`, and revalue the rest. Any other change misses the cached key and rebuilds. */
  function reuseCapitalHistory(versions:{before:string;after:string},from:string){
    const currentDate=(options.now?.()??new Date()).toISOString().slice(0,10),prior=capitalHistoryCache;
    if(!prior||prior.key!==[currentDate,versions.before].join('|'))return;
    const earlier=prior.value.then(history=>(history as Array<{asOf:string}>).filter(point=>point.asOf<from));
    cacheCapitalHistory([currentDate,versions.after].join('|'),prior.base,Promise.all([prior.base,earlier]).then(([base,points])=>valueCapitalHistory(base,currentDate,{from,earlier:points})));
  }
  // Yield long CPU stretches so host query replies and heartbeat messages can be processed promptly.
  function breather(){
    let slice=performance.now();
    return async()=>{if(performance.now()-slice>50){await new Promise(resolve=>setImmediate(resolve));slice=performance.now();}};
  }
  // A day between bank observations carries the latest base point (banks and cash as last observed).
  function carryCapital(base:Pick<CapitalBase,'points'|'basePoints'|'bankDates'>,dates:Set<string>,date:string){
    const {basePoints}=base;let low=0,high=basePoints.length;
    while(low<high){const mid=(low+high)>>1;if(basePoints[mid]!.asOf<=date)low=mid+1;else high=mid;}
    const from=low?basePoints[low-1]:undefined;
    base.points.push({...from,asOf:date,knownMinor:from?.knownMinor??'0',knownAssetsMinor:from?.knownAssetsMinor??'0',staleRateCount:from?.staleRateCount??0,valuedCount:from?.valuedCount??0,missingCount:from?.missingCount??0,manualCount:from?.manualCount??0});
    dates.add(date);
    if(from)base.bankDates.set(date,from.asOf);
  }
  async function capitalBase(currentDate:string):Promise<CapitalBase> {
    const {report,state} = await options.store.read();
    // Accounts, rates and snapshots are read once for every date below instead of once per date.
    const reads=await options.centers.capitalReads?.(monthEnd(currentDate.slice(0,7)),'EUR');
    const points=await options.centers.capitalHistory(currentDate,'EUR',includeNetWorthPosition,cashFacts(state,currentDate),reads);
    if(!points.some(point=>point.asOf===currentDate)){
      const current=await options.centers.capital(currentDate,'EUR',includeNetWorthPosition,cashFacts(state,currentDate),reads?.credit,reads);
      points.push({...capitalCashBreakdown(current),asOf:current.asOf,knownMinor:current.knownNetMinor,knownAssetsMinor:current.knownAssetsMinor,staleRateCount:current.positions.filter(p=>p.rateStale).length,valuedCount:current.positions.length-current.unvaluedCount,
        missingCount:current.unvaluedCount,manualCount:current.positions.filter(p=>p.source==='manual_document'||p.source==='manual_cash').length});
    }
    const investmentDates=new Set([...(report.nearLedger?.checkpoints??[]).map(p=>p.quoteAt.slice(0,10)),...(report.brokerage?.observations??[]).map(o=>o.date),...(report.nearLedger?.prices??[]).filter(p=>p.date>=report.nearLedger!.from).map(p=>monthEnd(p.date.slice(0,7)))]);
    const breathe=breather(),dates=new Set(points.map(p=>p.asOf));
    const extraDates=[...investmentDates].filter(date=>date<=currentDate&&!dates.has(date));
    for(let offset=0;offset<extraDates.length;offset+=4){
      const capitals=await Promise.all(extraDates.slice(offset,offset+4).map(date=>options.centers.capital(date,'EUR',includeNetWorthPosition,cashFacts(state,currentDate),reads?.credit,reads)));
      for(const c of capitals){
        points.push({...capitalCashBreakdown(c),asOf:c.asOf,knownMinor:c.knownNetMinor,knownAssetsMinor:c.knownAssetsMinor,staleRateCount:c.positions.filter(p=>p.rateStale).length,valuedCount:c.positions.length-c.unvaluedCount,missingCount:c.unvaluedCount,manualCount:c.positions.filter(p=>p.precision==='month').length});
        dates.add(c.asOf);
      }
    }
    points.sort((a,b)=>a.asOf.localeCompare(b.asOf));
    const base={report,points,basePoints:[...points],bankDates:new Map<string,string>()};
    for(const price of report.nearLedger?.prices??[]){
      await breathe();
      if(price.date<report.nearLedger!.from||price.date>currentDate||dates.has(price.date))continue;
      carryCapital(base,dates,price.date);
    }
    return base;
  }
  /** Values the base days plus the days of saved price evidence; with `from`, only those on/after it (after `earlier`). */
  async function valueCapitalHistory(base:CapitalBase,currentDate:string,{from='',earlier=[]}:{from?:string;earlier?:unknown[]}={}):Promise<unknown[]> {
    const {report}=base,now=options.now?.()??new Date(),breathe=breather();
    // Every owner refresh and every saved daily close keeps its day (MW-036, backfill 2026-10-23), valued at that day's
    // latest evidence. Evidence older than the NEAR ledger capture gives way to its daily prices.
    const [savedQuotes,closes]=await Promise.all([options.store.cryptoQuotes(),options.store.cryptoCloses()]);
    const evidence=[...savedQuotes,...closeQuotes(closes)];
    const own={...base,points:[...base.points],bankDates:new Map(base.bankDates)},dates=new Set(own.points.map(p=>p.asOf));
    for(const quote of evidence){
      const date=quote.capturedAt.slice(0,10);
      if(date>currentDate||dates.has(date)||(report.nearLedger&&quote.capturedAt<report.nearLedger.capturedAt))continue;
      carryCapital(own,dates,date);
    }
    const points=own.points.filter(p=>p.asOf>=from).sort((a,b)=>a.asOf.localeCompare(b.asOf)),bankDates=own.bankDates;
    const observedByDate=await options.crypto?.positionsForDates?.(points.map(p=>p.asOf));
    const history=[...earlier],checkpoints=new Map<string,string>();
    for(const checkpoint of report.nearLedger?.checkpoints??[])if(!checkpoints.has(checkpoint.quoteAt.slice(0,10)))checkpoints.set(checkpoint.quoteAt.slice(0,10),checkpoint.quoteAt);
    for(const point of points){
      await breathe();
      const quotes=savedCryptoQuotes(evidence,point.asOf,now);
      const crypto=withNearLedger(withCryptoHistory(withCryptoMarket(observedByDate?.get(point.asOf)??await options.crypto?.positions(point.asOf)??[],report.cryptoHistory,quotes,point.asOf,now),report.cryptoHistory,point.asOf),report.nearLedger,point.asOf,{live:quotes,history:report.cryptoHistory});
      const broker=brokeragePosition(report.brokerage,point.asOf),brokerMinor=BigInt(broker?.reportMinor??0);
      if(point.asOf===currentDate&&point.valuedCount+point.missingCount+crypto.length+(broker?1:0)===0)continue;
      const valued=crypto.filter(p=>p.eurMinor!==null),total=valued.reduce((n,p)=>n+BigInt(p.eurMinor!),0n);
      history.push({...point,bankObservedAt:bankDates.get(point.asOf)??point.asOf,...(checkpoints.has(point.asOf)?{cryptoQuoteAt:checkpoints.get(point.asOf)}:{}),...(point.asOf===currentDate&&currentDate<monthEnd(currentDate.slice(0,7))?{partialMonth:true}:{}),cryptoUnpricedCount:crypto.reduce((n,p)=>n+(p.market?.unpriced??p.unpricedCount??p.parts.filter(part=>part.usdMinor===null).length),0),bankMinor:point.knownMinor,bankAssetsMinor:point.knownAssetsMinor??null,bankStaleRateCount:point.staleRateCount??0,bankMissingCount:point.missingCount,bankValuedCount:point.valuedCount,cashMinor:point.cashMinor??'0',cashValuedCount:point.cashValuedCount??0,bankAccountMinor:(BigInt(point.knownMinor)-BigInt(point.cashMinor??0)).toString(),bankAccountValuedCount:point.valuedCount-(point.cashValuedCount??0),cryptoMinor:total.toString(),cryptoValuedCount:valued.length,brokerMinor:broker?broker.reportMinor:null,brokerObservedAt:broker?.observedAt??null,brokerCarriedForward:broker?.carriedForward??false,investmentMinor:(total+brokerMinor).toString(),knownMinor:(BigInt(point.knownMinor)+total+brokerMinor).toString(),valuedCount:point.valuedCount+valued.length+(broker?.reportMinor!=null?1:0),missingCount:point.missingCount+crypto.length-valued.length+(broker&&broker.reportMinor===null?1:0)});
    }
    return history;
  }
  // The overview reads Waves on every visit (OVR-05) and each read replays full-history FIFO, seconds on a real ledger. The
  // two latest results stay in memory under a key covering their inputs: the period, the day and the store change stamp.
  // A failed or outdated run is dropped.
  // A period read (summary, capital at the cutoff and today, outliers, comparison) takes seconds through the host pipe.
  // The last six stay in memory per period, UTC day and store change stamp; public market rates are read fresh each time.
  const periodCache=new Map<string,Promise<Record<string,unknown>>>();
  // The presented NEAR ledger for the crypto panel, per report digest (its only input).
  let nearLedgerCache:{digest:string;value:unknown}|null=null;
  // The last three requested periods are recomputed with capital history in the background (see the warm timers below).
  const recentPeriods=new Set<string>(['last12']);
  async function periodRead(requested:string):Promise<Record<string,unknown>>{
    recentPeriods.delete(requested);recentPeriods.add(requested);
    while(recentPeriods.size>3)recentPeriods.delete(recentPeriods.values().next().value!);
    const currentDate=(options.now?.()??new Date()).toISOString().slice(0,10);
    const key=[requested,currentDate,await options.store.version()].join('|');
    let value=periodCache.get(key);
    if(!value){
      const computed=(async()=>{
        const {report,state,revision} = await options.store.read();
        const data = summary(report,state,requested,currentDate);
        const asOf = data.period === 'all' ? currentDate : [data.range.to,currentDate].sort()[0];
        const now=options.now?.()??new Date(),savedQuotes=await options.store.cryptoQuotes();
        const quotes=savedCryptoQuotes(savedQuotes,asOf,now),currentQuotes=savedCryptoQuotes(savedQuotes,currentDate,now);
        const capital=addCryptoToCapital(addBrokerageToCapital(await options.centers.capital(asOf,'EUR',includeNetWorthPosition,cashFacts(state,currentDate)),report.brokerage),withNearLedger(withCryptoHistory(withCryptoMarket(await options.crypto?.positions(asOf)??[],report.cryptoHistory,quotes,asOf,now),report.cryptoHistory,asOf),report.nearLedger,asOf,{live:currentCryptoQuotes(quotes,asOf,now),history:report.cryptoHistory}));
        const currentCapital=asOf===currentDate?capital:addCryptoToCapital(addBrokerageToCapital(await options.centers.capital(currentDate,'EUR',includeNetWorthPosition,cashFacts(state,currentDate)),report.brokerage),withNearLedger(withCryptoHistory(withCryptoMarket(await options.crypto?.positions(currentDate)??[],report.cryptoHistory,currentQuotes,currentDate,now),report.cryptoHistory,currentDate),report.nearLedger,currentDate,{live:currentQuotes,history:report.cryptoHistory}));
        return {...data,revision,budgetOutliers:budgetOutliers(report,state,data.range,currentDate),comparison:comparisonFor(report,state,data.period,data.availableRange?.to??asOf,currentDate),capital,currentCapital,cryptoQuoteRefresh:Boolean(options.cryptoQuotes),cryptoQuoteTime:currentQuotes?.capturedAt??null};
      })();
      value=computed;periodCache.set(key,computed);
      // A run whose inputs changed meanwhile, or that failed, is not kept.
      void computed.then(async()=>{if([requested,(options.now?.()??new Date()).toISOString().slice(0,10),await options.store.version()].join('|')!==key&&periodCache.get(key)===computed)periodCache.delete(key);},()=>{recentPeriods.delete(requested);if(periodCache.get(key)===computed)periodCache.delete(key);}).catch(()=>undefined);
      while(periodCache.size>6)periodCache.delete(periodCache.keys().next().value!);
    }
    return value;
  }
  const wavesCache=new Map<string,Promise<Record<string,unknown>>>();
  // Savings read up to 2 balances per month through the query broker; keep the latest results per period, depth, day and data stamp (UIN-08).
  const savingsCache=new Map<string,Promise<Record<string,unknown>>>();
  // Base analytics are shared by the progressive and cash-enriched reads. Keep only four recent
  // selections; the store stamp covers report, ledger, owner policy and saved quote changes.
  const investmentBaseCache=new Map<string,ReturnType<typeof computeInvestmentBase>>();
  const investmentCache=new Map<string,Promise<Record<string,unknown>>>();
  // Optional non-blocking reads let a cold history outlive the gateway's response deadline.
  // A poll observes one existing computation; completed/failed jobs leave on their next read.
  const analyticsJobs=new Map<string,{pending:boolean;value?:unknown;failed?:boolean;error?:unknown}>();
  async function analyticsReply(res:ServerResponse,url:URL,read:()=>Promise<unknown>){
    if(url.searchParams.get('wait')!=='0')return reply(res,200,await read());
    const [stamp,reference]=await Promise.all([options.store.version(),url.pathname==='/api/investments'?options.investmentReferences?.read()??null:null]);
    const key=[url.pathname,url.searchParams.get('period')??'all',url.searchParams.get('cash')??'',(options.now?.()??new Date()).toISOString().slice(0,10),stamp,reference?.digest??'none'].join('|');
    let job=analyticsJobs.get(key);
    if(!job){
      job={pending:true};analyticsJobs.set(key,job);
      const current=job;
      void read().then(value=>{Object.assign(current,{pending:false,value});},error=>{Object.assign(current,{pending:false,failed:true,error});});
      while(analyticsJobs.size>8)analyticsJobs.delete(analyticsJobs.keys().next().value!);
    }
    if(job.pending)return reply(res,202,{pending:true});
    analyticsJobs.delete(key);
    if(job.failed)throw job.error;
    return reply(res,200,job.value);
  }
  async function computeInvestmentBase(period:string,today:string){
    const {revision,report,state}=await options.store.read();
    const selected=summary(report,state,period,today),asOf=selected.period==='all'?today:[selected.range.to,today].sort()[0]!;
    const [near,trades,quotes]=await Promise.all([options.store.nearPerformance(report,asOf),options.brokerTrades?.read().catch(()=>null)??null,options.store.cryptoQuotes()]);
    const live=savedCryptoQuotes(quotes,asOf,options.now?.()??new Date());
    const nearQuote=live?{nearUsdt:live.prices.NEARUSDT,eurPerNear:new Decimal(live.prices.NEARUSDT).div(live.prices.EURUSDT).toFixed(),capturedAt:live.capturedAt}:null;
    return {report,asOf,near,payload:{revision,...investmentSummary(report,asOf),nearPerformance:near,nearQuote,brokerTrades:report.brokerage&&report.brokerage.end<=asOf&&trades?.sourceSha256===report.brokerage.sourceSha256?trades:null}};
  }
  async function cachedInvestments(period:string,withCash:boolean):Promise<Record<string,unknown>>{
    const today=(options.now?.()??new Date()).toISOString().slice(0,10);
    const [stamp,reference]=await Promise.all([options.store.version(),options.investmentReferences?.read()??null]);
    const baseKey=[period,today,stamp].join('|');
    let base=investmentBaseCache.get(baseKey);
    if(!base){
      base=computeInvestmentBase(period,today);investmentBaseCache.set(baseKey,base);
      const pending=base;
      pending.catch(()=>{if(investmentBaseCache.get(baseKey)===pending)investmentBaseCache.delete(baseKey);});
      while(investmentBaseCache.size>4)investmentBaseCache.delete(investmentBaseCache.keys().next().value!);
    }
    const key=[baseKey,withCash?'cash':'base',reference?.digest??'none'].join('|');
    let value=investmentCache.get(key);
    if(!value){
      value=(async()=>{
        const {report,asOf,near,payload}=await base;
        const cashPending=!!reference&&!withCash;
        const history=reference&&withCash?await capitalHistory() as CashHistoryPoint[]:[];
        return {...payload,comparisons:investmentComparisons(report,near,history,reference,asOf),cashPending};
      })();
      investmentCache.set(key,value);
      const pending=value;
      pending.catch(()=>{if(investmentCache.get(key)===pending)investmentCache.delete(key);});
      while(investmentCache.size>4)investmentCache.delete(investmentCache.keys().next().value!);
    }
    const result=await value;
    if(await options.store.version()!==stamp){investmentBaseCache.delete(baseKey);investmentCache.delete(key);throw new Error('DATA_CHANGED');}
    return result;
  }
  async function computeWaves(period:string,today:string):Promise<Record<string,unknown>> {
    const {revision,report,state}=await options.store.read();
    const selected=summary(report,state,period,today);
    const range={from:selected.period==='all'?'0001-01-01':selected.range.from,to:selected.period==='all'?today:[selected.range.to,today].sort()[0]!};
    const waves=await options.waves!.read(range,report,state,today,selected.period==='all');
    if((await options.store.read()).revision!==revision)throw new Error('DATA_CHANGED');
    return {revision,...waves};
  }
  async function cachedSavings(period:string,months:boolean,today:string):Promise<Record<string,unknown>> {
    const key=[period,months?'months':'bridge',today,await options.store.version()].join('|');
    let value=savingsCache.get(key);
    if(value){savingsCache.delete(key);savingsCache.set(key,value);}
    else{
      const computed=(async()=>{const {report,state,revision}=await options.store.read();return {...await savingsView(options.centers,report,state,period,today,{months}),revision};})();
      value=computed;savingsCache.set(key,computed);
      while(savingsCache.size>4)savingsCache.delete(savingsCache.keys().next().value!);
      computed.catch(()=>{if(savingsCache.get(key)===computed)savingsCache.delete(key);});
    }
    return value;
  }
  async function cachedWaves(period:string,today:string):Promise<Record<string,unknown>> {
    const key=[period,today,await options.store.version()].join('|');
    let value=wavesCache.get(key);
    if(value){wavesCache.delete(key);wavesCache.set(key,value);}
    else{
      const computed=computeWaves(period,today);value=computed;
      wavesCache.set(key,computed);
      while(wavesCache.size>2)wavesCache.delete(wavesCache.keys().next().value!);
      computed.catch(()=>{if(wavesCache.get(key)===computed)wavesCache.delete(key);});
    }
    return value;
  }
  /** Complete days after the last daily price (NEAR ledger, else the first saved refresh) up to yesterday that no saved
      close covers; null when none is missing, so a refresh without a gap makes no extra request. */
  async function missingCloses(capturedAt:string):Promise<CryptoCloses|null>{
    if(!options.cryptoCloses)return null;
    const [{report},saved,quotes]=await Promise.all([options.store.read(),options.store.cryptoCloses(),options.store.cryptoQuotes()]);
    const have=new Set(saved.flatMap(c=>c.days.map(d=>d.date))),yesterday=new Date(Date.parse(capturedAt.slice(0,10))-86_400_000).toISOString().slice(0,10);
    const ledger=report.nearLedger?.prices.reduce((last,p)=>p.date>last?p.date:last,'')??'',first=quotes.at(-1)?.capturedAt.slice(0,10)??'';
    const after=[ledger||first,...have].sort().at(-1)??'';
    if(!after||after>=yesterday)return null;
    const fetched=await options.cryptoCloses.refresh(),days=fetched.days.filter(d=>d.date>after&&d.date<=yesterday&&!have.has(d.date));
    return days.length?{...fetched,days}:null;
  }
  let cryptoRefresh:Promise<{capturedAt:string;revision:number;previousRevision:number;closes:number;near:string}>|null=null;
  function refreshCryptoQuotes(){
    if(!cryptoRefresh)cryptoRefresh=(async()=>{
      if(!options.cryptoQuotes)throw new Error('CRYPTO_QUOTES_UNAVAILABLE');
      // MW-055: the same click first brings the NEAR ledger up to date. A failure keeps the ledger and still refreshes the prices.
      const near=await options.nearLedger?.refresh().catch(()=>null),nearStatus=!options.nearLedger?'none':!near?'failed':near.partial?'partial':near.status;
      const quotes=await options.cryptoQuotes.refresh();
      // Daily closes are best effort: without them the refresh still saves its quote and those days stay dashed.
      const closes=await missingCloses(quotes.capturedAt).catch(()=>null);
      try{
        if(!options.backupCryptoRefresh)throw new Error('CRYPTO_BACKUP_UNAVAILABLE');
        const {versions,...saved}=await options.store.saveCryptoQuotes(quotes,options.backupCryptoRefresh,closes);
        if(versions)reuseCapitalHistory(versions,[quotes.capturedAt.slice(0,10),...(closes?[closes.days[0]!.date]:[])].sort()[0]!);
        // The browser's base revision is the one before the whole click: both saves are ours.
        return {capturedAt:quotes.capturedAt,...saved,...(near?.status==='updated'&&saved.previousRevision===near.revision?{previousRevision:near.previousRevision}:{}),closes:closes?.days.length??0,near:nearStatus};
      }catch{throw new Error('CRYPTO_QUOTES_SAVE_FAILED');}
    })().finally(()=>{cryptoRefresh=null;});
    return cryptoRefresh;
  }
  /** A click can outlast the private proxy's request limit (MW-055): the job keeps running and each POST answers within
      20 s, either 202 for the browser to ask again or the job's result, kept until one POST has collected it. */
  const refreshJobs=new Map<string,{settled:Promise<{value:unknown}|{error:unknown}>;finishedAt?:number}>();
  async function patientRefresh(res:ServerResponse,name:string,start:()=>Promise<unknown>,failed:(error:unknown)=>void,succeeded:(value:unknown)=>void){
   let job=refreshJobs.get(name);
   if(job?.finishedAt&&Date.now()-job.finishedAt>120_000)job=undefined;
   if(!job){
    const created:{settled:Promise<{value:unknown}|{error:unknown}>;finishedAt?:number}={settled:start().then(value=>({value}),error=>({error})).finally(()=>{created.finishedAt=Date.now();})};
    job=created;refreshJobs.set(name,created);
   }
   let timer:ReturnType<typeof setTimeout>|undefined;
   const outcome=await Promise.race([job.settled,new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),options.refreshAnswerAfterMs??20_000);})]);
   clearTimeout(timer);
   if(!outcome)return reply(res,202,{pending:true});
   if(refreshJobs.get(name)===job)refreshJobs.delete(name);
   return 'error' in outcome?failed(outcome.error):succeeded(outcome.value);
  }
  /** RRF-07: the owner's report refresh runs as the patient job 'report'; while it works, imports and edits wait. */
  const reportRefreshRunning=()=>{const job=refreshJobs.get('report');return Boolean(job&&job.finishedAt===undefined);};
  let statementProgress:StatementProgress|null=null,statementUploadPending=false;
  const processingStatus=async()=>statementProgress??await options.statements?.processing?.()??null;
  function startStatementProcessing(artifactId:string){
    if(!options.statements?.process)throw new Error('STATEMENTS_UNAVAILABLE');
    if(statementProgress?.status==='running')throw new Error('STATEMENT_PROCESSING_BUSY');
    statementProgress={id:randomUUID(),artifactId,status:'running',phase:'checking',completed:0,total:null,created:0,warnings:0};
    void options.store.serialize(()=>options.statements!.process!(artifactId,progress=>{statementProgress=progress;})).then(progress=>{
      statementProgress=progress;if(progress.status==='complete'&&progress.created)options.sourceCurrent=false;
    },()=>{statementProgress={...statementProgress!,status:'failed',error:'STATEMENT_PROCESSING_FAILED'};});
    return statementProgress;
  }
  const server = createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('X-Frame-Options','DENY'); res.setHeader('Referrer-Policy','no-referrer');
    const address = server.address();
    if (!address || typeof address === 'string') return reply(res,503,{error:'UNAVAILABLE'});
    const localHost = `127.0.0.1:${address.port}`;
    const viaTailscale = Boolean(remote);
    // Serve strips client-supplied identity headers. Only its loopback connection
    // and the explicitly configured HTTPS host may use the owner identity.
    if (viaTailscale && ((req.socket.remoteAddress !== '127.0.0.1' && req.socket.remoteAddress !== options.tailscale!.proxyAddress)
      || !same(req.headers['tailscale-user-login'] as string | undefined,options.tailscale!.login))) return reply(res,403,{error:'REQUEST_DENIED'});
    const host = remote?.host ?? localHost, origin = remote?.origin ?? `http://${localHost}`;
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)
      || (req.headers['sec-fetch-site'] && !['none','same-origin'].includes(String(req.headers['sec-fetch-site'])))) return reply(res,403,{error:'REQUEST_DENIED'});
    const url = new URL(req.url ?? '/',origin);
    const cookies = (req.headers.cookie ?? '').split(';').map(v => v.trim());
    const cookieName = `${viaTailscale ? '__Host-' : ''}moneywave_session_${address.port}`;
    const authenticated = cookies.some(cookie => same(cookie,`${cookieName}=${session}`));
    try {
      if(req.method==='GET'&&url.pathname==='/healthz')return reply(res,200,{status:'ok',release:options.release??null});
      const page=pages.has(url.pathname==='/'?'/':url.pathname.replace(/\/$/u,''));
      if (req.method === 'GET' && (page||Object.hasOwn(assets,url.pathname))) {
        if (page) res.setHeader('Set-Cookie',`${cookieName}=${session}; HttpOnly; SameSite=Strict; Path=/${viaTailscale ? '; Secure' : ''}`);
        const asset = assets[page?'/':url.pathname];
        const content = await readFile(asset.path ?? join(options.staticDirectory,asset.file));
        res.writeHead(200,{'Content-Type':asset.type.startsWith('text/')?`${asset.type}; charset=utf-8`:asset.type}); res.end(content); return;
      }
      if (!authenticated) return reply(res,401,{error:'SESSION_REQUIRED'});
      if(req.method==='GET'&&url.pathname==='/api/citizenship')return reply(res,200,citizenshipCatalog);
      // CIT-15: private local advice; a missing, invalid or unreachable file hides the block.
      // CIT-39: public market quotes only, so the citizenship chapter shows the ticker without reading the ledger.
      if(req.method==='GET'&&url.pathname==='/api/market-rates')return reply(res,200,{marketRates:marketRates(await options.fxQuotes?.read()??null,await options.cryptoQuotes?.read()??null,options.now?.()??new Date(),await options.indexQuotes?.read()??null)});
      if(req.method==='GET'&&url.pathname==='/api/citizenship/advice'){const advice=await options.citizenshipAdvice?.read().catch(()=>null)??null;return reply(res,200,{advice:validAdvice(advice)?advice:null});}
      if (req.method === 'GET' && url.pathname === '/api/waves') {
        if(!options.waves)return reply(res,503,{error:'WAVES_UNAVAILABLE'});
        const today=(options.now?.()??new Date()).toISOString().slice(0,10);
        try{return reply(res,200,await cachedWaves(url.searchParams.get('period')??'all',today));}
        catch(error){if(error instanceof Error&&error.message==='DATA_CHANGED')return reply(res,409,{error:'DATA_CHANGED'});throw error;}
      }
      if(req.method==='GET'&&url.pathname==='/api/account-integrations'){
        if(!options.integrations)return reply(res,503,{error:'INTEGRATION_UNAVAILABLE'});
        const integrations=await options.integrations.read();
        if(integrations.some(s=>s.report==='refresh_required'))options.sourceCurrent=false;
        return reply(res,200,{integrations});
      }
      if(req.method==='POST'&&['/api/account-integrations/connect','/api/account-integrations/start','/api/account-integrations/cancel'].includes(url.pathname)){
        if(!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return reply(res,403,{error:'CHANGE_DENIED'});
        if(!options.integrations)return reply(res,503,{error:'INTEGRATION_UNAVAILABLE'});
        const input=await body(req) as {id?:unknown};
        if(!input||Object.keys(input).length!==1||!isIntegrationId(input.id))return reply(res,400,{error:'INTEGRATION_INPUT_INVALID'});
        const action=url.pathname.split('/').at(-1) as 'connect'|'start'|'cancel';
        if(action!=='cancel'&&(statementUploadPending||reportRefreshRunning()||(await processingStatus())?.status==='running'))return reply(res,409,{error:'INTEGRATION_BUSY'});
        await options.integrations[action](input.id);return reply(res,202,{integrations:await options.integrations.read()});
      }
      if(req.method==='GET'&&url.pathname==='/api/report-refresh'){
        if((await options.integrations?.read())?.some(s=>s.report==='refresh_required'))options.sourceCurrent=false;
        return reply(res,200,{required:Boolean(options.reportRefresh)&&!options.sourceCurrent,running:reportRefreshRunning()});
      }
      if(req.method==='POST'&&url.pathname==='/api/report-refresh'){
        if(req.headers.origin!==origin||!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers['content-type']!=='application/json')return reply(res,403,{error:'CHANGE_DENIED'});
        const input=await body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)return reply(res,400,{error:'REQUEST_FAILED'});
        if(!options.reportRefresh)return reply(res,503,{error:'REPORT_REFRESH_UNAVAILABLE'});
        // A provider job that is still waiting may import later, so it blocks the click too.
        if(!reportRefreshRunning()&&(statementUploadPending||(await processingStatus())?.status==='running'||(await options.integrations?.read())?.some(s=>s.state==='waiting'||s.state==='running')))return reply(res,409,{error:'REPORT_REFRESH_BUSY'});
        return await patientRefresh(res,'report',async()=>{const result=await options.reportRefresh!.refresh();options.sourceCurrent=true;return result;},error=>{
          const code=error instanceof Error&&/^REPORT_REFRESH_[A-Z]+$/u.test(error.message)?error.message:'REPORT_REFRESH_FAILED';
          return reply(res,['REPORT_REFRESH_BUSY','REPORT_REFRESH_CONFLICT'].includes(code)?409:500,{error:code});
        },value=>reply(res,200,{reportRefresh:value}));
      }
      if(req.method==='GET'&&url.pathname==='/api/accounts'){
        if(!options.statements)return reply(res,503,{error:'STATEMENTS_UNAVAILABLE'});
        return reply(res,200,await options.statements.read());
      }
      if(req.method==='GET'&&url.pathname==='/api/account-statements/progress')return reply(res,200,{processing:await processingStatus()});
      if(req.method==='POST'&&url.pathname==='/api/account-statements/process'){
        if(!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return reply(res,403,{error:'CHANGE_DENIED'});
        const input=await body(req) as {artifactId?:unknown};
        if(!input||Object.keys(input).length!==1||typeof input.artifactId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(input.artifactId))return reply(res,400,{error:'STATEMENT_INPUT_INVALID'});
        if(statementUploadPending||reportRefreshRunning()||(await processingStatus())?.status==='running'||(await options.integrations?.read())?.some(s=>s.state==='running'))return reply(res,409,{error:'STATEMENT_PROCESSING_BUSY'});
        return reply(res,202,{processing:startStatementProcessing(input.artifactId)});
      }
      if(req.method==='POST'&&['/api/account-statements','/api/account-statements/detect'].includes(url.pathname)){
        if(!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers.origin!==origin||req.headers['content-type']!=='application/octet-stream')return reply(res,403,{error:'CHANGE_DENIED'});
        if(!options.statements)return reply(res,503,{error:'STATEMENTS_UNAVAILABLE'});
        const header=req.headers['x-moneywave-statement'];
        if(typeof header!=='string'||header.length>4096)return reply(res,400,{error:'STATEMENT_INPUT_INVALID'});
        const input=JSON.parse(decodeURIComponent(header)) as StatementInput;
        const size=Number(req.headers['content-length']);
        if(Number.isFinite(size)&&size>STATEMENT_LIMIT)return reply(res,413,{error:'STATEMENT_TOO_LARGE'});
        if(statementUploadPending||reportRefreshRunning()||(await processingStatus())?.status==='running'||(await options.integrations?.read())?.some(s=>s.state==='running'))return reply(res,409,{error:'STATEMENT_PROCESSING_BUSY'});
        statementUploadPending=true;
        const chunks:Buffer[]=[];let count=0;let bytes:Buffer|undefined;
        try{
          for await(const part of req){const chunk=Buffer.from(part);count+=chunk.length;if(count<=STATEMENT_LIMIT)chunks.push(chunk);else chunk.fill(0);}
          if(count>STATEMENT_LIMIT)return reply(res,413,{error:'STATEMENT_TOO_LARGE'});
          bytes=Buffer.concat(chunks);
          const value=url.pathname.endsWith('/detect')
            ?await options.store.serialize(()=>options.statements!.detect(input,bytes!))
            :await options.store.serialize(()=>options.statements!.save(input,bytes!));
          const processing='receipt' in value&&options.statements.process?startStatementProcessing(value.receipt.artifactId):undefined;
          return reply(res,200,{...value,...(processing?{processing}:{})});
        }finally{statementUploadPending=false;bytes?.fill(0);for(const chunk of chunks)chunk.fill(0);}
      }
      if (req.method === 'GET' && url.pathname === '/api/workspace') {
        const {revision,report,state,digest} = await options.store.read();
        const rows=effectiveRows(report,state,(options.now?.()??new Date()).toISOString().slice(0,10));
        // Every page load reads this, so it stays light (owner, 2026-10-23): the NEAR ledger, megabytes of events, rewards and
        // prices, loads with the crypto panel (/api/near-ledger); report rows keep only the fields the page reads (bank text,
        // purchase link, split defaults). Effective rows carry the rest.
        const {rows:reportRows,...coverage}=reportingCoverage({...report,nearLedger:undefined},state);
        return reply(res,200,{revision,reportDigest:digest,purchaseLinkAudit:purchaseLinkAudit(state.collections,rows,report.rows),report:{...coverage,rows:reportRows.map(r=>({id:r.id,date:r.date,eur:r.eur,description:r.description,group:r.group,homeGroup:r.homeGroup,currency:r.currency,nativeMinor:r.nativeMinor,purchaseId:r.purchaseId}))},nearLedger:Boolean(report.nearLedger),calendar:workspaceCalendar(report,state),statementCoverage:report.coverage,state,rows:rows.map(r=>({...r,purchaseValue:purchaseValue(r)})),
          collectionTotals:Object.fromEntries(state.collections.map(c=>[c.id,collectionTotals(c,rows)])),cashAccounts:await options.store.cashAccounts(),cashHistory:await options.store.cashHistory(state),csrf,sourceCurrent:options.sourceCurrent});
      }
      if (req.method === 'GET' && url.pathname === '/api/near-ledger') {
        const {report,digest} = await options.store.read();
        if(nearLedgerCache?.digest!==digest){
          const ledger=presentNearLedger(report.nearLedger);
          // Only what the ledger table shows; daily prices and epoch observations stay on the server.
          nearLedgerCache={digest,value:ledger?{account:ledger.account,from:ledger.from,through:ledger.through,reconciliation:ledger.reconciliation,stakingHistory:Boolean(ledger.stakingHistory),events:ledger.events,stakingRewards:ledger.stakingRewards}:null};
        }
        return reply(res,200,nearLedgerCache.value);
      }
      if(req.method==='GET'&&url.pathname==='/api/investments'){
        return await analyticsReply(res,url,()=>cachedInvestments(url.searchParams.get('period')??'all',url.searchParams.get('cash')==='1'));
      }
      if (req.method === 'GET' && url.pathname === '/api/period') {
        const now=options.now?.()??new Date();
        return reply(res,200,{...await periodRead(url.searchParams.get('period') ?? ''),marketRates:marketRates(await options.fxQuotes?.read()??null,await options.cryptoQuotes?.read()??null,now,await options.indexQuotes?.read()??null),marketRateRefresh:Boolean(options.fxQuotes&&options.cryptoQuotes)});
      }
      if (req.method === 'GET' && url.pathname === '/api/savings') {
        const currentDate=(options.now?.()??new Date()).toISOString().slice(0,10);
        return reply(res,200,await cachedSavings(url.searchParams.get('period') ?? '',url.searchParams.get('months')!=='0',currentDate));
      }
      if (req.method === 'GET' && url.pathname === '/api/revision') return reply(res,200,{revision:await options.store.revision()});
      if (req.method === 'GET' && url.pathname === '/api/history') return reply(res,200,await options.store.history());
      if (req.method === 'GET' && url.pathname === '/api/budget-years') {
        const {report,state,revision}=await options.store.read();
        return reply(res,200,{revision,years:budgetYears(report,state,(options.now?.()??new Date()).toISOString().slice(0,10))});
      }
      if (req.method === 'GET' && url.pathname === '/api/annual-comparison') {
        const request = annualComparisonSchema.parse({mode:url.searchParams.get('mode'),year:Number(url.searchParams.get('year')),asOf:url.searchParams.get('asOf')});
        const {report,state,revision} = await options.store.read();
        return reply(res,200,{...annualComparison(report,state,request),revision});
      }
      if (req.method === 'GET' && url.pathname === '/api/capital-history') return await analyticsReply(res,url,capitalHistory);
      if(req.method==='POST'&&url.pathname==='/api/category-insights'){
        if(req.headers.origin!==origin||!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers['content-type']!=='application/json')return reply(res,403,{error:'CHANGE_DENIED'});
        return reply(res,200,await options.store.categoryInsights(await body(req)));
      }
      if (req.method === 'POST' && url.pathname === '/api/market-rates/refresh') {
        if(req.headers.origin!==origin||!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers['content-type']!=='application/json')return reply(res,403,{error:'CHANGE_DENIED'});
        const input=await body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)return reply(res,400,{error:'REQUEST_FAILED'});
        return await patientRefresh(res,'rates',async()=>{
         const [fx,crypto,indices]=await Promise.allSettled([options.fxQuotes?.refresh()??Promise.reject(),refreshCryptoQuotes(),options.indexQuotes?.refresh()??Promise.reject()]);
         return {fx:fx.status==='fulfilled'?'updated':'unavailable',crypto:crypto.status==='fulfilled'?'updated':'unavailable',...(crypto.status==='fulfilled'?crypto.value:{}),indices:indices.status==='fulfilled'?(indices.value.updated===indices.value.total?'updated':'partial'):'unavailable'};
        },()=>reply(res,503,{error:'REQUEST_FAILED'}),value=>reply(res,200,value));
      }
      if (req.method === 'POST' && url.pathname === '/api/crypto/refresh') {
        if(req.headers.origin!==origin||!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers['content-type']!=='application/json')return reply(res,403,{error:'CHANGE_DENIED'});
        const input=await body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)return reply(res,400,{error:'REQUEST_FAILED'});
        if(!options.cryptoQuotes)return reply(res,503,{error:'CRYPTO_QUOTES_UNAVAILABLE'});
        return await patientRefresh(res,'crypto',refreshCryptoQuotes,error=>reply(res,503,{error:error instanceof Error&&error.message==='CRYPTO_QUOTES_SAVE_FAILED'?'CRYPTO_QUOTES_SAVE_FAILED':'CRYPTO_QUOTES_UNAVAILABLE'}),value=>reply(res,200,value));
      }
      if (req.method === 'POST' && url.pathname === '/api/change') {
        if (req.headers.origin !== origin || !same(req.headers['x-moneywave-csrf'] as string | undefined,csrf)
          || req.headers['content-type'] !== 'application/json') return reply(res,403,{error:'CHANGE_DENIED'});
        if((await options.integrations?.read())?.some(s=>s.state==='running'))return reply(res,409,{error:'INTEGRATION_BUSY'});
        if(reportRefreshRunning())return reply(res,409,{error:'REPORT_REFRESH_BUSY'});
        const result = await options.store.mutate(await body(req));
        return reply(res,200,result);
      }
      return reply(res,404,{error:'NOT_FOUND'});
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      const allowed = ['SPLIT_REQUIRES_NATIVE_DEBIT','SPLIT_CURRENCY_MISMATCH','SPLIT_TOTAL_MISMATCH','SPLIT_REQUIRES_UNLINKED_EXPENSE','SPLIT_PARENT_ALREADY_LINKED','SPLIT_PURCHASE_INVALID','CASH_ACCOUNT_INVALID','CASH_BEFORE_OPENING','CASH_RATE_UNAVAILABLE','FUTURE_CASH_EXPENSE','CASH_EXPENSE_EXISTS','CASH_EXPENSE_NOT_FOUND','CASH_RECURRING_EUR_ONLY','CASH_RECURRING_END_INVALID','CASH_RECURRING_EXISTS','CASH_RECURRING_NOT_FOUND','CASH_BALANCE_FUTURE','CASH_BALANCE_EXISTS','CASH_BALANCE_FROM_WORKBOOK','CASH_BALANCE_NOT_FOUND','REVISION_CONFLICT','LINK_ALREADY_ASSIGNED','LINK_INVALID','LINK_INELIGIBLE','COLLECTION_NOT_FOUND','PAYMENT_LINK_LOCKED','PAYMENT_LINK_INVALID','PAYMENT_ID_DUPLICATE','MANUAL_PAYMENT_WITH_BANK_DEBIT','FUTURE_MANUAL_PAYMENT','ROW_NOT_FOUND','CASH_FX_REQUIRES_DEBIT','CATEGORY_NOT_FOUND','CATEGORY_NAME_TAKEN','CATEGORY_INVALID','PERIOD_INVALID','PERIOD_UNAVAILABLE','NOTHING_TO_UNDO','BODY_TOO_LARGE','WORKSPACE_NOT_INITIALIZED','STATEMENT_INPUT_INVALID','STATEMENT_FORMAT_UNSUPPORTED','STATEMENT_EMPTY','STATEMENT_TOO_LARGE','STATEMENT_DATE_INVALID','STATEMENT_ACCOUNT_INVALID','STATEMENT_ACCOUNT_UNRECOGNIZED','STATEMENT_ACCOUNT_AMBIGUOUS','STATEMENT_ACCOUNT_CONFLICT','STATEMENT_STORAGE_UNSAFE','STATEMENT_COPY_CONFLICT','STATEMENT_SECURE_COPY_CONFLICT'];
      if(/^INTEGRATION_[A-Z_]+$/u.test(code))return reply(res,code==='INTEGRATION_BUSY'?409:400,{error:code});
      if(code==='STATEMENT_PROCESSING_BUSY')return reply(res,409,{error:code});
      if(/^STATEMENT_BACKUP_FAILED(?:_[A-Z]+)?$/u.test(code)||['STATEMENT_SAVE_FAILED','STATEMENTS_UNAVAILABLE'].includes(code))return reply(res,503,{error:code});
      return reply(res,code === 'REVISION_CONFLICT' ? 409 : 400,{error:allowed.includes(code) ? code : 'REQUEST_FAILED'});
    }
  });
  server.requestTimeout = 10_000; server.headersTimeout = 10_000;
  // Compute capital history once shortly after start (off the deploy and restart checks), so the first overview after a
  // restart or deploy usually shows its charts at once. Then a minute's check (one store stamp read) recomputes it and the
  // recently read periods in the background after any data change or at a new day, before the owner opens a chapter. The timers do not keep the process alive.
  if(options.warmCapitalHistoryAfterMs!==undefined)server.once('listening',()=>{
    setTimeout(()=>{
      const warm=()=>{void capitalHistory().catch(()=>undefined);for(const period of [...recentPeriods])void periodRead(period).catch(()=>undefined);};
      warm();
      const rewarm=setInterval(warm,options.rewarmCapitalHistoryMs??60_000);rewarm.unref();
      server.once('close',()=>clearInterval(rewarm));
    },options.warmCapitalHistoryAfterMs).unref();
  });
  return server;
}
