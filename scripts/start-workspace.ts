import {createHostIntegrations} from './bank-integrations';
import {PublicInvestmentReferences} from './investment-references';
import {LocalCitizenshipAdvice} from './citizenship-advice';
import {BrokerTrades} from './broker-trade-summary';
import { resolve } from 'node:path';
import { getDatabase,getSecretStore } from '../src/server/runtime/services';
import {openEncryptedDatabase} from '../src/server/db/database';
import {AccountStatements,backupBeforeStatement} from './account-statements';
import {processStatement,readStatementProgress} from './statement-processing';
import {refreshNearLedger} from './near-ledger-refresh';
import {refreshReportOnce,reportRefreshErrorCode,reportRefreshLogCode} from './report-refresh-job';
import {detectStatementAccount} from './statement-account-detection';
import { FinanceCenters } from '../src/server/read-model/finance-centers';
import { ledgerFingerprint, WorkspaceStore } from '../src/server/workspace/store';
import { createWorkspaceServer } from '../src/server/workspace/http';
import { CryptoStore } from '../src/server/workspace/crypto';
import {WorkspaceWavesReader} from '../src/server/workspace/waves';
import {PublicIndexQuotes} from './public-index-quotes';
import { PublicCryptoCloses,PublicCryptoQuotes } from './crypto-market-quotes';
import { PublicFxQuotes } from './public-fx-quotes';
import { dirname,join } from 'node:path';

const remoteOrigin = process.env.MONEYWAVE_TAILSCALE_ORIGIN;
const remoteLogin = process.env.MONEYWAVE_TAILSCALE_LOGIN;
if (Boolean(remoteOrigin) !== Boolean(remoteLogin)) throw new Error('TAILSCALE_CONFIG_INVALID');
const port = Number(process.env.MONEYWAVE_PORT ?? 43821);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT_INVALID');
const database = await getDatabase();
const store = new WorkspaceStore(database);
const backupCryptoRefresh=async()=>{
 const key=await getSecretStore().get('database-key');
 try{await backupBeforeStatement({database,directory:join(dirname(database.path),'backups'),key,openDatabase:openEncryptedDatabase});}finally{key.fill(0);}
};
const statements=new AccountStatements({database,copyDirectory:resolve('data/imports/uploads'),identify:async bytes=>{const key=await getSecretStore().get('database-key');try{return await detectStatementAccount(database,bytes,key);}finally{key.fill(0);}},backup:async()=>{const key=await getSecretStore().get('database-key');try{await backupBeforeStatement({database,directory:join(dirname(database.path),'backups'),key,openDatabase:openEncryptedDatabase});}finally{key.fill(0);}}});
const statementSource=Object.assign(statements,{processing:()=>readStatementProgress(database),process:async(artifactId:string,onProgress:Parameters<typeof processStatement>[0]['onProgress'])=>{
 const key=await getSecretStore().get('database-key');let worker;
 try{worker=await openEncryptedDatabase(database.path,key);const connection=worker;return await processStatement({database:worker,key,artifactId,onProgress,backup:()=>backupBeforeStatement({database:connection,directory:join(dirname(database.path),'backups'),key,openDatabase:openEncryptedDatabase})});}finally{key.fill(0);await worker?.close();}
}});
const integrations=createHostIntegrations({database,secrets:getSecretStore(),statements:statementSource,directory:resolve('data/runtime/bank-browser'),copyDirectory:resolve('data/imports/uploads'),openDatabase:openEncryptedDatabase,serialize:operation=>store.serialize(operation)});
const {report} = await store.read();
const sourceCurrent = report.ledgerDigest === await ledgerFingerprint(database);
const nearLedger={refresh:async()=>{
 const key=await getSecretStore().get('database-key');let worker;
 try{worker=await openEncryptedDatabase(database.path,key);const connection=worker;return await refreshNearLedger({database:connection,backup:()=>backupBeforeStatement({database:connection,directory:join(dirname(database.path),'backups'),key,openDatabase:openEncryptedDatabase})});}finally{key.fill(0);await worker?.close();}
}};
// RRF-07: the owner's click, on its own connection like the host's; a success answers the imports' refresh notice.
const reportRefresh={refresh:async()=>{
 const key=await getSecretStore().get('database-key');let worker;
 try{worker=await openEncryptedDatabase(database.path,key);const result=await refreshReportOnce({database:worker,key,openDatabase:openEncryptedDatabase});integrations.reportRefreshed();return result;}
 catch(error){console.error(reportRefreshLogCode(error));throw new Error(reportRefreshErrorCode(error));}
 finally{key.fill(0);await worker?.close();}
}};
const server = createWorkspaceServer({store,backupCryptoRefresh,nearLedger,reportRefresh,integrations,statements:statementSource,investmentReferences:new PublicInvestmentReferences(join(dirname(database.path),'public-investment-references.json')),citizenshipAdvice:new LocalCitizenshipAdvice(join(dirname(database.path),'citizenship-advice.json')),brokerTrades:new BrokerTrades((sql,params)=>database.get(sql,params)),centers:new FinanceCenters(database),warmCapitalHistoryAfterMs:60_000,waves:new WorkspaceWavesReader(database),crypto:new CryptoStore(database),indexQuotes:new PublicIndexQuotes(join(dirname(database.path),'public-index-quotes.json')),fxQuotes:new PublicFxQuotes(join(dirname(database.path),'public-fx-quotes.json')),cryptoQuotes:new PublicCryptoQuotes(join(dirname(database.path),'public-crypto-quotes.json')),cryptoCloses:new PublicCryptoCloses(),staticDirectory:resolve('src/web'),sourceCurrent,tailscale:remoteOrigin && remoteLogin ? {origin:remoteOrigin,login:remoteLogin} : undefined});
server.listen(port,'127.0.0.1',()=> console.log(`MoneyWave http://127.0.0.1:${port}/`));
server.on('error',async () => { console.error('WORKSPACE_LISTEN_FAILED'); await database.close(); process.exitCode=1; });
for (const signal of ['SIGINT','SIGTERM'] as const) process.on(signal,()=>server.close(async () => {await integrations.close();await database.close();process.exit(0);}));
