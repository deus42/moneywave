import type {IntegrationSource} from '../integrations/types';
import type {StatementProgress} from '../../../scripts/statement-processing';
import type {AccountStatementSource} from '../../../scripts/account-statements';
import type {InvestmentReferenceSource,InvestmentReferences} from '../../../scripts/investment-references';
import type {BrokerTradeSource,BrokerTradeSummary} from '../../../scripts/broker-trade-summary';
import type {CitizenshipAdvice,CitizenshipAdviceSource} from '../../../scripts/citizenship-advice';
import { serialize, deserialize } from 'node:v8';
import { createInterface } from 'node:readline';
import type { EncryptedDatabase, SqlParameter, RunResult } from './database';
import type { CryptoCloseSource,CryptoCloses,CryptoQuoteSource,CryptoQuotes } from '../../../scripts/crypto-market-quotes';
import type {NearLedgerSource} from '../../../scripts/near-ledger-refresh';
import type {ReportRefreshResult,ReportRefreshSource} from '../../../scripts/report-refresh-job';
import type {IndexQuoteSource,IndexQuotes,IndexRefresh} from '../../../scripts/public-index-quotes';
import type { FxQuoteSource,FxQuotes } from '../../../scripts/public-fx-quotes';

/** Docker attach is a local, unlogged pipe to the macOS SQLCipher owner. */
export async function connectHostDatabase():Promise<EncryptedDatabase&{backupCryptoRefresh:()=>Promise<void>;integrations:IntegrationSource;statements:AccountStatementSource;cryptoQuotes:CryptoQuoteSource;cryptoCloses:CryptoCloseSource;nearLedgerRefresh:NearLedgerSource;reportRefresh:ReportRefreshSource;fxQuotes:FxQuoteSource;indexQuotes:IndexQuoteSource;investmentReferences:InvestmentReferenceSource;citizenshipAdvice:CitizenshipAdviceSource;brokerTrades:BrokerTradeSource}>{
  const pending=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>;onProgress?:(progress:StatementProgress)=>void}>();let nextId=0,closed=false;
  let ready!:()=>void;const connected=new Promise<void>(resolve=>{ready=resolve;});
  const lines=createInterface({input:process.stdin});
  lines.on('line',line=>{
    if(line.length>16*1024*1024){process.exit(1);return;}
    try{
      const message=deserialize(Buffer.from(line,'base64'));
      if(message.ready===true){ready();return;}
      const request=pending.get(message.id);if(!request)return;if(message.progress){request.timer.refresh();request.onProgress?.(message.progress);return;}pending.delete(message.id);clearTimeout(request.timer);
      if(message.error)request.reject(Object.assign(new Error(/^(STATEMENT_[A-Z_]+|STATEMENTS_UNAVAILABLE|INTEGRATION_[A-Z_]+|REPORT_REFRESH_[A-Z]+|REVISION_CONFLICT)$/.test(message.error)?message.error:'HOST_DATABASE_QUERY_FAILED'),{code:message.error}));else request.resolve(message.value);
    }catch{console.error('STAGE_DATABASE_PROTOCOL_FAILED');process.exit(1);}
  });
  function call(method:string,sql='',parameters:readonly SqlParameter[]=[],onProgress?:(progress:StatementProgress)=>void):Promise<unknown>{
    if(closed)return Promise.reject(new Error('DB_CLOSED'));
    const id=++nextId;
    return new Promise((resolve,reject)=>{
      // The host answers strictly in order, so under heavy machine load a live host can take well over 15 s to reach a
      // query. The deadline only has to catch a dead host, which the 5 s heartbeat still does within it.
      const timer=setTimeout(()=>{pending.delete(id);reject(new Error('HOST_DATABASE_TIMEOUT'));console.error('STAGE_DATABASE_DISCONNECTED');process.exit(1);},120_000);
      pending.set(id,{resolve,reject,timer,onProgress});process.stdout.write(serialize({id,method,sql,parameters}).toString('base64')+'\n');
    });
  }
  await connected;
  const heartbeat=setInterval(()=>{void call('ping').catch(()=>undefined);},5000);heartbeat.unref();
  const database:EncryptedDatabase&{backupCryptoRefresh:()=>Promise<void>;integrations:IntegrationSource;statements:AccountStatementSource;cryptoQuotes:CryptoQuoteSource;cryptoCloses:CryptoCloseSource;nearLedgerRefresh:NearLedgerSource;reportRefresh:ReportRefreshSource;fxQuotes:FxQuoteSource;indexQuotes:IndexQuoteSource;investmentReferences:InvestmentReferenceSource;citizenshipAdvice:CitizenshipAdviceSource;brokerTrades:BrokerTradeSource}={
    backupCryptoRefresh:async()=>{await call('cryptoRefreshBackup');},
    integrations:{read:()=>call('integrationsRead') as ReturnType<IntegrationSource['read']>,connect:async id=>{await call('integrationConnect','',[id]);},start:async id=>{await call('integrationStart','',[id]);},cancel:async id=>{await call('integrationCancel','',[id]);}},
    statements:{process:(artifactId,onProgress)=>call('statementProcess','',[artifactId],onProgress) as Promise<StatementProgress>,processing:()=>call('statementProgress') as Promise<StatementProgress|null>,read:()=>call('statementsRead') as ReturnType<AccountStatementSource['read']>,detect:(input,bytes)=>call('statementDetect','',[JSON.stringify(input),bytes]) as ReturnType<AccountStatementSource['detect']>,save:(input,bytes)=>call('statementSave','',[JSON.stringify(input),bytes]) as ReturnType<AccountStatementSource['save']>},
    investmentReferences:{read:()=>call('investmentReferencesRead') as Promise<InvestmentReferences|null>},
    brokerTrades:{read:()=>call('brokerTradesRead') as Promise<BrokerTradeSummary|null>},
    citizenshipAdvice:{read:()=>call('citizenshipAdviceRead') as Promise<CitizenshipAdvice|null>},
    indexQuotes:{read:()=>call('indexQuotesRead') as Promise<IndexQuotes|null>,refresh:()=>call('indexQuotesRefresh') as Promise<IndexRefresh>},
    fxQuotes:{read:()=>call('fxQuotesRead') as Promise<FxQuotes|null>,refresh:()=>call('fxQuotesRefresh') as Promise<FxQuotes>},
    cryptoQuotes:{read:()=>call('cryptoQuotesRead') as Promise<CryptoQuotes|null>,refresh:()=>call('cryptoQuotesRefresh') as Promise<CryptoQuotes>},
    cryptoCloses:{refresh:()=>call('cryptoClosesRefresh') as Promise<CryptoCloses>},
    nearLedgerRefresh:{refresh:()=>call('nearLedgerRefresh') as ReturnType<NearLedgerSource['refresh']>},
    reportRefresh:{refresh:()=>call('reportRefresh') as Promise<ReportRefreshResult>},
    path:'host:moneywave.db',
    run:(sql,parameters)=>call('run',sql,parameters) as Promise<RunResult>,
    get:<T>(sql:string,parameters?:readonly SqlParameter[])=>call('get',sql,parameters) as Promise<T|undefined>,
    all:<T>(sql:string,parameters?:readonly SqlParameter[])=>call('all',sql,parameters) as Promise<T[]>,
    exec:async sql=>{await call('exec',sql);},
    transaction:async operation=>{await database.exec('BEGIN IMMEDIATE');try{const result=await operation();await database.exec('COMMIT');return result;}catch(error){await database.exec('ROLLBACK').catch(()=>undefined);throw error;}},
    close:async()=>{closed=true;clearInterval(heartbeat);lines.close();},
  };
  return database;
}
