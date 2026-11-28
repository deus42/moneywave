import {esc,shortMonths,providerNames} from './format.js';
/** Dates in short words (UIP-01): «28 вер 2090»; a month-precision source reads «кві 2090». */
const date=value=>{if(!value)return 'Немає даних';const [y,m,d]=value.slice(0,10).split('-');return `${d?`${Number(d)} `:''}${shortMonths[Number(m)-1]} ${y}`;};
const dataDate=a=>a.precision==='month'?date(a.dataThrough.slice(0,7)):date(a.dataThrough);
const checkedDate=value=>{const at=new Date(value);return Number.isFinite(at.getTime())?`${at.getDate()} ${shortMonths[at.getMonth()]} ${at.getFullYear()}, ${at.toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'})}`:null;};
const message=code=>code==="STATEMENT_SOURCE_OVERLAP_UNRESOLVED"?"Нова виписка суперечить збереженим даним. Імпорт зупинено.":({STATEMENT_PROCESSING_BUSY:'Інша виписка ще обробляється.',STATEMENT_PROCESSING_INTERRUPTED:'Виписку збережено. Обробку не завершено — можна повторити.',STATEMENT_PROCESSING_FAILED:'Не вдалося обробити виписку. Файл збережено. Спробуй ще раз.',STATEMENT_PROCESSING_CONFLICT:'У виписці є суперечливі дані. Файл збережено.',STATEMENT_PROCESSING_READBACK:'Перевірка імпорту не пройшла. Зміни скасовано, файл збережено.',STATEMENT_PROCESSING_UNSUPPORTED:'Файл збережено, але його формат ще не підтримує обробку.',STATEMENT_TOO_LARGE:'Файл завеликий. Максимум — 8 МБ.',STATEMENT_EMPTY:'Файл порожній. Обери іншу виписку.',STATEMENT_FORMAT_UNSUPPORTED:'Цей формат не підтримується.',STATEMENT_ACCOUNT_UNRECOGNIZED:'Не вдалося розпізнати виписку. Файл не збережено.',STATEMENT_ACCOUNT_AMBIGUOUS:'Не вдалося однозначно визначити рахунок. Файл не збережено.',STATEMENT_ACCOUNT_INVALID:'Рахунок недоступний. Онови список.',STATEMENT_ACCOUNT_CONFLICT:'Дані виписки не збігаються з попереднім імпортом.',STATEMENT_COPY_CONFLICT:'Не вдалося перевірити локальну копію.',STATEMENT_SECURE_COPY_CONFLICT:'Не вдалося перевірити захищену копію.',STATEMENT_BACKUP_FAILED:'Не вдалося створити резервну копію. Спробуй ще раз.',REVISION_CONFLICT:'Дані змінилися. Спробуй ще раз.',SESSION_REQUIRED:'Сесія завершилась. Онови сторінку.',STATEMENTS_UNAVAILABLE:'Сховище зараз недоступне.'})[code]??'Не вдалося зберегти виписку. Спробуй ще раз.';
/** RRF-07: one short line per failed recalculation. */
const refreshMessage=code=>({REPORT_REFRESH_BUSY:'Спершу дочекайся завершення імпорту.',REPORT_REFRESH_RATES:'Немає курсу валют для нових операцій. Спробуй пізніше.',REPORT_REFRESH_REVIEW:'Звіт не перераховано: нові операції потребують перевірки.',REPORT_REFRESH_CONFLICT:'Дані змінилися під час перерахунку. Спробуй ще раз.'})[code]??'Не вдалося перерахувати звіт. Спробуй ще раз.';
/** A wallet address reads 0x1234…5678; the full one stays in the row title. */
const shortAddress=name=>/^0x[0-9a-f]{40}$/i.test(String(name??''))?`${name.slice(0,6)}…${name.slice(-4)}`:name;
const uploadIcon='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 16V4m-4 4 4-4 4 4M4 15v5h16v-5"/></svg>';

export function renderAccountUpdates(){return `<div class="head"><div><h1 tabindex="-1">Виписки</h1></div><button type="button" class="account-refresh" data-account-reload aria-label="Оновити список" title="Оновити список"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 17.9 17"/></svg></button><form id="statement-upload-form" class="statement-upload"><button type="button" class="report-recalculate" data-report-refresh hidden>Перерахувати звіт</button><label class="statement-file" title="Рахунок визначиться автоматично">${uploadIcon}<span data-file-label>Додати виписку</span><input name="statement" type="file" accept=".csv,.xls,.xlsx,.pdf" aria-label="Обрати виписку" aria-describedby="statement-upload-hint"></label><span id="statement-upload-hint" hidden>Рахунок визначиться автоматично</span><div class="statement-feedback" hidden><progress data-statement-progress aria-label="Обробка виписки" hidden></progress><p data-statement-result role="status"></p><button type="button" data-statement-retry hidden>Спробувати ще раз</button></div></form></div><div class="account-updates"><div data-account-list><p class="empty">Завантаження…</p></div></div>`;}

const integrationProviders={monobank:'monobank','privat-fop':'privatbank','privat-personal':'privatbank',wise:'wise',revolut:'revolut',erste:'erste',zen:'zen',ibkr:'ibkr'};
const integrationPhase=s=>s.id==='zen'&&s.code==='INTEGRATION_ZEN_PREPARING'?'ZEN готує виписку — зазвичай 15–30 хв…':s.progress?.phase==='importing'&&s.progress.total?`Оброблено ${s.progress.completed} з ${s.progress.total}`:({opening:'Відкриваю Brave…',authenticating:'Очікую входу в банк…',exporting:'Експортую виписку…',acquiring:'Отримую дані…',queued:'Очікує черги імпорту…',checking:'Перевіряю виписку…',backup:'Створюю резервну копію…',importing:'Імпортую…',verifying:'Перевіряю результат…'})[s.progress?.phase]??'Оновлюю…';
const integrationText=s=>s.state==='complete'&&s.code==='INTEGRATION_WINDOW_ONLY'?'Імпортовано останні 30 днів. Давніший пропуск потребує виписки.':s.state==='waiting'?(s.progress?.phase==='opening'?integrationPhase(s):s.code==='INTEGRATION_MAIL_AUTH_REQUIRED'?'Увійди в Gmail у Brave.':s.mode==='api'?'Введи токен у Brave.':s.mode==='file'?'Обери виписку у Brave.':'Увійди в банк у Brave. Далі оновлення продовжиться автоматично.'):s.state==='running'?integrationPhase(s):s.code==='INTEGRATION_IMPORT_WARNINGS'?'Імпортовано. Частина даних потребує перевірки.':s.state==='failed'?({STATEMENT_SOURCE_OVERLAP_UNRESOLVED:"Нова виписка суперечить збереженим даним. Імпорт зупинено.",INTEGRATION_BANK_FILE_FAILED:"Не вдалося отримати файл із банківського листа.",INTEGRATION_BANK_LINK_INVALID:"Посилання на банківську виписку не пройшло перевірку.",INTEGRATION_MAIL_SETUP_REQUIRED:"Потрібна адреса пошти для банківської виписки.",INTEGRATION_MAIL_ACCESS_REQUIRED:"Потрібен дозвіл MoneyWave Local на Приват24 і Gmail.",INTEGRATION_ZEN_ACCESS_REQUIRED:"Потрібен дозвіл MoneyWave Local на my.zen.com.",INTEGRATION_AUTH_REQUIRED:'Потрібне нове підключення.',INTEGRATION_ACCOUNT_UNRECOGNIZED:'Рахунок не розпізнано.',INTEGRATION_NO_FILES:'Виписку не отримано.',INTEGRATION_EXPORT_FAILED:'Не вдалося експортувати виписку. Спробуй ще раз.',INTEGRATION_BROWSER_FAILED:'Не вдалося виконати оновлення у Brave.',INTEGRATION_WINDOW_FAILED:'Не вдалося відкрити Brave.',INTEGRATION_FLEX_LAYOUT:'Перевір поля Flex Query.',INTEGRATION_FLEX_ASSETS_UNSUPPORTED:'У Flex є активи, які ще не підтримуються.',INTEGRATION_BUSY:'Інший імпорт ще працює.',INTEGRATION_BROWSER_SETUP_REQUIRED:'Потрібне локальне розширення MoneyWave для Brave.',INTEGRATION_BRIDGE_BUSY:'Інше вікно MoneyWave вже керує Brave.',INTEGRATION_EXPORT_LAYOUT_CHANGED:'Експорт цього банку ще не перевірено для автоматичного оновлення.',INTEGRATION_ACCOUNT_COVERAGE_INCOMPLETE:'Оновлено лише частину рахунків банку.',INTEGRATION_EXPORT_COVERAGE_INCOMPLETE:'Виписка не охоплює потрібний період. Оновлення не завершено.',INTEGRATION_HISTORY_REQUIRED:'Бракує підтвердженої початкової дати для оновлення.'})[s.code]??'Оновлення не завершено. Спробуй ще раз.':s.state==='cancelled'?(s.files?'Імпортовано. Отримання зупинено.':'Скасовано.'):s.state==='complete'?(s.report==='refresh_required'?'Імпортовано. Звіт потребує перерахунку.':'Оновлено.') :'';
const integrationIcon='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 17.9 17"/></svg>';
/** One provider's parts of the card heading (AU-10): actions, status lines and the progress bar. */
function integrationParts(provider,rows,statuses){
 return statuses.filter(s=>integrationProviders[s.id]===provider&&(s.id!=='privat-fop'||rows.some(a=>a.scope==='SOLE_PROPRIETOR'))&&(s.id!=='privat-personal'||rows.some(a=>a.scope==='PERSONAL'))).map(s=>{
  const running=['waiting','running'].includes(s.state),api=s.mode==='api',connect=api&&s.state==='disconnected',label=connect?'Підключити':s.mode==='file'?'Обрати виписку':'Оновити',text=integrationText(s),progress=s.progress,determinate=s.state==='running'&&progress?.phase==='importing'&&progress.total>0,checked=s.lastSuccessfulAt&&checkedDate(s.lastSuccessfulAt);
  return {
   actions:`<button type="button" class="${running?'integration-cancel':'integration-primary'}" data-integration-id="${s.id}" data-integration-action="${running?'cancel':connect?'connect':'start'}">${running?'Скасувати':integrationIcon+label}</button>${api&&!connect&&!running?`<button type="button" class="integration-settings" data-integration-id="${s.id}" data-integration-action="connect" aria-label="Налаштувати підключення ${esc(providerNames[provider])}" title="Налаштувати підключення">⋯</button>`:''}`,
   notes:`${text?`<p class="integration-status" data-integration-state="${s.state}" role="status">${esc(text)}</p>`:''}${s.mode!=='file'&&checked?`<p class="integration-checked">Перевірено <time datetime="${esc(s.lastSuccessfulAt)}">${esc(checked)}</time></p>`:''}`,
   progress:running?`<progress class="integration-progress" aria-label="${esc(text)}" ${determinate?`max="${progress.total}" value="${progress.completed}"`:''}></progress>`:''
  };
 });
}

export function accountRows(accounts,statuses=[]){
 if(!accounts.length)return '<p class="empty">Рахунків ще немає.</p>';
 const groups=new Map(),providerOrder=new Map();
 for(const a of accounts){if(!providerOrder.has(a.provider))providerOrder.set(a.provider,providerOrder.size);const scope=a.provider==='privatbank'&&['PERSONAL','SOLE_PROPRIETOR'].includes(a.scope)?a.scope:null,key=scope?`${a.provider}:${scope}`:a.provider;if(!groups.has(key))groups.set(key,{provider:a.provider,scope,rows:[]});groups.get(key).rows.push(a);}
 const later=['cash','ibkr','near','ethereum'],card=({provider,scope,rows},index)=>{const parts=integrationParts(provider,rows,statuses),notes=parts.map(p=>p.notes).join(''),actions=parts.map(p=>p.actions).join('');
  return `<section class="account-bank" aria-labelledby="account-bank-${index}"><div class="account-bank-heading"><div class="account-bank-title"><h2 id="account-bank-${index}">${esc(providerNames[provider]??provider)}${scope?`<span class="account-bank-scope">${scope==='SOLE_PROPRIETOR'?'ФОП':'Особисті'}</span>`:''}</h2>${notes}</div>${actions?`<div class="integration-actions">${actions}</div>`:''}</div>${parts.map(p=>p.progress).join('')}<ul>${rows.map(a=>`<li class="account-bank-row"><div class="account-name" title="${esc(a.name)}"><span>${esc(shortAddress(a.name))}</span>${a.scope==='SOLE_PROPRIETOR'&&provider!=='privatbank'?'<small>ФОП</small>':''}</div><span class="account-currency">${esc(a.currency)}</span><span class="account-date${a.dataThrough?'':' account-date-empty'}" title="${a.source==='manual'?'Ручне спостереження за місяць':'Остання дата оброблених даних'}">${esc(dataDate(a))}</span></li>`).join('')}</ul></section>`;};
 return `<div class="account-banks">${[...groups.values()].sort((a,b)=>Number(later.includes(a.provider))-Number(later.includes(b.provider))||providerOrder.get(a.provider)-providerOrder.get(b.provider)||Number(a.scope==='PERSONAL')-Number(b.scope==='PERSONAL')).map(card).join('')}</div>`;
}

/** One file selection archives, processes and refreshes; no account controls. `onReportRefreshed` (optional) hears about a
 * recalculated report or an import that changed the data revision, so the other chapters reread it (RRF-07); `onReportState`
 * (optional) hears whether the report waits for a recalculation, for the header's Виписки mark (UIP-08). */
export function mountAccountUpdates(root,{csrf,reloadButton,onReportRefreshed,onReportState}){
 const form=root.querySelector('#statement-upload-form');if(!form)return;
 const list=root.querySelector('[data-account-list]'),fileInput=form.elements.statement,result=form.querySelector('[data-statement-result]'),feedback=form.querySelector('.statement-feedback'),retry=form.querySelector('[data-statement-retry]'),label=form.querySelector('[data-file-label]'),bar=form.querySelector('[data-statement-progress]'),reload=reloadButton;
 let revision=null,busy=false,retryArtifact=null,accounts=[],integrations=[],integrationPolling=false;
 const changedData=()=>{try{onReportRefreshed?.();}catch{/* A listener's failure never breaks the upload flow. */}};
 // RRF-07: «Перерахувати звіт» shows only while the report is stale and nothing is importing.
 const recalc=form.querySelector('[data-report-refresh]');let reportRequired=false,recalculating=false;
 const reportState=required=>{try{onReportState?.(required);}catch{/* The header mark never breaks the page. */}};
 const drawRecalc=()=>{if(!recalc)return;const importing=busy||integrations.some(s=>['waiting','running'].includes(s.state));recalc.hidden=!recalculating&&(!reportRequired||importing);recalc.disabled=recalculating;recalc.textContent=recalculating?'Перераховую…':'Перерахувати звіт';recalc.setAttribute('aria-busy',String(recalculating));};
 const draw=()=>{list.innerHTML=accountRows(accounts,integrations);drawRecalc();};
 async function loadReportState(){
  if(!recalc)return;
  try{const response=await fetch('/api/report-refresh'),data=await response.json();if(!response.ok)throw new Error();if(!form.isConnected)return;reportRequired=data.required;reportState(reportRequired);drawRecalc();if(data.running)void recalculate();}catch{/* The button stays as it was. */}
 }
 // A long run answers 202 while it works; asking again joins it (MW-055).
 async function recalculate(){
  if(recalculating)return;recalculating=true;drawRecalc();
  try{
   for(;;){
    const response=await fetch('/api/report-refresh',{method:'POST',headers:{'Content-Type':'application/json','X-Moneywave-Csrf':csrf},body:'{}'}),data=await response.json();
    if(response.status!==202){if(!response.ok)throw new Error(data.error);break;}
    await new Promise(resolve=>setTimeout(resolve,2000));if(!form.isConnected)return;
   }
   if(!form.isConnected)return;
   reportRequired=false;reportState(false);tell('Звіт перераховано.');changedData();await loadIntegrations();
  }catch(error){if(form.isConnected)tell(refreshMessage(error.message),true);}
  finally{recalculating=false;drawRecalc();}
 }
 recalc?.addEventListener('click',()=>void recalculate());
 async function loadIntegrations(){try{const response=await fetch('/api/account-integrations'),data=await response.json();if(!response.ok)throw new Error();if(form.isConnected){integrations=data.integrations;draw();}return integrations.some(s=>['waiting','running'].includes(s.state));}catch{return false;}}
 async function pollIntegrations(){if(integrationPolling)return;integrationPolling=true;try{while(form.isConnected&&await loadIntegrations())await new Promise(resolve=>setTimeout(resolve,1000));if(form.isConnected){await load();await loadReportState();}}finally{integrationPolling=false;}}
 list.addEventListener('click',async event=>{const button=event.target.closest?.('[data-integration-id]');if(!button)return;button.disabled=true;try{const response=await fetch('/api/account-integrations/'+button.dataset.integrationAction,{method:'POST',headers:{'Content-Type':'application/json','X-Moneywave-Csrf':csrf},body:JSON.stringify({id:button.dataset.integrationId})}),data=await response.json();if(!response.ok)throw new Error(data.error);integrations=data.integrations;draw();void pollIntegrations();}catch(error){tell(error.message==='INTEGRATION_AUTH_REQUIRED'?'Потрібне нове підключення.':error.message==='INTEGRATION_BUSY'?'Інший імпорт ще працює.':'Не вдалося почати оновлення. Спробуй ще раз.',true);draw();}});
 const tell=(text,error=false)=>{feedback.hidden=false;result.textContent=text;result.classList.toggle('statement-error',error);};
 const sync=()=>{if(!form.isConnected)return;drawRecalc();reload.disabled=busy;fileInput.disabled=busy||revision===null;retry.disabled=busy;label.textContent=busy?'Обробка…':'Додати виписку';form.setAttribute('aria-busy',String(busy));};
 async function load(){
  reload.disabled=true;
  try{
   const response=await fetch('/api/accounts'),data=await response.json();if(!response.ok)throw new Error(data.error);
   if(!form.isConnected)return false;
   const changed=revision!==null&&data.revision!==revision;
   revision=data.revision;accounts=data.accounts;draw();if(changed)changedData();return true;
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
    retryArtifact=null;const refreshed=await load();void loadReportState();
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
  if(await loadIntegrations())void pollIntegrations();else void loadReportState();
  try{const response=await fetch('/api/account-statements/progress'),value=await response.json();if(!response.ok)throw new Error(value.error);if(form.isConnected&&value.processing&&value.processing.status!=='complete')await follow(value.processing);}
  catch{if(form.isConnected)tell('Не вдалося перевірити стан обробки. Онови сторінку.',true);}
  finally{busy=false;sync();}
 })();
}
