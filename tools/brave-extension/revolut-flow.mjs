/** Fixed EUR/Excel recipe using the observed calendar-month controls. */
export function revolutStep(job,stage){
 if(window.__moneywaveExportStep!==stage){console.info('MoneyWave export step: '+stage);window.__moneywaveExportStep=stage;}
 const visible=e=>Boolean(e&&e.getClientRects().length&&!e.closest('[aria-hidden=true]')&&(!e.checkVisibility||e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))),text=e=>(e?.textContent||'').trim();
 const buttons=()=>[...document.querySelectorAll('button')].filter(visible),exact=name=>buttons().filter(e=>text(e)===name);
 const input=name=>[...document.querySelectorAll('input[type=button]')].filter(e=>visible(e)&&text(document.getElementById(e.getAttribute('aria-labelledby')))===name);
 const monthLabel=d=>new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
 const waiting=next=>({state:'exporting',stage:next||stage}),click=(items,next)=>{if(items.length!==1||items[0].disabled||items[0].getAttribute('aria-disabled')==='true')return {state:'layout'};items[0].focus();items[0].click();return waiting(next);};
 if(location.origin!=='https://app.revolut.com')return {state:'layout'};
 if(/login|signin|session-expired/.test(location.pathname)||exact('Log in').length||[...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code]')].some(visible)||[...document.querySelectorAll('h1')].some(e=>/Enter passcode|Log in|Verify/.test(text(e))))return {state:'login',stage};
 if(stage==='account'){
  if(input('Starting on').length===1&&input('Ending on').length===1)return waiting('format');
  if(exact('Download').length){const dialog=exact('Download')[0].closest('[role=dialog]'),close=dialog?[...dialog.querySelectorAll('button')].filter(e=>visible(e)&&(text(e)==='Close'||e.getAttribute('aria-label')==='Close')):[];return click(close,'account');}
  if(exact('Statement').length===1)return click(exact('Statement'),'format');return waiting();
 }
 if(stage==='format'){
  const excel=buttons().filter(e=>e.getAttribute('role')==='tab'&&text(e)==='Excel');if(!excel.length||!input('Starting on').length||!input('Ending on').length)return waiting();
  if(excel.length!==1||exact('EUR account').length!==1)return {state:'layout'};
  if(excel[0].getAttribute('aria-selected')!=='true')excel[0].click();return waiting('from-open');
 }
 if(stage==='from-open')return click(input('Starting on'),'from-calendar:0');
 if(stage==='to-open')return click(input('Ending on'),'to-calendar:0');
 if(/^(from|to)-calendar:\d+$/.test(stage)){
  const [side,attempt]=stage.split('-calendar:'),date=side==='from'?job.from:job.to;
  const cells=[...document.querySelectorAll('[role=gridcell]')].filter(e=>visible(e)&&e.getAttribute('aria-label')===monthLabel(date));if(cells.length===1)return click(cells,side==='from'?'to-open':'verify');
  const years=[...document.querySelectorAll('[role=heading]')].filter(e=>visible(e)&&/^\d{4}$/.test(text(e)));
  if(Number(attempt)>=30)return {state:'layout'};if(years.length!==1)return waiting();
  const year=Number(text(years[0])),target=Number(date.slice(0,4));if(year===target)return waiting();
  return click(exact(year>target?'Previous':'Next'),`${side}-calendar:${Number(attempt)+1}`);
 }
 if(stage==='verify'){
  const from=input('Starting on'),to=input('Ending on'),excel=buttons().filter(e=>e.getAttribute('role')==='tab'&&text(e)==='Excel');
  if(from.length!==1||to.length!==1||from[0].value!==monthLabel(job.from)||to[0].value!==monthLabel(job.to)||exact('EUR account').length!==1||excel.length!==1||excel[0].getAttribute('aria-selected')!=='true')return {state:'layout'};
  const generate=exact('Generate');if(generate.length!==1||generate[0].disabled)return {state:'layout'};
  return click(generate,'generating');
 }
 if(stage==='generating'){const download=exact('Download');if(download.length===1&&!download[0].disabled)return waiting('ready');return waiting();}
 if(stage==='ready')return click(exact('Download'),'capture');
 return {state:'layout'};
}

/** The observed bank READY response delivers a signed URL rather than a Blob. */
export function armRevolutCapture(id){
 const existing=window.__moneywaveExportCapture;
 if(existing){if(existing.id!==id)return false;if(existing.received)return true;existing.restore();}
 const original=XMLHttpRequest.prototype.open,originalWindowOpen=window.open;
 let settle,received=false,readyUrl,alive=true;const listeners=new Map(),promise=new Promise(resolve=>{settle=resolve;});
 const open=function(method,url,...args){
  const target=new URL(String(url),location.href);
  if(String(method).toUpperCase()==='GET'&&target.origin==='https://app.revolut.com'&&target.pathname==='/api/retail/user/current/statements/account-statements'){
   const listener=()=>{
   listeners.delete(this);if(!alive)return;
   try{
    if(this.status!==200||!['','text','json'].includes(this.responseType))return;
    const raw=this.responseType==='json'?this.response:this.responseText;if(typeof raw==='string'&&raw.length>16384)return;
    const value=typeof raw==='string'?JSON.parse(raw):raw;if(value?.state!=='READY'||typeof value.url!=='string'||value.url.length>4096)return;
    const file=new URL(value.url);if(file.origin!=='https://storage.googleapis.com'||!file.pathname.startsWith('/revolut-prod-apps_squirrel-statements/')||file.username||file.password||file.hash)return;
    readyUrl=file.href;received=true;settle({url:readyUrl});console.info('MoneyWave signed export ready');
   }catch{}
   };listeners.set(this,listener);this.addEventListener('load',listener,{once:true});
  }
  return original.call(this,method,url,...args);
 };
 const openWindow=function(url,...args){try{if(readyUrl&&new URL(String(url),location.href).href===readyUrl)return null;}catch{}return originalWindowOpen.call(this,url,...args);};
 XMLHttpRequest.prototype.open=open;window.open=openWindow;
 const restore=()=>{alive=false;for(const [xhr,listener] of listeners)xhr.removeEventListener('load',listener);listeners.clear();if(XMLHttpRequest.prototype.open===open)XMLHttpRequest.prototype.open=original;if(window.open===openWindow)window.open=originalWindowOpen;delete window.__moneywaveExportCapture;};
 const timer=setTimeout(()=>{restore();settle(null);},25000);
 window.__moneywaveExportCapture={id,promise,get received(){return received;},restore:()=>{clearTimeout(timer);restore();settle(null);}};return true;
}
