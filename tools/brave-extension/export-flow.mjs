/** Serialized into an isolated, bank-scoped context. Never reads authentication fields. */
export function ersteStep(job,stage){
 const visible=e=>Boolean(e&&e.getClientRects().length),text=e=>(e?.textContent||'').trim(),buttons=()=>[...document.querySelectorAll('button')].filter(visible);
 const exactButton=name=>buttons().filter(b=>text(b)===name);
 const radio=name=>[...document.querySelectorAll('input[type=radio]')].find(i=>{
  const label=i.closest('label')||document.querySelector(`label[for="${i.id}"]`),value=text(label);
  return visible(label||i)&&(value===name||name==='Excel (CSV) format'&&value==='Excel (CSV) formatExport as a CSV File'||name==='Time span'&&value.startsWith('Time span'));
 });
 const choose=i=>{if(!i)return false;if(!i.checked)i.click();return true;};
 if(location.origin!=='https://george.erstebank.hr')return {state:'layout'};
 if(/login/i.test(document.title)||[...document.querySelectorAll('input[type=password]')].some(visible))return {state:'login',stage};
 if(stage==='account'){
  if(radio('Excel (CSV) format'))return {state:'exporting',stage:'format'};
  const exports=[...document.querySelectorAll('button[title="Export"]')].filter(visible);
  if(exports.length===1){exports[0].click();return {state:'exporting',stage:'format'};}
  const links=[...document.querySelectorAll('main h3 a')].filter(a=>visible(a)&&/account|račun|tekući|žiro/i.test(text(a)));
  if(links.length!==1)return {state:'layout'};
  const target=new URL(links[0].href,location.href);if(target.origin!==location.origin)return {state:'layout'};
  links[0].click();return {state:'exporting',stage:'account'};
 }
 if(stage==='format'){
  if(!choose(radio('Excel (CSV) format'))||!choose(radio('Time span')))return {state:'layout'};
  const ref=[...document.querySelectorAll('input[type=checkbox]')].find(i=>text(i.closest('label')||document.querySelector(`label[for="${i.id}"]`))==='Booking Reference');
  if(!ref)return {state:'layout'};choose(ref);return {state:'exporting',stage:'period'};
 }
 if(stage==='period'){
  const calendar=buttons().filter(b=>b.hasAttribute('data-date'));
  if(calendar.length)return {state:'exporting',stage:'from-calendar:0'};
  const inputs=[...document.querySelectorAll('input[id^="date-input-"]')].filter(visible);
  const picker=inputs[0]?.parentElement.querySelector('button');
  if(inputs.length!==2||!picker||text(picker)!=='Choose a date')return {state:'layout'};
  picker.click();return {state:'exporting',stage:'from-calendar:0'};
 }
 if(stage==='to-open'){
  const inputs=[...document.querySelectorAll('input[id^="date-input-"]')].filter(visible),picker=inputs[1]?.parentElement.querySelector('button');
  if(inputs.length!==2||!picker||text(picker)!=='Choose a date')return {state:'layout'};
  picker.click();return {state:'exporting',stage:'to-calendar:0'};
 }
 if(/^(from|to)-calendar:\d+$/.test(stage)){
  const [side,attempt]=stage.split('-calendar:'),date=side==='from'?job.from:job.to;
  const days=buttons().filter(b=>b.getAttribute('data-date')===date);
  if(days.length===1){days[0].click();return {state:'exporting',stage:side==='from'?'to-open':'ready'};}
  const headers=[...document.querySelectorAll('time[id="grid-label"][datetime]')].filter(visible);
  if(headers.length!==1||Number(attempt)>=120)return {state:'layout'};
  const month=headers[0].getAttribute('datetime').slice(0,7),targetMonth=date.slice(0,7);
  if(month===targetMonth)return {state:'layout'};
  const move=exactButton(month>targetMonth?'previous month.':'next month.');
  if(move.length!==1||move[0].disabled)return {state:'layout'};
  move[0].click();return {state:'exporting',stage:`${side}-calendar:${Number(attempt)+1}`};
 }
 if(stage==='ready'){
  const inputs=[...document.querySelectorAll('input')].filter(i=>visible(i)&&(i.type==='date'||i.id.startsWith('date-input-')||/dd[./-]mm[./-]yyyy/i.test(i.placeholder||'')));
  if(inputs.length!==2||inputs.some((input,index)=>{const value=index?job.to:job.from,[year,month,day]=value.split('-');return input.value!==(input.type==='date'?value:`${day}.${month}.${year}`);}))return {state:'layout'};
  const download=exactButton('Download');if(download.length!==1||download[0].disabled)return {state:'layout'};
  download[0].click();return {state:'exporting',stage:'capture'};
 }
 return {state:'layout'};
}

/** Capture only the requested CSV into the local archive without a browser Save dialog. */
export function armExportCapture(id){
 const existing=window.__moneywaveExportCapture;
 if(existing){if(existing.id!==id)return false;if(existing.received)return true;existing.restore();}
 console.info('MoneyWave capture armed');
 const original=URL.createObjectURL,originalClick=HTMLAnchorElement.prototype.click,originalDispatch=HTMLAnchorElement.prototype.dispatchEvent;
 let settle,received=false;const promise=new Promise(resolve=>{settle=resolve;});
 const collect=async (blob,declaredCsv=false)=>{
  if(!(blob instanceof Blob)||!blob.size||blob.size>8*1024*1024)return;
  if(!/csv|excel|spreadsheet|octet-stream|text\/plain/i.test(blob.type)&&!(declaredCsv&&blob.type===''))return;
  const bytes=new Uint8Array(await blob.arrayBuffer());let text='';for(let n=0;n<bytes.length;n+=32768)text+=String.fromCharCode(...bytes.subarray(n,n+32768));bytes.fill(0);received=true;settle(btoa(text));
 };
 const create=function(blob,...args){console.info('MoneyWave capture object: '+(!blob.type?'empty':/csv|excel|spreadsheet|octet-stream|text\/plain/i.test(blob.type)?'eligible':'other'));const value=original.call(this,blob,...args);void collect(blob).catch(()=>{});return value;};
 const click=function(...args){if(/^(blob:|data:)/u.test(this.href)&&/\.csv$/i.test(this.download||'')){void fetch(this.href).then(r=>r.blob()).then(blob=>collect(blob,true)).catch(()=>{});return;}return originalClick.apply(this,args);};
 const dispatch=function(event){if(event.type==='click'){console.info('MoneyWave capture anchor: '+(/^(blob:|data:)/u.test(this.href)?'local':'other')+' '+(/\.csv$/i.test(this.download||'')?'csv':'unnamed'));if(/^(blob:|data:)/u.test(this.href)&&/\.csv$/i.test(this.download||'')){void fetch(this.href).then(r=>r.blob()).then(blob=>collect(blob,true)).catch(()=>{});return true;}}return originalDispatch.call(this,event);};
 URL.createObjectURL=create;HTMLAnchorElement.prototype.click=click;HTMLAnchorElement.prototype.dispatchEvent=dispatch;
 const restore=()=>{if(URL.createObjectURL===create)URL.createObjectURL=original;if(HTMLAnchorElement.prototype.click===click)HTMLAnchorElement.prototype.click=originalClick;if(HTMLAnchorElement.prototype.dispatchEvent===dispatch)HTMLAnchorElement.prototype.dispatchEvent=originalDispatch;delete window.__moneywaveExportCapture;};
 const timer=setTimeout(()=>{restore();settle(null);},25000);
 window.__moneywaveExportCapture={id,promise,get received(){return received;},restore:()=>{clearTimeout(timer);restore();settle(null);}};return true;
}
export function hasCapturedExport(id){const value=window.__moneywaveExportCapture;return Boolean(value&&value.id===id&&value.received);}
export async function collectExport(id){const value=window.__moneywaveExportCapture;if(!value||value.id!==id)return null;try{return await value.promise;}finally{value.restore();}}
export function cancelExportCapture(id){const value=window.__moneywaveExportCapture;if(value?.id===id)value.restore();}
/** CAP-08: the balance George displays for the exported account, or null. Self-contained for executeScript. Only one amount
    counts: the only one in scope, or the only one labelled as the balance; available, overdraft and reserved figures never do. */
export function ersteBalance(){
 const visible=e=>Boolean(e&&e.getClientRects().length),text=e=>(e?.textContent||'').replace(/[  ]/g,' ').replace(/\s+/g,' ').trim();
 if(location.origin!=='https://george.erstebank.hr')return null;
 const amount=/^(?:(?:EUR|€) ?)?[−-]? ?\d{1,3}(?:[., ']\d{3})*[.,]\d{2}(?: ?(?:EUR|€))?$/u;
 const links=[...document.querySelectorAll('main h3 a')].filter(a=>visible(a)&&/account|račun|tekući|žiro/i.test(text(a)));
 const scope=links.length===1?links[0].closest('li,article,section')||links[0].parentElement?.parentElement:document.querySelector('main');
 if(!scope)return null;
 const amounts=[...scope.querySelectorAll('*')].filter(e=>visible(e)&&amount.test(text(e))&&![...e.children].some(c=>amount.test(text(c))));
 // The label is the text just before the amount, else the rest of its nearest container.
 const label=e=>{const before=text(e.previousElementSibling);if(before&&!amount.test(before))return before.slice(0,80);let node=e;for(let depth=0;depth<3&&node.parentElement&&node!==scope;depth++){node=node.parentElement;const rest=text(node).replace(text(e),'').trim();if(rest)return rest.slice(0,80);}return '';};
 const candidates=amounts.map(e=>({value:text(e),label:label(e)})).filter(c=>!/available|disposable|raspoloživ|overdraft|prekoračen|limit|reserv|rezerv/i.test(c.label));
 if(candidates.length===1)return candidates[0].value;
 const labelled=candidates.filter(c=>/\bbalance\b|\bstanje\b/i.test(c.label));
 return labelled.length===1?labelled[0].value:null;
}
