import {AccountStatements,backupBeforeStatement,STATEMENT_LIMIT} from './account-statements.ts';
import {PublicInvestmentReferences} from './investment-references.ts';
import {BrokerTrades} from './broker-trade-summary.ts';
import {LocalCitizenshipAdvice} from './citizenship-advice.ts';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { serialize, deserialize } from 'node:v8';
import { fileURLToPath } from 'node:url';
import { resolve,join,dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {PublicIndexQuotes} from './public-index-quotes.ts';
import { PublicCryptoCloses,PublicCryptoQuotes } from './crypto-market-quotes.ts';
import { PublicFxQuotes } from './public-fx-quotes.ts';

export function allowedCryptoCommand(message){
  return ['investmentReferencesRead','brokerTradesRead','citizenshipAdviceRead','cryptoQuotesRead','cryptoQuotesRefresh','cryptoClosesRefresh','cryptoRefreshBackup','fxQuotesRead','fxQuotesRefresh','indexQuotesRead','indexQuotesRefresh'].includes(message.method)&&message.sql===''&&Array.isArray(message.parameters)&&message.parameters.length===0;
}

export function allowedStatementCommand(message){
  if(message.sql!==''||!Array.isArray(message.parameters))return false;
  if(message.method==='statementProcess')return message.parameters.length===1&&typeof message.parameters[0]==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(message.parameters[0]);
  return ['statementsRead','statementProgress'].includes(message.method)?message.parameters.length===0:['statementSave','statementDetect'].includes(message.method)&&message.parameters.length===2&&typeof message.parameters[0]==='string'&&message.parameters[0].length<=4096&&Buffer.isBuffer(message.parameters[1])&&message.parameters[1].length<=STATEMENT_LIMIT;
}
export function allowedIntegrationCommand(message){
 if(message.sql!==''||!Array.isArray(message.parameters))return false;
 return message.method==='integrationsRead'?message.parameters.length===0:['integrationConnect','integrationStart','integrationCancel'].includes(message.method)&&message.parameters.length===1&&['monobank','privat-fop','privat-personal','wise','revolut','erste','zen','ibkr'].includes(message.parameters[0]);
}
/** RRF-07: the owner's report refresh is one fixed operation without SQL or parameters. */
export function allowedReportRefreshCommand(message){
 return message.method==='reportRefresh'&&message.sql===''&&Array.isArray(message.parameters)&&message.parameters.length===0;
}
export function allowedQuery(method,sql){
  if(typeof sql!=='string'||sql.length>100000)return false;
  if(method==='get'||method==='all')return /^\s*(SELECT|WITH)\b/i.test(sql);
  if(method==='run')return /^\s*(INSERT\s+INTO\s+workspace_history\b|UPDATE\s+workspace_state\b)/i.test(sql);
  return method==='exec'&&/^(BEGIN IMMEDIATE|COMMIT|ROLLBACK)$/i.test(sql.trim());
}
function run(file,args){return new Promise((resolve,reject)=>{
  const child=spawn(file,args,{stdio:['ignore','pipe','ignore']}),chunks=[];let size=0;
  child.stdout.on('data',chunk=>{size+=chunk.length;if(size<=65536)chunks.push(chunk);else child.kill();});
  child.once('error',reject);child.once('close',code=>{const value=Buffer.concat(chunks);for(const chunk of chunks)chunk.fill(0);if(code===0)resolve(value);else reject(new Error('COMMAND_FAILED'));});
});}
export async function supervise(config){
  const references=new PublicInvestmentReferences(resolve(config.dataRoot,'public-investment-references.json'));
  const advice=new LocalCitizenshipAdvice(resolve(config.dataRoot,'citizenship-advice.json'));
  const quotes=new PublicCryptoQuotes(resolve(config.dataRoot,'public-crypto-quotes.json')),closes=new PublicCryptoCloses();
  const indexQuotes=new PublicIndexQuotes(resolve(config.dataRoot,'public-index-quotes.json'));
  const fxQuotes=new PublicFxQuotes(resolve(config.dataRoot,'public-fx-quotes.json'));
  const sqlite=createRequire(import.meta.url)(config.driverEntry);
  const docker=args=>run('/opt/homebrew/bin/docker',['--context',config.context,...args]);
  let stopping=false,last='',lastColimaAttempt=0,attached;
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopping=true;attached?.kill('SIGTERM');});
  while(!stopping){
    let db;
    try{
      try{await docker(['info','--format','{{.ServerVersion}}']);}catch{
        if(Date.now()-lastColimaAttempt>60000){lastColimaAttempt=Date.now();await run('/opt/homebrew/bin/colima',['start']);}else throw new Error();
      }
      if((await docker(['inspect','--format','{{.State.Running}}',config.name])).toString().trim()!=='true')await docker(['start',config.name]);
      const key=await run(config.keychainHelper,['get',config.keychainService,'database-key']);
      const exec=sql=>new Promise((resolve,reject)=>db.exec(sql,error=>error?reject(error):resolve()));
      const query=(method,sql,params=[])=>new Promise((resolve,reject)=>{
        db[method](sql,params,function(error,value){if(error)reject(error);else resolve(method==='run'?{lastId:this.lastID,changes:this.changes}:value);});
      });
      const brokerTrades=new BrokerTrades((sql,params)=>query('get',sql,params));
      try{
        if(key.length!==32)throw new Error();
        db=await new Promise((resolve,reject)=>{const connection=new sqlite.Database(config.dataRoot+'/moneywave.db',sqlite.OPEN_READWRITE,error=>error?reject(error):resolve(connection));});
        await exec(`PRAGMA key = "x'${key.toString('hex')}'"`);
        await query('get','SELECT count(*) FROM sqlite_master');
        if(!(await query('get','PRAGMA cipher_version'))?.cipher_version)throw new Error();
        if((await query('get','PRAGMA user_version'))?.user_version!==config.schemaVersion)throw new Error();
        await exec('PRAGMA cipher_memory_security=ON; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000');
      }finally{key.fill(0);}
      const wrapper=(raw,path)=>({path,
        run:(sql,parameters=[])=>new Promise((resolve,reject)=>raw.run(sql,parameters,function(error){if(error)reject(error);else resolve({lastId:this.lastID,changes:this.changes});})),
        get:(sql,parameters=[])=>new Promise((resolve,reject)=>raw.get(sql,parameters,(error,value)=>error?reject(error):resolve(value))),
        all:(sql,parameters=[])=>new Promise((resolve,reject)=>raw.all(sql,parameters,(error,value)=>error?reject(error):resolve(value))),
        exec:sql=>new Promise((resolve,reject)=>raw.exec(sql,error=>error?reject(error):resolve())),
        close:()=>new Promise((resolve,reject)=>raw.close(error=>error?reject(error):resolve())),
        transaction:async operation=>{await new Promise((resolve,reject)=>raw.exec('BEGIN IMMEDIATE',error=>error?reject(error):resolve()));try{const result=await operation();await new Promise((resolve,reject)=>raw.exec('COMMIT',error=>error?reject(error):resolve()));return result;}catch(error){await new Promise(resolve=>raw.exec('ROLLBACK',resolve));throw error;}}
      });
      const hostDatabase=wrapper(db,join(config.dataRoot,'moneywave.db'));
      let processing=null,progress=null,hostTransaction=false,nearRefresh=null,reportRefresh=null;
      const processor=()=>import(join(dirname(fileURLToPath(import.meta.url)),'statement-processing.cjs'));
      const openWorker=async(path,key)=>{
        const raw=await new Promise((resolve,reject)=>{const connection=new sqlite.Database(path,sqlite.OPEN_READWRITE,error=>error?reject(error):resolve(connection));}),worker=wrapper(raw,path);
        try{
          await worker.exec(`PRAGMA key = "x'${key.toString('hex')}'"`);
          await worker.get('SELECT count(*) FROM sqlite_master');
          if((await worker.get('PRAGMA user_version'))?.user_version!==config.schemaVersion)throw new Error('STATEMENT_PROCESSING_FAILED');
          await worker.exec('PRAGMA cipher_memory_security=ON; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000');return worker;
        }catch(error){await worker.close();throw error;}
      };

      const statements=config.statementCopyDirectory?new AccountStatements({database:hostDatabase,copyDirectory:config.statementCopyDirectory,identify:async bytes=>{
        const {detectStatementAccount}=await import(join(dirname(fileURLToPath(import.meta.url)),'statement-account-detection.cjs'));
        const key=await run(config.keychainHelper,['get',config.keychainService,'database-key']);
        try{return await detectStatementAccount(hostDatabase,bytes,key);}finally{key.fill(0);}
      },backup:async()=>{
        const key=await run(config.keychainHelper,['get',config.keychainService,'database-key']);
        try{await backupBeforeStatement({database:hostDatabase,directory:join(config.dataRoot,'backups'),key,openDatabase:async(path,key)=>{
          const raw=await new Promise((resolve,reject)=>{const connection=new sqlite.Database(path,sqlite.OPEN_READWRITE,error=>error?reject(error):resolve(connection));}),checked=wrapper(raw,path);
          try{await checked.exec(`PRAGMA key = "x'${key.toString('hex')}'"`);await checked.get('SELECT count(*) FROM sqlite_master');return checked;}catch(error){await checked.close();throw error;}
        }});}finally{key.fill(0);}
      }}):null;
      const {createHostIntegrations,MacKeychainStore}=await import(join(dirname(fileURLToPath(import.meta.url)),'bank-integrations.cjs'));
      const integrations=statements?createHostIntegrations({database:hostDatabase,secrets:new MacKeychainStore({helperPath:config.keychainHelper,service:config.keychainService}),statements,directory:join(config.dataRoot,'runtime','bank-browser'),copyDirectory:config.statementCopyDirectory,openDatabase:openWorker,busy:()=>Boolean(processing)||hostTransaction||Boolean(reportRefresh)}):null;
      attached=spawn('/opt/homebrew/bin/docker',['--context',config.context,'attach','--sig-proxy=false',config.name],{stdio:['pipe','pipe','pipe']});
      attached.stderr.resume();attached.stdin.on('error',()=>{});
      const exited=new Promise(resolve=>{attached.once('error',resolve);attached.once('close',resolve);});
      const channel=attached;
      const send=value=>{if(!channel.stdin.destroyed&&!channel.stdin.writableEnded)channel.stdin.write(serialize(value).toString('base64')+'\n');};
      const lines=createInterface({input:attached.stdout});
      // Repeated readiness also covers attach during container initialization.
      const greeting=setInterval(()=>send({ready:true}),1000);send({ready:true});
      if(last!=='READY'){console.log('STAGE_DATABASE_CONNECTED');last='READY';}
      try{
        for await(const line of lines){
          if(line.length>16*1024*1024)throw new Error();
          const message=deserialize(Buffer.from(line,'base64'));
          if(!Number.isSafeInteger(message.id)||message.id<1)throw new Error();
          if(message.method==='ping'){send({id:message.id});continue;}
          if(allowedIntegrationCommand(message)){
            try{if(!integrations)throw new Error('INTEGRATION_UNAVAILABLE');const method={integrationsRead:'read',integrationConnect:'connect',integrationStart:'start',integrationCancel:'cancel'}[message.method];const value=await integrations[method](message.parameters[0]);send({id:message.id,value});}
            catch(error){send({id:message.id,error:/^INTEGRATION_[A-Z_]+$/.test(error.message??'')?error.message:'INTEGRATION_FAILED'});}
            continue;
          }
          if(allowedStatementCommand(message)){
            try{
              if(!statements)throw new Error('STATEMENTS_UNAVAILABLE');
              if(message.method==='statementProgress'){const value=processing?progress:await (await processor()).readStatementProgress(hostDatabase);send({id:message.id,value});continue;}
              if(message.method==='statementProcess'){
                if(processing||integrations?.busy||reportRefresh)throw new Error('STATEMENT_PROCESSING_BUSY');
                processing=(async()=>{
                  const key=await run(config.keychainHelper,['get',config.keychainService,'database-key']);let worker;
                  try{
                    worker=await openWorker(hostDatabase.path,key);
                    const value=await (await processor()).processStatement({database:worker,key,artifactId:message.parameters[0],onProgress:value=>{if(value.status==='running'){progress=value;send({id:message.id,progress:value});}},backup:()=>backupBeforeStatement({database:worker,directory:join(config.dataRoot,'backups'),key,openDatabase:openWorker})});
                    return value;
                  }finally{key.fill(0);await worker?.close();}
                })().then(value=>{processing=null;progress=value;send({id:message.id,value});},()=>{processing=null;send({id:message.id,error:'STATEMENT_PROCESSING_FAILED'});});
                continue;
              }
              if((processing||integrations?.busy||reportRefresh)&&message.method==='statementSave')throw new Error('STATEMENT_PROCESSING_BUSY');
              const value=message.method==='statementsRead'?await statements.read():message.method==='statementDetect'?await statements.detect(JSON.parse(message.parameters[0]),message.parameters[1]):await statements.save(JSON.parse(message.parameters[0]),message.parameters[1]);send({id:message.id,value});}
            catch(error){send({id:message.id,error:/^(STATEMENT_[A-Z_]+|STATEMENTS_UNAVAILABLE|REVISION_CONFLICT)$/.test(error.message??'')?error.message:'STATEMENT_SAVE_FAILED'});}
            finally{if(['statementSave','statementDetect'].includes(message.method))message.parameters[1].fill(0);}
            continue;
          }
          if(message.method==='nearLedgerRefresh'&&message.sql===''&&Array.isArray(message.parameters)&&message.parameters.length===0){
            // Public chain reads on its own connection; the account comes from the encrypted report, never from the caller.
            if(nearRefresh||reportRefresh||processing||integrations?.busy){send({id:message.id,error:'NEAR_REFRESH_BUSY'});continue;}
            nearRefresh=(async()=>{
              const key=await run(config.keychainHelper,['get',config.keychainService,'database-key']);let worker;
              try{
                worker=await openWorker(hostDatabase.path,key);
                const {refreshNearLedger}=await import(join(dirname(fileURLToPath(import.meta.url)),'near-ledger-refresh.cjs'));
                return await refreshNearLedger({database:worker,backup:()=>backupBeforeStatement({database:worker,directory:join(config.dataRoot,'backups'),key,openDatabase:openWorker}),deps:{onProgress:()=>send({id:message.id,progress:{status:'running'}})}});
              }finally{key.fill(0);await worker?.close();}
            })().then(value=>{nearRefresh=null;send({id:message.id,value});},error=>{nearRefresh=null;console.error(/^NEAR_[A-Z_]+$/.test(error?.message??'')?error.message:'NEAR_REFRESH_FAILED');send({id:message.id,error:'NEAR_REFRESH_FAILED'});});
            continue;
          }
          if(allowedReportRefreshCommand(message)){
            // RRF-07: rehearsal on a verified copy, then the live run, on the host's own connection; the key never leaves the host.
            if(reportRefresh||nearRefresh||processing||integrations?.busy||integrations?.jobs||hostTransaction){send({id:message.id,error:'REPORT_REFRESH_BUSY'});continue;}
            const job=join(dirname(fileURLToPath(import.meta.url)),'report-refresh-job.cjs');
            // The container's call deadline is two minutes; progress keeps it alive while the job works.
            const alive=setInterval(()=>send({id:message.id,progress:{status:'running'}}),10000);
            reportRefresh=(async()=>{
              const key=await run(config.keychainHelper,['get',config.keychainService,'database-key']);let worker;
              try{worker=await openWorker(hostDatabase.path,key);return await (await import(job)).refreshReportOnce({database:worker,key,openDatabase:openWorker});}
              finally{key.fill(0);await worker?.close();}
            })().then(value=>{clearInterval(alive);reportRefresh=null;integrations?.reportRefreshed();send({id:message.id,value});},async error=>{
              clearInterval(alive);reportRefresh=null;
              const codes=await import(job).catch(()=>null);
              console.error(codes?.reportRefreshLogCode(error)??'RRF_FAILED');send({id:message.id,error:codes?.reportRefreshErrorCode(error)??'REPORT_REFRESH_FAILED'});
            });
            continue;
          }
          if(allowedCryptoCommand(message)){
            if(message.method==='cryptoRefreshBackup'){
              try{
                if(processing||integrations?.busy||hostTransaction||reportRefresh)throw new Error('CRYPTO_BACKUP_BUSY');
                const key=await run(config.keychainHelper,['get',config.keychainService,'database-key']);
                try{await backupBeforeStatement({database:hostDatabase,directory:join(config.dataRoot,'backups'),key,openDatabase:openWorker});}finally{key.fill(0);}
                send({id:message.id,value:true});
              }catch{send({id:message.id,error:'CRYPTO_BACKUP_FAILED'});}
              continue;
            }
            // Fixed local source reads and public quote work never open a write transaction.
            // brokerTrades reads the private hash-bound PDF; public sources receive no financial payload.
            const source=message.method==='investmentReferencesRead'?references:message.method==='citizenshipAdviceRead'?advice:message.method==='brokerTradesRead'?brokerTrades:message.method.startsWith('index')?indexQuotes:message.method.startsWith('fx')?fxQuotes:message.method.startsWith('cryptoCloses')?closes:quotes;
            void source[message.method.endsWith('Read')?'read':'refresh']().then(value=>send({id:message.id,value}),()=>send({id:message.id,error:'PUBLIC_QUOTES_UNAVAILABLE'}));
            continue;
          }
          if(!allowedQuery(message.method,message.sql)||!Array.isArray(message.parameters)||message.parameters.some(p=>p!==null&&!Buffer.isBuffer(p)&&!['string','number'].includes(typeof p))){send({id:message.id,error:'STAGE_QUERY_DENIED'});continue;}
          if((processing||integrations?.busy||reportRefresh)&&['run','exec'].includes(message.method)){send({id:message.id,error:'STATEMENT_PROCESSING_BUSY'});continue;}
          const begins=message.method==='exec'&&message.sql.trim().toUpperCase()==='BEGIN IMMEDIATE';
          // Reserve before awaiting SQLite so an acquisition cannot begin its worker write inside an overlay transaction.
          const wasTransaction=hostTransaction;if(begins)hostTransaction=true;
          try{
            const read=message.method==='get'||message.method==='all';let value;
            if(read)await exec('PRAGMA query_only=ON');
            try{value=message.method==='exec'?await exec(message.sql):await query(message.method,message.sql,message.parameters);}finally{if(read)await exec('PRAGMA query_only=OFF');}
            if(message.method==='exec'&&/^(COMMIT|ROLLBACK)$/i.test(message.sql.trim()))hostTransaction=false;
            send({id:message.id,value});
          }catch(error){if(begins)hostTransaction=wasTransaction;send({id:message.id,error:/^SQLITE_[A-Z_]+$/.test(error.code??'')?error.code:'STAGE_QUERY_FAILED'});}
        }
      }finally{clearInterval(greeting);lines.close();attached.kill('SIGTERM');await exited;await integrations?.close();await processing;await nearRefresh;await reportRefresh;}
    }catch{if(last!=='WAITING'){console.error('STAGE_DATABASE_WAITING');last='WAITING';}}
    finally{if(db){await new Promise(resolve=>db.exec('ROLLBACK',()=>resolve()));await new Promise(resolve=>db.close(()=>resolve()));}attached=undefined;}
    if(!stopping)await delay(3000);
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const config=JSON.parse(await readFile(process.argv[2],'utf8'));
  await supervise(config);
}
