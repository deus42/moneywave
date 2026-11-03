import { spawn, type ChildProcess } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { mkdir, readFile,readdir,rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

export async function stopBroker(child:ChildProcess){
  if(child.exitCode!==null||child.signalCode!==null)return;
  await new Promise<void>(resolve=>{const timer=setTimeout(()=>child.kill('SIGKILL'),5000);child.once('close',()=>{clearTimeout(timer);resolve();});child.kill('SIGTERM');});
}
export async function verifyStageChannel(input:{image:string;context:string;root:string;driverEntry:string;supervisorPath:string}){
  const {openEncryptedDatabase}=await import('../src/server/db/database');
  const {applyMigrations,CURRENT_SCHEMA_VERSION}=await import('../src/server/db/migrations');
  const {ledgerFingerprint,WorkspaceStore}=await import('../src/server/workspace/store');
  const {reportSchema}=await import('../src/server/workspace/model');
  const {deriveIdentifierHmacKey}=await import('../src/server/secrets/key-derivation');
  const {hmacIdentifier}=await import('../src/domain/privacy');
  const {ERSTE_HEADERS}=await import('../src/server/import/erste');
  const name='moneywave-channel-'+randomUUID().slice(0,8),directory=join(input.root,'channel-checks',name);
  await mkdir(directory,{recursive:true,mode:0o700});
  const database=await openEncryptedDatabase(join(directory,'moneywave.db'),Buffer.alloc(32,73));
  let broker:ChildProcess|undefined,created=false;
  const run=(args:string[])=>new Promise<string>((resolve,reject)=>{
    const child=spawn('/opt/homebrew/bin/docker',['--context',input.context,...args],{stdio:['ignore','pipe','pipe']});let output='',diagnostic='';child.stdout.on('data',chunk=>output+=chunk.toString());child.stderr.on('data',chunk=>{diagnostic=(diagnostic+chunk.toString()).slice(-1500);});child.on('error',reject);child.on('close',code=>{if(code===0)resolve(output.trim());else reject(new Error(`STAGE_SYNTHETIC_COMMAND_FAILED ${args[0]}: ${diagnostic.trim()}`));});
  });
  const origin='https://synthetic.example.ts.net',identity={Host:'synthetic.example.ts.net','Tailscale-User-Login':'synthetic@example.invalid'};
  let port=0;
  function call(path:string,headers:Record<string,string>={},body?:unknown){return new Promise<{status:number;body:string;cookie:string}>((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,path,method:body?'POST':'GET',headers:{...identity,...headers}},res=>{let text='';res.on('data',chunk=>text+=chunk.toString());res.on('end',()=>resolve({status:res.statusCode??0,body:text,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}));});req.setTimeout(30000,()=>req.destroy());req.on('error',reject);req.end(Buffer.isBuffer(body)?body:body?JSON.stringify(body):undefined);
  });}
  async function ready(){for(let i=0;i<30;i++){if((await call('/healthz').catch(()=>null))?.status===200)return;await delay(1000);}throw new Error('STAGE_SYNTHETIC_NOT_READY');}
  try{
    await applyMigrations(database);
    await database.run("INSERT INTO providers(id,code,display_name) VALUES('provider-synthetic','synthetic','Synthetic')");
    await database.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES('synthetic-account','provider-synthetic','PERSONAL','current','EUR','SYNTHETIC account')");
    await database.run("INSERT INTO providers(id,code,display_name) VALUES('provider-erste','erste','SYNTHETIC Erste')");
    const identifierKey=deriveIdentifierHmacKey(Buffer.alloc(32,73));
    try{
      await database.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('synthetic-erste','provider-erste','PERSONAL','current','EUR','SYNTHETIC Erste',?)",[hmacIdentifier('HR1210010051863000160',identifierKey)]);
      await database.run("INSERT INTO providers(id,code,display_name) VALUES('provider-privatbank','privatbank','SYNTHETIC PrivatBank')");
      for(const id of ['synthetic-card-a','synthetic-card-b']){
        await database.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'provider-privatbank','PERSONAL','current','UAH',?)",[id,id]);
        await database.run("INSERT INTO account_instruments(id,account_id,instrument_kind,identifier_hmac,masked_display) VALUES(?,?,'card',?,'SYNTHETIC')",[id,id,hmacIdentifier(id,identifierKey)]);
      }
    }finally{identifierKey.fill(0);}
    const store=new WorkspaceStore(database),fingerprint=await ledgerFingerprint(database);
    await store.seed(reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-01-31',generatedAt:'2090-02-01'},ledgerDigest:fingerprint,sources:[],rows:[],months:[{month:'2090-01',income:10000,tax:0,bank:0,fx:0,netSpending:0,grossSpending:0,partial:false}],plan:{SYNTHETIC:1000},collections:[]}));
    const helper=join(directory,'synthetic-helper');await writeFile(helper,`#!${process.execPath}\nprocess.stdout.write(Buffer.alloc(32,73));\n`,{mode:0o700});
    const config=join(directory,'config.json');await writeFile(config,JSON.stringify({context:input.context,name,dataRoot:directory,statementCopyDirectory:join(directory,'uploads'),keychainHelper:helper,keychainService:'synthetic',driverEntry:input.driverEntry,schemaVersion:CURRENT_SCHEMA_VERSION}),{mode:0o600});
    await run(['run','-di','--name',name,'--network','moneywave-stage','--publish','127.0.0.1::43822','--log-driver','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--tmpfs','/tmp:rw,noexec,nosuid,size=64m,mode=1777','--env',`MONEYWAVE_TAILSCALE_ORIGIN=${origin}`,'--env',`MONEYWAVE_TAILSCALE_LOGIN=${identity['Tailscale-User-Login']}`,'--env','MONEYWAVE_PROXY_ADDRESS=172.30.87.1',input.image]);created=true;
    port=Number(await run(['inspect','--format','{{(index (index .NetworkSettings.Ports "43822/tcp") 0).HostPort}}',name]));
    broker=spawn(process.execPath,[input.supervisorPath,config],{stdio:['ignore','ignore','ignore']});await ready();
    await run(['exec',name,'node','scripts/stage-health.mjs']);
    const landing=await call('/'),workspace=JSON.parse((await call('/api/workspace',{Cookie:landing.cookie})).body);
    const headers={Cookie:landing.cookie,Origin:origin,'Content-Type':'application/json','X-Moneywave-Csrf':workspace.csrf};
    const integrations=await call('/api/account-integrations',{Cookie:landing.cookie});
    if(integrations.status!==200||JSON.parse(integrations.body).integrations.length!==8||/token|queryId|database-key/u.test(integrations.body))throw new Error('STAGE_INTEGRATIONS_READ_FAILED');
    if((await call('/api/account-integrations/start',headers,{id:'monobank',url:'https://synthetic.invalid'})).status!==400)throw new Error('STAGE_INTEGRATIONS_SCOPE_FAILED');
    // The synthetic helper returns database-key bytes, deliberately invalid as provider configuration.
    // This exercises background host dispatch without contacting a bank or changing financial records.
    if((await call('/api/account-integrations/start',headers,{id:'monobank'})).status!==202)throw new Error('STAGE_INTEGRATIONS_START_FAILED');
    let integrationFailed=false;
    for(let attempt=0;attempt<30;attempt++){
      const result=JSON.parse((await call('/api/account-integrations',{Cookie:landing.cookie})).body).integrations.find((s:{id:string})=>s.id==='monobank');
      if(result.state==='failed'){integrationFailed=result.code==='INTEGRATION_FAILED'&&result.files===0;break;}await delay(100);
    }
    if(!integrationFailed)throw new Error('STAGE_INTEGRATIONS_ERROR_FAILED');
    if((await call('/api/change',headers,{action:'budget',revision:0,category:'SYNTHETIC',from:'2090-01',amount:4200})).status!==200)throw new Error('STAGE_SYNTHETIC_WRITE_FAILED');
    if((await store.read()).state.budgets.find(b=>b.category==='SYNTHETIC')?.amount!==4200)throw new Error('STAGE_HOST_READBACK_FAILED');
    await database.exec('BEGIN IMMEDIATE');
    try{if((await call('/api/change',headers,{action:'budget',revision:1,category:'SYNTHETIC',from:'2090-01',amount:9900})).status!==400)throw new Error('STAGE_NATIVE_LOCK_FAILED');}finally{await database.exec('ROLLBACK');}
    if((await store.read()).revision!==1)throw new Error('STAGE_FAILED_WRITE_PERSISTED');
    await store.mutate({action:'budget',revision:1,category:'SYNTHETIC',from:'2090-01',amount:4300});
    const statement=Buffer.from(['Promet po racunu HR1210010051863000160 Valuta EUR',ERSTE_HEADERS.join(';'),'1;01.01.2001;01.01.2001;SYNTHETIC deposit;;;100,00;100,00;;;;;SYNTH-1'].join('\n'));
    const uploadHeaders={...headers,'Content-Type':'application/octet-stream','X-Moneywave-Statement':encodeURIComponent(JSON.stringify({accountId:'synthetic-account',filename:'SYNTHETIC.csv',revision:2}))};
    const identified=await call('/api/account-statements/detect',uploadHeaders,Buffer.from(['Promet po racunu HR1210010051863000160 Valuta EUR',ERSTE_HEADERS.join(';'),'1;01.01.2001;01.01.2001;SYNTHETIC deposit;;;100,00;100,00;;;;;SYNTH-1'].join('\n')));
    if(identified.status!==200||JSON.parse(identified.body).accountId!=='synthetic-erste'||JSON.parse(identified.body).basis!=='identifier')throw new Error('STAGE_SYNTHETIC_DETECTION_FAILED');
    if((await store.read()).revision!==2||(await database.all('SELECT id FROM import_artifacts')).length)throw new Error('STAGE_DETECTION_MUTATED_STORAGE');
    const uploaded=await call('/api/account-statements',uploadHeaders,statement);
    if(uploaded.status!==200){const code=JSON.parse(uploaded.body).error;throw new Error(`STAGE_SYNTHETIC_STATEMENT_SAVE_FAILED ${uploaded.status} ${/^[A-Z_]+$/.test(code)?code:'UNKNOWN'}`);}
    const receipt=JSON.parse(uploaded.body).receipt;
    async function processed(){
      for(let n=0;n<100;n++){
        const progress=JSON.parse((await call('/api/account-statements/progress',{Cookie:landing.cookie})).body).processing;
        if(progress?.status==='complete')return progress;
        if(progress&&progress.status!=='running')throw new Error(`STAGE_PROCESSING_FAILED ${progress.error??'UNKNOWN'}`);
        await delay(100);
      }
      throw new Error('STAGE_PROCESSING_TIMEOUT');
    }
    const first=await processed();if(first.created!==1||first.completed!==1||first.total!==1)throw new Error('STAGE_PROCESSING_COUNTS_FAILED');

    if(receipt.accountId!=='synthetic-erste')throw new Error('STAGE_CALLER_SELECTION_TRUSTED');
    const secured=await database.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE id=?',[receipt.artifactId]);
    if(!secured?.bytes.equals(statement)||!(await readFile(join(directory,'uploads',receipt.sha256+'.csv'))).equals(statement)||createHash('sha256').update(statement).digest('hex')!==receipt.sha256)throw new Error('STAGE_SYNTHETIC_STATEMENT_READBACK_FAILED');
    if(!JSON.parse((await call('/api/account-statements',uploadHeaders,statement)).body).duplicate)throw new Error('STAGE_SYNTHETIC_STATEMENT_DUPLICATE_FAILED');
    await processed();
    const unknown=await call('/api/account-statements',uploadHeaders,Buffer.from('SYNTHETIC UNKNOWN'));
    if(JSON.parse(unknown.body).error!=='STATEMENT_ACCOUNT_UNRECOGNIZED')throw new Error('STAGE_STATEMENT_UNKNOWN_FEEDBACK_FAILED');
    const repeated=JSON.parse((await call('/api/account-statements/detect',uploadHeaders,statement)).body);
    if(repeated.accountId!=='synthetic-erste'||repeated.basis!=='imported_file')throw new Error('STAGE_SYNTHETIC_PREVIOUS_DETECTION_FAILED');
    const XLSX=await import('xlsx'),book=XLSX.utils.book_new();
    const multiRows=[['Дата','Категорія','Картка','Опис операції','Сума в валюті картки','Валюта картки','Сума в валюті транзакції','Валюта транзакції','Залишок на кінець періоду','Валюта залишку'],...['synthetic-card-a','synthetic-card-b'].map(id=>['01.01.2001 10:00:00','SYNTHETIC',id,'SYNTHETIC',1,'UAH',1,'UAH',1,'UAH'])];
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(multiRows),'Synthetic statement');
    const multi=Buffer.from(XLSX.write(book,{bookType:'xlsx',type:'buffer'}));
    const multiHeaders={...uploadHeaders,'X-Moneywave-Statement':encodeURIComponent(JSON.stringify({filename:'SYNTHETIC-MULTI.xlsx',revision:(await store.read()).revision}))};
    const multiResult=await call('/api/account-statements',multiHeaders,multi),multiReceipt=JSON.parse(multiResult.body).receipt;
    if(multiResult.status!==200||JSON.stringify(multiReceipt?.accountIds)!==JSON.stringify(['synthetic-card-a','synthetic-card-b']))throw new Error(`STAGE_MULTI_ACCOUNT_DETECTION_FAILED ${multiResult.status} ${JSON.parse(multiResult.body).error??'ACCOUNT_SET_MISMATCH'}`);
    const second=await processed();if(second.created!==2||second.total!==2)throw new Error('STAGE_MULTI_PROCESSING_COUNTS_FAILED');
    if(!(await readFile(join(directory,'uploads',multiReceipt.sha256+'.xlsx'))).equals(multi))throw new Error('STAGE_MULTI_ACCOUNT_COPY_FAILED');
    const multiArtifact=await database.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE id=?',[multiReceipt.artifactId]);
    if(!multiArtifact?.bytes.equals(multi)||!JSON.parse((await call('/api/account-statements',multiHeaders,multi)).body).duplicate)throw new Error('STAGE_MULTI_ACCOUNT_READBACK_FAILED');
    await processed();
    // Independently synthetic public evidence keeps this check offline while exercising the native backup gate.
    const {CRYPTO_QUOTE_URL}=await import('./crypto-market-quotes');
    // A settled timestamp avoids millisecond host/VM clock skew while remaining inside the 30s cache window.
    const quote={capturedAt:new Date(Date.now()-5000).toISOString(),sourceUrl:CRYPTO_QUOTE_URL,evidenceSha256:'c'.repeat(64),prices:{NEARUSDT:'3',ETHUSDT:'2500',EURUSDT:'1.25'}};
    await writeFile(join(directory,'public-crypto-quotes.json'),JSON.stringify(quote),{mode:0o600});
    const quoteBefore=await store.read(),backupCount=(await readdir(join(directory,'backups'))).length;
    // A slow host may answer 202 first (MW-055); the next POST collects the same job.
    const refreshCall=async()=>{for(;;){const answer=await call('/api/crypto/refresh',headers,{});if(answer.status!==202)return answer;await new Promise(resolve=>setTimeout(resolve,1000));}};
    const refreshed=await refreshCall();
    if(refreshed.status!==200||JSON.stringify((await store.cryptoQuotes())[0])!==JSON.stringify(quote))throw new Error('STAGE_CRYPTO_PERSISTENCE_FAILED');
    if((await store.read()).revision!==quoteBefore.revision+1||JSON.stringify((await store.read()).state)!==JSON.stringify(quoteBefore.state)||(await store.read()).digest!==quoteBefore.digest)throw new Error('STAGE_CRYPTO_OVERLAY_CHANGED');
    if((await readdir(join(directory,'backups'))).length!==backupCount+1)throw new Error('STAGE_CRYPTO_BACKUP_FAILED');
    if((await refreshCall()).status!==200||(await store.read()).revision!==quoteBefore.revision+1)throw new Error('STAGE_CRYPTO_IDEMPOTENCE_FAILED');
    await rm(join(directory,'public-crypto-quotes.json'));
    const committedRevision=(await store.read()).revision,committedFingerprint=await ledgerFingerprint(database);
    if((await database.all('SELECT id FROM ledger_entries')).length!==3)throw new Error('STAGE_PROCESSING_DUPLICATED_LEDGER');
    await run(['restart',name]);
    port=Number(await run(['inspect','--format','{{(index (index .NetworkSettings.Ports "43822/tcp") 0).HostPort}}',name]));
    await ready();
    const renewed=await call('/'),after=JSON.parse((await call('/api/workspace',{Cookie:renewed.cookie})).body);
    if(after.revision!==committedRevision||after.state.budgets.find((b:{category:string;amount:number})=>b.category==='SYNTHETIC')?.amount!==4300)throw new Error('STAGE_RESTART_READBACK_FAILED');
    const cryptoPeriod=JSON.parse((await call('/api/period?period=all',{Cookie:renewed.cookie})).body);
    if(cryptoPeriod.cryptoQuoteTime!==quote.capturedAt)throw new Error('STAGE_CRYPTO_RESTART_READBACK_FAILED');
    const accounts=JSON.parse((await call('/api/accounts',{Cookie:renewed.cookie})).body);
    if(accounts.accounts.find((a:{id:string})=>a.id==='synthetic-erste')?.upload?.sha256!==receipt.sha256)throw new Error('STAGE_STATEMENT_RESTART_READBACK_FAILED');
    if(accounts.accounts.filter((a:{upload?:{artifactId:string}})=>a.upload?.artifactId===multiReceipt.artifactId).length!==2)throw new Error('STAGE_MULTI_ACCOUNT_RECEIPT_FAILED');
    if(await ledgerFingerprint(database)!==committedFingerprint)throw new Error('STAGE_SYNTHETIC_LEDGER_CHANGED');
    if(accounts.accounts.find((a:{id:string})=>a.id==='synthetic-erste')?.dataThrough!=='2001-01-01')throw new Error('STAGE_ACCOUNT_DATE_NOT_REFRESHED');
    const resumed=JSON.parse((await call('/api/account-statements/progress',{Cookie:renewed.cookie})).body).processing;
    if(resumed?.status!=='complete')throw new Error('STAGE_PROGRESS_RESTART_FAILED');
    // RRF-07: the imports above left the report stale; the fixed operation reaches the host job and answers with a fixed outcome.
    if(!JSON.parse((await call('/api/report-refresh',{Cookie:renewed.cookie})).body).required)throw new Error('STAGE_REPORT_STALE_FAILED');
    const reportHeaders={Cookie:renewed.cookie,Origin:origin,'Content-Type':'application/json','X-Moneywave-Csrf':after.csrf};
    let report=await call('/api/report-refresh',reportHeaders,{});
    for(let n=0;report.status===202&&n<120;n++){await delay(1000);report=await call('/api/report-refresh',reportHeaders,{});}
    if(report.status!==200&&!/^\{"error":"REPORT_REFRESH_(RATES|REVIEW|CONFLICT)"\}$/u.test(report.body))throw new Error(`STAGE_REPORT_REFRESH_FAILED ${report.status} ${report.body.slice(0,80)}`);
    if(report.status===200&&JSON.parse((await call('/api/report-refresh',{Cookie:renewed.cookie})).body).required)throw new Error('STAGE_REPORT_STALE_NOT_CLEARED');
  }finally{if(broker)await stopBroker(broker);if(created){await run(['stop',name]);await run(['rm',name]);}await database.close();await rm(directory,{recursive:true,force:true});}
}
