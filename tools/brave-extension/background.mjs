import {capability} from './local-config.mjs';
import {ersteStep,ersteBalance,armExportCapture,hasCapturedExport,collectExport,cancelExportCapture} from './export-flow.mjs';
import {privatStep,privatMailStep,privatProbe,readPrivatMail,personalMailOrigins} from './privat-flow.mjs';
import {wiseStep} from './wise-flow.mjs';
import {revolutStep,armRevolutCapture} from './revolut-flow.mjs';
import {zenStep,armZenCapture,collectZenReceipt,cancelZenCapture,collectZenExport,zenOrigins} from './zen-flow.mjs';
const origin='http://127.0.0.1:43824',active=new Map();
const banks={erste:{url:'https://george.erstebank.hr/',matches:['https://george.erstebank.hr/*']},'privat-personal':{url:'https://www.privat24.ua/',matches:['https://www.privat24.ua/*','https://next.privat24.ua/*']},wise:{url:'https://wise.com/login/',matches:['https://wise.com/*']},revolut:{url:'https://app.revolut.com/',matches:['https://app.revolut.com/*']},zen:{url:'https://my.zen.com/',matches:zenOrigins}};
async function call(path,job,state,bytes){
 const response=await fetch(origin+path,{method:'POST',headers:{'X-Moneywave-Capability':capability,...(job?{'X-Moneywave-Job':job.id}:{}),...(bytes?{'Content-Type':'application/octet-stream'}:state?{'Content-Type':'application/json'}:{})},body:bytes||state&&JSON.stringify(typeof state==='string'?{state}:state),signal:AbortSignal.timeout(bytes||path==='/bank-file'?60000:5000)});
 if(!response.ok)throw new Error('LOCAL_EXPORT_REQUEST_FAILED');return response.json();
}
const pause=()=>new Promise(resolve=>setTimeout(resolve,1000));
async function cancelCaptures(tabId,id){
 await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:cancelExportCapture,args:[id]}).catch(()=>{});
 await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:cancelZenCapture,args:[id]}).catch(()=>{});
}
const mailSearch='search/'+encodeURIComponent('in:anywhere newer_than:1d (privatbank OR privat24 OR ПриватБанк) (xls OR xlsx OR виписка OR выписка)');
/** SYN-10: only the recipient's own Gmail tab; with none, one inactive tab for that account. */
async function mailbox(job){
 const own=(await chrome.tabs.query({url:'https://mail.google.com/*'})).filter(t=>(t.title||'').toLowerCase().includes(job.recipient.toLowerCase()));
 return own.find(t=>t.active)||own[0]||chrome.tabs.create({url:`https://mail.google.com/mail/?authuser=${encodeURIComponent(job.recipient)}#${mailSearch}`,active:false});
}
/** SYN-10: where a personal-Privat run stopped — version, reason, card step and visible control identifiers only. */
async function reportPersonal(job,tab,state,reason){
 const [probe]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'ISOLATED',func:privatProbe}).catch(()=>[]);
 const step=`${chrome.runtime.getManifest().version}:${reason}:${job.trace||'start'}`.replace(/[^a-z0-9.:-]/gu,'').slice(0,60);
 await call('/done',job,{state,step,nodes:Array.isArray(probe?.result)?probe.result:[]});
}
async function runPersonal(job,tab){
 const mail=await mailbox(job);if(!active.has(job.id))return;
 const search=async()=>{const found=await chrome.tabs.get(mail.id);if(!found.url?.startsWith('https://mail.google.com/'))return;const url=new URL(found.url);url.hash=mailSearch;await chrome.tabs.update(mail.id,{url:url.href});};
 const observeMail=async open=>{const [step]=await chrome.scripting.executeScript({target:{tabId:mail.id},world:'ISOLATED',func:privatMailStep,args:[job.recipient,open]});return step?.result;};
 const waitMail=()=>readPrivatMail({
  tab:()=>chrome.tabs.get(mail.id),observe:observeMail,search,pause,active:()=>active.has(job.id),
  login:()=>call('/state',job,'mail_login'),layout:why=>{job.trace=`${job.trace}-${why}`;},
 });
 job.trace='mail-base';await search();const previous=await waitMail();if(!previous||!active.has(job.id))return;
 const baseline=new Set(previous);let stage='wallet',index=0,total=null,idle=0;
 while(active.has(job.id)){
  const found=await chrome.tabs.get(tab.id);if(found.status==='loading'){await pause();continue;}
  if(!banks['privat-personal'].matches.some(pattern=>found.url?.startsWith(pattern.slice(0,-1))))throw new Error('BANK_URL');
  job.trace=`c${index}-${stage}`;
  const [step]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'ISOLATED',func:privatStep,args:[job,stage,index]});
  if(!active.has(job.id))return;
  const result=step?.result;if(!result||result.state==='layout'){await reportPersonal(job,tab,'layout','layout');return;}
  await call('/state',job,result.state);
  if(result.state==='login'){await pause();continue;}
  if(result.cards!==undefined){if(total!==null&&total!==result.cards)throw new Error('BANK_CARDS');total=result.cards;}
  if(result.expected)job.expected=result.expected;
  if(result.stage===stage&&idle++>45)throw new Error('BANK_IDLE');if(result.stage!==stage)idle=0;stage=result.stage;
  if(stage==='sent'){if(total===null)throw new Error('BANK_CARDS');if(++index===total)break;stage='wallet';}
  await pause();
 }
 if(!active.has(job.id))return;
 const received=new Set();let rounds=0;job.trace='mail-poll';
 while(active.has(job.id)){
  await search();await chrome.tabs.reload(mail.id);
  const links=await waitMail();if(!links||!active.has(job.id))return;
  for(const url of links){if(baseline.has(url)||received.has(url))continue;if(received.size>=total)throw new Error('MAIL_AMBIGUOUS');
   await call('/bank-file',job,{url});received.add(url);if(!active.has(job.id))return;
  }
  if(received.size===total){await call('/done',job,'complete');return;}
  if(rounds++>60){await call('/done',job,'download');return;}await pause();
 }
}
async function run(job){
 let tab;
 try{
  const bank=banks[job.provider];if(!bank)throw new Error('UNKNOWN_PROVIDER');
  if(job.provider==='privat-personal'&&!await chrome.permissions.contains({origins:personalMailOrigins})){await call('/done',job,'mail_access');return;}
  if(job.provider==='zen'&&!await chrome.permissions.contains({origins:zenOrigins})){await call('/done',job,'zen_access');return;}
  const tabs=await chrome.tabs.query({url:bank.matches});tab=tabs.find(t=>t.active)||tabs.sort((a,b)=>b.id-a.id)[0]||await chrome.tabs.create({url:bank.url,active:false});
  if(!active.has(job.id))return;active.set(job.id,{tabId:tab.id});
  if(job.provider==='privat-personal'){await runPersonal(job,tab);return;}
  const stepper={erste:ersteStep,wise:wiseStep,revolut:revolutStep,zen:zenStep}[job.provider];
  if(!stepper){await call('/done',job,'layout');return;}
  let stage='account',loading=0,idle=0,zenRefresh=Date.now();
  while(active.has(job.id)){
   let found;
   try{found=await chrome.tabs.get(tab.id);}catch(error){
    if(job.provider!=='zen')throw error;
    const returned=await chrome.tabs.query({url:bank.matches}),candidate=returned.find(t=>t.active)||returned.sort((a,b)=>b.id-a.id)[0];
    if(!active.has(job.id))return;
    if(!candidate){await call('/state',job,'login');await pause();continue;}
    tab=candidate;active.set(job.id,{tabId:tab.id});found=candidate;loading=0;idle=0;if(stage!=='generating')stage='account';
   }
   if(found.status==='loading'&&loading++<30){await pause();continue;}
   if(job.provider==='revolut'&&!found.url){
    await call('/state',job,'login');
    const returned=await chrome.tabs.query({url:bank.matches}),candidate=returned.find(t=>t.active)||returned.sort((a,b)=>b.id-a.id)[0];
    if(candidate){tab=candidate;active.set(job.id,{tabId:tab.id});}stage='account';idle=0;loading=0;await pause();continue;
   }
   if(!bank.matches.some(pattern=>found.url?.startsWith(pattern.slice(0,-1)))){await call('/done',job,'layout');return;}
   if(job.provider==='zen'&&stage==='verify'){
    const [armed]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:armZenCapture,args:[job]});
    if(!armed?.result)throw new Error('CAPTURE_BUSY');
   }
   if(job.provider==='zen'&&stage==='generating'&&!job.zenDocumentPath){
    const [receipt]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:collectZenReceipt,args:[job.id]});
    if(!receipt?.result||receipt.result.state==='layout'){await call('/done',job,'layout');return;}
    if(receipt.result.state==='ready')job.zenDocumentPath=receipt.result.documentPath;
   }
   if(job.provider!=='zen'&&(stage==='ready'||stage==='verify'&&(job.provider==='wise'||job.provider==='revolut'))){
    const [armed]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:job.provider==='revolut'?armRevolutCapture:armExportCapture,args:[job.id]});
    if(!armed?.result)throw new Error('CAPTURE_BUSY');
   }
   if(!active.has(job.id))return;
   // CAP-08: the balance George displays, sent once; the host stores it only after the verified import.
   if(job.provider==='erste'&&stage==='account'&&!job.balanceSent){
    const [read]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'ISOLATED',func:ersteBalance}).catch(()=>[]);
    if(typeof read?.result==='string'){job.balanceSent=true;await call('/balance',job,{amount:read.result}).catch(()=>{});}
   }
   const [step]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:job.provider==='revolut'?'MAIN':'ISOLATED',func:stepper,args:[job,stage]});
   const result=step?.result;if(result?.state==='layout'&&stage==='account'&&loading++<20){await pause();continue;}if(!result||result.state==='layout'){await call('/done',job,'layout');return;}
   await call('/state',job,result.state);
   if(result.state==='login'){if(job.provider!=='zen'||stage!=='generating')stage='account';idle=0;await cancelCaptures(tab.id,job.id);await pause();continue;}
   if(result.state!=='login'&&result.stage===stage&&idle++>(job.provider==='zen'&&stage==='generating'?2400:60)){await call('/done',job,'layout');return;}if(result.stage!==stage)idle=0;stage=result.stage;
   if(job.provider==='zen'&&stage==='generating'&&Date.now()-zenRefresh>=60_000){await chrome.tabs.reload(tab.id);zenRefresh=Date.now();}
   if(job.provider!=='zen'&&(stage==='generating'||stage==='ready')){
    const [received]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:hasCapturedExport,args:[job.id]});
    if(received?.result)stage='capture';
   }
   if(stage==='capture'){
    const [captured]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:job.provider==='zen'?collectZenExport:collectExport,args:[job.provider==='zen'?job:job.id]});
    if(!active.has(job.id))return;
    if(!captured?.result){await call('/done',job,'download');return;}
    if(job.provider==='revolut'&&typeof captured.result==='object'&&typeof captured.result.url==='string'){
     await call('/bank-file',job,{url:captured.result.url});captured.result=null;
    }else{
     const encoded=captured.result,raw=atob(encoded),bytes=new Uint8Array(raw.length);for(let n=0;n<raw.length;n++)bytes[n]=raw.charCodeAt(n);
     try{await call('/file',job,null,bytes);}finally{bytes.fill(0);captured.result=null;}
    }
    await call('/done',job,'complete');return;
   }
   await pause();
  }
 }catch(error){if(active.has(job.id))await (job.provider==='privat-personal'&&tab?reportPersonal(job,tab,'failed',/^(?:BANK|MAIL)_[A-Z]+$/u.test(error?.message)?error.message.toLowerCase().replace('_','-'):'error'):call('/done',job,'failed')).catch(()=>{});}
 finally{if(tab)await cancelCaptures(tab.id,job.id);active.delete(job.id);}
}
let polling=false,packageChecked=0;
/** SYN-10: activate a newer packaged recipe from disk, only while no export job is listed. */
async function refreshPackage(jobs){
 if(jobs.length||active.size||Date.now()-packageChecked<60000)return;packageChecked=Date.now();
 const disk=await fetch(chrome.runtime.getURL('manifest.json'),{cache:'no-store'}).then(r=>r.json()).catch(()=>null);
 if(typeof disk?.version==='string'&&disk.version!==chrome.runtime.getManifest().version)chrome.runtime.reload();
}
async function poll(){
 if(polling)return;polling=true;
 try{
  while(true){
   await chrome.runtime.getPlatformInfo();
   try{const {jobs}=await call('/jobs');const present=new Set(jobs.map(j=>j.id));for(const [id,state] of active)if(!present.has(id)){active.delete(id);if(state.tabId)void cancelCaptures(state.tabId,id);}for(const job of jobs)if(!active.has(job.id)){active.set(job.id,{});void run(job);}await refreshPackage(jobs);}
   catch{for(const [id,state] of active){active.delete(id);if(state.tabId)void cancelCaptures(state.tabId,id);}}
   await pause();
  }
 }finally{polling=false;}
}
chrome.runtime.onInstalled.addListener(()=>{void chrome.alarms.create('moneywave-local',{periodInMinutes:.5});void poll();});
chrome.runtime.onStartup.addListener(()=>{void poll();});
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='moneywave-local')void poll();});
void poll();
