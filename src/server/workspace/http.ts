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
import {currentCryptoQuotes,savedCryptoQuotes,withCryptoMarket} from './crypto-market';
import Decimal from 'decimal.js';
import {marketRates} from './market-rates';
import type {IndexQuoteSource} from '../../../scripts/public-index-quotes';
import type {FxQuoteSource} from '../../../scripts/public-fx-quotes';
import type {CryptoQuoteSource} from '../../../scripts/crypto-market-quotes';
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
export function createWorkspaceServer(options: {store:WorkspaceStore; statements?:AccountStatementSource; integrations?:IntegrationSource; centers:Pick<FinanceCenters,'capital'|'capitalHistory'>; waves?:Pick<WorkspaceWavesReader,'read'>; crypto?:Pick<CryptoStore,'positions'>&Partial<Pick<CryptoStore,'positionsForDates'>>; cryptoQuotes?:CryptoQuoteSource; backupCryptoRefresh?:()=>Promise<void>; fxQuotes?:FxQuoteSource; indexQuotes?:IndexQuoteSource; investmentReferences?:InvestmentReferenceSource;citizenshipAdvice?:CitizenshipAdviceSource; brokerTrades?:BrokerTradeSource; now?:()=>Date; staticDirectory:string; sourceCurrent:boolean; release?:string; warmCapitalHistoryAfterMs?:number; tailscale?:{origin:string;login:string;proxyAddress?:string}}) {
  const remote = options.tailscale ? new URL(options.tailscale.origin) : undefined;
  if (remote && (remote.protocol !== 'https:' || !remote.hostname.endsWith('.ts.net')
    || remote.origin !== options.tailscale!.origin || !options.tailscale!.login.trim()
    || (options.tailscale!.proxyAddress!==undefined&&!isIPv4(options.tailscale!.proxyAddress)))) throw new Error('TAILSCALE_CONFIG_INVALID');
  const session = randomBytes(32).toString('hex'), csrf = randomBytes(32).toString('hex');
  const pages=new Set(['/','/overview','/investments','/waves','/budget','/events','/purchases','/transactions','/cash','/accounts','/citizenship']);
  const assets: Record<string,{file:string;type:string;path?:string}> = {
    '/':{file:'index.html',type:'text/html'},'/app.js':{file:'app.js',type:'text/javascript'},'/navigation.js':{file:'navigation.js',type:'text/javascript'},'/waves.js':{file:'waves.js',type:'text/javascript'},'/privacy.js':{file:'privacy.js',type:'text/javascript'},'/capital-chart.js':{file:'capital-chart.js',type:'text/javascript'},'/style.css':{file:'style.css',type:'text/css'},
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
    '/citizenship.js':{file:'citizenship.js',type:'text/javascript'},
    '/citizenship-model.js':{file:'citizenship-model.js',type:'text/javascript'},
    '/citizenship-model-ui.js':{file:'citizenship-model-ui.js',type:'text/javascript'},
    '/citizenship.css':{file:'citizenship.css',type:'text/css'},
  };
  // Capital history values the capital at every observation date (thousands of ledger reads), so the last result stays in
  // memory under a key covering its inputs: the day and store change stamp, including saved crypto quotes. A failed run is dropped.
  let capitalHistoryCache:{key:string;value:Promise<unknown[]>}|null=null;
  async function capitalHistory():Promise<unknown[]> {
    const currentDate=(options.now?.()??new Date()).toISOString().slice(0,10);
    const key=[currentDate,await options.store.version()].join('|');
    if(capitalHistoryCache?.key!==key){
      const value=computeCapitalHistory(currentDate);
      capitalHistoryCache={key,value};
      value.catch(()=>{if(capitalHistoryCache?.value===value)capitalHistoryCache=null;});
    }
    return capitalHistoryCache.value;
  }
  async function computeCapitalHistory(currentDate:string):Promise<unknown[]> {
    const {report,state} = await options.store.read();
    const points=await options.centers.capitalHistory(currentDate,'EUR',includeNetWorthPosition,cashFacts(state,currentDate));
    if(!points.some(point=>point.asOf===currentDate)){
      const current=await options.centers.capital(currentDate,'EUR',includeNetWorthPosition,cashFacts(state,currentDate));
      points.push({...capitalCashBreakdown(current),asOf:current.asOf,knownMinor:current.knownNetMinor,knownAssetsMinor:current.knownAssetsMinor,staleRateCount:current.positions.filter(p=>p.rateStale).length,valuedCount:current.positions.length-current.unvaluedCount,
        missingCount:current.unvaluedCount,manualCount:current.positions.filter(p=>p.source==='manual_document'||p.source==='manual_cash').length});
    }
    const investmentDates=new Set([...(report.nearLedger?.checkpoints??[]).map(p=>p.quoteAt.slice(0,10)),...(report.brokerage?.observations??[]).map(o=>o.date),...(report.nearLedger?.prices??[]).filter(p=>p.date>=report.nearLedger!.from).map(p=>monthEnd(p.date.slice(0,7)))]);
    // Each host query has a 15 s deadline counted from sending, so long synchronous stretches yield about every 50 ms.
    let slice=performance.now();
    const breathe=async()=>{if(performance.now()-slice>50){await new Promise(resolve=>setImmediate(resolve));slice=performance.now();}};
    const dates=new Set(points.map(p=>p.asOf));
    for(const date of investmentDates){
      if(date>currentDate||dates.has(date))continue;
      const c=await options.centers.capital(date,'EUR',includeNetWorthPosition,cashFacts(state,currentDate));
      points.push({...capitalCashBreakdown(c),asOf:c.asOf,knownMinor:c.knownNetMinor,knownAssetsMinor:c.knownAssetsMinor,staleRateCount:c.positions.filter(p=>p.rateStale).length,valuedCount:c.positions.length-c.unvaluedCount,missingCount:c.unvaluedCount,manualCount:c.positions.filter(p=>p.precision==='month').length});
      dates.add(c.asOf);
    }
    points.sort((a,b)=>a.asOf.localeCompare(b.asOf));
    const bankDates=new Map<string,string>(),basePoints=[...points];
    // Latest base point on or before a date (basePoints is sorted by date).
    const baseAt=(date:string)=>{let low=0,high=basePoints.length;while(low<high){const mid=(low+high)>>1;if(basePoints[mid]!.asOf<=date)low=mid+1;else high=mid;}return low?basePoints[low-1]:undefined;};
    for(const price of report.nearLedger?.prices??[]){
      await breathe();
      if(price.date<report.nearLedger!.from||price.date>currentDate||dates.has(price.date))continue;
      const base=baseAt(price.date);
      points.push({...base,asOf:price.date,knownMinor:base?.knownMinor??'0',knownAssetsMinor:base?.knownAssetsMinor??'0',staleRateCount:base?.staleRateCount??0,valuedCount:base?.valuedCount??0,missingCount:base?.missingCount??0,manualCount:base?.manualCount??0});
      dates.add(price.date);
      if(base)bankDates.set(price.date,base.asOf);
    }
    points.sort((a,b)=>a.asOf.localeCompare(b.asOf));
    const observedByDate=await options.crypto?.positionsForDates?.(points.map(p=>p.asOf));
    const savedQuotes=await options.store.cryptoQuotes(),now=options.now?.()??new Date();
    const history=[],checkpoints=new Map<string,string>();
    for(const checkpoint of report.nearLedger?.checkpoints??[])if(!checkpoints.has(checkpoint.quoteAt.slice(0,10)))checkpoints.set(checkpoint.quoteAt.slice(0,10),checkpoint.quoteAt);
    for(const point of points){
      await breathe();
      const quotes=savedCryptoQuotes(savedQuotes,point.asOf,now);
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
  const wavesCache=new Map<string,Promise<Record<string,unknown>>>();
  // Savings read up to 2 balances per month through the query broker; keep the latest results per period, depth, day and data stamp (UIN-08).
  const savingsCache=new Map<string,Promise<Record<string,unknown>>>();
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
  let cryptoRefresh:Promise<{capturedAt:string;revision:number;previousRevision:number}>|null=null;
  function refreshCryptoQuotes(){
    if(!cryptoRefresh)cryptoRefresh=(async()=>{
      if(!options.cryptoQuotes)throw new Error('CRYPTO_QUOTES_UNAVAILABLE');
      const quotes=await options.cryptoQuotes.refresh();
      try{
        if(!options.backupCryptoRefresh)throw new Error('CRYPTO_BACKUP_UNAVAILABLE');
        const saved=await options.store.saveCryptoQuotes(quotes,options.backupCryptoRefresh);
        return {capturedAt:quotes.capturedAt,...saved};
      }catch{throw new Error('CRYPTO_QUOTES_SAVE_FAILED');}
    })().finally(()=>{cryptoRefresh=null;});
    return cryptoRefresh;
  }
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
        if(action!=='cancel'&&(statementUploadPending||(await processingStatus())?.status==='running'))return reply(res,409,{error:'INTEGRATION_BUSY'});
        await options.integrations[action](input.id);return reply(res,202,{integrations:await options.integrations.read()});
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
        if(statementUploadPending||(await processingStatus())?.status==='running'||(await options.integrations?.read())?.some(s=>s.state==='running'))return reply(res,409,{error:'STATEMENT_PROCESSING_BUSY'});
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
        if(statementUploadPending||(await processingStatus())?.status==='running'||(await options.integrations?.read())?.some(s=>s.state==='running'))return reply(res,409,{error:'STATEMENT_PROCESSING_BUSY'});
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
        return reply(res,200,{revision,reportDigest:digest,purchaseLinkAudit:purchaseLinkAudit(state.collections,rows,report.rows),report:{...reportingCoverage(report,state),nearLedger:presentNearLedger(report.nearLedger)},calendar:workspaceCalendar(report,state),statementCoverage:report.coverage,state,rows:rows.map(r=>({...r,purchaseValue:purchaseValue(r)})),
          collectionTotals:Object.fromEntries(state.collections.map(c=>[c.id,collectionTotals(c,rows)])),cashAccounts:await options.store.cashAccounts(),cashHistory:await options.store.cashHistory(state),csrf,sourceCurrent:options.sourceCurrent});
      }
      if(req.method==='GET'&&url.pathname==='/api/investments'){
        const {revision,report,state}=await options.store.read(),today=(options.now?.()??new Date()).toISOString().slice(0,10);
        const selected=summary(report,state,url.searchParams.get('period')??'all',today);
        const asOf=selected.period==='all'?today:[selected.range.to,today].sort()[0];
        const near=await options.store.nearPerformance(report,asOf),reference=await options.investmentReferences?.read()??null;
        const cashPending=!!reference&&url.searchParams.get('cash')!=='1';
        const comparisons=investmentComparisons(report,near,reference&&!cashPending?await capitalHistory() as CashHistoryPoint[]:[],reference,asOf);
        const trades=await options.brokerTrades?.read().catch(()=>null)??null;
        // The same saved owner-refreshed quote as capital, with its actual price time.
        const live=savedCryptoQuotes(await options.store.cryptoQuotes(),asOf,options.now?.()??new Date());
        const nearQuote=live?{nearUsdt:live.prices.NEARUSDT,eurPerNear:new Decimal(live.prices.NEARUSDT).div(live.prices.EURUSDT).toFixed(),capturedAt:live.capturedAt}:null;
        return reply(res,200,{revision,...investmentSummary(report,asOf),nearPerformance:near,nearQuote,comparisons,cashPending,brokerTrades:report.brokerage&&report.brokerage.end<=asOf&&trades?.sourceSha256===report.brokerage.sourceSha256?trades:null});
      }
      if (req.method === 'GET' && url.pathname === '/api/period') {
        const {report,state,revision} = await options.store.read();
        const currentDate=(options.now?.()??new Date()).toISOString().slice(0,10);
        const data = summary(report,state,url.searchParams.get('period') ?? '',currentDate);
        const asOf = data.period === 'all' ? currentDate : [data.range.to,currentDate].sort()[0];
        const now=options.now?.()??new Date(),savedQuotes=await options.store.cryptoQuotes();
        const quotes=savedCryptoQuotes(savedQuotes,asOf,now),currentQuotes=savedCryptoQuotes(savedQuotes,currentDate,now);
        const capital=addCryptoToCapital(addBrokerageToCapital(await options.centers.capital(asOf,'EUR',includeNetWorthPosition,cashFacts(state,currentDate)),report.brokerage),withNearLedger(withCryptoHistory(withCryptoMarket(await options.crypto?.positions(asOf)??[],report.cryptoHistory,quotes,asOf,now),report.cryptoHistory,asOf),report.nearLedger,asOf,{live:currentCryptoQuotes(quotes,asOf,now),history:report.cryptoHistory}));
        const currentCapital=asOf===currentDate?capital:addCryptoToCapital(addBrokerageToCapital(await options.centers.capital(currentDate,'EUR',includeNetWorthPosition,cashFacts(state,currentDate)),report.brokerage),withNearLedger(withCryptoHistory(withCryptoMarket(await options.crypto?.positions(currentDate)??[],report.cryptoHistory,currentQuotes,currentDate,now),report.cryptoHistory,currentDate),report.nearLedger,currentDate,{live:currentQuotes,history:report.cryptoHistory}));
        return reply(res,200,{...data,revision,budgetOutliers:budgetOutliers(report,state,data.range,currentDate),comparison:comparisonFor(report,state,data.period,data.availableRange?.to??asOf,currentDate),capital,currentCapital,cryptoQuoteRefresh:Boolean(options.cryptoQuotes),cryptoQuoteTime:currentQuotes?.capturedAt??null,marketRates:marketRates(await options.fxQuotes?.read()??null,await options.cryptoQuotes?.read()??null,now,await options.indexQuotes?.read()??null),marketRateRefresh:Boolean(options.fxQuotes&&options.cryptoQuotes)});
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
      if (req.method === 'GET' && url.pathname === '/api/capital-history') return reply(res,200,await capitalHistory());
      if(req.method==='POST'&&url.pathname==='/api/category-insights'){
        if(req.headers.origin!==origin||!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers['content-type']!=='application/json')return reply(res,403,{error:'CHANGE_DENIED'});
        return reply(res,200,await options.store.categoryInsights(await body(req)));
      }
      if (req.method === 'POST' && url.pathname === '/api/market-rates/refresh') {
        if(req.headers.origin!==origin||!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers['content-type']!=='application/json')return reply(res,403,{error:'CHANGE_DENIED'});
        const input=await body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)return reply(res,400,{error:'REQUEST_FAILED'});
        const [fx,crypto,indices]=await Promise.allSettled([options.fxQuotes?.refresh()??Promise.reject(),refreshCryptoQuotes(),options.indexQuotes?.refresh()??Promise.reject()]);
        return reply(res,200,{fx:fx.status==='fulfilled'?'updated':'unavailable',crypto:crypto.status==='fulfilled'?'updated':'unavailable',...(crypto.status==='fulfilled'?crypto.value:{}),indices:indices.status==='fulfilled'?(indices.value.updated===indices.value.total?'updated':'partial'):'unavailable'});
      }
      if (req.method === 'POST' && url.pathname === '/api/crypto/refresh') {
        if(req.headers.origin!==origin||!same(req.headers['x-moneywave-csrf'] as string|undefined,csrf)||req.headers['content-type']!=='application/json')return reply(res,403,{error:'CHANGE_DENIED'});
        const input=await body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)return reply(res,400,{error:'REQUEST_FAILED'});
        if(!options.cryptoQuotes)return reply(res,503,{error:'CRYPTO_QUOTES_UNAVAILABLE'});
        try{return reply(res,200,await refreshCryptoQuotes());}
        catch(error){return reply(res,503,{error:error instanceof Error&&error.message==='CRYPTO_QUOTES_SAVE_FAILED'?'CRYPTO_QUOTES_SAVE_FAILED':'CRYPTO_QUOTES_UNAVAILABLE'});}
      }
      if (req.method === 'POST' && url.pathname === '/api/change') {
        if (req.headers.origin !== origin || !same(req.headers['x-moneywave-csrf'] as string | undefined,csrf)
          || req.headers['content-type'] !== 'application/json') return reply(res,403,{error:'CHANGE_DENIED'});
        if((await options.integrations?.read())?.some(s=>s.state==='running'))return reply(res,409,{error:'INTEGRATION_BUSY'});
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
  // restart or deploy usually shows its charts at once. The timer does not keep the process alive.
  if(options.warmCapitalHistoryAfterMs!==undefined)server.once('listening',()=>{setTimeout(()=>{void capitalHistory().catch(()=>undefined);},options.warmCapitalHistoryAfterMs).unref();});
  return server;
}
