const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const months=['січ','лют','бер','кві','тра','чер','лип','сер','вер','жов','лис','гру'];
/** Dates in short words (UIP-01): «28 вер 2090»; a month-precision source reads «кві 2090». */
const date=value=>{if(!value)return 'Немає даних';const [y,m,d]=value.slice(0,10).split('-');return `${d?`${Number(d)} `:''}${months[Number(m)-1]} ${y}`;};
const dataDate=a=>a.precision==='month'?date(a.dataThrough.slice(0,7)):date(a.dataThrough);
const providers={privatbank:'ПриватБанк',monobank:'monobank',erste:'Erste',wise:'Wise',revolut:'Revolut',zen:'ZEN',ibkr:'IBKR',near:'NEAR',ethereum:'Ethereum',cash:'Готівка'};
const message=code=>({STATEMENT_PROCESSING_BUSY:'Інша виписка ще обробляється.',STATEMENT_PROCESSING_INTERRUPTED:'Виписку збережено. Обробку не завершено — можна повторити.',STATEMENT_PROCESSING_FAILED:'Не вдалося обробити виписку. Файл збережено. Спробуй ще раз.',STATEMENT_PROCESSING_CONFLICT:'У виписці є суперечливі дані. Файл збережено.',STATEMENT_PROCESSING_READBACK:'Перевірка імпорту не пройшла. Зміни скасовано, файл збережено.',STATEMENT_PROCESSING_UNSUPPORTED:'Файл збережено, але його формат ще не підтримує обробку.',STATEMENT_TOO_LARGE:'Файл завеликий. Максимум — 8 МБ.',STATEMENT_EMPTY:'Файл порожній. Обери іншу виписку.',STATEMENT_FORMAT_UNSUPPORTED:'Цей формат не підтримується.',STATEMENT_ACCOUNT_UNRECOGNIZED:'Не вдалося розпізнати виписку. Файл не збережено.',STATEMENT_ACCOUNT_AMBIGUOUS:'Не вдалося однозначно визначити рахунок. Файл не збережено.',STATEMENT_ACCOUNT_INVALID:'Рахунок недоступний. Онови список.',STATEMENT_ACCOUNT_CONFLICT:'Дані виписки не збігаються з попереднім імпортом.',STATEMENT_COPY_CONFLICT:'Не вдалося перевірити локальну копію.',STATEMENT_SECURE_COPY_CONFLICT:'Не вдалося перевірити захищену копію.',STATEMENT_BACKUP_FAILED:'Не вдалося створити резервну копію. Спробуй ще раз.',REVISION_CONFLICT:'Дані змінилися. Спробуй ще раз.',SESSION_REQUIRED:'Сесія завершилась. Онови сторінку.',STATEMENTS_UNAVAILABLE:'Сховище зараз недоступне.'})[code]??'Не вдалося зберегти виписку. Спробуй ще раз.';
const uploadIcon='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 16V4m-4 4 4-4 4 4M4 15v5h16v-5"/></svg>';

export function renderAccountUpdates(){return `<div class="head"><div><h1 tabindex="-1">Виписки</h1></div><button class="account-refresh" data-account-reload aria-label="Оновити список" title="Оновити список"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 17.9 17"/></svg></button></div><div class="account-updates"><form id="statement-upload-form" class="statement-upload"><div class="statement-toolbar"><label class="statement-file">${uploadIcon}<span data-file-label>Додати виписку</span><input name="statement" type="file" accept=".csv,.xls,.xlsx,.pdf" aria-label="Обрати виписку"></label><span class="statement-hint">Рахунок визначиться автоматично</span></div><div class="statement-feedback" hidden><progress data-statement-progress aria-label="Обробка виписки" hidden></progress><p data-statement-result role="status"></p><button type="button" data-statement-retry hidden>Спробувати ще раз</button></div></form><div class="account-columns" aria-hidden="true"><span>Банк / рахунок</span><span>Дані до</span></div><div data-account-list><p class="empty">Завантаження…</p></div></div>`;}

export function accountRows(accounts){
 if(!accounts.length)return '<p class="empty">Рахунків ще немає.</p>';
 const groups=new Map();
 for(const a of accounts){if(!groups.has(a.provider))groups.set(a.provider,[]);groups.get(a.provider).push(a);}
 return `<div class="account-banks">${[...groups].sort(([a],[b])=>Number(['cash','ibkr','near','ethereum'].includes(a))-Number(['cash','ibkr','near','ethereum'].includes(b))).map(([provider,rows],index)=>`<section class="account-bank" aria-labelledby="account-bank-${index}"><h2 id="account-bank-${index}">${esc(providers[provider]??provider)}</h2><ul>${rows.map(a=>`<li class="account-bank-row"><div class="account-name"><span>${esc(a.name)}</span>${a.scope==='SOLE_PROPRIETOR'?'<small>ФОП</small>':''}</div><span class="account-currency">${esc(a.currency)}</span><span class="account-date${a.dataThrough?'':' account-date-empty'}" title="${a.source==='manual'?'Ручне спостереження за місяць':'Остання дата оброблених даних'}">${esc(dataDate(a))}</span></li>`).join('')}</ul></section>`).join('')}</div>`;
}

/** One file selection archives, processes and refreshes; no account controls. */
export function mountAccountUpdates(root,{csrf,reloadButton}){
 const form=root.querySelector('#statement-upload-form');if(!form)return;
 const list=root.querySelector('[data-account-list]'),fileInput=form.elements.statement,result=form.querySelector('[data-statement-result]'),feedback=form.querySelector('.statement-feedback'),retry=form.querySelector('[data-statement-retry]'),label=form.querySelector('[data-file-label]'),bar=form.querySelector('[data-statement-progress]'),reload=reloadButton;
 let revision=null,busy=false,retryArtifact=null;
 const tell=(text,error=false)=>{feedback.hidden=false;result.textContent=text;result.classList.toggle('statement-error',error);};
 const sync=()=>{if(!form.isConnected)return;reload.disabled=busy;fileInput.disabled=busy||revision===null;retry.disabled=busy;label.textContent=busy?'Обробка…':'Додати виписку';form.setAttribute('aria-busy',String(busy));};
 async function load(){
  reload.disabled=true;
  try{
   const response=await fetch('/api/accounts'),data=await response.json();if(!response.ok)throw new Error(data.error);
   if(!form.isConnected)return false;
   revision=data.revision;list.innerHTML=accountRows(data.accounts);return true;
  }catch{if(form.isConnected)list.innerHTML='<p class="empty">Не вдалося завантажити рахунки. Онови список.</p>';return false;}
  finally{sync();}
 }
 function showProgress(progress){
  retryArtifact=progress.artifactId;bar.hidden=false;
  if(progress.phase==='importing'&&progress.total){bar.max=progress.total;bar.value=progress.completed;tell(`Оброблено ${progress.completed} з ${progress.total}`);}
  else{bar.removeAttribute('value');tell(({checking:'Перевіряю виписку…',backup:'Готую імпорт…',verifying:'Перевіряю результат…'})[progress.phase]??'Обробляю виписку…');}
 }
 async function follow(progress){
  busy=true;retry.hidden=true;sync();
  try{
   while(form.isConnected&&progress?.status==='running'){
    showProgress(progress);
    await new Promise(resolve=>setTimeout(resolve,350));if(!form.isConnected)return;
    const response=await fetch('/api/account-statements/progress'),value=await response.json();if(!response.ok)throw new Error(value.error);
    progress=value.processing;if(!progress)throw new Error('STATEMENT_PROCESSING_INTERRUPTED');
   }
   if(!form.isConnected)return;
   bar.hidden=true;
   if(progress?.status==='complete'){
    retryArtifact=null;const refreshed=await load();
    tell(refreshed?(progress.warnings?'Оброблено. Частина даних потребує перевірки.':'Готово. Рахунки оновлено.'):'Імпорт завершено. Не вдалося оновити список — натисни оновлення.',!refreshed);
   }else{retryArtifact=progress?.artifactId??retryArtifact;tell(message(progress?.error??'STATEMENT_PROCESSING_INTERRUPTED'),true);retry.hidden=false;}
  }catch(error){if(form.isConnected){bar.hidden=true;tell(message(error.message==='SESSION_REQUIRED'?error.message:'STATEMENT_PROCESSING_INTERRUPTED'),true);retry.hidden=false;}}
  finally{busy=false;sync();}
 }
 async function upload(){
  if(busy||revision===null)return;
  const file=fileInput.files[0];if(!file&&!retryArtifact)return;
  retry.hidden=true;bar.hidden=true;
  if(!retryArtifact&&(!file.size||file.size>8*1024*1024)){tell(message(file.size?'STATEMENT_TOO_LARGE':'STATEMENT_EMPTY'),true);fileInput.value='';return;}
  busy=true;sync();tell(retryArtifact?'Відновлюю обробку…':'Визначаю рахунок і зберігаю виписку…');
  try{
   const response=await fetch(retryArtifact?'/api/account-statements/process':'/api/account-statements',retryArtifact?{method:'POST',headers:{'Content-Type':'application/json','X-Moneywave-Csrf':csrf},body:JSON.stringify({artifactId:retryArtifact})}:{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Moneywave-Csrf':csrf,'X-Moneywave-Statement':encodeURIComponent(JSON.stringify({filename:file.name,revision}))},body:file});
   const value=await response.json();if(!response.ok)throw new Error(value.error);
   if(!form.isConnected)return;
   fileInput.value='';
   if(value.processing)await follow(value.processing);
   else{tell('Виписку збережено.');await load();}
  }catch(error){if(form.isConnected){const code=error.message.startsWith('STATEMENT_BACKUP_FAILED')?'STATEMENT_BACKUP_FAILED':error.message;tell(message(code),true);if(['STATEMENT_ACCOUNT_UNRECOGNIZED','STATEMENT_ACCOUNT_AMBIGUOUS','STATEMENT_FORMAT_UNSUPPORTED'].includes(code))fileInput.value='';else retry.hidden=false;if(code==='REVISION_CONFLICT')await load();}}
  finally{busy=false;sync();}
 }
 fileInput.addEventListener('change',()=>{retryArtifact=null;void upload();});
 retry.addEventListener('click',()=>void upload());
 reload.addEventListener('click',()=>{if(!busy)void load();});
 form.addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();});
 busy=true;sync();void (async()=>{
  await load();
  try{const response=await fetch('/api/account-statements/progress'),value=await response.json();if(!response.ok)throw new Error(value.error);if(form.isConnected&&value.processing&&value.processing.status!=='complete')await follow(value.processing);}
  catch{if(form.isConnected)tell('Не вдалося перевірити стан обробки. Онови сторінку.',true);}
  finally{busy=false;sync();}
 })();
}
