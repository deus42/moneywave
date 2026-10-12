import {createServer,type Server} from 'node:http';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {execFile} from 'node:child_process';
import type {SecretStore} from '../secrets/keychain-store';
import {providers,type IntegrationId} from './types';
import {ACQUISITION_LIMIT,type ApiCredentials} from './api';

export const credentialAccount=(id:IntegrationId)=>'integration:'+id;
const equal=(a:unknown,b:string)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function validateCredentials(id:IntegrationId,input:ApiCredentials):ApiCredentials{
 if(providers[id].mode!=='api'||typeof input.token!=='string'||input.token.length<10||input.token.length>4096||/[\s\x00-\x1f\x7f]/u.test(input.token)||id==='ibkr'&&!/^\d{1,30}$/u.test(input.queryId??''))throw new Error('INTEGRATION_CONFIG_INVALID');
 return {token:input.token,...(id==='ibkr'?{queryId:input.queryId}:{})};
}
export const openNativeUrl=(url?:string):Promise<void>=>new Promise((resolve,reject)=>{execFile('/usr/bin/open',[...(url?[]:['-g']),'-b','com.brave.Browser',...(url?[url]:[])],{timeout:10_000},error=>error?reject(new Error('INTEGRATION_WINDOW_FAILED')):resolve());});
const fileMode=(id:IntegrationId)=>providers[id].mode!=='api';
function exportForm(id:IntegrationId,csrf:string,nonce:string){
 const link=providers[id].mode==='browser'?`<a class="bank-link" href="${providers[id].url}" target="_blank" rel="noopener noreferrer">Відкрити банк у Brave <span aria-hidden="true">↗</span></a>`:'';
 return `${link}<p>${id==='zen'?'Експортуй CSV у застосунку ZEN':'Вивантаж виписку з банку'} та обери файли тут.</p><label class="file-action">Обрати виписки<input id="file" type="file" multiple aria-label="Обрати виписки" accept=".csv,.xls,.xlsx,.pdf"></label><progress id="progress" aria-label="Імпорт виписок" hidden></progress><p id="result" role="status"></p><script nonce="${nonce}">
document.querySelector('#file').addEventListener('change',async e=>{
 const files=Array.from(e.target.files);if(!files.length)return;
 const r=document.querySelector('#result'),p=document.querySelector('#progress');
 if(files.length>20||files.some(f=>!f.size||f.size>${ACQUISITION_LIMIT}||!/[.](csv|xls|xlsx|pdf)$/i.test(f.name))){r.textContent='Обери до 20 виписок CSV, XLS, XLSX або PDF, кожна до 8 МБ.';e.target.value='';return;}
 e.target.disabled=true;p.hidden=false;p.removeAttribute('value');let completed=0;r.textContent='Перевіряю та імпортую виписку 1 з '+files.length+'…';
 try{
  for(const file of files){r.textContent='Перевіряю та імпортую виписку '+(completed+1)+' з '+files.length+'…';const response=await fetch('/file',{method:'POST',headers:{'X-Moneywave-Csrf':'${csrf}','X-Moneywave-Filename':encodeURIComponent(file.name),'Content-Type':'application/octet-stream'},body:file});if(!response.ok)throw new Error();completed++;}
  const response=await fetch('/finish',{method:'POST',headers:{'X-Moneywave-Csrf':'${csrf}'}});if(!response.ok)throw new Error();
  p.max=files.length;p.value=completed;r.textContent='Готово. Рахунки оновлено. Можна закрити вікно.';
 }catch{p.hidden=true;r.textContent='Не вдалося завершити імпорт. Перевір виписки й обери файли знову.';e.target.disabled=false;}
 e.target.value='';
});</script>`;
}
export async function localIntegrationSetup(input:{id:IntegrationId;secrets:SecretStore;signal:AbortSignal;open?:(url:string)=>Promise<void>;consume?:(filename:string,bytes:Buffer)=>Promise<void>}):Promise<void>{
 input.signal.throwIfAborted();
 const session=randomBytes(32).toString('hex'),csrf=randomBytes(32).toString('hex'),nonce=randomBytes(18).toString('base64'),cookieName='mw-integration-'+session;let origin='';let settled=false;let server:Server;let handling=false,pendingFinish=false,pendingError:Error|undefined;const acceptedFiles=new Set<string>();
 const result=new Promise<void>((resolve,reject)=>{
  const finish=(error?:Error)=>{if(settled)return;if(handling){pendingFinish=true;pendingError=error??pendingError;return;}settled=true;server.close();if(error)reject(error);else resolve();};
  const html=()=>`<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${providers[input.id].name} — MoneyWave</title><style nonce="${nonce}">*{box-sizing:border-box}body{font:15px/1.5 system-ui;max-width:560px;margin:10vh auto;padding:32px;color:#18362d;background:#f8faf9}h1{font-size:28px;letter-spacing:-.8px;line-height:1.2;margin:0 0 28px}label{display:block;margin:16px 0}input{width:100%;padding:12px;border:1px solid #d4ddd8;border-radius:8px;font:inherit;background:#fff;color:inherit}button,.file-action{padding:12px 18px;border:1px solid #0b765f;border-radius:9px;background:#0b765f;color:#fff;font:600 14px/20px system-ui;cursor:pointer}.bank-link{display:inline-flex;align-items:center;gap:12px;padding:10px 14px;border:1px solid #d4ddd8;border-radius:8px;color:#0b765f;text-decoration:none;font-weight:600;background:#fff}.bank-link:hover{background:#eef4f1}.file-action{position:relative;display:inline-flex;align-items:center;margin:12px 0 0}.file-action input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}.file-action:has(input:disabled){opacity:.55;cursor:wait}button:focus-visible,.bank-link:focus-visible,.file-action:focus-within{outline:2px solid #0b765f;outline-offset:3px}p{color:#65776e;line-height:1.6}progress{display:block;width:100%;height:5px;margin:24px 0 12px;accent-color:#0b765f}progress[hidden]{display:none}progress::-webkit-progress-bar{background:#dce5df;border-radius:4px}progress::-webkit-progress-value{background:#0b765f;border-radius:4px}#result{font-size:14px}@media(max-width:600px){body{margin:5vh auto;padding:24px}}</style><h1>${providers[input.id].name}</h1>${fileMode(input.id)?exportForm(input.id,csrf,nonce):`<p>Токен зберігається в Keychain на цьому Mac.</p>${input.id==='privat-fop'?'<p>У налаштуваннях Автоклієнта залиш лише отримання балансів і транзакцій.</p>':''}<a class="bank-link" href="${providers[input.id].url}" target="_blank" rel="noopener noreferrer">Відкрити банк</a><form method="post" action="/credentials"><input type="hidden" name="csrf" value="${csrf}"><label>API-токен<input name="token" type="password" autocomplete="off" required maxlength="4096"></label>${input.id==='ibkr'?'<p>Activity Flex Query: XML, Account Information (Account ID, Currency) і всі поля Net Asset Value (NAV) in Base. Діапазон — Last 30 Calendar Days; дати — yyyyMMdd. Підтримуються USD, cash, stock, bonds; інші компоненти мають бути явно нульовими.</p><label>Flex Query ID<input name="queryId" inputmode="numeric" autocomplete="off" required pattern="[0-9]{1,30}"></label>':''}<button>Підключити</button></form>`}</html>`;
  server=createServer(async(req,res)=>{
   // Native form POSTs need their real Origin; external navigation must not receive the setup URL.
   res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',`default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`);
   const respond=(status:number,body:string)=>{res.writeHead(status,{'Content-Type':'text/html;charset=utf-8'});res.end(body);};
   if(req.headers.host!==new URL(origin).host||req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'&&req.headers['sec-fetch-site']!=='none')return respond(403,'Доступ заборонено.');
   if(req.method==='GET'&&req.url==='/'+session){res.setHeader('Set-Cookie',`${cookieName}=${session}; HttpOnly; SameSite=Strict; Path=/`);return respond(200,html());}
   const cookie=req.headers.cookie?.split(';').some(value=>equal(value.trim(),`${cookieName}=${session}`));
   if(req.method!=='POST'||!cookie||req.headers.origin!==origin)return respond(403,'Доступ заборонено.');
   if(settled||pendingFinish||handling)return respond(409,'Імпорт ще працює.');
   handling=true;
   const chunks:Buffer[]=[];let length=0;let bytes:Buffer|undefined;
   try{
    const file=req.url==='/file'&&fileMode(input.id),limit=file?ACQUISITION_LIMIT:8192;
    for await(const part of req){const chunk=Buffer.from(part);length+=chunk.length;if(length>limit){chunk.fill(0);throw new Error('INTEGRATION_INPUT_TOO_LARGE');}chunks.push(chunk);}bytes=Buffer.concat(chunks);
    if(file){if(req.headers['content-type']!=='application/octet-stream'||!equal(req.headers['x-moneywave-csrf'],csrf)||typeof req.headers['x-moneywave-filename']!=='string'||!input.consume)throw new Error('INTEGRATION_SETUP_DENIED');const filename=decodeURIComponent(req.headers['x-moneywave-filename']),extension=/[.](csv|xls|xlsx|pdf)$/iu.exec(filename)?.[1]?.toLowerCase();if(!bytes.length||filename.length>180||/[\/\\\x00-\x1f\x7f]/u.test(filename)||!extension)throw new Error('INTEGRATION_INPUT_INVALID');const identity=createHash('sha256').update(bytes).digest('hex')+':'+extension;if(acceptedFiles.size>=20&&!acceptedFiles.has(identity))throw new Error('INTEGRATION_INPUT_INVALID');await input.consume(filename,bytes);acceptedFiles.add(identity);}
    else if(req.url==='/finish'&&fileMode(input.id)){if(bytes.length||!acceptedFiles.size||!equal(req.headers['x-moneywave-csrf'],csrf))throw new Error('INTEGRATION_SETUP_DENIED');}
    else{if(req.url!=='/credentials'||req.headers['content-type']!=='application/x-www-form-urlencoded')throw new Error('INTEGRATION_SETUP_DENIED');const fields=new URLSearchParams(bytes.toString('utf8'));if(!equal(fields.get('csrf'),csrf))throw new Error('INTEGRATION_SETUP_DENIED');const credentials=validateCredentials(input.id,{token:fields.get('token')??'',queryId:fields.get('queryId')??undefined});const secret=Buffer.from(JSON.stringify(credentials));try{await input.secrets.set(credentialAccount(input.id),secret);}finally{secret.fill(0);}}
    respond(200,'<!doctype html><html lang="uk"><meta charset="utf-8"><p>Готово. Можна закрити вікно.</p></html>');if(!file)finish();
   }catch{respond(400,'Не вдалося завершити. Перевір дані й повтори.');}
   finally{bytes?.fill(0);for(const chunk of chunks)chunk.fill(0);handling=false;if(pendingFinish)finish(pendingError);}
  });
  server.requestTimeout=20_000;server.headersTimeout=10_000;
  server.on('error',()=>finish(new Error('INTEGRATION_SETUP_FAILED')));
  server.listen(0,'127.0.0.1',()=>{if(settled){server.close();return;}const address=server.address();if(!address||typeof address==='string')return finish(new Error('INTEGRATION_SETUP_FAILED'));origin=`http://127.0.0.1:${address.port}`;void (input.open??openNativeUrl)(origin+'/'+session).catch(()=>finish(new Error('INTEGRATION_WINDOW_FAILED')));});
  const stop=()=>finish(new Error('INTEGRATION_CANCELLED'));input.signal.addEventListener('abort',stop,{once:true});
  const timer=setTimeout(()=>finish(new Error('INTEGRATION_SETUP_TIMEOUT')),(fileMode(input.id)?15:10)*60_000);timer.unref();
  server.on('close',()=>{clearTimeout(timer);input.signal.removeEventListener('abort',stop);});
  if(input.signal.aborted)stop();
 });
 return result;
}
