export const zenOrigins=['https://my.zen.com/*'];
/** Fixed observed personal statement controls; no authentication or payment fields. */
export function zenStep(job,stage){
 const visible=e=>Boolean(e&&e.getClientRects().length&&!e.closest('[hidden],[aria-hidden="true"]'));
 const text=e=>(e?.textContent||'').trim(),buttons=()=>[...document.querySelectorAll('button')].filter(visible);
 const exact=name=>buttons().filter(e=>text(e)===name),field=name=>[...document.querySelectorAll('zwc-form-field')].find(e=>visible(e)&&text(e.querySelector('label'))===name);
 const dateField=name=>[...document.querySelectorAll('.zen-input-wrapper')].find(e=>visible(e)&&text(e.querySelector('label'))===name);
 const waiting=(next=stage)=>({state:stage==='generating'?'preparing':'exporting',stage:next});
 const click=(items,next)=>{if(items.length!==1||items[0].disabled)return waiting();const target=items[0].tagName==='ZWC-SELECT-OPTION'?items[0].querySelector('.zwc-select-option'):items[0];if(!target)return {state:'layout'};target.click();return waiting(next);};
 const linkPattern=/^\/api\/documents\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/binary$/i;
 if(location.origin!=='https://my.zen.com')return {state:'layout'};
 if(location.pathname.startsWith('/ui/auth/')||exact('Log in').length){
  const login=exact('Log in');if(location.pathname==='/ui/auth/session-expired'&&login.length===1&&!login[0].disabled)login[0].click();
  return {state:'login',stage};
 }
 if((stage==='account'||stage==='generating')&&location.pathname!=='/statements'){
   const target=[...document.querySelectorAll('a')].filter(e=>visible(e)&&text(e)==='Account statements'&&new URL(e.href).origin===location.origin&&new URL(e.href).pathname==='/statements');
   return click(target,stage);
 }
 if(stage==='account'){
  if([...document.querySelectorAll('zen-generate-statement-modal')].some(visible)&&exact('Generate').length===1)return waiting('accounts-open');
  const create=exact('Generate statement');
  const add=buttons().filter(e=>e.classList.contains('add-button'));
  const action=create.length===1?create:add;
  if(action.length!==1)return waiting();
  action[0].click();return waiting('accounts-open');
 }
 if(stage==='accounts-open'){
  const select=field('Account')?.querySelector('.zwc-select__container');if(!select)return waiting();
  select.click();return waiting('accounts-select');
 }
 if(stage==='accounts-select'){
  const options=[...document.querySelectorAll('zwc-select-option')].filter(visible),eur=options.filter(e=>/\bEUR\b/.test(text(e)));
  if(eur.length!==1)return waiting();
  const other=options.filter(e=>e.querySelector('.zwc-select-option--active')&&e!==eur[0]);
  if(other.length)return click([other[0]],stage);
  if(!eur[0].querySelector('.zwc-select-option--active'))return click([eur[0]],stage);
  const select=field('Account')?.querySelector('.zwc-select__container');if(!select)return {state:'layout'};
  select.click();return waiting('period-open');
 }
 if(stage==='period-open'){
  const select=field('Period')?.querySelector('zwc-select');if(!select)return waiting();
  if(select.innerText.trim()==='Date range')return waiting('from-open');
  return click([select.querySelector('.zwc-select__container')].filter(Boolean),'period-select');
 }
 if(stage==='period-select')return click([...document.querySelectorAll('zwc-select-option')].filter(e=>visible(e)&&text(e)==='Date range'),'from-open');
 if(stage==='from-open'||stage==='to-open'){
  const name=stage==='from-open'?'Date from':'Date to',icon=dateField(name)?.querySelector('.zen-calendar-icon');
  if(!visible(icon))return waiting();icon.click();return waiting(stage==='from-open'?'from-calendar:0':'to-calendar:0');
 }
 if(/^(from|to)-calendar:\d+$/.test(stage)){
  const [side,attempt]=stage.split('-calendar:'),date=side==='from'?job.from:job.to;
  const header=[...document.querySelectorAll('.dp-nav-header')].filter(visible);
  if(header.length!==1||Number(attempt)>120)return {state:'layout'};
  const match=text(header[0]).match(/^(January|February|March|April|May|June|July|August|September|October|November|December), (\d{4})/);
  if(!match)return {state:'layout'};
  const month=match[2]+'-'+String(['January','February','March','April','May','June','July','August','September','October','November','December'].indexOf(match[1])+1).padStart(2,'0');
  if(month===date.slice(0,7))return click(buttons().filter(e=>e.classList.contains('dp-calendar-day')&&e.classList.contains('dp-current-month')&&text(e)===date.slice(8,10)),side==='from'?'to-open':'format');
  return click(buttons().filter(e=>e.classList.contains(month>date.slice(0,7)?'dp-calendar-nav-left':'dp-calendar-nav-right')),`${side}-calendar:${Number(attempt)+1}`);
 }
 if(stage==='format'){
  const select=field('File format')?.querySelector('zwc-select');if(!select)return waiting();
  if(text(select)==='CSV')return waiting('verify');return click([select.querySelector('.zwc-select__container')].filter(Boolean),'format-select');
 }
 if(stage==='format-select')return click([...document.querySelectorAll('zwc-select-option')].filter(e=>visible(e)&&text(e)==='CSV'),'verify');
 if(stage==='verify'){
  const account=field('Account')?.querySelector('zwc-select')?.innerText.trim()||'',from=dateField('Date from')?.querySelector('input'),to=dateField('Date to')?.querySelector('input');
  if(account.match(/\b[A-Z]{3}\b/g)?.join()!=='EUR'||account.includes('selected')||text(field('Period')?.querySelector('zwc-select'))!=='Date range'||text(field('File format')?.querySelector('zwc-select'))!=='CSV'||from?.value!==job.from||to?.value!==job.to)return {state:'layout'};
  const generate=exact('Generate');if(generate.length!==1||generate[0].disabled)return waiting();
  generate[0].click();return {state:'preparing',stage:'generating'};
 }
 if(stage==='generating'){
  const ok=exact('OK');
  if(ok.length===1){const modal=ok[0].closest('zen-generate-statement-modal');if(!modal||!/Stay ZEN\. We’re on it!/.test(text(modal)))return {state:'layout'};ok[0].click();return waiting();}
  const ready=[...document.querySelectorAll('.statement-list-item')].filter(e=>visible(e)&&text(e.querySelector('.statement-list-item__format'))==='CSV'&&text(e.querySelector('.first-row'))===`EUR  · ${job.from.split('-').reverse().join('.')} - ${job.to.split('-').reverse().join('.')}`);
  const matching=ready.filter(e=>{const href=e.querySelector('.statement-list-item__action a')?.href;if(!href)return false;const u=new URL(href);return u.origin===location.origin&&!u.search&&!u.hash&&linkPattern.test(u.pathname)&&u.pathname===job.zenDocumentPath;});
  if(matching.length>1)return {state:'layout'};
  if(matching.length===1)return waiting('capture');
  return waiting();
 }
 return {state:'layout'};
}

/** Associate only this explicit generation's bounded bank receipt, including cached READY documents. */
export function armZenCapture(job){
 if(location.origin!=='https://my.zen.com'||location.pathname!=='/statements')return false;
 const existing=window.__moneywaveZenCapture;if(existing)return existing.id===job.id;
 const original=XMLHttpRequest.prototype.open,listeners=new Map();let alive=true,timer;
 const capture={id:job.id,receipt:null,failed:false,restore:null};
 const restore=()=>{alive=false;clearTimeout(timer);for(const [xhr,listener] of listeners)xhr.removeEventListener('loadend',listener);listeners.clear();if(XMLHttpRequest.prototype.open===open)XMLHttpRequest.prototype.open=original;};
 const open=function(method,url,...args){
  let target;try{target=new URL(String(url),location.href);}catch{return original.call(this,method,url,...args);}
  if(alive&&String(method).toUpperCase()==='PUT'&&target.origin===location.origin&&target.pathname==='/api/documents/type=statement'&&!target.search&&!target.hash){
   const listener=()=>{
    listeners.delete(this);if(!alive)return;
    try{
     if(this.status!==201||!['','text','json'].includes(this.responseType))throw new Error('RECEIPT_INVALID');
     const raw=this.responseType==='json'?JSON.stringify(this.response):this.responseText;if(typeof raw!=='string'||raw.length>65536)throw new Error('RECEIPT_INVALID');
     const value=JSON.parse(raw);
     if(value?.format!=='CSV'||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(value.id||'')||typeof value.status!=='string'||!value.status||value.status.length>40||typeof value.createdDateFrom!=='string'||typeof value.createdDateTo!=='string'||value.createdDateFrom.slice(0,10)!==job.from||value.createdDateTo.slice(0,10)!==job.to)throw new Error('RECEIPT_INVALID');
     capture.receipt={documentPath:'/api/documents/'+value.id+'/binary'};
    }catch{capture.failed=true;}finally{restore();}
   };
   listeners.set(this,listener);this.addEventListener('loadend',listener,{once:true});
  }
  return original.call(this,method,url,...args);
 };
 capture.restore=()=>{restore();if(window.__moneywaveZenCapture===capture)delete window.__moneywaveZenCapture;};
 XMLHttpRequest.prototype.open=open;window.__moneywaveZenCapture=capture;
 timer=setTimeout(()=>{capture.failed=true;restore();},30000);return true;
}

export function collectZenReceipt(id){
 if(location.origin!=='https://my.zen.com'||location.pathname.startsWith('/ui/auth/'))return {state:'login'};
 const capture=window.__moneywaveZenCapture;if(!capture||capture.id!==id)return {state:'layout'};
 if(capture.failed){capture.restore();return {state:'layout'};}
 if(!capture.receipt)return {state:'pending'};
 const receipt=capture.receipt;capture.restore();return {state:'ready',...receipt};
}

export function cancelZenCapture(id){const capture=window.__moneywaveZenCapture;if(capture?.id===id)capture.restore();}

/** Only the requested ready row's observed same-origin CSV. Browser keeps its session. */
export async function collectZenExport(job){
 if(location.origin!=='https://my.zen.com'||location.pathname!=='/statements'||!/^\/api\/documents\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/binary$/i.test(job.zenDocumentPath||''))return null;
 const rows=[...document.querySelectorAll('.statement-list-item')].filter(e=>{
  if(!e.getClientRects().length||e.querySelector('.statement-list-item__format')?.textContent.trim()!=='CSV'||e.querySelector('.first-row')?.textContent.trim()!==`EUR  · ${job.from.split('-').reverse().join('.')} - ${job.to.split('-').reverse().join('.')}`)return false;
  const href=e.querySelector('.statement-list-item__action a')?.href;if(!href)return false;const u=new URL(href);return u.origin===location.origin&&!u.search&&!u.hash&&u.pathname===job.zenDocumentPath;
 });
 if(rows.length!==1)return null;
 const response=await fetch(job.zenDocumentPath,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
 if(!response.ok||!response.body||Number(response.headers.get('content-length')||0)>8*1024*1024||!/csv|octet-stream|text\/plain/i.test(response.headers.get('content-type')||''))return null;
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>8*1024*1024){value.fill(0);await reader.cancel();return null;}chunks.push(value);}
  if(!total)return null;let encoded='';for(const bytes of chunks)for(let n=0;n<bytes.length;n+=32768)encoded+=String.fromCharCode(...bytes.subarray(n,n+32768));return btoa(encoded);
 }finally{for(const bytes of chunks)bytes.fill(0);reader.releaseLock();}
}
