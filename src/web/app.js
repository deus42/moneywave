import {renderBankWaves,mountBankWaves,disposeBankWaves} from './wave-banks.js';
import {renderAccountUpdates,mountAccountUpdates} from './account-updates.js';
import {mountInvestmentAnalytics} from './investment-analytics.js';
import {renderFlowWaves,mountWaveSankey,disposeWaveSankey,spendingFlow,foldSpending,renderSpendingFlow,mountSpendingSankey} from './wave-sankey.js';
import {chapterCurrent,createNavigation,navigationUrl,readNavigationUrl,shouldNavigateInPlace,normalizeCitizenshipState} from './navigation.js';
import {renderCitizenship,mountCitizenship} from './citizenship.js';
import {createAmountPrivacy} from './privacy.js';
import {capitalOverviewCard,mountCapitalCharts,capitalPeriodDelta} from './capital-chart.js';
import {renderInvestments,investmentPoints,withBenchmarks} from './investments.js';
import {mountNearPerformance} from './near-performance.js';
import {cashAmount,cashPoints,presentParts,mountCashChart,cashRunRate} from './cash-chart.js';
import {categoryIdentity,categoryTile,iconSvg,monogram} from './identity.js';
import {merchantName} from './merchant-name.js';
import {esc,exactEuro,shortMonths,monthAbbr,fullMonths,prettyProvider,infoIcon,infoTip} from './format.js';
import {renderCategoryInsights,renderCategoryComparison,mountCategoryInsights} from './category-insights.js';
import {fillScreen,keepSearchFocus} from './dom-patch.js';
import {bindInfoPopovers,bindModalBackdrop,openModalShell,closeModalShell,MODAL_BACKGROUND} from './modal.js';
import {inlineCategoryEligible,inlineRowChange,openInlineCategory} from './inline-category.js';
import {isPaletteShortcut,openCommandPalette} from './command-palette.js';
import {buildActionInbox,renderActionInboxModal,inboxLabel} from './action-inbox.js';
import {monthlySeries,rateText,mountMonthlyChart,disposeMonthlyChart} from './monthly-chart.js';
import {titlePeriod as periodTitle,periodIcon,monthRange,periodCalendarHtml,renderPeriodToolbar,previewRange,openPeriodPopover,closePeriodPopover} from './period-picker.js';
const amountPrivacy=createAmountPrivacy({root:document.body,button:document.querySelector('#amount-privacy'),storage:{getItem:key=>window.localStorage.getItem(key),setItem:(key,value)=>window.localStorage.setItem(key,value)},window});
/* Local presentation only. Financial aggregates come from the protected server. */
const $ = (s) => document.querySelector(s);
const euro = (minor, digits=0) => minor === null || minor === undefined ? '—' : `${Number(minor)<0?'−':''}€${new Intl.NumberFormat('uk-UA',{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(Math.abs(Number(minor))/100)}`;
const percent = (v,base) => base > 0 ? `${(v/base*100).toLocaleString('uk-UA',{maximumFractionDigits:2})}%` : '—';
const signedEuro=v=>`${v>0?'+':''}${euro(v,v!==0&&Math.abs(v)<100?2:0)}`;
const categoryName=c=>Object.hasOwn(workspace.state.categoryNames??{},c)?workspace.state.categoryNames[c]:c;
const operationLabels={expense:'Витрата / повернення',cash_fx:'Купівля валюти готівкою',fx:'Купівля валюти',excluded:'Інший переказ / поза витратами'};
const rowOperationType=r=>r.operationType??(r.excluded?'excluded':'expense');
/** An operation without an assignment: the Операції filter «Без призначення» and the action inbox (UIP-12). */
const reviewRow=r=>r.unresolved&&r.excluded&&rowOperationType(r)==='excluded';
const rowCategoryLabel=r=>rowOperationType(r)==='expense'?categoryName(r.group):operationLabels[rowOperationType(r)];
/** Dates in short words (UIP-01): «28 вер 2090»; a month alone reads «вер 2090». */
const date = v => {const [y,m,d]=String(v??'').slice(0,10).split('-');return y&&m?`${d?`${Number(d)} `:''}${shortMonths[Number(m)-1]} ${y}`:y||'—';};
const dateRange = (from,to) => `${date(from)} – ${date(to)}`;
// One shared ⓘ popover for the whole site (UIP-08); its runtime lives in modal.js.
const infoPopovers=bindInfoPopovers();
let waveData=null,waveKey='',waveState='idle',waveRequest=0,waveScroll=null,waveRoot='';
const pages = {overview:'Огляд',investments:'Інвестиції',budget:'Бюджет',cash:'Готівка',events:'Поїздки',purchases:'Покупки',transactions:'Операції',accounts:'Виписки',citizenship:'Громадянство'};
let citizenshipRates=null,citizenshipState=normalizeCitizenshipState(),citizenshipData=null,citizenshipAdvice=null,citizenshipError=false,citizenshipRequest=null,disposeCitizenship=null;
async function loadCitizenship(){
 // CIT-39: the ticker reads public quotes only; a failure leaves it hidden and never blocks the chapter.
 if(!view?.marketRates&&!citizenshipRates)api('/api/market-rates').then(r=>{citizenshipRates=r.marketRates??null;if(page==='citizenship')renderMarketTicker();},()=>null);
 if(citizenshipData)return;
 // CIT-15: private local advice is optional; its failure never hides the public catalog.
 if(!citizenshipRequest)citizenshipRequest=Promise.all([api('/api/citizenship'),api('/api/citizenship/advice').then(r=>r?.advice??null,()=>null)]).then(([data,advice])=>{if(!Array.isArray(data.countries)||data.countries.length!==34||!Array.isArray(data.sources))throw new Error('CITIZENSHIP_INVALID');citizenshipData=data;citizenshipAdvice=advice&&Array.isArray(advice.criteria)?advice:null;citizenshipError=false;}).catch(()=>{citizenshipError=true;}).finally(()=>{citizenshipRequest=null;});
 await citizenshipRequest;
}
let investmentData=null,investmentPeriod='';
let workspace, view, previous, capitalHistory=[], page='overview', period='', category='', query='', allCollections=false, seasonOnly=false, generation=0, selectedRowIds=new Set();
// UIP-11: operations chosen for one bulk edit, the open inline category list and the open quick search.
let selectedTxIds=new Set(),bulkSaving=false,inlinePicker=null,inlineClosed=null,palette=null;
let transactionFiltersOpen=false, transactionLimit=80, budgetSort='spent', budgetSortDirection='desc', budgetOutliersExpanded=false, collectionQuery='', collectionKind='all', transactionStatus='all', transactionProvider='', formBaseline='';
const selectedCapital=()=>view.capital;
const inPeriod=value=>value.slice(0,7)>=view.range.from.slice(0,7)&&value.slice(0,7)<=view.range.to.slice(0,7);
const calendarMonths=()=>workspace.calendar?.months??workspace.report.months.map(m=>m.month);
const validPeriod=value=>{if(value==='all'||value==='last12')return true;const range=monthRange(value);return range?calendarMonths().some(m=>m>=range.from&&m<=range.to):calendarMonths().some(m=>m===value||m.slice(0,4)===value);};
const nativeAmount=r=>r.nativeMinor!=null&&r.currency?`${new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2}).format(Math.abs(Number(r.nativeMinor))/100)} ${r.currency}`:null;
const usd=minor=>minor===null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(minor/100);
const detailPage = $('#detail-page');
let navigation, activePanel=null, navigationRender=0, pendingLeave=null;
const navigationDefaults={page:'overview',period:'',category:'',query:'',transactionLimit:80,transactionStatus:'all',transactionProvider:'',budgetSort:'spent',budgetSortDirection:'desc',budgetOutliersExpanded:false,collectionQuery:'',collectionKind:'all',allCollections:false,seasonOnly:false,openCollection:'',waveRoot:'',panel:null,scroll:0,focus:null};
function focusSelector(){
 const el=document.activeElement;if(!el||el===document.body)return null;
 if(el.id)return '#'+CSS.escape(el.id);
 for(const attr of ['data-row','data-outlier','data-category','data-collection','data-budget','data-budget-sort','data-page','data-period','data-action','data-rename-category'])if(el.hasAttribute(attr))return `[${attr}="${CSS.escape(el.getAttribute(attr))}"]`;
 return null;
}
function captureNavigation(){return {page,period,category,query,transactionLimit,transactionStatus,transactionProvider,budgetSort,budgetSortDirection,budgetOutliersExpanded,collectionQuery,collectionKind,allCollections,seasonOnly,openCollection,waveRoot,citizenship:citizenshipState,panel:activePanel,scroll:window.scrollY,focus:focusSelector()};}
function locationNavigation(){
 return readNavigationUrl(location.pathname+location.search,{defaults:navigationDefaults,pages,validPeriod,validCategory:value=>categoryKeys().includes(value)});
}
// Records open in a centered modal over their page (owner, 2026-11-17, UIP-08; replaces the UIV-02 side panel and phone sheet);
// reports, trips and purchases keep the full page, and so do records opened from them (`stack`).
const recordPanels=new Set(['row','operationSplit','cashExpense','cashBalance','cashRecurring','payment','categoryName','categories','budget','budgetOutlier','inbox']);
const cashFocus={cashExpense:'#cash-amount',cashBalance:'#balance-amount',cashRecurring:'#recurring-amount'};
// The action inbox (UIP-12) opens from the header, so it stays a centered modal on every chapter.
const recordModal=()=>recordPanels.has(activePanel?.type)&&!activePanel.stack&&(activePanel.type==='inbox'||!['overview','investments'].includes(page));
function renderNavigation(){
 const button=$('#navigation-back');if(!button)return;
 const previous=navigation?.previous(),labels={citizenship:'До громадянства',overview:'До огляду',investments:'До інвестицій',budget:'До бюджету',cash:'До готівки',transactions:'До операцій',events:'До поїздок',purchases:'До покупок'};
 labels.accounts='До рахунків';
 const target=previous?.page??(activePanel?.type==='row'?'transactions':page==='transactions'?'budget':'overview');
 button.hidden=recordModal()||!activePanel&&!(page==='transactions'&&category);button.disabled=!navigation;
 $('#navigation-forward').hidden=!navigation?.canForward();
 button.textContent='← '+(previous?.panel?'Назад':labels[target]);
}
const statementDraft=()=>Boolean($('#statement-upload-form [name=statement]')?.files?.length);
function requestLeave(resume){
 if(statementDraft()&&detailPage.hidden){if(window.confirm('Виписку ще не збережено. Залишити цю сторінку?'))resume();return;}
 pendingLeave=resume;
 const el=$('#discard-changes');el.hidden=false;el.innerHTML='<p>Є незбережені зміни. Залишити цю форму?</p><button type="button" class="chip" data-action="keepEditing">Продовжити редагування</button><button type="button" class="link red" data-action="discard">Відкинути зміни й повернутися</button>';el.querySelector('button').focus();
}
function clearDetail(){disposeMonthlyChart();infoPopovers.hideTip();closeModalShell(detailPage);formBaseline='';pendingLeave=null;}
async function showActivePanel(){
 const p=activePanel,panels={cashExpense:()=>cashExpenseEdit(p.id),cashBalance:()=>cashBalanceEdit(p),cashRecurring:()=>cashRecurringEdit(p.id),row:()=>rowEdit(p.id),operationSplit:()=>operationSplitEdit(p.id),categoryName:()=>categoryEdit(p.category),categories:categoriesEdit,budgetYears:showBudgetYears,budget:()=>budgetEdit(p.category??''),budgetOutlier:()=>showBudgetOutlier(p.id),collection:()=>collectionEdit(p.id??null,p.kind??'trip'),collectionSettings:()=>collectionEdit(p.id,'trip',true),collectionLinks:()=>collectionLinkEdit(p.id),payment:()=>paymentEdit(p.collectionId,p.id),accounts:()=>showAccounts(p.provider),crypto:()=>open('Крипто',cryptoBox()),monthly:showMonthly,costs:showCosts,savings:showSavings,history:showHistory,inbox:showInbox};
 try{await panels[p.type]?.();}catch(error){failure(error);}
}
async function restoreNavigation(state){
 const token=++navigationRender,from=recordModal()?activePanel:null,sameChapter=state.page===page,samePeriod=Boolean(view)&&state.period===period,samePage=samePeriod&&sameChapter,y=window.scrollY;
 // Even a cached chapter switch supersedes an in-flight period/investment read.
 ++generation;$('#screen').removeAttribute('aria-busy');$('#periods').classList.remove('loading');
 palette?.close(false);clearDetail();waveScroll=null;resetPowerTools(samePage);
 ({page,category,query,transactionLimit,transactionStatus,transactionProvider,budgetSort,budgetSortDirection,budgetOutliersExpanded=false,collectionQuery,collectionKind,allCollections,seasonOnly,openCollection='',waveRoot}=state);
 activePanel=state.panel;
 if(page==='citizenship'){
  citizenshipState=normalizeCitizenshipState(state.citizenship);activePanel=null;render();
  await loadCitizenship();if(token!==navigationRender)return;render();
  window.scrollTo(0,state.scroll??0);
  (state.focus?document.querySelector(state.focus):$('#page-heading h1'))?.focus({preventScroll:true});
  return;
 }
 if(!workspace){workspace=await api('/api/workspace');if(token!==navigationRender)return;loadCapitalHistory();}
 // A record panel opens and closes over the loaded page, and a chapter, tab or drill-down change keeps the loaded period of the same data revision (UIN-08); only Investments without its data reads again.
 if(samePage)render();
 else if(samePeriod&&(page!=='investments'||investmentPeriod===`${period}|${workspace.revision}`)){
  // A cheap revision probe keeps changes made in another tab visible.
  const fresh=await api('/api/revision').then(r=>r.revision===workspace.revision,()=>false);
  if(token!==navigationRender)return;
  if(fresh)render();else{loadCapitalHistory();await selectPeriod(state.period);}
 }else await selectPeriod(state.period);
 if(token!==navigationRender)return;
 if(!sameChapter)enterScreen();
 if(token!==navigationRender)return;
 if(activePanel)await showActivePanel();
 if(token!==navigationRender)return;
 // Closing a record panel leaves the page where the reader is and focuses the record's row.
 const stay=samePage&&from&&!activePanel;
 window.scrollTo(0,stay?y:state.scroll);
 // Waves load after the overview; when the page was still too short for this position, their arrival completes it.
 if(page==='overview'&&!activePanel&&waveState==='loading'&&window.scrollY+2<state.scroll)waveScroll={y:state.scroll,at:window.scrollY};
 const focus=stay?recordTrigger(from)??(state.focus?document.querySelector(state.focus):null):state.focus?document.querySelector(state.focus):null;
 if(focus?.getClientRects().length)focus.focus({preventScroll:true});
 else (activePanel&&cashFocus[activePanel.type]?$(cashFocus[activePanel.type]):activePanel?$('#detail-title'):$('#page-heading h1'))?.focus({preventScroll:true});
 renderNavigation();
}
function navigate(patch){return navigation.visit({...captureNavigation(),panel:null,scroll:0,focus:null,...patch});}
function showPanel(panel,fromPage=false){
 if(fromPage&&recordModal()&&activePanel.type===panel.type&&activePanel.id===panel.id&&activePanel.category===panel.category&&activePanel.collectionId===panel.collectionId)return;
 // Another record opened from the page replaces the open one, so Back and × still return to the page.
 if(fromPage&&recordModal()&&recordPanels.has(panel.type))return switchRecord(panel);
 const stack=panel.type!=='inbox'&&recordPanels.has(panel.type)&&Boolean(activePanel)&&!recordModal(),side=recordPanels.has(panel.type)&&!stack;
 return navigation.visit({...captureNavigation(),panel:stack?{...panel,stack:true}:panel,scroll:side?window.scrollY:0,focus:null});
}
function switchRecord(panel,focus='#detail-title'){
 const go=async()=>{activePanel=panel;await showActivePanel();markOpenRecord();navigation.remember();(detailPage.querySelector(focus)??$('#detail-title'))?.focus({preventScroll:true});};
 if(formBaseline!==formFingerprint()){requestLeave(go);return;}
 return go();
}
/** Records listed beside the panel, in page order. */
const listedRecords=()=>[...new Set([...document.querySelectorAll('#screen [data-row]')].map(el=>el.dataset.row))];
function stepRecord(delta){const ids=listedRecords(),next=ids[ids.indexOf(activePanel?.id)+delta];if(activePanel?.type==='row'&&ids.includes(activePanel.id)&&next)return switchRecord({type:'row',id:next},`[data-step="${delta}"]:not(:disabled)`);}
const recordTrigger=p=>p.trigger?document.querySelector(p.trigger):p.type==='budget'?document.querySelector(`#screen [data-budget="${CSS.escape(p.category??'')}"]`):p.id?document.querySelector(`#screen [${p.type==='budgetOutlier'?'data-outlier':'data-row'}="${CSS.escape(p.id)}"]`):null;
function markOpenRecord(){
 document.querySelectorAll('#screen .is-open').forEach(el=>el.classList.remove('is-open'));
 const trigger=recordModal()?recordTrigger(activePanel):null;(trigger?.closest('li,tr')??trigger)?.classList.add('is-open');
}
function panelBar(){
 const ids=activePanel.type==='row'?listedRecords():[],i=ids.indexOf(activePanel.id);
 const icon=d=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
 return `<div class="panel-bar"><button type="button" class="panel-button" data-action="close" aria-label="Закрити" title="Закрити">${icon('M6 6l12 12M18 6 6 18')}</button>${activePanel.type==='row'?`<div class="panel-steps"><button type="button" class="panel-button" data-step="-1" aria-label="Попередній запис" title="Попередній запис" ${i>0?'':'disabled'}>${icon('m6 15 6-6 6 6')}</button><button type="button" class="panel-button" data-step="1" aria-label="Наступний запис" title="Наступний запис" ${i>=0&&i<ids.length-1?'':'disabled'}>${icon('m6 9 6 6 6-6')}</button></div>`:''}</div>`;
}
// The modal shell (modal.js) makes everything behind it inert; the page keeps its layout and scroll under the backdrop.
bindModalBackdrop($('#record-backdrop'),()=>{if(recordModal()&&!detailPage.hidden)close();});
function goBack(){if(navigation.canBack())navigation.back();else if(activePanel?.type==='row')close();else navigate({page:page==='transactions'?'budget':'overview',category:'',query:''});}

async function api(path,body,options={}) {
  const response = await fetch(path,body ? {method:'POST',headers:{'Content-Type':'application/json','X-Moneywave-Csrf':workspace.csrf},body:JSON.stringify(body)} : options);
  const value = await response.json();
  if(!response.ok) throw new Error(value.error ?? 'REQUEST_FAILED');
  return value;
}
// Only read-only analytics are retried. Each attempt also bounds response-body reads on a stalled connection.
async function readAnalytics(path){
 const deadline=Date.now()+300000,url=path+(path.includes('?')?'&':'?')+'wait=0';
 for(let attempt=0;;){
  if(Date.now()>=deadline)throw new Error('ANALYTICS_TIMEOUT');
  let value;
  try{value=await api(url,undefined,{signal:window.AbortSignal.timeout(30000)});}
  catch(error){
   if(attempt===2||['SESSION_REQUIRED','REQUEST_DENIED','CHANGE_DENIED'].includes(error.message))throw error;
   await new Promise(resolve=>setTimeout(resolve,750*(++attempt)));continue;
  }
  if(!value?.pending)return value;
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
}
function formError(error){const el=$('#form-error');if(el){el.hidden=false;el.textContent=({SPLIT_TOTAL_MISMATCH:'Сума частин має точно дорівнювати списанню.',SPLIT_PARENT_ALREADY_LINKED:'Спочатку прибери прив’язку повного списання до покупки чи події.',SPLIT_PURCHASE_INVALID:'Частину витрат можна прив’язати лише до наявної покупки без ручної оплати. Прибери прив’язку перед видаленням покупки.',SPLIT_REQUIRES_UNLINKED_EXPENSE:'Розподіл доступний для витрати без пов’язаних повернень.',SPLIT_REQUIRES_NATIVE_DEBIT:'Потрібна точна сума списання у валюті рахунку.',SPLIT_CURRENCY_MISMATCH:'Валюта розподілу має збігатися з валютою списання.',CASH_RATE_UNAVAILABLE:'Немає підтвердженого курсу EUR на цю дату. Витрату ще не збережено; введені дані залишилися у формі.',CASH_ACCOUNT_INVALID:'Готівковий рахунок недоступний. Обери інший.',CASH_BEFORE_OPENING:'Ця дата передує початку обліку вибраного рахунку.',FUTURE_CASH_EXPENSE:'Вкажи сьогоднішню або минулу дату.',CASH_EXPENSE_EXISTS:'Цю витрату вже збережено. Відкрий її в Операціях.',CASH_EXPENSE_NOT_FOUND:'Цю витрату вже видалено. Онови сторінку.',CASH_BALANCE_FUTURE:'Цей місяць ще не закінчився.',CASH_BALANCE_EXISTS:'Залишок за цей місяць уже внесено.',CASH_BALANCE_FROM_WORKBOOK:'Цей місяць уже є в таблиці.',CASH_BALANCE_NOT_FOUND:'Цей залишок уже видалено. Онови сторінку.',CASH_RECURRING_EUR_ONLY:'Щомісячні витрати поки лише для готівки в EUR.',CASH_RECURRING_END_INVALID:'Остання оплата не може бути раніше першої.',CASH_RECURRING_EXISTS:'Цю витрату вже збережено.',CASH_RECURRING_NOT_FOUND:'Цю витрату вже видалено. Онови сторінку.',CATEGORY_NAME_TAKEN:'Така назва вже є в іншої категорії. Обери іншу.',CATEGORY_NOT_FOUND:'Категорію більше не знайдено. Онови сторінку.',AMOUNT_INVALID:'Вкажи суму цифрами, наприклад 12,50.',AMOUNT_NOT_POSITIVE:'Вкажи суму, більшу за нуль.',MANUAL_PAYMENT_WITH_BANK_DEBIT:'Прибери ручну суму: вже обрано банківську оплату.',PAYMENT_LINK_LOCKED:'Це прив’язане джерело з таблиці. Зміни його зв’язок окремо, щоб не подвоїти витрати.',LINK_INELIGIBLE:'Для прив’язки обери підтверджену нерозподілену витрату або повернення.',PAYMENT_LINK_INVALID:'Оплата з таблиці пов’язана з банківським записом. Збережи його прив’язку, щоб уникнути дублювання.',PAYMENT_ID_DUPLICATE:'Ця оплата вже є в записі.',REVISION_CONFLICT:'Дані змінилися в іншому вікні. Онови сторінку й повтори правку.'})[error.message]??'Не вдалося зберегти. Перевір поля та спробуй ще раз.';}else failure(error);}
// Each notice restarts the timer, so a quick second notice keeps its full 4.5 s.
let noticeTimer=null;
/** A short status toast; a reversible save carries «Скасувати» right in it and stays a little longer (UIP-08). */
function notice(message,{undo=false}={}) { const n=$('#notice');n.textContent=message;if(undo)n.insertAdjacentHTML('beforeend',' <button type="button" class="toast-undo" data-action="undo">Скасувати</button>');n.hidden=false;n.className='toast';window.clearTimeout(noticeTimer);noticeTimer=window.setTimeout(()=>{n.hidden=true;noticeTimer=null;},undo?6000:4500); }
function failure(error) {
  const messages={DATA_CHANGED:'Дані оновлюються в іншому вікні. Повтори вибір періоду.',FUTURE_MANUAL_PAYMENT:'Майбутню оплату додай як бюджет покупки. Ручна витрата має вже бути сплачена.',REVISION_CONFLICT:'Дані вже змінилися в іншому вікні. Оновлюю; повтори правку.',MANUAL_PAYMENT_WITH_BANK_DEBIT:'Уже обрано банківську оплату. Прибери ручну суму, щоб не врахувати витрату двічі.',LINK_ALREADY_ASSIGNED:'Ця оплата вже належить іншій події або покупці. Спочатку відв’яжи її там.',NOTHING_TO_UNDO:'Останню правку вже скасовано.',LINK_INELIGIBLE:'Не всі вибрані операції можна прив’язати до поїздки. Нічого не змінено.',PAYMENT_LINK_LOCKED:'Одна з операцій пов’язана з оплатою поїздки. Нічого не змінено.',ROW_NOT_FOUND:'Операцію більше не знайдено. Онови сторінку.',COLLECTION_NOT_FOUND:'Поїздку не знайдено. Онови сторінку.',SESSION_REQUIRED:'Сесію завершено. Онови сторінку.',WORKSPACE_NOT_INITIALIZED:'Фінансовий звіт ще не підключено.'};
  notice(messages[error.message] ?? 'Не вдалося зберегти або завантажити дані. Спробуй ще раз.');
  if(error.message === 'REVISION_CONFLICT') reload().catch(()=>{});
}
async function reload() { workspace=await api('/api/workspace');loadCapitalHistory();await selectPeriod(period); }
/** UIP-08: a quiet dot on the header's Виписки icon while the report waits for «Перерахувати звіт» (RRF-07). It reads the
 * existing state route once per load, import or recalculation and stays silent when the route is unavailable. */
let reportStale=false,reportRefreshRequest=0;
function markReportState(stale){
 reportStale=Boolean(stale);syncInbox();
 const link=$('.app-header a[data-page="accounts"]');if(!link)return;
 const label=stale?'Виписки · звіт потребує перерахунку':'Виписки';
 if(stale)link.dataset.stale='true';else delete link.dataset.stale;
 link.setAttribute('aria-label',label);link.title=label;
}
async function probeReportRefresh(){
 try{const response=await fetch('/api/report-refresh');if(!response.ok)return;const data=await response.json();markReportState(Boolean(data?.required));}catch{/* The mark stays as it was. */}
}
/** UIP-12 (MW-063): the quiet action inbox. Its items are facts the loaded page already holds for the selected period — the
 stale report mark, operations without an assignment, ended months without a cash balance (the same list as Готівка) and
 purchases or Amazon payments that need reconciling — so each count equals the list its jump opens. */
function inboxItems(){
 if(!workspace||!view)return [];
 const audit=workspace.purchaseLinkAudit;
 return buildActionInbox({reportStale,
  reviewRowsCount:allRows().filter(r=>!r.splitParent&&r.reportingScope!=='trip_only'&&inPeriod(r.date)&&reviewRow(r)).length,
  missingCashBalances:cashBehind(),
  // Without the link audit every purchase would read «потребує звірки», so nothing is counted then.
  purchaseReviewCount:audit?selectedCollections('purchase','review',{search:'',all:false}).length:0,
  unmatchedRetailerCount:audit?audit.unmatchedRetailerRows.filter(id=>{const r=reportRow(id);return Boolean(r)&&inPeriod(r.date);}).length:0});
}
/** The header control exists only while something needs attention: no item, no pixel. */
function syncInbox(){
 const button=$('#action-inbox');if(!button)return;
 const items=page==='citizenship'?[]:inboxItems();
 button.hidden=!items.length;
 if(!items.length){button.removeAttribute('aria-label');button.removeAttribute('title');return;}
 const label=inboxLabel(items.length);button.setAttribute('aria-label',label);button.title=label;
 const badge=button.querySelector('.inbox-badge');if(badge)badge.textContent=String(items.length);
}
function showInbox(){open('Потребує уваги',renderActionInboxModal(inboxItems()));}
/** RRF-07: a recalculated report or an import on Виписки changed the data. Reread the workspace, the selected period and capital
 * history in place (Виписки itself is not redrawn), so Огляд and Інвестиції open with the new report. */
async function refreshAfterReport(){
 const request=++reportRefreshRequest;
 void probeReportRefresh();
 investmentPeriod='';categoryInsightKey='';waveKey='';waveState='idle';
 loadCapitalHistory();
 const token=generation;
 try{
  const next=await api('/api/workspace'),result=await api(`/api/period?period=${encodeURIComponent(period)}`);
  if(request!==reportRefreshRequest||token!==generation||result.revision!==next.revision)return;
  workspace=next;view=result;previous=result.comparison;syncInbox();
 }catch{/* The next chapter switch probes the revision and reads again. */}
}
// Capital history feeds overview and investments; load it independently of the first render.
let capitalHistoryRequest=0,capitalHistoryRenderPending=false,capitalHistoryState='loading';
let investmentCashRequest=null;
function loadInvestmentCash(){
 if(page!=='investments'||!investmentData?.cashPending)return;
 const data=investmentData,key=investmentPeriod;
 if(investmentCashRequest?.data===data)return;
 const request={data};investmentCashRequest=request;
 request.promise=readAnalytics(`/api/investments?period=${encodeURIComponent(period)}&cash=1`).then(next=>{
  // A cached chapter switch doesn't invalidate this selection; a new period or revision does.
  if(investmentData!==data||investmentPeriod!==key)return;
  if(next.revision!==data.revision)throw new Error('DATA_CHANGED');
  investmentData=next;renderCapitalHistory();
 }).catch(()=>{if(investmentData===data&&investmentPeriod===key){investmentData={...data,cashPending:false,cashError:true};renderCapitalHistory();}}).finally(()=>{if(investmentCashRequest===request)investmentCashRequest=null;});
}
function retryInvestmentCash(){if(!investmentData?.cashError)return;investmentData={...investmentData,cashPending:true,cashError:false};render();}
function renderCapitalHistory(){if(!view||!['overview','investments'].includes(page)||!detailPage.hidden)return;if($('#period-popover')&&!$('#period-popover').hidden){capitalHistoryRenderPending=true;return;}const y=window.scrollY;render();window.scrollTo(0,y);}
function loadCapitalHistory(){
 const token=++capitalHistoryRequest,before=capitalHistory;
 if(!capitalHistory.length)capitalHistoryState='loading';
 return readAnalytics('/api/capital-history').then(points=>{
  // A newer request, or a refresh that already replaced the history, wins.
  if(token!==capitalHistoryRequest||capitalHistory!==before)return;
  capitalHistory=points;capitalHistoryState='ready';
  if($('#period-popover')&&!$('#period-popover').hidden){capitalHistoryRenderPending=true;return;}
  renderCapitalHistory();
 }).catch(error=>{
  if(token!==capitalHistoryRequest)return;
  // Without earlier points the overview offers a retry in place of the charts; elsewhere, or over stale charts, the notice explains.
  capitalHistoryState='failed';renderCapitalHistory();
  if(capitalHistory.length||page!=='overview')failure(error);
 });
}
async function mutate(change) {
  const buttons=detailPage.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
  // The toast's «Скасувати» runs this with {action:'undo'} while no form is open, so only an open form closes.
  try { await api('/api/change',{...change,revision:workspace.revision});await reload();if(!detailPage.hidden)close(true);notice('Збережено',{undo:change.action!=='undo'}); }
  catch(error){formError(error);}finally{buttons.forEach(b=>b.disabled=false);}
}
const titlePeriod=()=>periodTitle(period);
// The period selector (period-picker.js) renders from this state; `rangeAnchor` is the first month of a range being chosen.
let rangeAnchor=null;
const periodState=()=>({period,months:calendarMonths(),range:view.range,today:view.currentCapital.asOf,validPeriod,rangeAnchor});
const periodCalendar=year=>periodCalendarHtml({...periodState(),year});
document.addEventListener('mouseover',event=>previewRange(document,rangeAnchor,event.target));
document.addEventListener('focusin',event=>previewRange(document,rangeAnchor,event.target));
function renderPeriods(){$('#periods').innerHTML=renderPeriodToolbar(periodState());}
function closePeriodPicker(focus=false){
 if(!closePeriodPopover(document))return;
 rangeAnchor=null;
 if(capitalHistoryRenderPending){capitalHistoryRenderPending=false;renderCapitalHistory();}
 if(focus)$('#period-trigger').focus({preventScroll:true});
}
function togglePeriodPicker(){if(!openPeriodPopover(document))closePeriodPicker(true);}
async function selectPeriod(next) {
 if(!validPeriod(next))next='all';
 const token=++generation;$('#screen').setAttribute('aria-busy','true');$('#periods').classList.add('loading');
 try {
  const investments=page==='investments';
  const read=()=>Promise.all([api(`/api/period?period=${encodeURIComponent(next)}`),investments?readAnalytics(`/api/investments?period=${encodeURIComponent(next)}`):null]);
  let current=workspace,[result,data]=await read();
  for(let attempt=0;(result.revision!==current.revision||data&&data.revision!==current.revision)&&attempt<2;attempt++){current=await api('/api/workspace');[result,data]=await read();}
  if(result.revision!==current.revision||data&&data.revision!==current.revision)throw new Error('DATA_CHANGED');
  if(token!==generation)return;
  if(investments){investmentData=data;investmentPeriod=`${next}|${current.revision}`;}
  workspace=current;period=next;view=result;previous=result.comparison;
  if(token!==generation)return;
  render();
 }catch(error){if(token===generation)failure(error);}finally{if(token===generation){$('#screen').removeAttribute('aria-busy');$('#periods').classList.remove('loading');}}
}
let enterTimer=0;
// Cards rise once when a chapter opens (UIN-01); reduced motion is handled in theme.css.
function enterScreen(){const screen=$('#screen');screen.classList.remove('mw-enter');void screen.offsetWidth;screen.classList.add('mw-enter');window.clearTimeout(enterTimer);enterTimer=window.setTimeout(()=>screen.classList.remove('mw-enter'),900);}
function periodEmpty(){return '<div class="empty-state"><h3>За цей період даних немає</h3><button type="button" class="link" data-action="allCollections">Весь період</button></div>';}
function heading(title, action='') {return `<div class="head"><div><h1 tabindex="-1">${esc(title)}</h1></div>${action}</div>`;}
/** Tabs of Бюджет: real links like the chapters, so modified clicks open another browser tab. Ids keep focus exact on Back. */
function budgetTabs() {return `<nav class="budget-tabs" aria-label="Бюджет">${[['budget','Категорії'],['events','Поїздки'],['purchases','Покупки']].map(([p,label])=>`<a id="budget-tab-${p}" href="${esc(navigationUrl({page:p,period}))}" data-page="${p}"${p===page?' class="active" aria-current="page"':''}>${label}</a>`).join('')}</nav>`;}
const addButton=(kind,label)=>`<button type="button" class="button budget-add" data-new="${kind}">+<span class="budget-add-label"> ${label}</span></button>`;
function line(label,amount,cls='',action='') {return `<${action?'button type="button"':'div'} class="line ${cls}" ${action?`data-action="${action}"`:''}><span>${esc(label)}</span><strong>${euro(amount)}</strong></${action?'button':'div'}>`;}
function stats(items) {return `<div class="strip">${items.map(([label,value,cls=''])=>`<div><span class="label">${esc(label)}</span><strong class="${cls}">${value}</strong></div>`).join('')}</div>`;}
function allRows() { return workspace.rows; }
function totals(c) {
 const value=workspace.collectionTotals[c.id]??{paid:0,recovered:0,net:0,count:0,bankNet:0,bankPaid:0,bankRecovered:0,estimatedCount:0,types:[],rowIds:[],otherPaid:0,deposits:0};
 return {...value,rows:allRows().filter(r=>value.rowIds.includes(r.id))};
}
const tripTypes={transport:'Транспорт',lodging:'Проживання',food:'Їжа й ресторани',shopping:'Покупки й подарунки',activities:'Активності',settlement:'Розрахунки з друзями',other:'Інше'};
const paymentDate=v=>v?.length===7?`${fullMonths[Number(v.slice(5))-1]} ${v.slice(0,4)}`:date(v);
// Recorded cash counts in the budget like any expense (CSH-07); only a legacy `cash_only` row stays outside.
const recordedCash=r=>r.source==='manual_cash_expense'||r.source==='manual_cash_recurring';
const cashflowRow=r=>!r.excluded&&r.reportingScope!=='trip_only'&&r.reportingScope!=='purchase_only'&&r.reportingScope!=='cash_only';
const cryptoValued=c=>c.crypto.some(p=>p.eurMinor!==null);
const byValue=(a,b)=>(b.value??-Infinity)-(a.value??-Infinity);
function capitalHoldings(c) {
 const known=c.positions.filter(p=>p.reportMinor!==null);
 const providers=[...new Set(c.positions.map(p=>p.provider))].map(provider=>{
  const positions=c.positions.filter(p=>p.provider===provider),valued=positions.filter(p=>p.reportMinor!==null);
  const broker=positions.some(p=>p.providerCode==='ibkr');
  return {crypto:false,broker,cash:positions.every(p=>p.providerCode==='cash'),partial:valued.length>0&&valued.length<positions.length,key:provider,name:broker?'IBKR':prettyProvider(provider),detail:!valued.length?'Немає оцінки':[...new Set(positions.map(p=>p.currency))].join(' · '),value:valued.length?valued.reduce((t,p)=>t+Number(p.reportMinor),0):null};
 }).sort(byValue);
 const wallets=c.crypto.map(p=>({crypto:true,name:p.chain==='near'?'NEAR':'Ethereum',detail:p.historical?.quantityBasis==='unknown'?'Кількість за період не підтверджена':`${p.historical||p.market?'ціна':'оцінка'} ${date(p.market?.capturedAt??p.observedAt)}`,value:p.eurMinor===null?null:Number(p.eurMinor)})).sort(byValue);
 // Colours follow the capital chart: cash (bank accounts and physical cash) green by size, IBKR orange, crypto purple.
 let cashRank=0;providers.forEach(item=>item.tone=item.broker?'k-ibkr':`k-b${Math.min(cashRank++,5)}`);wallets.forEach((item,n)=>item.tone=`k-c${Math.min(n,1)}`);
 const items=[...providers,...wallets],base=items.reduce((total,item)=>total+(item.value>0?item.value:0),0);
 const share=v=>base>0&&v>0?(v/base<0.01?'<1%':`${Math.round(v/base*100)}%`):'';
 let x=0;
 const bar=base>0?`<svg class="ov-alloc" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="Розподіл оціненого капіталу">${items.filter(item=>item.value>0).map(item=>{const w=item.value/base*100,rect=`<rect class="${item.tone}" x="${x.toFixed(3)}" width="${w.toFixed(3)}" height="10"><title>${esc(item.name)}: ${share(item.value)}</title></rect>`;x+=w;return rect;}).join('')}</svg>`:'';
 // UIP-03: one line per holding — tile, name with its detail, amount and share; the allocation bar above carries the sizes.
 const row=item=>`<button type="button" class="ov-holding" ${item.crypto?'data-action="crypto"':`data-provider="${esc(item.key)}"`}><span class="mw-mono ${item.tone}" aria-hidden="true">${monogram(item.name,{cash:item.cash})}</span><span class="ov-holding-name"><span class="ov-holding-title">${esc(item.name)}</span>${item.partial?'<span class="ov-partial" title="Частина позицій без оцінки" aria-label="Частина позицій без оцінки">!</span>':''}<small>${esc(item.detail)}</small></span><strong>${euro(item.value)}</strong><span class="ov-share">${share(item.value)}</span></button>`;
 const brokerItem=providers.find(item=>item.broker),cash=known.filter(p=>p.type!=='brokerage'),cashTotal=cash.reduce((total,p)=>total+BigInt(p.reportMinor),0n).toString();
 return {groups:`<div class="ov-groups ov-parts"><button type="button" data-action="accounts" class="ov-group-cash"><span>Гроші</span><strong data-account-total>${euro(cash.length?cashTotal:null)}</strong></button>${brokerItem?`<button type="button" class="ov-group-ibkr" data-provider="${esc(brokerItem.key)}"><span>IBKR</span><strong>${euro(brokerItem.value)}</strong></button>`:''}<div class="ov-crypto-group"><button type="button" data-action="crypto"><span>Крипто</span><strong>${euro(cryptoValued(c)?c.cryptoMinor:null)}</strong></button></div></div>`,bar,list:`<div class="ov-holdings">${items.map(row).join('')}</div>`};
}
// The history charts follow the period selected at the top.
const capitalTrendPoints=c=>capitalHistory.filter(p=>p.asOf<=c.asOf&&inPeriod(p.asOf));
function monthSpending(m){return allRows().filter(r=>cashflowRow(r)&&r.date.startsWith(m.month)).reduce((sum,r)=>sum+BigInt(r.eur),0n)-BigInt(m.grossSpending)+BigInt(m.netSpending);}
function flowBar() {
 if(view.manualOnly||!(view.income>0))return '';
 const rest=view.remainder-(view.fx??0);
 if(rest<0)return `<p class="ov-flow-note">Витрати, податки й комісії більші за дохід на ${euro(-rest)}</p>`;
 const parts=[['k-spend',view.net,'витрати'],['k-cost',view.tax+view.bank+(view.fx??0),'податки й комісії'],['k-rest',rest,'не витрачено']];
 if(parts.some(([,v])=>v<0))return '';
 let x=0;
 return `<svg class="ov-flowbar" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="Розподіл доходу: ${parts.map(([,v,l])=>`${l} ${percent(v,view.income)}`).join(', ')}">${parts.map(([cls,v])=>{const w=v/view.income*100,rect=`<rect class="${cls}" x="${x.toFixed(3)}" width="${w.toFixed(3)}" height="10"/>`;x+=w;return rect;}).join('')}</svg>`;
}
function flowLine(label,amount,cls,action,{dot='',sub='',tip='',share=''}={}) {return `<button type="button" class="line ${cls}" data-action="${action}"${tip?` data-tip="${esc(tip)}"`:''}><span class="ov-line-label">${dot?`<i class="ov-dot ${dot}" aria-hidden="true"></i>`:''}<span>${esc(label)}${tip?`${infoIcon}<span class="mw-sr">. ${esc(tip)}</span>`:''}${sub?`<small>${sub}</small>`:''}</span></span><strong>${euro(amount)}</strong>${share?`<span class="ov-line-share">${share}</span>`:''}</button>`;}
function fxCoverageNote(data) {
 const months=data.fxMissingMonths??[];
 return data.fx!==null&&months.length?`Курсова різниця не оцінена за: ${months.map(paymentDate).join(', ')}.`:'';
}
function costsNote() {
 if(view.manualOnly||!(view.income>0))return '';
 const all=view.tax+view.bank+(view.fx??0);
 return view.fx===null?`${percent(all,view.income)} доходу. Курсову різницю ще не оцінено.`:`${percent(all,view.income)} доходу, з них курсова різниця ${percent(view.fx,view.income)}.${fxCoverageNote(view)?` ${fxCoverageNote(view)}`:''}`;
}
function spendComparison() {
 if(!Number.isSafeInteger(previous?.net)||!(previous.net>0))return '';
 const delta=view.net-previous.net,change=Math.abs(delta/previous.net*100).toLocaleString('uk-UA',{maximumFractionDigits:1});
 return `${budgetComparisonLabel()}: <b class="${delta>0?'red':delta<0?'green':''}">${signedEuro(delta)} · ${delta>0?'+':delta<0?'−':''}${change}%</b>`;
}
function budgetBar(c) {
 if(!c.plan)return '<span class="ov-nolimit">Без бюджету</span>';
 const actual=Math.max(0,c.actual),scale=Math.max(actual,c.plan),limit=c.plan/scale*100,over=actual>c.plan?(actual-c.plan)/scale*100:0;
 return `<span class="ov-budget-bar"><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="ov-track" width="${limit.toFixed(3)}" height="8"/><rect class="ov-fill" width="${(Math.min(actual,c.plan)/scale*100).toFixed(3)}" height="8"/>${over?`<rect class="ov-over" x="${limit.toFixed(3)}" width="${over.toFixed(3)}" height="8"/><rect class="ov-limit" x="${(limit-.5).toFixed(3)}" width="1" height="8"/>`:''}</svg><span class="${over?'red':''}">${Math.round(c.actual/c.plan*100)}%</span></span>`;
}
let marketPaused=false;
function marketRateStrip() {
 const data=view?.marketRates??citizenshipRates;if(!data)return '';
 const value=r=>r.rate===null?'—':new Intl.NumberFormat('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:r.quote?4:2}).format(Number(r.rate));
 const stamp=r=>!r.asOf?'Немає котирування':r.asOf.length>10?quoteTime(r.asOf):date(r.asOf);
 const items=data.items.map(r=>{
  const change=r.changePercent==null?null:Number(r.changePercent);
  const meta=`${r.source} · ${stamp(r)}${r.delayed?' · із затримкою':''}${r.stale?' · збережено':''}`;
  return `<div class="market-quote${r.stale?' is-stale':''}" role="listitem" title="${esc(meta)}"><div class="market-quote-main"><span class="market-pair">${esc(r.base)}${r.quote?`<span> / ${esc(r.quote)}</span>`:''}</span><strong>${value(r)}</strong>${change===null?'':`<span class="market-change ${change>0?'green':change<0?'red':''}">${change>0?'+':change<0?'−':''}${Math.abs(change).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})}%</span>`}</div><div class="market-quote-meta">${esc(meta)}</div></div>`;
 }).join('');
 return `<section class="market-strip${marketPaused?' is-paused':''}" aria-label="Курси валют та індекси"><div class="market-window" tabindex="0" aria-label="Котирування. Стрілки, Home та End зупиняють стрічку й прокручують котирування"><div class="market-track"><div class="market-quotes" role="list">${items}</div><div class="market-quotes market-copy" aria-hidden="true" inert>${items}</div></div></div><div class="market-controls">${view?.marketRateRefresh&&page!=='citizenship'?`<button type="button" class="crypto-refresh market-refresh${refreshingCrypto?' is-loading':''}" data-action="refreshMarketRates" aria-label="Оновити курси та індекси" title="Оновити курси та індекси" aria-busy="${refreshingCrypto}" ${refreshingCrypto?'disabled':''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-1.2L20 9M4 15l2.3 3.2A7 7 0 0 0 17.9 17"/></svg></button>`:''}</div></section>`;
}
// The marquee restarts whenever its markup is replaced; unchanged quotes, pause and refresh state keep the running strip.
let marketTickerHtml=null;
function renderMarketTicker(){const el=$('#market-ticker');if(!el)return;const html=marketRateStrip();if(html===marketTickerHtml)return;marketTickerHtml=html;el.innerHTML=html;}
function marketTickerKey(event){
 if(!event.target.matches?.('.market-window')||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
 event.preventDefault();
 if(!marketPaused){marketPaused=true;renderMarketTicker();}
 const window=$('.market-window');window.focus({preventScroll:true});
 window.scrollLeft=event.key==='Home'?0:event.key==='End'?window.scrollWidth:window.scrollLeft+(event.key==='ArrowRight'?1:-1)*Math.max(120,window.clientWidth*.8);
}

/** UIP-12: the Капітал change over the selected period beside the hero amount — the exact difference of the first and last
    valued history points, deposits and withdrawals included, so never a percentage return. Absent with fewer than two points. */
const capitalChangeTip='Зміна капіталу за період з урахуванням рухів і переоцінки';
function capitalChange(points){
 const change=capitalPeriodDelta(points);if(!change)return '';
 const diff=BigInt(change.diffMinor),tone=diff>0n?'is-up':diff<0n?'is-down':'is-flat';
 return `<p class="ov-capital-change"><span class="${tone}" data-private>${diff>0n?'+':''}${exactEuro(change.diffMinor)}</span><span class="ov-capital-from">з ${date(change.from)}</span>${infoTip(capitalChangeTip)}</p>`;
}

function overview() {
 const c=selectedCapital(),flow=flowBar(),rest=view.remainder-(view.fx??0),costsAll=view.tax+view.bank+(view.fx??0);
 const bar=flow.startsWith('<svg'),dot=cls=>bar?cls:'',summary=capitalHoldings(c),history=capitalTrendPoints(c).length>=2;
 // UIP-03: each part of income is one row with its amount and share of income; the bar above shows the same split.
 const share=value=>bar?`${(value/view.income*100).toLocaleString('uk-UA',{maximumFractionDigits:1})}%`:'';
 const total=euro(c.positions.some(p=>p.reportMinor!==null)||cryptoValued(c)?c.knownNetMinor:null);
 const hero=value=>`<span class="ov-currency">${value.startsWith('−')?'−€':value.startsWith('€')?'€':''}</span>${esc(value.replace(/^−?€/u,''))}`;
 // UIN-04: Капітал and its history form one block, with the history's view switch in the block's head; the holdings get their own card.
 const loading=!history&&capitalHistoryState==='loading',chart=history?capitalOverviewCard():historyPlaceholder(capitalHistoryState);
 const capital=`<section class="ov-card mw-networth${loading?' is-loading':''}" aria-labelledby="ov-networth-title"${loading?' aria-busy="true"':''}><div class="ov-card-head"><div class="ov-card-title"><h2 id="ov-networth-title">${c.asOf===view.currentCapital.asOf?'Капітал':'Капітал на кінець періоду'}</h2><span>на ${date(c.asOf)}</span></div></div><div class="mw-networth-row"><div class="ov-capital-hero"><div class="capital-amount ov-hero-amount" data-private>${hero(total)}</div>${history?capitalChange(capitalTrendPoints(c)):''}</div>${summary.groups}</div>${chart}</section>`;
 const accounts=`<section class="ov-card mw-accounts" aria-labelledby="ov-accounts-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="ov-accounts-title">Рахунки</h2></div></div>${summary.bar}${summary.list}</section>`;
 const head=`<div class="ov-row ov-row-a ov-card-head"><div class="ov-card-title"><h2>Дохід</h2></div><button type="button" class="link" data-action="monthly">Деталі</button></div>`;
 const income=view.months.length?`<div class="ov-row ov-row-b"><button type="button" class="ov-hero-link" data-action="monthly"><span class="ov-hero-amount" data-private>${hero(euro(view.manualOnly?null:view.income))}</span></button></div><div class="ov-row ov-row-d">${flow}</div><div class="ov-row ov-row-e month-lines">${flowLine('Витрати',view.net,'','spending',{dot:dot('k-spend'),sub:spendComparison(),share:share(view.net)})}${flowLine('Податки й комісії',view.manualOnly?null:costsAll,'','costs',{dot:dot('k-cost'),tip:costsNote(),share:share(costsAll)})}${flowLine('Не витрачено',view.manualOnly?null:rest,'ov-remainder'+(rest<0?' red':''),'monthly',{dot:dot('k-rest'),tip:'Дохід мінус витрати, податки й комісії',share:share(rest)})}${view.manualOnly?'<p class="quiet">Лише ручні оплати</p>':savingsLine()}</div>`:`<div class="ov-row ov-row-b">${periodEmpty()}</div>`;
 // UIP-09: Капітал and Дохід share the top row; Рахунки spans the row below; on narrow screens they stack in this order.
 return heading('Огляд')+`<div class="ov-dashboard mw-overview">${capital}<section class="ov-card ov-summary ov-income period-flow">${head}${income}</section>${accounts}</div>${overviewWaves()}`;
}
/* Waves (owner, 2026-09-27): the three route Sankeys sit under the overview charts and load after the overview, per period and data revision.
   WAV-27 (owner, 2026-09-28): the spending Sankey closes the card. It uses the budget's period rows, so it never waits for the route Sankeys. */
const wavesKey=()=>`${period}|${workspace.revision}`;
const spendingData=()=>foldSpending(spendingFlow(view?.rows??[],{refunds:view?.refunds??0,category:categoryName,color:id=>categoryIdentity(categoryName(id),id).color,key:wavesKey()}));
// UIN-04: the card shows one diagram at a time; the choice lasts for the page session.
// UIP-09: five primary tabs; Банки and Крипто keep their last diagram and show it in an inline second tab list.
// Only the shown diagram is rendered and mounted; a switch disposes it and draws the next one.
const waveGroups=[['spending','Витрати',['spending']],['privat','Зарплата',['privat']],['cash','Готівка',['cash']],['banks','Банки',['wise','revolut','erste','zen']],['crypto','Крипто',['in','out']]];
const waveLabels={wise:'Wise',revolut:'Revolut',erste:'Erste',zen:'ZEN',in:'У крипту',out:'З крипти'};
const waveBanks=['wise','revolut','erste','zen'],waveGroupOf=id=>waveGroups.find(([,,ids])=>ids.includes(id))??waveGroups[0];
let waveShow='spending';const waveLast={banks:'wise',crypto:'in'};
const waveCurrentState=()=>waveKey===wavesKey()?waveState:'idle';
// Without the Waves reader (or without route data) only the spending Sankey exists, so the card has no switch.
const waveRoutes=()=>{const state=waveCurrentState();return !(state==='unavailable'||state==='ready'&&!waveData.flow);};
const shownWave=()=>waveRoutes()?waveShow:'spending';
function waveTabsHtml(show){
 const [current,groupLabel,members]=waveGroupOf(show),tab=(id,label,selected,extra='')=>`<button type="button" role="tab" data-wave-show="${id}"${extra} aria-selected="${selected}" tabindex="${selected?0:-1}">${label}</button>`;
 const primary=`<div class="mw-seg" role="tablist" aria-label="Діаграма">${waveGroups.map(([key,label,ids])=>tab(ids.length>1?(key===current?show:waveLast[key]):ids[0],label,key===current,` data-wave-group="${key}"`)).join('')}</div>`;
 const secondary=members.length>1?`<div class="mw-seg ov-wave-sub" role="tablist" aria-label="${groupLabel}">${members.map(id=>tab(id,waveLabels[id],id===show)).join('')}</div>`:'';
 return `<div class="ov-wave-tabs">${primary}${secondary}</div>`;
}
function overviewWaves(){
 const state=waveCurrentState(),routes=waveRoutes(),show=shownWave(),loading=show!=='spending'&&(state==='idle'||state==='loading');
 const head=`<div class="ov-card-head"><div class="ov-card-title"><h2 id="overview-waves-title">Хвилі</h2></div>${routes?waveTabsHtml(show):''}</div>`;
 const body=show==='spending'?`<div class="wv wv-spending-block">${renderSpendingFlow(spendingData())}</div>`:state==='ready'?(waveBanks.includes(show)?renderBankWaves(waveData,show):renderFlowWaves(waveData,show)):state==='failed'?'<div class="capital-failed" role="alert"><p>Не вдалося завантажити хвилі</p><button type="button" class="link" data-action="retryWaves">Повторити</button></div>':'<div class="ov-waves-plot"><div class="ov-waves-skeleton" aria-hidden="true"></div><p class="capital-loading" role="status"><i aria-hidden="true"></i>Завантаження хвиль</p></div>';
 return `<section id="overview-waves" class="ov-card ov-waves${loading?' is-loading':''}" data-show="${show}" aria-labelledby="overview-waves-title"${loading?' aria-busy="true"':''}>${head}<div class="mw-wave-stack">${body}</div></section>`;
}
/** Mounts the one shown diagram: the spending Sankey at once, a route or bank diagram once the Waves have loaded. */
function mountOverviewWave(){
 const show=shownWave();
 if(show==='spending'){mountSpendingSankey(spendingData());return;}
 if(waveKey!==wavesKey()||waveState!=='ready'||!waveData.flow)return;
 if(waveBanks.includes(show))mountBankWaves(waveData,{bank:show});else mountWaveSankey(waveData,{root:waveRoot,flow:show});
}
/** Mounts loaded Waves; otherwise the card keeps its previous height while the selected period loads. The spending Sankey mounts at once. */
function showOverviewWaves(height=0){
 mountOverviewWave();
 if(waveKey===wavesKey()&&waveState==='ready')return;
 const card=$('#overview-waves');if(card&&height)card.style.minHeight=`${height}px`;
 // The history chart comes first; its arrival renders the overview again, which then starts the Waves read.
 if(capitalHistoryState!=='loading')loadOverviewWaves();
}
/** A tab click: a group tab opens its remembered diagram; focus returns to the tab that was used. */
function selectOverviewWave(id,group=''){
 if(!waveGroupOf(id)[2].includes(id))return;
 const [key,,members]=waveGroupOf(id);if(members.length>1)waveLast[key]=id;
 if(id!==waveShow){waveShow=id;fillOverviewWaves();}
 $(group?`#overview-waves [data-wave-group="${CSS.escape(group)}"]`:`#overview-waves .ov-wave-sub [data-wave-show="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
}
function loadOverviewWaves(){
 const key=wavesKey();if(waveKey===key&&waveState!=='idle')return;
 const token=++waveRequest;waveKey=key;waveState='loading';
 api(`/api/waves?period=${encodeURIComponent(period)}`).then(data=>{
  if(token!==waveRequest)return;
  // Waves describe the same data revision as the overview; «Повторити» reloads both after a change elsewhere.
  if(data.revision!==workspace.revision)throw new Error('DATA_CHANGED');
  waveData=data;waveState='ready';fillOverviewWaves();
 }).catch(error=>{
  if(token!==waveRequest)return;
  waveState=error.message==='WAVES_UNAVAILABLE'?'unavailable':'failed';fillOverviewWaves();
 });
}
function focusedWaveTab(){
 const tab=document.activeElement?.closest('#overview-waves [role=tab]');
 if(!tab)return null;
 return tab.dataset.waveGroup?`#overview-waves [data-wave-group="${CSS.escape(tab.dataset.waveGroup)}"]`:
  `#overview-waves .ov-wave-sub [data-wave-show="${CSS.escape(tab.dataset.waveShow)}"]`;
}
/** Redraws only the Waves card and keeps the reader's place; the Sankey just used stays where it was on screen. */
function fillOverviewWaves(anchor=''){
 const card=$('#overview-waves');if(!card||page!=='overview'||!detailPage.hidden)return;
 const tabSelector=focusedWaveTab();
 const flow=()=>anchor?$(`#overview-waves .wv-flow[data-wave-flow="${CSS.escape(anchor)}"]`):null,y=window.scrollY,top=flow()?.getBoundingClientRect().top;
 disposeWaveSankey();disposeBankWaves();card.outerHTML=overviewWaves();amountPrivacy.refresh();
 mountOverviewWave();
 if(tabSelector)$(tabSelector)?.focus({preventScroll:true});
 const next=top===undefined?null:flow();
 window.scrollTo(0,next?window.scrollY+next.getBoundingClientRect().top-top:y);
 // A pending history position applies once, unless the reader has scrolled since.
 if(waveScroll&&waveState!=='loading'){if(Math.abs(window.scrollY-waveScroll.at)<2)window.scrollTo(0,waveScroll.y);waveScroll=null;}
}
function retryWaves(){waveKey='';waveState='idle';fillOverviewWaves();return reload().catch(failure);}

let refreshingCrypto=false;
/** History card while capital history is still computing (a skeleton that keeps the chart's place) or failed to load. */
/** The history chart's place inside the Капітал block until capital history arrives, or its retry (UIN-04). */
function historyPlaceholder(state){
 if(state==='failed')return '<div class="capital-failed" role="alert"><p>Не вдалося завантажити історію</p><button type="button" class="link" data-action="retryCapitalHistory">Повторити</button></div>';
 if(state!=='loading')return '';
 return '<figure class="capital-card capital-card-overview"><div class="capital-plot"><div class="capital-chart capital-skeleton" aria-hidden="true"></div><p class="capital-loading" role="status"><i aria-hidden="true"></i>Завантаження історії</p></div></figure>';
}
function cryptoRefreshState(){document.querySelectorAll('[data-action="refreshCrypto"],[data-action="refreshMarketRates"]').forEach(b=>{b.disabled=refreshingCrypto;b.classList.toggle('is-loading',refreshingCrypto);b.setAttribute('aria-busy',String(refreshingCrypto));});}
// A click can outlast the proxy's request limit: the server answers 202 while it works and this asks again.
async function refreshAnswer(endpoint){
 let value=await api(endpoint,{});
 while(value.pending){await new Promise(resolve=>setTimeout(resolve,2000));value=await api(endpoint,{});}
 return value;
}
async function refreshCrypto(allRates=false){
 if(refreshingCrypto)return;
 const action=allRates?'refreshMarketRates':'refreshCrypto',endpoint=allRates?'/api/market-rates/refresh':'/api/crypto/refresh';
 const focused=document.activeElement?.matches(`[data-action="${action}"]`),started=generation;
 let result;
 let quotesUpdated=false;
 refreshingCrypto=true;cryptoRefreshState();
 try{
  try{result=await refreshAnswer(endpoint);}
  catch(error){
   if(!['SESSION_REQUIRED','CHANGE_DENIED'].includes(error.message))throw error;
   // A restart rotates the cookie and CSRF. Only this public-price action is retried.
   const response=await fetch('/',{credentials:'same-origin',cache:'no-store'});
   if(!response.ok)throw error;
   await response.text();
   workspace.csrf=(await api('/api/workspace')).csrf;
   result=await refreshAnswer(endpoint);
  }
  quotesUpdated=!allRates||result.fx==='updated'||result.crypto==='updated'||['updated','partial'].includes(result.indices);
  // Only our quote-only revision can advance an edited form's base; other concurrent edits still conflict.
  if(result.previousRevision===workspace.revision)workspace.revision=result.revision;
  const selected=period,token=generation,current=()=>selected===period&&token===generation;
  // A new quote makes the server recompute capital history and investment analytics (about a minute on a real ledger):
  // the current figures show as soon as they are read, the charts are polled and drawn when ready, the button spins until then.
  const analytics=Promise.all([readAnalytics('/api/capital-history'),page==='investments'?readAnalytics(`/api/investments?period=${encodeURIComponent(selected)}&cash=1`):null]);
  analytics.catch(()=>undefined);
  const updated=await api(`/api/period?period=${encodeURIComponent(selected)}`);
  if(current()){
   view={...view,capital:updated.capital,currentCapital:updated.currentCapital,cryptoQuoteTime:updated.cryptoQuoteTime,marketRates:updated.marketRates};
   // A click may have added NEAR movements: the ledger loads again when the panel shows it.
   if(['updated','partial'].includes(result.near)){nearLedgerData=null;nearLedgerFailed=false;}
   render();if(activePanel?.type==='crypto')open('Крипто',cryptoBox());
  }
  const [chart,investments]=await analytics;
  capitalHistory=chart;capitalHistoryState='ready';
  if(current()){
   if(investments&&investments.revision===updated.revision){investmentData=investments;investmentPeriod=`${selected}|${investments.revision}`;}
   renderCapitalHistory();
  }
  const unavailable=allRates?[result.fx!=='updated'?'FX':null,result.crypto!=='updated'?'NEAR':null,result.indices!=='updated'?'індекси':null].filter(Boolean):[];
  notice(result.near==='failed'?'Курси оновлено, а рухи NEAR отримати не вдалося. Спробуй ще раз.':result.near==='partial'?'NEAR оновлено не до кінця. Натисни ще раз, щоб дотягнути решту.':!allRates?'Курси криптовалют оновлено':!unavailable.length?'Курси та індекси оновлено':quotesUpdated?`Оновлено частково. Недоступні: ${unavailable.join(', ')}. Попередні котирування збережено.`:'Не вдалося оновити курси. Попередні котирування збережено.');
 }catch(error){notice(quotesUpdated?'Курси оновлено, але не вдалося завантажити нову оцінку. Онови сторінку.':error.message==='CRYPTO_QUOTES_SAVE_FAILED'?'Не вдалося зберегти криптооцінку. Попередню оцінку збережено. Спробуй ще раз.':['SESSION_REQUIRED','CHANGE_DENIED','REQUEST_DENIED'].includes(error.message)?'Не вдалося відновити сесію. Онови сторінку та спробуй ще раз.':'Не вдалося оновити курси. Попередню оцінку збережено. Спробуй ще раз.');}
 finally{refreshingCrypto=false;cryptoRefreshState();if(focused&&started===generation)document.querySelector(`${allRates?'#market-ticker':activePanel?.type==='crypto'?'#detail-page':'#screen'} [data-action="${action}"]`)?.focus({preventScroll:true});}
}
const quoteTime=value=>new Intl.DateTimeFormat('uk-UA',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
function cryptoMarketDetail(p){
 return `<p class="quiet">Ціни на ${esc(quoteTime(p.market.capturedAt))} · Binance. ${p.ledgerNear?`Кількість NEAR на ${date(p.ledgerNear.day)} за леджером, решта за знімком ${date(p.observedAt)}`:`Кількість за знімком ${date(p.observedAt)}`}.</p><div class="table-wrap"><table class="data crypto-parts"><thead><tr><th>Актив / складова</th><th>Кількість</th><th>EUR</th></tr></thead><tbody>${p.parts.map(part=>`<tr><td>${esc(part.label)}${part.quoteStatus==='snapshot'?`<small class="display-block quiet">оцінка за ${date(p.observedAt)}</small>`:''}</td><td data-private>${esc(part.quantity??'—')}</td><td>${euro(part.eurMinor,2)}</td></tr>`).join('')}</tbody></table></div>${p.market.retained?'<p class="quiet">Частина складових зберігає оцінку зі знімка гаманця.</p>':''}${p.market.unpriced?'<p class="quiet">Активи без ціни або кількості не включені у підсумок.</p>':''}`;
}
function cryptoPriceHistory() {
 const prices=workspace.report.cryptoHistory?.prices??[],months=[...new Set(prices.map(p=>p.month))].filter(m=>inPeriod(m+'-01')).sort();
 if(!months.length)return '';
 const value=(m,pair)=>prices.find(p=>p.month===m&&p.pair===pair)?.open;
 const number=n=>n==null?'—':Number(n).toLocaleString('uk-UA',{maximumFractionDigits:6});
 return `<section class="flat-detail section"><h3 class="flat-title">Місячні ціни NEAR · ${months.length}</h3><p class="quiet">Відкриття першого числа о 00:00 UTC. NEAR/EUR = NEAR/USDT ÷ EUR/USDT.</p><div class="table-wrap"><table class="data"><thead><tr><th>Дата</th><th>NEAR / USDT</th><th>EUR / USDT</th><th>NEAR / EUR</th></tr></thead><tbody>${months.map(m=>{const near=value(m,'NEARUSDT'),eur=value(m,'EURUSDT');return `<tr><td>${date(m+'-01')}</td><td data-private>${number(near)}</td><td data-private>${number(eur)}</td><td data-private>${number(near&&eur?Number(near)/Number(eur):null)}</td></tr>`;}).join('')}</tbody></table></div><p class="quiet"><a href="${esc(prices.find(p=>p.pair==='NEARUSDT')?.sourceUrl??prices[0].sourceUrl)}" target="_blank" rel="noopener noreferrer">Binance · збережені місячні ціни ↗</a></p></section>`;
}
let nearLedgerPage=0,nearLedgerFilter='movements';
// The NEAR ledger is megabytes, so it is not part of the workspace: the crypto panel reads it once per report digest.
let nearLedgerData=null,nearLedgerRequest=null,nearLedgerFailed=false;
function loadNearLedger(){
 const digest=workspace.reportDigest;
 if(nearLedgerRequest)return;
 nearLedgerFailed=false;
 nearLedgerRequest=api('/api/near-ledger').then(ledger=>{if(workspace.reportDigest===digest)nearLedgerData={digest,ledger};})
  .catch(()=>{nearLedgerFailed=true;}).finally(()=>{nearLedgerRequest=null;if(activePanel?.type==='crypto')open('Крипто',cryptoBox());});
}
function nearLedgerTable(){
 if(!workspace.nearLedger)return '';
 if(nearLedgerData?.digest!==workspace.reportDigest){
  if(!nearLedgerFailed)loadNearLedger();
  return `<section class="section near-ledger"><div class="section-head"><h2>Леджер NEAR</h2></div>${nearLedgerFailed?'<p role="alert">Не вдалося завантажити леджер. <button type="button" class="link" data-action="retryNearLedger">Повторити</button></p>':'<p class="quiet" role="status">Завантаження…</p>'}</section>`;
 }
 const ledger=nearLedgerData.ledger;if(!ledger)return '';
 const filtered=[...ledger.events,...(ledger.stakingRewards??[])].sort((a,b)=>a.at.localeCompare(b.at)).filter(e=>inPeriod(e.at.slice(0,10))).filter(e=>nearLedgerFilter==='all'||nearLedgerFilter==='rewards'&&e.kind==='reward'||nearLedgerFilter==='incoming'&&e.kind==='receipt'&&e.to===ledger.account&&e.from!==ledger.account&&(e.from!=='system'||e.systemCredit)&&Number(e.quantity)>0||nearLedgerFilter==='movements'&&(e.kind==='receipt'&&Number(e.quantity)!==0&&(e.from!=='system'||e.systemCredit)||e.kind==='transaction'&&e.from===ledger.account&&Number(e.fee)>0));
 const pages=Math.max(1,Math.ceil(filtered.length/100));nearLedgerPage=Math.min(nearLedgerPage,pages-1);
 const rows=[...filtered].reverse().slice(nearLedgerPage*100,(nearLedgerPage+1)*100);
 const labels={transaction:'Комісія / транзакція',receipt:'Переказ / receipt',staking:'Стейкінг · подія',token:'Токен · подія',reward:'Стейкінг'};
 const sources=`Кількості — за експортом NearBlocks. Денна ціна — ринкова оцінка, не ціна купівлі.${ledger.reconciliation.status==='matched'?' Баланс NEAR звірено.':''} ${ledger.stakingHistory?'Стейкінг і винагороди — за епохами near-staking.com, точність 0.01 NEAR.':'Винагороди стейкінгу не оцінені.'} LP та інші токени без історичної оцінки.`;
 return `<section class="section near-ledger"><div class="section-head"><div class="mw-title-line"><h2>Леджер NEAR</h2>${infoTip(sources)}</div><label>Показати <select data-near-filter aria-label="Фільтр леджера NEAR">${[['movements','Рух NEAR і комісії'],['incoming','Усі зарахування NEAR'],['rewards','Винагороди стейкінгу'],['all','Усі записи джерел']].map(([v,n])=>`<option value="${v}" ${nearLedgerFilter===v?'selected':''}>${n}</option>`).join('')}</select></label></div><p class="quiet">${date(ledger.from)} — ${date(ledger.through)} · ${ledger.events.filter(e=>e.kind==='transaction').length} транзакцій · ${ledger.events.filter(e=>e.kind==='receipt').length} receipts. </p>${ledger.reconciliation.status==='matched'?'':`<p class="near-residual" role="note">Різниця звірки гаманця: <span data-private>${esc(ledger.reconciliation.residual)} NEAR</span>. Вона не внесена як поповнення.</p>`}<div class="table-wrap"><table class="data"><thead><tr><th>Дата / операція</th><th>Напрям</th><th>Кількість</th><th>NEAR / USDT</th><th>Оцінка EUR</th></tr></thead><tbody>${rows.map(e=>{
 const fee=e.kind==='transaction'&&e.from===ledger.account,amount=fee?e.fee:e.quantity;
 return `<tr><td><a href="${esc(e.sourceUrl??`https://nearblocks.io/txns/${encodeURIComponent(e.transaction)}`)}" target="_blank" rel="noopener noreferrer">${date(e.at.slice(0,10))}</a><small class="subline display-block">${esc(e.method)} · ${labels[e.kind]}${e.status==='failed'?' · невдала':''}</small></td><td>${fee?'Комісія':e.kind==='transaction'?'Транзакція · довідка':e.kind==='staking'?'Стейкінг · внутрішній':e.kind==='reward'?'Винагорода':e.direction==='self'?'Внутрішній':e.direction==='system'?(e.systemCredit?'Зарахування':'Повернення gas'):e.direction==='in'?'Надходження':'Виведення'}<small class="subline display-block">${esc(e.asset)}</small></td><td data-private>${fee?'−':e.direction==='out'?'−':''}${esc(amount??'—')}</td><td data-private>${esc(e.priceUsdt??'—')}</td><td>${euro(e.marketEurMinor,2)}</td></tr>`;
 }).join('')}</tbody></table></div><div class="section-head"><button type="button" data-near-page="-1" ${nearLedgerPage===0?'disabled':''}>← Назад</button><span>${nearLedgerPage+1} / ${pages} · ${filtered.length} записів</span><button type="button" data-near-page="1" ${nearLedgerPage+1>=pages?'disabled':''}>Далі →</button></div></section>`;
}
function cryptoBox() {
 const c=selectedCapital();
 const cards=c.crypto.map(p=>{
  const h=p.historical;
  const detail=p.market?cryptoMarketDetail(p):h?`<p class="quiet">Ціна на ${date(h.priceDate)}${h.quantityBasis==='ledger_staking'?' · закриття дня UTC':''} · ${h.quantityBasis==='unknown'?'кількість за минулі місяці потребує підтвердження':h.quantityBasis==='ledger_checkpoint'?'кількість звірено з архівним блоком':h.quantityBasis==='ledger_staking'?'з урахуванням винагород стейкінгу':h.quantityBasis==='ledger'?'кількість за операціями · часткове покриття':'кількість незмінна за вашим підтвердженням'}. Володіння з ${paymentDate(h.holdingSince)}.</p><div class="table-wrap"><table class="data crypto-parts"><thead><tr><th>Актив</th><th>Кількість</th><th>Ціна USDT</th><th>EUR</th></tr></thead><tbody>${p.parts.map(part=>`<tr><td>${esc(part.label)}</td><td data-private>${esc(part.quantity??'—')}</td><td data-private>${esc(part.priceUsdt??'—')}</td><td>${euro(part.eurMinor,2)}</td></tr>`).join('')}</tbody></table></div><p class="quiet">${h.eurUsdt?`1 EUR = ${esc(h.eurUsdt)} USDT · Binance · ${date(h.priceDate)}`:'Курс EUR/USDT за цей місяць відсутній.'}${p.unpricedCount?' Частина активів без історичної оцінки.':''}</p>`:`<p class="quiet">${esc(p.account)} · ${usd(p.usdMinor)}</p><div class="table-wrap"><table class="data crypto-parts"><thead><tr><th>Актив / складова</th><th>Кількість</th><th>USD</th></tr></thead><tbody>${p.parts.map(part=>`<tr><td>${esc(part.label)}</td><td data-private>${esc(part.quantity??'—')}</td><td>${usd(part.usdMinor)}</td></tr>`).join('')}</tbody></table></div>${p.note?`<p class="quiet">${esc(p.note)}</p>`:''}<p class="quiet">${p.fx?`USD → EUR <span data-private>${esc(p.fx.rate)}</span> · ${esc(p.fx.source)} · ${date(p.fx.publicationDate)}${p.fx.stale?' · курс старший за 7 днів':''}`:'Немає USD → EUR курсу; позиція не включена у EUR-підсумок.'}</p>`;
  return `<article class="crypto-card"><div class="crypto-top"><h3>${p.chain==='near'?'NEAR':'Ethereum'}</h3><div class="crypto-value">${euro(p.eurMinor,2)}<span>${p.market?'За поточними цінами':h?'Історична оцінка':usd(p.usdMinor)}</span></div></div><section class="flat-detail crypto-details"><h3 class="flat-title">Активи та оцінка</h3>${detail}</section><div class="crypto-footer"><span>${p.ledgerNear?`NEAR на ${date(p.ledgerNear.day)} · решта за `:p.market?'Кількість за ':h?'Ціна на ':''}${date(p.observedAt)}</span><a href="${esc(h?.sources.find(s=>s.pair!=='EURUSDT')?.sourceUrl??p.sourceUrl)}" target="_blank" rel="noopener noreferrer">${h&&!h.quantityBasis.startsWith('ledger')?'Binance':esc(p.source)} ↗</a></div></article>`;
 }).join('');
 return `<section class="section crypto-section"><div class="section-head"><h2>Крипто на ${date(c.asOf)}</h2><div class="crypto-total"><strong>${euro(cryptoValued(c)?c.cryptoMinor:null)}</strong></div></div>${c.crypto.some(p=>p.historical?.quantityBasis==='unknown')?'<p class="quiet">Період володіння збережено. Для історичної суми потрібно підтвердити кількість активів.</p>':''}${cards?`<div class="crypto-grid">${cards}</div>`:'<p class="quiet">За цей період немає збереженої оцінки крипто.</p>'}</section>${nearLedgerTable()}${cryptoPriceHistory()}`;
}
function subscriptionTable(rows=view.rows) {
 const ai=rows.filter(r=>r.group==='AI-сервіси'||r.group==='Інші цифрові підписки');
 const groups=[...new Set(ai.map(r=>r.aiProvider??(r.group==='AI-сервіси'?'Інші AI':'Інші цифрові підписки')))];
 return `<div class="table-wrap"><table class="data subscriptions"><thead><tr><th>Сервіс</th><th>Оплат</th><th>За період</th><th>Середнє / міс.</th></tr></thead><tbody>${groups.map(g=>{const rows=ai.filter(r=>(r.aiProvider??(r.group==='AI-сервіси'?'Інші AI':'Інші цифрові підписки'))===g),amount=rows.reduce((a,r)=>a+r.eur,0);return `<tr><td>${esc(g)}</td><td>${rows.length}</td><td>${euro(amount,2)}</td><td>${euro(amount/view.months.length,2)}</td></tr>`;}).join('')}</tbody></table></div>`;
}
function budgetPeriodRange() { return view.availableRange??view.range; }

function budgetComparisonLabel(){return period==='all'?'Порівняння':period==='last12'?'До попередніх 12 місяців':monthRange(period)?'До того ж періоду торік':period.length===4?'До минулого року':'До минулого місяця';}
const pencilIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/></svg>';
const linkIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
function budgetDifference(c) {
 if(!c.plan)return '<span class="muted">—</span>';
 return `<span class="${c.actual>c.plan?'red':'bg-left'}">${euro(c.plan-c.actual)}</span>`;
}
/** Budget summary as one card of facts (UIP-04): spent against the budget, what is left, the monthly budget and, when categories exceed theirs, their excess. */
function budgetSummary() {
 const count=view.months.length,planned=view.categories.filter(c=>c.plan>0),over=planned.filter(c=>c.actual>c.plan);
 const rest=view.plan-view.net,excess=over.reduce((n,c)=>n+c.actual-c.plan,0);
 const categoryCount=n=>n%10===1&&n%100!==11?'категорія':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'категорії':'категорій';
 const fact=(id,title,value,{tip='',sub='',bar='',cls=''}={})=>`<div class="mw-kpi${cls?' '+cls:''}"><div class="mw-title-line"><h2 id="${id}">${title}</h2>${tip}</div><strong class="mw-kpi-value" data-private>${heroMoney(value)}</strong>${sub?`<span class="mw-kpi-sub">${sub}</span>`:''}${bar}</div>`;
 const spent=fact('bg-spent-title','Витрачено',view.net,{tip:view.months.some(m=>m.partial)?infoTip('Бюджет рахується лише за повні місяці періоду'):'',sub:view.plan>0?`з ${euro(view.plan)}`:'',bar:view.plan>0?budgetBar({plan:view.plan,actual:view.net}):''});
 const left=view.plan>0?fact('bg-left-title','Лишилось',rest,{cls:rest<0?'is-over':''}):'';
 const monthly=fact('bg-month-title','Бюджет на місяць',count?view.plan/count:null,{tip:count>1?infoTip(`Сума бюджетів за ${count} міс., поділена на ${count}`):''});
 const excessFact=over.length?fact('bg-over-title','Понад бюджет',excess,{cls:'is-over',sub:`${over.length} ${categoryCount(over.length)} з ${planned.length}`}):'';
 return `<section class="ov-card mw-kpis" aria-label="Підсумок бюджету">${spent}${left}${monthly}${excessFact}</section>`;
}
/** A money headline; the € is set like the number (UIP-02). */
function heroMoney(value){const text=euro(value);return `<span class="ov-currency">${text.startsWith('−')?'−€':text.startsWith('€')?'€':''}</span>${text.replace(/^−?€/u,'')}`;}
function budgetMonthlyCell(plan) {
 const count=view.months.length;
 return `<td class="bg-limit"${plan&&count>1?` title="${euro(plan/count)} на місяць"`:''}><span class="bg-limit-label">Бюджет</span><span class="bg-monthly-value">${plan?euro(plan):'—'}</span></td>`;
}
const outlierPulse='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l2.5-6 5 12 2.5-6h4"/></svg>';
const outlierRatio=o=>o.ratio.toLocaleString('uk-UA',{maximumFractionDigits:1});
const outlierPaymentsWord=n=>n%10===1&&n%100!==11?'оплата':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'оплати':'оплат';
const outlierMonthsWord=n=>n%10===1&&n%100!==11?'місяць':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'місяці':'місяців';
function outlierChart(o,large=false){
 const amounts=[...o.history.map(p=>p.amount),o.amount],max=Math.max(...amounts),gap=large?5:4,w=(144-gap*(amounts.length-1))/amounts.length;
 return `<svg class="${large?'ol-detail-chart':'ol-chart'}" viewBox="0 0 144 48" aria-hidden="true">${amounts.map((n,i)=>`<rect x="${(i*(w+gap)).toFixed(2)}" y="${(48-n/max*46).toFixed(2)}" width="${w.toFixed(2)}" height="${(n/max*46).toFixed(2)}" rx="2" class="${i===amounts.length-1?'ol-current':'ol-history'}"/>`).join('')}</svg>`;
}
function budgetOutlierList(){
 const data=view.budgetOutliers;if(!data)return '';
 const shown=budgetOutliersExpanded?data.items:data.items.slice(0,5);
 const empty=!data.considered?'Немає зіставних витрат за цей період':!data.comparable?'Замало попередніх оплат для порівняння':'Незвичних оплат серед порівняних не знайдено';
 const row=o=>`<li><button type="button" class="ol-row" data-outlier="${esc(o.id)}">${categoryTile(categoryName(o.category),o.category,'is-small')}<span class="ol-copy"><span class="ol-name"><span class="ol-title">${esc(displayName(o)||categoryName(o.category))}</span></span><span class="ol-meta">${date(o.date)} · ${esc(categoryName(o.category))} · ${esc(prettyProvider(o.provider))}</span></span>${outlierChart(o)}<span class="ol-amount"><strong>${euro(o.amount,2)}</strong><small>зазвичай ${euro(o.typical,2)}</small></span><svg class="ol-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button></li>`;
 const coverage=`Оплати, у кілька разів більші, ніж зазвичай у категорії${data.considered?`. Перевірено ${data.comparable} з ${data.considered} оплат${data.insufficient?`; для ${data.insufficient} замало історії`:''}`:''}.`;
 return `<section class="ov-card ol-section" aria-labelledby="ol-title"><div class="ol-head"><div class="mw-title-line"><h2 id="ol-title"><span class="ol-signal">${outlierPulse}</span>Незвичні витрати</h2>${infoTip(coverage)}</div></div>${shown.length?`<ul class="ol-list">${shown.map(row).join('')}</ul>`:`<p class="ol-empty">${empty}.</p>`}${data.items.length>5?`<button type="button" class="ol-more link" data-action="toggleOutliers" aria-expanded="${budgetOutliersExpanded}">${budgetOutliersExpanded?'Згорнути':`Показати всі ${data.items.length} оплат`}</button>`:''}</section>`;
}
function showBudgetOutlier(id){
 const o=view.budgetOutliers?.items.find(o=>o.id===id);
 if(!o){open('Незвична витрата','<p class="quiet">Знахідка більше недоступна для цього періоду. Повернись до бюджету.</p><button type="button" class="chip" data-action="close">Назад</button>');return;}
 const history=o.history.map(p=>`<li><button type="button" class="ol-history-row" data-row="${esc(p.id)}"><span>${date(p.date)}</span><strong>${euro(p.amount,2)}</strong></button></li>`).join('');
 open('Незвична витрата',`<div class="ol-detail"><h2 class="ol-detail-name">${esc(displayName(o)||categoryName(o.category))}</h2><p class="ol-detail-meta">${date(o.date)} · ${esc(prettyProvider(o.provider))}<br>${esc(categoryName(o.category))}</p><strong class="ol-detail-amount" data-private>${euro(o.amount,2)}</strong><section class="ol-detail-section"><h3>Чому підсвічено</h3><p>У <span data-private>${outlierRatio(o)} раза</span> більша, ніж зазвичай: на <span data-private>${euro(o.excess,2)}</span> вище медіани попередніх оплат.</p>${o.reviewAbove?`<p class="ol-detail-note">Для нового або рідкісного опису поріг — <span data-private>${euro(o.reviewAbove,2)}</span>.</p>`:''}${o.normalUpTo?`<p class="ol-detail-note">Звичні оплати цієї категорії — до <span data-private>${euro(o.normalUpTo,2)}</span>.</p>`:''}<div class="ol-comparison"><span>Зазвичай (медіана)</span><strong>${euro(o.typical,2)}</strong></div><div class="ol-comparison"><span>Ця оплата</span><strong>${euro(o.amount,2)}</strong></div>${outlierChart(o,true)}<div class="ol-chart-labels"><span>Попередні оплати</span><span>Ця оплата</span></div></section><section class="ol-detail-section"><h3>З чим порівнюємо</h3><p>${o.cohort==='category'?'Окремі попередні оплати цієї категорії в тій самій валюті':'Оплати з таким самим описом'}. ${o.sampleCount} ${outlierPaymentsWord(o.sampleCount)} за ${o.monthCount} ${outlierMonthsWord(o.monthCount)}.<br>${dateRange(o.from,o.to)}.</p>${o.partialHistory?'<p class="ol-detail-note">Історія має неповні місяці; порівнюємо лише відомі оплати.</p>':''}${o.sampleCount<8?'<p class="ol-detail-note">Історія поки невелика — перевір контекст цієї оплати.</p>':''}<h4>Останні ${o.history.length} ${outlierPaymentsWord(o.history.length)} із цієї історії</h4><ul class="ol-history-list">${history}</ul></section><button type="button" class="button ol-open-operation" data-row="${esc(o.id)}">Відкрити операцію</button></div>`);
}
function budgetSortValue(c,key) {
 if(key==='name')return categoryName(c.category);
 if(key==='spent')return c.actual;
 if(key==='usage')return c.plan>0?c.actual/c.plan:null;
 if(key==='plan')return c.plan>0?c.plan/view.months.length:null;
 if(key==='difference')return c.plan>0?c.plan-c.actual:null;
 if(key==='comparison')return previous?c.actual-(previous.categories.find(p=>p.category===c.category)?.actual??0):null;
 return null;
}
function compareBudgetRows(a,b) {
 const left=budgetSortValue(a,budgetSort),right=budgetSortValue(b,budgetSort);
 if(left===null||right===null){if(left!==right)return left===null?1:-1;}
 else {
  const delta=typeof left==='string'?left.localeCompare(right,'uk'):left-right;
  if(delta)return budgetSortDirection==='asc'?delta:-delta;
 }
 return categoryName(a.category).localeCompare(categoryName(b.category),'uk')||a.category.localeCompare(b.category,'uk');
}
/** Phones sort with one list (design pass, 2026-10-23); each choice names its direction, as the column headers do. */
/** Phones keep the search and one «Фільтри» button in a row; the lists open under it (design pass, 2026-10-23). */
function transactionFilterToggle(category){
 const active=(transactionProvider?1:0)+(category?1:0)+(transactionStatus!=='all'?1:0);
 return `<button type="button" class="tx-filter-toggle" data-action="transactionFilters" aria-expanded="${transactionFiltersOpen}" aria-controls="tx-filters">Фільтри${active?` · ${active}`:''}</button>`;
}
function budgetSortSelect(compare){
 const keys=[['spent','Витрачено'],['usage','Використано'],['difference','Лишилось'],['plan','Бюджет'],['name','Категорія'],...(compare?[['comparison',budgetComparisonLabel()]]:[])];
 const options=keys.flatMap(([key,label])=>(key==='name'?[['asc','А–Я'],['desc','Я–А']]:[['desc','↓'],['asc','↑']]).map(([direction,mark])=>`<option value="${key}:${direction}"${budgetSort===key&&budgetSortDirection===direction?' selected':''}>${esc(label)} ${mark}</option>`));
 return `<select class="bg-sort-select" aria-label="Сортувати категорії">${options.join('')}</select>`;
}
function budgetSortHeading(key,label,note='') {
 const active=budgetSort===key,direction=active&&budgetSortDirection==='asc'?'desc':active?'asc':key==='name'?'asc':'desc';
 return `<th scope="col"${key==='usage'?' class="bg-bar"':''}${active?` aria-sort="${budgetSortDirection==='asc'?'ascending':'descending'}"`:''}><button type="button" class="bg-sort" data-budget-sort="${key}" aria-label="${esc(label)}: сортувати за ${direction==='asc'?'зростанням':'спаданням'}"><span>${esc(label)}${note?`<small>${esc(note)}</small>`:''}</span><span class="bg-sort-arrow" aria-hidden="true">${active?(budgetSortDirection==='asc'?'↑':'↓'):'↕'}</span></button></th>`;
}
function budget() {
 if(!view.months.length)return heading('Бюджет',budgetTabs())+periodEmpty();
 // UIP-04: the comparison column shows only when there is a previous period to compare with.
 const compare=period!=='all'&&Boolean(previous);
 if(!compare&&budgetSort==='comparison'){budgetSort='spent';budgetSortDirection='desc';}
 const all=[...view.categories,...(previous?.categories??[]).filter(p=>!view.categories.some(c=>c.category===p.category)).map(p=>({category:p.category,actual:0,plan:0}))];
 const rows=all.sort(compareBudgetRows);
 const amount=rows.reduce((n,c)=>n+c.actual,0)-view.refunds,plan=rows.reduce((n,c)=>n+c.plan,0);
 const columns=compare?7:6;
 const comparisonCell=c=>{
  if(!compare)return '';
  const before=previous?(previous.categories.find(p=>p.category===c.category)?.actual??0):null;
  if(before===null)return '<td class="bg-cmp">—</td>';
  const delta=c.actual-before;
  return `<td class="bg-cmp" title="було ${euro(before)}"><span class="${delta>0?'red':delta<0?'green':'muted'}">${delta===0?'без змін':signedEuro(delta)}</span></td>`;
 };
 const row=c=>`<tr class="${c.plan&&c.actual>c.plan?'is-over':''}"><td class="bg-name"><button type="button" data-category="${esc(c.category)}">${categoryTile(categoryName(c.category),c.category,'is-small')}<span>${esc(categoryName(c.category))}</span></button></td><td class="bg-bar">${budgetBar(c)}</td><td class="bg-spent">${euro(c.actual)}</td>${budgetMonthlyCell(c.plan)}<td class="bg-diff">${budgetDifference(c)}</td>${comparisonCell(c)}<td class="bg-edit"><button type="button" class="bg-edit-button" data-budget="${esc(c.category)}" aria-label="Змінити бюджет: ${esc(categoryName(c.category))}" title="Змінити бюджет">${pencilIcon}</button></td></tr>`;
 const refunds=view.refunds?`<tr class="bg-refund"><td class="bg-name">Повернення без категорії</td><td class="bg-bar"></td><td class="bg-spent green">${euro(-view.refunds)}</td><td class="bg-limit">—</td><td class="bg-diff"></td>${compare?'<td class="bg-cmp"></td>':''}<td class="bg-edit"></td></tr>`:'';
 const table=`<div class="table-wrap"><table class="data bg-table"><thead><tr>${budgetSortHeading('name','Категорія')}${budgetSortHeading('usage','Використано')}${budgetSortHeading('spent','Витрачено')}${budgetSortHeading('plan','Бюджет')}${budgetSortHeading('difference','Лишилось')}${compare?budgetSortHeading('comparison',budgetComparisonLabel()):''}<th class="bg-edit"><span class="sr">Дії</span></th></tr></thead><tbody>${rows.map(row).join('')}${!rows.length?`<tr><td colspan="${columns}"><div class="empty-state"><h3>Немає категорій за цей період</h3></div></td></tr>`:''}${refunds}</tbody><tfoot><tr><th class="bg-name">Разом</th><td class="bg-bar">${plan>0?budgetBar({plan,actual:amount}):''}</td><td class="bg-spent">${euro(amount)}</td>${budgetMonthlyCell(plan)}<td class="bg-diff">${budgetDifference({plan,actual:amount})}</td>${compare?`<td class="bg-cmp">${previous?signedEuro(view.net-previous.net):'—'}</td>`:''}<td class="bg-edit"></td></tr></tfoot></table></div>`;
 const toolbar=`<div class="bg-toolbar"><h2>Категорії</h2>${budgetSortSelect(compare)}</div>`;
 // UIN-05: the table sits in a card; every column, sort and action stays.
 return heading('Бюджет',budgetTabs()+`<div class="budget-heading-actions" role="group" aria-label="Дії бюджету"><button type="button" class="budget-heading-action" data-action="budgetYears" aria-label="Бюджети за роками">${periodIcon('calendar')}<span>За роками</span></button><button type="button" class="budget-heading-action" data-action="categories" aria-label="Налаштування бюджету"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h8m6 0h4M3 17h4m6 0h8"/><circle cx="14" cy="7" r="3"/><circle cx="10" cy="17" r="3"/></svg><span>Налаштування</span></button></div>`)+budgetSummary()+`<section class="ov-card bg-categories">${toolbar}${table}</section>`+(view.budgetOutliers?budgetOutlierList():'');
}
function selectedCollections(kind,filter=seasonOnly?'season':collectionKind,{search=collectionQuery,all=allCollections}={}) {
 const {from,to}=view.range,season=filter==='season',status=season?'all':filter;
 return workspace.state.collections.filter(c=>(kind==='purchase'?c.kind==='purchase'&&(status==='archived'?c.archived:!c.archived):c.kind!=='purchase')&&(!season||c.season)&&(status==='all'||c.kind===status||(kind==='purchase'&&(status==='archived'||purchaseLinkInfo(c).status===status)))&&`${c.name} ${c.note} ${c.start} ${c.purchaseDetails?.category??''} ${(c.purchaseDetails?.items??[]).map(i=>`${i.name} ${i.sourceTitle} ${i.category} ${i.asin??''}`).join(' ')}`.toLocaleLowerCase('uk-UA').includes(search.toLocaleLowerCase('uk-UA'))&&(period==='all'||all||(kind==='purchase'&&status==='archived')||(c.datePrecision==='year'?c.start>=from&&c.end<=to:c.start<=to&&c.end>=from)||(c.kind!=='trip'&&totals(c).rows.some(r=>inPeriod(r.date))))).sort((a,b)=>kind==='purchase'?b.start.localeCompare(a.start):b.end.localeCompare(a.end)||b.start.localeCompare(a.start)||a.name.localeCompare(b.name,'uk-UA')||a.id.localeCompare(b.id));
}
const tripDates=c=>c.dateLabel??(c.end!==c.start?dateRange(c.start,c.end):date(c.start));
// Поїздки й Покупки (owner, 2026-09-29, UIV-04): budget-style summaries, filters that list only what exists, trip cards
// with a budget bar, and a trip as a page of the Поїздки tab. The open trip lives in tab memory only.
let openCollection='';
const purchasesWord=n=>n%10===1&&n%100!==11?'покупка':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'покупки':'покупок';
const daysWord=n=>n%10===1&&n%100!==11?'день':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'дні':'днів';
const shortDay=v=>`${v.slice(8,10)}.${v.slice(5,7)}`;
const shareBar=(actual,plan)=>`<svg class="trip-bar${actual>plan?' is-over':''}" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="trip-bar-track" width="100" height="6"/><rect class="trip-bar-fill" width="${Math.min(100,Math.max(0,actual)/plan*100).toFixed(2)}" height="6"/></svg>`;
function tripCard(c) {
 const t=totals(c),over=c.budget!==null&&t.net>c.budget;
 return `<button type="button" class="trip-card" data-collection="${esc(c.id)}"><span class="trip-card-top"><span class="trip-card-name"><b>${esc(c.name.split(' • ')[0])}</b>${c.start>view.currentCapital.asOf?'<em>заплановано</em>':''}</span><strong>${t.count?euro(t.net):'—'}</strong></span><span class="trip-card-meta"><span>${esc(tripDates(c))}${c.coverageNote?' · Частина витрат':''}</span>${c.budget!==null?`<small class="${over?'red':''}">із ${euro(c.budget)}</small>`:''}</span>${c.budget?shareBar(t.net,c.budget):''}</button>`;
}
/** Filters worth offering: one that narrows the list, the archive, or the one already chosen.
    Counts follow the period and the search, whatever filter is chosen now. */
function collectionFilters(kind) {
 const options=kind==='purchase'?[['all','Усі'],['matched','З транзакцією'],['unmatched','Без транзакції'],['cash','Сплачено готівкою'],['review','Потребує звірки'],['season','Святкові'],['archived','Архів']]:[['all','Усі'],['trip','Поїздки'],['event','Події'],['season','Святкові']];
 const current=seasonOnly?'season':collectionKind,filters=options.map(([value,label])=>({value,label,count:selectedCollections(kind,value).length,active:value===current})),all=filters[0].count;
 return filters.filter(f=>f.value==='all'||f.active||f.count>0&&(f.value==='archived'||f.count!==all));
}
function collectionToolbar(kind) {
 const filters=collectionFilters(kind),choice=filters.length>1;
 const control=!choice?'':kind==='purchase'
  // UIP-08: Покупки and Поїздки share one segmented filter; purchases add their counts.
  ?`<div class="capital-modes col-switch col-switch-counts" role="group" aria-label="Фільтр покупок">${filters.map(f=>`<button type="button" class="col-chip${f.value==='review'?' is-review':''}" data-collection-filter="${f.value}" aria-pressed="${f.active}">${f.label}<b>${f.count}</b></button>`).join('')}</div>`
  :`<div class="capital-modes col-switch" role="group" aria-label="Фільтр поїздок">${filters.map(f=>`<button type="button" data-collection-filter="${f.value}" aria-pressed="${f.active}">${f.label}</button>`).join('')}</div>`;
 return `<div class="collection-toolbar${kind==='trip'?' trip-toolbar':''}"><label class="tx-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input class="search" id="collection-search" type="search" aria-label="Пошук записів" placeholder="${kind==='purchase'?'Назва, товар або категорія':'Назва поїздки чи події'}" value="${esc(collectionQuery)}"></label>${control}</div>`;
}
function collectionEmpty(kind) {
 const filtered=collectionQuery||seasonOnly||collectionKind!=='all';
 return `<div class="collection-empty"><h3>${filtered?'Нічого не знайдено':kind==='purchase'?'Покупок за цей період немає':'Поїздок за цей період немає'}</h3>${filtered?'<button type="button" class="link" data-action="resetCollectionFilters">Скинути</button>':''}</div>`;
}
function collectionSummary(selected,budgetCategory=null) {
 const total=selected.reduce((n,c)=>n+totals(c).net,0),range=budgetPeriodRange(),dates=dateRange(range.from,range.to);
 if(budgetCategory){
  // BUD-05: the travel category's period plan, whatever the list filter shows; never the sum of trip budgets.
  const plan=view.categories.find(c=>c.category===budgetCategory)?.plan;
  return `<section class="bg-summary col-summary"><div class="bg-summary-main"><span class="bg-kicker">Витрачено на поїздки</span><div class="bg-total"><strong>${euro(total)}</strong><span>із <button type="button" class="col-plan" data-budget="${esc(budgetCategory)}" aria-label="Бюджет категорії: ${esc(budgetCategory)}">${plan?euro(plan):'—'}</button></span></div>${plan?budgetBar({plan,actual:total}):''}<p class="bg-coverage">План категорії «${esc(categoryName(budgetCategory))}» · ${dates}</p></div></section>`;
 }
 const planned=selected.filter(c=>c.budget!==null),budget=planned.reduce((n,c)=>n+c.budget,0),complete=planned.length===selected.length;
 return `<section class="bg-summary col-summary"><div class="bg-summary-main"><span class="bg-kicker">${collectionKind==='archived'?'Архів покупок':'Великі покупки'}</span><div class="bg-total"><strong>${euro(total)}</strong>${planned.length?`<span>із ${euro(budget)}${complete?'':` · бюджет у ${planned.length} із ${selected.length}`}</span>`:''}</div>${complete&&budget>0?budgetBar({plan:budget,actual:total}):''}<p class="bg-coverage">${selected.length} ${purchasesWord(selected.length)} · ${dates}</p></div>${complete&&planned.length?`<div class="bg-summary-side"><span class="bg-kicker">${total>budget?'Понад бюджет':'Залишилось'}</span><div class="bg-total"><strong class="${total>budget?'red':'green'}">${euro(Math.abs(budget-total))}</strong></div></div>`:''}</section>`;
}
function tripCollections() {
 const selected=selectedCollections('trip');
 const years=[...new Set(selected.map(c=>c.end.slice(0,4)))];
 const groups=years.map(year=>{
  const trips=selected.filter(c=>c.end.startsWith(year)),total=trips.reduce((sum,c)=>sum+totals(c).net,0);
  return `<section class="journey-year">${years.length>1||period==='all'||allCollections?`<div class="col-year"><h2>${year}</h2><strong>${euro(total)}</strong></div>`:''}<div class="trip-grid">${trips.map(tripCard).join('')}</div></section>`;
 }).join('');
 return heading('Поїздки',budgetTabs()+addButton('trip','Поїздка'))+collectionSummary(selected,'Відпустки та подорожі')+collectionToolbar('trip')+(selected.length?groups:collectionEmpty('trip'));
}
/** Two cards of a trip or event: spending with its payments, and the trip budget. */
function tripCards(c) {
 const t=totals(c),own=t.rows.slice().sort((a,b)=>a.date.localeCompare(b.date)),types=t.types.filter(v=>v.eur>0),positive=types.reduce((n,v)=>n+v.eur,0);
 const tone=type=>{const i=types.findIndex(v=>v.type===type);return i<0?'trip-dot-off':`k-b${Math.min(i,5)}`;};
 const share=(v,base)=>v/base<0.01?'<1%':`${Math.round(v/base*100)}%`;
 const hero=value=>`<span class="ov-currency">${value.startsWith('−')?'−€':value.startsWith('€')?'€':''}</span>${esc(value.replace(/^−?€/u,''))}`;
 const days=!c.dateLabel&&(c.datePrecision??'day')==='day'?(Date.parse(c.end)-Date.parse(c.start))/864e5+1:0;
 let x=0;
 const parts=positive>0?`<div class="trip-parts">${types.map(v=>`<div><span><i class="ov-dot ${tone(v.type)}" aria-hidden="true"></i>${esc(tripTypes[v.type])}</span><strong>${share(v.eur,positive)}</strong></div>`).join('')}</div><svg class="trip-stack" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="Розподіл витрат за типами">${types.map(v=>{const w=v.eur/positive*100,rect=`<rect class="${tone(v.type)}" x="${x.toFixed(3)}" width="${w.toFixed(3)}" height="10"><title>${esc(tripTypes[v.type])}: ${share(v.eur,positive)}</title></rect>`;x+=w;return rect;}).join('')}</svg>`:'';
 // Lines add up to the headline: the purchase price for a trip, the debit for an event.
 const payments=own.map(r=>{const value=c.kind==='trip'?r.purchaseValue.eur:r.eur;return `<button type="button" class="trip-pay" data-row="${esc(r.id)}"><i class="ov-dot ${tone(r.spendingType??'other')}" aria-hidden="true"></i><span class="trip-pay-name">${esc(r.description)}<small>${esc(paymentDate(r.date))} · ${esc(prettyProvider(r.provider))}${c.kind==='trip'&&r.purchaseValue.estimated?' · історична оцінка':''}</small></span><strong class="${value<0?'green':''}">${euro(value,2)}</strong></button>`;}).join('');
 const outside=(c.payments??[]).filter(p=>p.disposition==='deposit'||p.payer==='other').map(p=>`<button type="button" class="trip-pay is-outside" data-payment="${esc(c.id)}" data-payment-id="${esc(p.id)}"><i class="ov-dot trip-dot-off" aria-hidden="true"></i><span class="trip-pay-name">${esc(p.description)}<small>${esc(paymentDate(p.date))} · ${p.disposition==='deposit'?'депозит':esc(p.payerName||'інший платник')} · поза витратами</small></span><strong>${euro(p.eur,2)}</strong></button>`).join('');
 const facts=[t.recovered?['Сплачено',euro(t.paid,2),'']:null,t.recovered?['Повернуто',euro(t.recovered,2),'green']:null,c.kind==='trip'&&t.count&&t.bankNet!==t.net?['За списаннями банку',euro(t.bankNet,2),'']:null].filter(Boolean);
 const spending=`<section class="ov-card trip-main" aria-labelledby="trip-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="trip-title">${esc(c.name)}</h2><span>${esc(tripDates(c))}${days>0?` · ${days} ${daysWord(days)}`:''}</span></div></div><div class="trip-hero"><strong data-private>${hero(t.count?euro(t.net):'—')}</strong></div>${parts}${own.length?`<div class="trip-pays">${payments}</div>`:'<p class="empty-inline">Оплат ще немає.</p>'}${facts.length?`<dl class="trip-facts"${c.kind==='trip'?' title="Головна сума — ціна покупок у EUR; де її немає, історична оцінка."':''}>${facts.map(([label,value,cls])=>`<div><dt>${label}</dt><dd class="${cls}">${value}</dd></div>`).join('')}</dl>`:''}${outside?`<div class="trip-pays trip-outside">${outside}</div>`:''}</section>`;
 const notes=`${c.coverageNote?`<div class="trip-note"><span>Частина витрат</span><p>${esc(c.coverageNote)}</p></div>`:''}${c.note?`<div class="trip-note"><span>Нотатки</span><p>${esc(c.note)}</p></div>`:''}`;
 return `<div class="trip-page">${spending}${collectionBudgetCard(c,t,c.kind==='event'?'Бюджет події':'Бюджет поїздки',notes)}</div>`;
}
/** A trip or event as a page of the Поїздки tab: the tabs stay and its actions sit beside them. */
function tripPage(c) {
 return heading(c.name,budgetTabs()+`<div class="trip-actions"><button type="button" class="chip trip-edit" data-trip-settings="${esc(c.id)}" aria-label="Редагувати">${pencilIcon}<span>Редагувати</span></button><button type="button" class="button budget-add" data-link-payments="${esc(c.id)}">+<span class="budget-add-label"> Прив’язати оплату</span></button></div>`)+tripCards(c);
}
/** The budget card of a trip, event or purchase: the plan with the spent and remaining shares, a bar, and the remainder or the excess; without a budget it offers one. */
function collectionBudgetCard(c,t,title,notes=''){
 const share=(v,base)=>v/base<0.01?'<1%':`${Math.round(v/base*100)}%`;
 const hero=value=>`<span class="ov-currency">${value.startsWith('−')?'−€':value.startsWith('€')?'€':''}</span>${esc(value.replace(/^−?€/u,''))}`;
 if(c.budget===null||c.budget===0)return `<section class="ov-card trip-side" aria-labelledby="trip-budget-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="trip-budget-title">${title}</h2><span>не задано</span></div><button type="button" class="chip" data-trip-settings="${esc(c.id)}" data-focus-budget>Додати бюджет</button></div>${notes}</section>`;
 const over=t.net>c.budget,rest=Math.abs(c.budget-t.net),spentShare=share(Math.max(0,t.net),c.budget),restShare=share(rest,c.budget);
 return `<section class="ov-card trip-side" aria-labelledby="trip-budget-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="trip-budget-title">${title}</h2></div></div><div class="trip-hero"><strong data-private>${hero(euro(c.budget))}</strong></div><div class="trip-parts"><div><span><i class="ov-dot k-b0" aria-hidden="true"></i>Витрачено</span><strong>${t.net>0?spentShare:'0%'}</strong></div><div><span><i class="ov-dot ${over?'trip-dot-over':'trip-dot-off'}" aria-hidden="true"></i>${over?'Понад бюджет':'Лишилось'}</span><strong>${rest?restShare:'0%'}</strong></div></div>${shareBar(t.net,c.budget)}<div class="trip-line"><span><i class="ov-dot k-b0" aria-hidden="true"></i>Витрачено</span><strong>${euro(t.net)}</strong></div><div class="trip-accent${over?' is-over':''}"><span><b>${over?'Понад бюджет':'Лишилось'}</b><small>${rest?restShare:'0%'} бюджету</small></span><strong>${euro(rest)}</strong></div>${notes}</section>`;
}
/** A purchase as a page of the Покупки tab (UIN-07): its spending, payments and items beside its budget, in the trip page's grammar. */
function purchaseCards(c) {
 const t=totals(c),own=t.rows.slice().sort((a,b)=>a.date.localeCompare(b.date)),reference=purchaseReference(c),info=purchaseLinkInfo(c);
 const hero=value=>`<span class="ov-currency">${value.startsWith('−')?'−€':value.startsWith('€')?'€':''}</span>${esc(value.replace(/^−?€/u,''))}`;
 // The link status shows only when the evidence needs attention; its reason is the hover title.
 const flag=['review','unmatched'].includes(info.status)?`<span class="mw-flag" title="${esc(purchaseLinkBadge(c,true).replace(/<[^>]+>/gu,' ').replace(/\s+/gu,' ').trim())}">${info.status==='review'?'потребує звірки':'без транзакції'}</span>`:'';
 const headline=t.count?euro(t.net):reference!==null?euro(reference):'—';
 const payments=own.map(r=>`<button type="button" class="trip-pay" data-row="${esc(r.id)}"><i class="ov-dot k-b0" aria-hidden="true"></i><span class="trip-pay-name">${esc(r.description)}<small>${esc(paymentDate(r.date))} · ${esc(prettyProvider(r.provider))}${r.splitParentId?' · частина переказу':''}${nativeAmount(r)&&r.currency!=='EUR'?' · списано '+esc(nativeAmount(r)):''}</small></span><strong class="${r.eur<0?'green':''}">${purchaseRowMoney(r)}</strong></button>`).join('');
 const extra=(c.payments??[]).map(p=>`<button type="button" class="trip-pay${p.disposition==='deposit'||p.payer==='other'?' is-outside':''}" data-payment="${esc(c.id)}" data-payment-id="${esc(p.id)}"><i class="ov-dot trip-dot-off" aria-hidden="true"></i><span class="trip-pay-name">${esc(p.description)}<small>${esc(paymentDate(p.date))} · ${p.disposition==='deposit'?'депозит':p.payer==='other'?esc(p.payerName||'Інший платник'):p.linkedRowId?'пов’язано з випискою':'власна оплата'}</small></span><strong>${euro(p.eur,2)}</strong></button>`).join('');
 const facts=t.recovered?`<dl class="trip-facts" title="Підсумки — в EUR за оцінкою списань; початкові суми й ручні ціни — у деталях і джерелах."><div><dt>Сплачено</dt><dd>${purchaseMoney(t,'paid')}</dd></div><div><dt>Повернуто</dt><dd class="green">${purchaseMoney(t,'recovered')}</dd></div></dl>`:'';
 const empty=c.purchaseDetails?.paidInCash?'Сплачено готівкою · сума за джерелом':'Оплати ще не прив’язані';
 const spending=`<section class="ov-card trip-main" aria-labelledby="purchase-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="purchase-title">${esc(c.name)}</h2><span>${esc(tripDates(c))}${c.purchaseDetails?.category?' · '+esc(c.purchaseDetails.category):''}${c.archived?' · Архів':''}</span></div>${flag}</div><div class="trip-hero"><strong data-private>${hero(headline)}</strong>${!t.count&&reference!==null?'<span class="mw-of">за джерелом</span>':''}</div>${own.length?`<div class="trip-pays">${payments}</div>`:`<p class="empty-inline">${empty}</p>`}${facts}${extra?`<div class="trip-pays trip-outside">${extra}</div>`:''}</section>`;
 const notes=c.note?`<div class="trip-note"><span>Нотатки</span><p>${esc(c.note)}</p></div>`:'';
 const items=c.purchaseDetails?`<section class="ov-card mw-purchase-items">${purchaseItems(c)}</section>`:'';
 return `<div class="trip-page mw-purchase-page"><div class="mw-stack">${spending}${items}</div>${collectionBudgetCard(c,t,'Бюджет покупки',notes)}</div>`;
}
function purchasePage(c) {
 return heading(c.name,budgetTabs()+`<div class="trip-actions"><button type="button" class="chip trip-edit" data-trip-settings="${esc(c.id)}" aria-label="Редагувати">${pencilIcon}<span>Редагувати</span></button><button type="button" class="chip trip-edit" data-link-payments="${esc(c.id)}" aria-label="Прив’язати оплату">${linkIcon}<span>Прив’язати оплату</span></button><button type="button" class="button budget-add" data-payment="${esc(c.id)}">+<span class="budget-add-label"> Оплата</span></button></div>`)+purchaseCards(c);
}
function collections(kind) {
 if(kind==='trip'&&page==='events'){const trip=openCollection?workspace.state.collections.find(c=>c.id===openCollection&&c.kind!=='purchase'):null;return trip?tripPage(trip):tripCollections();}
 // UIN-07: a purchase is a page of the Покупки tab, like a trip of Поїздки.
 const purchase=kind==='purchase'&&openCollection?workspace.state.collections.find(c=>c.id===openCollection&&c.kind==='purchase'):null;if(purchase)return purchasePage(purchase);
 const selected=selectedCollections(kind),years=[...new Set(selected.map(c=>c.start.slice(0,4)))];
 const row=c=>{
  const t=totals(c),reference=purchaseReference(c),value=t.count?t.net:reference,status=purchaseLinkInfo(c).status,items=(c.purchaseDetails?.items??[]).map(i=>i.name).join(' · ');
  const notes=[!t.count&&reference!==null?'<small>за джерелом</small>':'',t.recovered?`<small>повернуто ${euro(t.recovered)}</small>`:'',c.budget!==null?`<small class="${t.net>c.budget?'red':''}">із ${euro(c.budget)}</small>`:'',status==='review'?'<small class="cash-amber">потребує звірки</small>':status==='unmatched'?'<small class="cash-amber">без транзакції</small>':''].join('');
  return `<button type="button" class="buy-row" data-collection="${esc(c.id)}"><span class="buy-date">${esc(c.dateLabel??shortDay(c.start))}</span><span class="buy-name"><b>${esc(c.name)}</b>${items||c.coverageNote?`<small>${esc([items,c.coverageNote?'Частина витрат':''].filter(Boolean).join(' · '))}</small>`:''}</span><span class="buy-value"><strong>${value===null?'—':euro(value)}</strong>${notes}</span></button>`;
 };
 const groups=years.map(year=>{
  const list=selected.filter(c=>c.start.startsWith(year));
  return `<section class="journey-year"><div class="col-year"><h2>${year}</h2><strong>${euro(list.reduce((sum,c)=>sum+totals(c).net,0))}</strong></div><div class="buy-list">${list.map(row).join('')}</div></section>`;
 }).join('');
 return heading(collectionKind==='archived'?'Архів покупок':'Покупки',budgetTabs()+addButton('purchase','Покупка'))+(selected.length?selected.every(c=>c.purchaseDetails?.paidInCash)?'<p class="quiet">Сплачено готівкою · суми за джерелом</p>':collectionSummary(selected):'')+collectionToolbar('purchase')+(selected.length?groups:collectionEmpty('purchase'));
}
const txDayFormat=new Intl.DateTimeFormat('uk-UA',{weekday:'short',day:'numeric',month:'long',timeZone:'UTC'});
function transactionDayLabel(day){
 if(day.length===7)return `${fullMonths[Number(day.slice(5))-1]} ${day.slice(0,4)} · без точної дати`;
 const text=txDayFormat.format(new Date(`${day}T00:00:00Z`));
 return day.slice(0,4)===String(new Date().getFullYear())?text:`${text} ${day.slice(0,4)}`;
}
/* UIP-06: a bank-sourced row shows a clean name derived from the bank's text; a name or note the owner entered (the stored
   text then differs from the bank's) always wins. Presentation only: the stored description and the bank text stay as they are. */
let bankTexts=new Map(),bankTextsReport=null;
function bankText(r){
 if(bankTextsReport!==workspace.report){bankTextsReport=workspace.report;bankTexts=new Map(workspace.report.rows.map(row=>[row.id,row.description]));}
 return bankTexts.get(r.splitParentId??r.id)??null;
}
/** Rows as the report stores them, by id; operations it does not hold (cash, trip payments, split parts) are absent. */
let reportRows=new Map(),reportRowsReport=null;
function reportRow(id){if(reportRowsReport!==workspace.report){reportRowsReport=workspace.report;reportRows=new Map(workspace.report.rows.map(row=>[row.id,row]));}return reportRows.get(id);}
/** UIP-11: a report row that is not split joins a bulk edit. */
const bulkSelectable=r=>!r.splitParent&&!r.splitParentId&&!recordedCash(r)&&Boolean(reportRow(r.id));
function displayName(r){const raw=bankText(r);return raw&&r.description===raw?merchantName(raw):r.description;}
/** The account of a row as the rest of the site names it; cash wallets read «Готівка ₴». */
const accountLabel=r=>{const cash=/^Готівка ([A-Z]{3})$/u.exec(r.provider??'');return cash?`Готівка ${cashSigns[cash[1]]??cash[1]}`:prettyProvider(r.provider);};
/** Compact tags beside a row's name: its purchase, a payment without its purchase and an unusual amount (UIP-05). */
function rowTags(r,flagged){
 const audit=workspace.purchaseLinkAudit,linked=audit?(audit.rowLinks[r.id]??[]).map(id=>workspace.state.collections.find(c=>c.id===id)).filter(Boolean):[];
 const purchases=linked.map(c=>`<button type="button" class="mw-tag is-link" data-collection="${esc(c.id)}" aria-label="Покупка: ${esc(c.name)}" title="Покупка: ${esc(c.name)}">Покупка</button>`).join('');
 const unmatched=!linked.length&&audit?.unmatchedRetailerRows.includes(r.id)?'<span class="mw-tag is-warn" title="Оплата в магазині без прив’язаної покупки">без покупки</span>':'';
 return purchases+unmatched+(flagged.has(r.id)?`<button type="button" class="mw-tag is-warn tx-outlier-link" data-outlier="${esc(r.id)}">незвична</button>`:'');
}
/** A row's tile: its category's identity for an expense, a neutral movement icon for other operation types (UIN-03). */
const rowTone=r=>rowOperationType(r)==='expense'?categoryIdentity(categoryName(r.group),r.group).tone:'gray';
function rowTile(r){return rowOperationType(r)==='expense'?categoryTile(categoryName(r.group),r.group,'tx-tile is-small'):`<span class="mw-cat mw-tone-gray tx-tile is-small" aria-hidden="true">${iconSvg(['cash_fx','fx'].includes(rowOperationType(r))?'repeat':'send')}</span>`;}
function transactionList(rows,outliers=[]){
 const flagged=new Set(outliers.map(o=>o.id)),counted=cashflowRow;
 const days=[];
 for(const r of rows){const key=r.date.slice(0,10),day=days.at(-1);if(day?.key===key)day.rows.push(r);else days.push({key,rows:[r]});}
 const row=r=>{
  const native=r.currency&&r.currency!=='EUR'?nativeAmount(r):'',name=displayName(r),tags=rowTags(r,flagged),account=accountLabel(r);
  // UIP-05: one line — icon, name with its notes, account, tags, category and the amount with the native one before it.
  const notes=[r.trip?`<span class="mw-tag" title="Поїздка: ${esc(r.trip)}">${esc(r.trip)}</span>`:'',r.splitParentId?'<span class="mw-tag">частина переказу</span>':'',r.excluded?'<span class="mw-tag">поза витратами</span>':'',r.reportingScope==='purchase_only'?'<span class="mw-tag" title="Історична оплата, поза звітом">історична</span>':''].join('');
  const select=bulkSelectable(r)?`<input type="checkbox" class="tx-select" data-tx-select="${esc(r.id)}" aria-label="Обрати: ${esc(name)}"${selectedTxIds.has(r.id)?' checked':''}>`:'';
  return `<li class="tx-row${counted(r)?'':' is-excluded'}${selectedTxIds.has(r.id)?' is-selected':''}">${select}${rowTile(r)}<button type="button" class="tx-main" data-row="${esc(r.id)}"><span class="tx-name">${esc(name)}</span>${notes}<span class="tx-meta">${esc(account)}</span></button>${tags?`<div class="tx-links">${tags}</div>`:''}${category?'':`<button type="button" class="tx-cat mw-tone-${rowTone(r)}" data-row="${esc(r.id)}" aria-label="Змінити категорію: ${esc(name)}"><span class="tx-cat-acc">${esc(account)} · </span><i aria-hidden="true"></i><span class="tx-cat-label" title="${esc(rowCategoryLabel(r))}">${esc(rowCategoryLabel(r))}</span></button>`}<span class="tx-amount${r.eur<0?' green':''}">${native?`<small>${esc(native)}</small>`:''}<b>${euro(r.eur,2)}</b></span></li>`;
 };
 // A day's total shows only when the day has two or more counted rows; one row would repeat its own amount.
 return `<div class="tx-list${category?' no-cat':''}">${days.map(day=>{const shown=day.rows.filter(counted);return `<section class="tx-day"><div class="tx-day-head"><span>${esc(transactionDayLabel(day.key))}</span><span>${shown.length>1?euro(shown.reduce((sum,r)=>sum+r.eur,0),2):''}</span></div><ul>${day.rows.map(row).join('')}</ul></section>`;}).join('')}</div>`;
}
/** Full category context stays distinct from the result subtotal after search/source/type filtering. */
function transactionContext(){
 if(!category)return '';
 const c=view.categories?.find(c=>c.category===category);
 const insights=currentCategoryInsights(),planned=insights&&!insights.error?insights.planDefined:!!c?.plan;
 return `<section class="tx-context" aria-labelledby="tx-context-title"><div><span class="tx-context-label">Категорія · ${esc(titlePeriod())}</span><h2 id="tx-context-title">${esc(categoryName(category))}</h2></div>${c?`<div class="tx-context-facts"><div><span>Витрачено</span><strong>${euro(c.actual,2)}</strong></div><div><span>Бюджет</span><strong>${planned?euro(c.plan,2):'—'}</strong></div><div><span>Лишилось</span><strong class="${planned&&c.actual>c.plan?'ci-over':''}">${planned?euro(c.plan-c.actual,2):'—'}</strong></div><div class="ci-comparison-slot">${renderCategoryComparison(insights?.comparison,{money:euro})}</div></div>`:''}</section>`;
}
let categoryInsightKey='',categoryInsightData=null,categoryInsightMonth='';
const categoryReadKey=()=>page==='transactions'&&category?JSON.stringify([category,period,workspace.revision,workspace.reportDigest,new Date().toISOString().slice(0,10)]):'';
const currentCategoryInsights=()=>categoryInsightKey===categoryReadKey()?categoryInsightData:null;
function categoryBlocks(inline=false){return renderCategoryInsights(currentCategoryInsights(),{money:euro,name:r=>displayName({id:r.rowId,description:r.description}),title:titlePeriod(),prefix:inline?'ci-inline':'ci-side',inline,selected:categoryInsightMonth});}
function mountCategoryBlocks(){
 if(page!=='transactions'||!category)return;
 for(const root of document.querySelectorAll('[data-category-blocks]'))mountCategoryInsights(root,currentCategoryInsights(),{money:euro,onSelect:month=>{categoryInsightMonth=month;amountPrivacy.refresh();},onOpen:(id,trigger)=>showPanel({type:'row',id,trigger},true)});
}
function refreshCategoryBlocks(){
 if(page!=='transactions'||!category)return;
 const context=$('#screen .tx-context');if(context)context.outerHTML=transactionContext();
 document.querySelectorAll('[data-category-blocks]').forEach(root=>{root.innerHTML=categoryBlocks(root.hasAttribute('data-inline'));});
 mountCategoryBlocks();amountPrivacy.refresh();
}
function loadCategoryInsights(){
 const key=categoryReadKey();if(!key||key===categoryInsightKey)return;
 categoryInsightKey=key;categoryInsightData=null;categoryInsightMonth='';
 const request={category,period,revision:workspace.revision},digest=workspace.reportDigest;
 api('/api/category-insights',request).then(data=>{
  if(key!==categoryReadKey()||key!==categoryInsightKey)return;
  if(data.revision!==workspace.revision||data.reportDigest!==digest)throw new Error('DATA_CHANGED');
  categoryInsightData=data;refreshCategoryBlocks();
 }).catch(error=>{if(key!==categoryReadKey()||key!==categoryInsightKey)return;categoryInsightData={error:error.message};refreshCategoryBlocks();});
}
let transactionSummary=null;
/** The Operations summary beside the list (UIN-06); from 1180 px the record panel takes its place, so the list never reflows. */
function transactionAside(){
 const s=transactionSummary;if(page!=='transactions'||!s)return '';
 if(category)return `<div data-category-blocks>${categoryBlocks()}</div>`;
 return `<section class="ov-card mw-tx-aside" aria-labelledby="tx-aside-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="tx-aside-title">${s.label}</h2><span>${esc(titlePeriod())}</span></div></div><div class="mw-hero-line"><strong class="mw-hero" data-private>${heroMoney(s.total)}</strong></div><div class="mw-lines"><div><span>Операцій</span><strong>${s.count}</strong></div>${s.refunds?`<div><span>Повернення без категорії</span><strong class="green">${euro(-s.refunds,2)}</strong></div>`:''}</div></section>`;
}
function transactions() {
 const providers=[...new Set(allRows().filter(r=>!r.splitParent&&r.reportingScope!=='trip_only').map(r=>r.provider))].sort((a,b)=>prettyProvider(a).localeCompare(prettyProvider(b),'uk-UA'));
 const rows=allRows().filter(r=>!r.splitParent&&r.reportingScope!=='trip_only'&&inPeriod(r.date)&&(!transactionProvider||r.provider===transactionProvider)&&(!category||r.group===category)&&(transactionStatus==='all'||(transactionStatus==='expenses'?!r.excluded:transactionStatus==='review'?reviewRow(r):transactionStatus==='spending'?!r.excluded&&r.eur>=0:transactionStatus==='cash'?recordedCash(r):transactionStatus==='refunds'?!r.excluded&&r.eur<0:transactionStatus==='cash_fx'?rowOperationType(r)==='cash_fx':r.excluded))&&`${r.description} ${displayName(r)} ${bankText(r)??''} ${r.splitParentId?workspace.report.rows.find(p=>p.id===r.splitParentId)?.description??'':''} ${r.provider} ${prettyProvider(r.provider)} ${r.date}`.toLocaleLowerCase('uk-UA').includes(query.toLocaleLowerCase('uk-UA'))).sort((a,b)=>b.date.localeCompare(a.date));
 const filtered=category||query||transactionProvider||transactionStatus!=='all';
 const refunds=!category&&!query&&!transactionProvider&&['all','expenses'].includes(transactionStatus)?view.refunds:0;
 // The cash filter totals exactly its own rows (CSH-07).
 const cashOnly=transactionStatus==='cash',total=cashOnly?rows.reduce((n,r)=>n+r.eur,0):rows.filter(cashflowRow).reduce((n,r)=>n+r.eur,0)-refunds;
 const totalLabel=cashOnly?'Витрати готівкою':category||query||transactionProvider?'Сума вибірки':['all','expenses'].includes(transactionStatus)?'Витрати':'Сума вибірки';
 // Inside a category the unfiltered selection equals the card's «Витрачено»; its amount shows only once filters narrow it.
 const context=category?view.categories?.find(c=>c.category===category):null,sameAsCategory=!!context&&!cashOnly&&Math.round(total)===Math.round(context.actual);
 transactionSummary={count:rows.length,total,refunds,label:totalLabel};
 return heading('Операції')+transactionContext()+(category?`<div data-category-blocks data-inline>${categoryBlocks(true)}</div>`:'')+`<div class="toolbar transaction-toolbar"><label class="tx-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input class="search" id="search" type="search" placeholder="Назва, рахунок або дата" aria-label="Пошук операцій" value="${esc(query)}"></label>${transactionFilterToggle(category)}<div class="tx-filters" id="tx-filters" data-open="${transactionFiltersOpen}"><select class="select" id="bank-filter" aria-label="Рахунок"><option value="">Усі рахунки</option>${providers.map(provider=>`<option value="${esc(provider)}" ${provider===transactionProvider?'selected':''}>${esc(prettyProvider(provider))}</option>`).join('')}</select><select class="select" id="category-filter" aria-label="Категорія"><option value="">Усі категорії</option>${categoryOptions(category)}</select><select class="select" id="transaction-status" aria-label="Тип операцій">${[['all','Усі операції'],['expenses','Витрати й повернення'],['spending','Витрати'],['cash','Готівка'],['refunds','Повернення'],['cash_fx','Купівля валюти готівкою'],['excluded','Поза витратами'],['review','Без призначення']].map(([v,l])=>`<option value="${v}" ${v===transactionStatus?'selected':''}>${l}</option>`).join('')}</select>${filtered?'<button type="button" class="link" data-action="resetTransactions">Скинути</button>':''}</div></div><div class="results-line"><span>${rows.length} ${rows.length===1?'операція':rows.length%10>=2&&rows.length%10<=4&&(rows.length%100<12||rows.length%100>14)?'операції':'операцій'}</span>${sameAsCategory?'':`<span class="transaction-total"><small>${totalLabel}</small><strong>${euro(total,2)}</strong></span>`}</div>${refunds?`<div class="transaction-adjustment"><span>Повернення без категорії</span><strong class="green">${euro(-refunds,2)}</strong></div>`:''}${['AI-сервіси','Інші цифрові підписки'].includes(category)?`<section class="subscription-breakdown">${subscriptionTable(rows)}</section>`:''}${rows.length?transactionList(rows.slice(0,transactionLimit),view.budgetOutliers?.items??[]):`<div class="empty-state"><h3>Операцій не знайдено</h3><p>За вибраний період немає операцій, що відповідають фільтрам. Зміни період або скинь фільтри.</p>${filtered?'<button type="button" class="chip" data-action="resetTransactions">Скинути фільтри</button>':''}</div>`}${rows.length>transactionLimit?`<button type="button" class="chip load-more" data-action="more">Показати ще ${rows.length-transactionLimit}</button>`:''}`;
}
function cashMoney(value,currency){
 if(value===null||value===undefined)return '—';
 const minor=BigInt(value),absolute=minor<0n?-minor:minor;
 return `${minor<0n?'−':''}${new Intl.NumberFormat('uk-UA').format(absolute/100n)},${String(absolute%100n).padStart(2,'0')} ${esc(currency)}`;
}
function cashMonth(value){return `${fullMonths[Number(value.slice(5,7))-1]} ${value.slice(0,4)}`;}
const cashMonthLower=value=>cashMonth(value).toLocaleLowerCase('uk');
function cashShift(month,delta){const n=Number(month.slice(0,4))*12+Number(month.slice(5,7))-1+delta;return `${String(Math.floor(n/12)).padStart(4,'0')}-${String(n%12+1).padStart(2,'0')}`;}
/** The latest month that has ended; on a month's last day that month itself. */
function lastClosedMonth(today){const month=today.slice(0,7),end=new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7)),0)).toISOString().slice(0,10);return today===end?month:cashShift(month,-1);}
// Готівка (owner, 2026-10-05, CSH-05): the month-end balance is the truth; recorded cash also counts in the budget (CSH-07).
// Three overview-style cards; the history chart shows one currency's balances and each month's flow.
let cashCurrency='';
const cashTones=['k-b0','k-b2','k-b4','k-b1','k-b3','k-b5'],cashOrder=['EUR','USD','UAH'],cashSigns={EUR:'€',USD:'$',UAH:'₴',GBP:'£',PLN:'zł'};
const recordsWord=n=>n%10===1&&n%100!==11?'запис':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'записи':'записів';
/** Month-end observations of the period by currency; the chart defaults to the currency with the most months, EUR on a tie. */
function cashTrend(){
 const observations=(workspace.cashHistory??[]).filter(r=>period==='all'||inPeriod(r.period));
 const rank=c=>cashOrder.indexOf(c)+1||cashOrder.length+1;
 const currencies=[...new Set(observations.map(r=>r.currency))].sort((a,b)=>rank(a)-rank(b)||a.localeCompare(b)).map(currency=>({currency,points:cashPoints(observations,currency)}));
 const current=currencies.find(c=>c.currency===cashCurrency)??[...currencies].sort((a,b)=>b.points.length-a.points.length)[0]??{currency:'',points:[]};
 return {observations,currencies,currency:current.currency,points:current.points};
}
const cashPositions=()=>view.currentCapital.positions.filter(p=>p.type==='cash').sort((a,b)=>Number(b.reportMinor??-1)-Number(a.reportMinor??-1));
/** The monthly habit: wallets with month history whose last ended month is still missing. Готівка and the action inbox
    (UIP-12) both read this list. */
function cashBehind(){
 const closed=lastClosedMonth(view.currentCapital.asOf);
 return cashPositions().filter(p=>p.precision==='month'&&p.observedAt&&p.observedAt<closed&&p.status!=='conflict'&&p.accountId)
  .map(p=>({accountId:p.accountId,currency:p.currency,period:closed,monthLabel:cashMonthLower(closed)}));
}
function cash(){
 const today=view.currentCapital.asOf;
 const positions=cashPositions();
 const known=positions.filter(p=>p.reportMinor!==null),total=known.reduce((sum,p)=>sum+Number(p.reportMinor),0),base=known.reduce((sum,p)=>sum+Math.max(0,Number(p.reportMinor)),0);
 const share=v=>v/base<0.01?'<1%':`${Math.round(v/base*100)}%`,valued=p=>base>0&&Number(p.reportMinor??0)>0,several=positions.filter(valued).length>1;
 const hero=value=>`<span class="ov-currency">${value.startsWith('−')?'−€':value.startsWith('€')?'€':''}</span>${esc(value.replace(/^−?€/u,''))}`;
 // A month anchor plus anything recorded after it; the source stays in the hover title.
 const later=p=>p.manualEvidence?.amountMinor!=null&&p.nativeMinor!==p.manualEvidence.amountMinor;
 const basis=p=>p.precision==='month'?`за ${cashMonthLower(p.observedAt)}${later(p)?' і записами після':''}`:p.observedAt?'за записаними рухами':'немає залишку';
 const source=p=>p.precision!=='month'?'':p.manualEvidence?.origin==='owner'?' · внесено вручну':' · з таблиці';
 let x=0;
 const stack=several?`<svg class="cash-stack" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="Розподіл готівки за валютами">${positions.map((p,i)=>{if(!valued(p))return '';const w=Number(p.reportMinor)/base*100,rect=`<rect class="${cashTones[Math.min(i,5)]}" x="${x.toFixed(3)}" width="${w.toFixed(3)}" height="10"><title>${esc(p.currency)}: ${share(Number(p.reportMinor))}</title></rect>`;x+=w;return rect;}).join('')}</svg>`:'';
 // UIP-07: each wallet is one row — currency, its own balance, the EUR value and the share; the bar above shows the same split.
 const currencyNames={EUR:'Євро',USD:'Долар',UAH:'Гривня',GBP:'Фунт',PLN:'Злотий'};
 // An empty wallet adds no line, unless every wallet is empty.
 const idle=p=>p.nativeMinor==='0'&&p.status!=='conflict';
 const wallets=positions.map((p,i)=>{
  if(idle(p)&&!positions.every(idle))return '';
  return `<div class="cash-wallet" title="${esc(`Залишок ${basis(p)}${source(p)}`)}"><span class="mw-mono ${cashTones[Math.min(i,5)]}" aria-hidden="true">${cashSigns[p.currency]??esc(String(p.currency).slice(0,1))}</span><span class="cash-wallet-name">${esc(currencyNames[p.currency]??p.currency)}${p.status==='conflict'?'<small class="cash-amber">потребує звірки</small>':p.precision!=='month'&&!p.observedAt?'<small>немає залишку</small>':''}</span><span class="cash-native" data-private>${p.nativeMinor===null?'—':esc(cashAmount(p.nativeMinor,p.currency))}</span><strong>${euro(p.reportMinor)}</strong><span class="cash-share">${several&&valued(p)?share(Number(p.reportMinor)):''}</span></div>`;
 }).join('');
 const behind=cashBehind();
 const missing=behind.map(p=>`<button type="button" class="link cash-missing" data-action="cashBalance" data-cash-account="${esc(p.accountId)}" data-cash-period="${p.period}">Залишок за ${esc(p.monthLabel)}${behind.length>1?` · ${esc(p.currency)}`:''} не внесено</button>`).join('');
 const wallet=`<section class="ov-card cash-card" aria-labelledby="cash-now-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="cash-now-title">Готівка</h2><span>на ${date(today)}</span></div>${positions.length?'<button type="button" class="button outline cash-new" data-action="cashBalance">Оновити залишок</button>':''}</div><div class="cash-hero"><strong data-private>${hero(known.length?euro(total):'—')}</strong>${known.length&&positions.some(p=>p.reportMinor===null&&p.nativeMinor!=='0')?'<small>частина без оцінки</small>':''}</div>${positions.length?`${stack}<div class="cash-wallets">${wallets}</div>${missing?`<div class="cash-missing-list">${missing}</div>`:''}`:'<p class="empty-inline">Готівкових рахунків ще немає.</p>'}</section>`;
 const outflows=allRows().filter(r=>recordedCash(r)&&inPeriod(r.date));
 const oneOff=outflows.filter(r=>r.source==='manual_cash_expense').sort((a,b)=>b.date.localeCompare(a.date));
 const year=today.slice(0,4),day=v=>v.slice(0,4)===year?date(v).replace(/ \d{4}$/u,''):date(v);
 const from=view.range.from.slice(0,7),to=view.range.to.slice(0,7);
 const regular=(workspace.state.cashRecurring??[]).filter(r=>r.startDate.slice(0,7)<=to&&(!r.endMonth||r.endMonth>=from)).sort((a,b)=>a.startDate.localeCompare(b.startDate)||a.id.localeCompare(b.id)).map(r=>{
  const sum=outflows.filter(o=>o.id.startsWith(`cash-recurring:${r.id}:`)).reduce((n,o)=>n+o.eur,0);
  return `<button type="button" class="cash-regular-row" data-cash-recurring="${esc(r.id)}">${rowTile({group:r.category,operationType:'expense'})}<span class="cash-recent-name">${esc(r.description||categoryName(r.category))}<small><span data-private>${esc(cashAmount(String(r.amountMinor),r.currency))}</span> щомісяця з ${date(r.startDate.slice(0,7))}${r.endMonth?` до ${date(r.endMonth)}`:''}</small></span><span class="cash-recent-value"><strong>${euro(sum,2)}</strong></span></button>`;
 }).join('');
 // UIP-12: what the regular cash expenses active today add up to each month (exact; EUR only, CSH-02).
 const runRate=cashRunRate(workspace.state.cashRecurring,cashToday());
 const recent=oneOff.slice(0,5).map(r=>`<button type="button" class="cash-recent-row" data-row="${esc(r.id)}"><span class="cash-recent-date">${day(r.date)}</span>${rowTile(r)}<span class="cash-recent-name">${esc(r.description)}${r.description===rowCategoryLabel(r)?'':`<small>${esc(rowCategoryLabel(r))}</small>`}</span><span class="cash-recent-value"><strong>${euro(r.eur,2)}</strong>${r.currency&&r.currency!=='EUR'&&r.nativeMinor!=null?`<small data-private>${esc(cashAmount(String(r.nativeMinor).replace(/^-/u,''),r.currency))}</small>`:''}</span></button>`).join('');
 const spending=`<section class="ov-card cash-card" aria-labelledby="cash-spent-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="cash-spent-title">Витрати готівкою</h2></div><button type="button" class="button cash-new" data-action="newExpense">+ Витрата</button></div><div class="cash-hero"><strong data-private>${hero(euro(outflows.reduce((sum,r)=>sum+r.eur,0)))}</strong></div>${regular?`<div class="cash-regular"><div class="cash-regular-head"><h3>Щомісяця</h3>${runRate===null?'':`<strong data-private>${exactEuro(runRate)} / міс.</strong>`}</div>${regular}</div>`:''}${recent?`<div class="cash-recent">${recent}</div>`:''}${!outflows.length&&!regular?'<p class="empty-inline">За цей період витрат готівкою немає.</p>':''}<div class="cash-foot"><span>${outflows.length?`${outflows.length} ${recordsWord(outflows.length)}`:''}</span><button type="button" class="link" data-action="newRecurring">+ Щомісячна</button>${outflows.length?'<button type="button" class="link" data-action="cashOperations">Усі</button>':''}</div></section>`;
 const trend=cashTrend(),conflicts=[...new Set(trend.observations.filter(r=>r.currency===trend.currency&&r.conflicting).map(r=>r.period))].sort();
 const purchases=allRows().filter(r=>rowOperationType(r)==='cash_fx'&&inPeriod(r.date)).length;
 const switcher=trend.currencies.length>1?`<div class="capital-modes cash-switch" role="tablist" aria-label="Валюта графіка">${trend.currencies.map(c=>`<button type="button" role="tab" data-cash-currency="${esc(c.currency)}" aria-selected="${c.currency===trend.currency}" tabindex="${c.currency===trend.currency?0:-1}">${esc(c.currency)}</button>`).join('')}</div>`:'';
 const legend=presentParts(trend.points).map(l=>`<span><i class="cash-swatch ${l.keys.map(k=>'is-'+k).join(' ')}" aria-hidden="true"></i>${esc(l.label)}${l.label==='Без запису'?infoTip('Зміна залишку, для якої немає записів'):''}</span>`).join('');
 const notes=[legend?`<span class="cash-legend">${legend}</span>`:'',conflicts.length?`<span class="cash-amber">Суперечливі дані: ${esc(conflicts.map(cashMonth).join(', '))}</span>`:''].join('');
 const history=`<section class="ov-card cash-card cash-trend-card" aria-labelledby="cash-trend-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="cash-trend-title">Історія залишків</h2><span>на кінець місяця</span></div>${switcher}</div>${trend.points.length?`<figure class="cash-trend${legend?' has-flow':''}"><div class="cash-trend-chart" data-cash-chart tabindex="0" role="img" aria-label="Залишок готівки ${esc(trend.currency)} на кінець місяця і рух за місяць. Стрілки вліво й вправо перемикають місяці, Enter відкриває залишок місяця"></div><p class="capital-live" aria-live="polite"></p></figure>`:'<p class="empty-inline">У цьому періоді немає помісячних залишків.</p>'}${notes||purchases?`<div class="cash-foot"><span class="cash-notes">${notes}</span>${purchases?`<button type="button" class="link" data-action="cashFxOperations">Купівля валюти · ${purchases}</button>`:''}</div>`:''}</section>`;
 return heading('Готівка')+`<div class="cash-dash">${wallet}${spending}${history}</div>`;
}
function categoryKeys(){return [...new Set([...Object.keys(workspace.report.plan),...workspace.state.budgets.map(b=>b.category),...(workspace.state.budgetCategories??[]),...allRows().map(r=>r.group),...Object.values(workspace.state.overrides).map(r=>r.category)])].sort((a,b)=>categoryName(a).localeCompare(categoryName(b),'uk'));}
function categoryOptions(selected){return [...new Set([...categoryKeys(),...(selected?[selected]:[])])].map(c=>`<option ${c===selected?'selected':''} value="${esc(c)}">${esc(categoryName(c))}</option>`).join('');}
function categoriesEdit(){open('Налаштування бюджету',`<button type="button" class="chip" data-action="newBudget">+ Категорія</button><div class="category-list">${categoryKeys().map(c=>`<div class="budget-category-setting"><button type="button" class="category-item" data-rename-category="${esc(c)}"><span>${esc(categoryName(c))}</span><span aria-hidden="true">→</span></button><button type="button" class="link" data-budget="${esc(c)}" aria-label="Періоди бюджету: ${esc(categoryName(c))}">Періоди бюджету</button></div>`).join('')}</div>`);}
function categoryEdit(cat){open('Категорія',`<form id="category-form" data-category="${esc(cat)}">${field('Назва категорії',`<input name="name" value="${esc(categoryName(cat))}" maxlength="240" required>`)}<div class="form-actions"><button type="submit" class="button">Зберегти</button><button type="button" class="chip" data-action="close">Скасувати</button>${categoryName(cat)!==cat?'<button type="button" class="link" data-action="originalCategoryName">Початкова назва</button>':''}</div></form>`);}

/** Puts freshly rendered markup into a container but keeps one live element (the search field being typed in) in place, so a
 * re-render never blurs it, moves its caret or breaks IME composition. False when the new markup has no field with the same id
 * at the same nesting; the caller then replaces everything. */
function render() {
 infoPopovers.hideTip();
 renderMarketTicker();
 if(page!=='citizenship'){renderPeriods();$('#history').disabled=false;}
 $('#periods').hidden=page==='citizenship';
 document.title=`${pages[page]} · MoneyWave`;
 document.querySelectorAll('a[data-page]').forEach(link=>link.setAttribute('href',navigationUrl({page:link.dataset.page,period})));
 document.querySelectorAll('.app-header [data-page]').forEach(b=>b.classList.toggle('active',Boolean(chapterCurrent(b.dataset.page,page))));
 document.querySelectorAll('.app-header .nav [data-page], .account-page-link').forEach(link=>{const current=chapterCurrent(link.dataset.page,page);if(current)link.setAttribute('aria-current',current);else link.removeAttribute('aria-current');});
 // A narrow chapter row scrolls sideways; keep the current chapter in view.
 const chapters=$('.app-header .nav'),current=chapters?.querySelector('.active');
 if(chapters&&current&&chapters.scrollWidth>chapters.clientWidth)chapters.scrollLeft=current.offsetLeft-(chapters.clientWidth-current.offsetWidth)/2;
 renderNavigation();
 disposeWaveSankey();disposeBankWaves();disposeCitizenship?.();disposeCitizenship=null;
 const wavesHeight=page==='overview'?$('#overview-waves')?.offsetHeight??0:0,waveTab=focusedWaveTab();
 const investmentHistory=page==='investments'?withBenchmarks(investmentPoints(capitalHistory,period==='all'?{from:'0001-01-01',to:view.capital.asOf}:view.range,view.capital.asOf),investmentData?.comparisons):[];
 document.body.dataset.page=page;syncInbox();
 document.body.toggleAttribute('data-category-insights',page==='transactions'&&Boolean(category));
 fillScreen($('#screen'),{overview,investments:()=>renderInvestments(investmentData,view.capital,{money:euro,date,hasHistory:investmentHistory.length>1,historyState:capitalHistoryState,benchmark:investmentHistory.some(p=>p.brokerSpxMinor!=null||p.nearSpxMinor!=null||p.bankSpxMinor!=null)}),budget,cash,accounts:renderAccountUpdates,events:()=>collections('trip'),purchases:()=>collections('purchase'),transactions,citizenship:()=>renderCitizenship(citizenshipData,citizenshipState,citizenshipError,citizenshipAdvice)}[page](),'#search,#collection-search');
 const head=$('#screen .head, #screen .journey-head');$('#page-heading').replaceChildren(...(head?[head]:[]));
 if((!activePanel||recordModal())&&head?.children.length>1){const actions=document.createElement('div');actions.className='page-actions';actions.append(...[...head.children].slice(1));head.append(actions);}
 $('.topbar').hidden=recordModal()||!activePanel&&!(page==='transactions'&&category);
 if(page==='citizenship'){
  $('#page-aside').hidden=true;$('#page-aside').innerHTML='';
  disposeCitizenship=mountCitizenship($('#screen'),{state:citizenshipState,catalog:citizenshipData,
   onChange:(citizenship,focus)=>navigate({citizenship,focus:focus?'#'+focus:null}),
   onLocal:(next,focus)=>{citizenshipState=normalizeCitizenshipState(next);render();if(focus)document.getElementById(focus)?.focus({preventScroll:true});},
   onDraft:next=>{citizenshipState=normalizeCitizenshipState(next);navigation?.remember();},
   onRetry:async()=>{citizenshipError=false;render();await loadCitizenship();if(page==='citizenship')render();},
  });
  navigation?.remember();return;
 }
 const aside=$('#page-aside');if(aside){aside.innerHTML=transactionAside();aside.hidden=!aside.innerHTML;}
 inlinePicker?.close(false);syncBulkBar();
 mountCategoryBlocks();loadCategoryInsights();
 amountPrivacy.refresh();
 const capitalPoints=page==='investments'?investmentHistory:page==='overview'&&view?capitalTrendPoints(selectedCapital()):[];
 mountCapitalCharts($('#screen'),{points:capitalPoints,allTime:page==='investments'?period==='all':capitalPoints[0]?.asOf===capitalHistory[0]?.asOf,money:euro,date});
 mountNearPerformance($('#screen'),page==='investments'?investmentData?.nearPerformance:null,{range:period==='all'?{from:'0001-01-01',to:view.capital.asOf}:view.range,money:euro,date,benchmark:investmentData?.comparisons?.near});
 mountInvestmentAnalytics($('#screen'),page==='investments'?investmentData:null,capitalHistory,{range:period==='all'?{from:'0001-01-01',to:view.capital.asOf}:view.range,money:euro,date});
 loadInvestmentCash();
 mountCashChart($('#screen'),page==='cash'?{...cashTrend(),onSelect:point=>showPanel(point.entryId?{type:'cashBalance',id:point.entryId}:{type:'cashBalance',id:null,accountId:null,period:point.period},true)}:{points:[],currency:''});
 if(page==='accounts')mountAccountUpdates($('.workspace'),{csrf:workspace.csrf,reloadButton:$('#page-heading [data-account-reload]'),onReportRefreshed:refreshAfterReport,onReportState:markReportState});
 if(page==='overview'){showOverviewWaves(wavesHeight);if(waveTab)$(waveTab)?.focus({preventScroll:true});}
 if(recordModal()){markOpenRecord();const bar=detailPage.querySelector('.panel-bar');if(bar)bar.outerHTML=panelBar();}
 navigation?.remember();
}
function formFingerprint(){const form=detailPage.querySelector('form');return form?JSON.stringify([...new FormData(form)])+JSON.stringify([...selectedRowIds].sort()):'';}
function open(title,html) {
 disposeMonthlyChart();
 const side=recordModal();
 openModalShell(detailPage,`<header class="detail-heading">${side?panelBar():''}<h1 id="detail-title" tabindex="-1">${esc(title)}</h1></header>${html}<div id="discard-changes" hidden></div><p id="form-error" class="form-error" role="alert" hidden></p>`,side);
 markOpenRecord();
 formBaseline=formFingerprint();
 amountPrivacy.refresh();
}
function close(force=false){if(navigation?.canBack())navigation.back(force);else if(activePanel?.type==='row')navigation.visit({...captureNavigation(),page:'transactions',panel:null,scroll:0,focus:null},force);else{clearDetail();activePanel=null;render();}}
function field(label,control){return `<label class="field"><span>${esc(label)}</span>${control}</label>`;}
/** Cash category picker (UIP-08): a select of the existing categories and «Інша категорія…», which reveals one text field.
    The saved label is the chosen name or the typed one, exactly as the old free-text field sent it. */
const otherCategory='__other';
function cashCategoryField(name,selected){
 const names=categoryKeys().map(categoryName),other=Boolean(selected)&&!names.includes(selected);
 return `<div class="field cash-category"><label for="${name}-choice">Категорія</label><select id="${name}-choice" name="${name}" data-cash-category required><option value="" disabled ${selected?'':'selected'}>Обери категорію</option>${names.map(n=>`<option value="${esc(n)}" ${n===selected?'selected':''}>${esc(n)}</option>`).join('')}<option value="${otherCategory}" ${other?'selected':''}>Інша категорія…</option></select><input name="${name}Other" aria-label="Назва категорії" placeholder="Назва категорії" maxlength="240" value="${other?esc(selected):''}" ${other?'required':'hidden disabled'}></div>`;
}
const cashCategoryValue=(data,name)=>String(data.get(name)===otherCategory?data.get(name+'Other')??'':data.get(name)??'').trim();
function syncCashCategory(select){const input=select.form?.elements[select.name+'Other'];if(!input)return;const other=select.value===otherCategory;input.hidden=!other;input.disabled=!other;input.required=other;if(other)input.focus();}
let savingCash=false;
function cashExpenseEdit(id=null){
 const existing=workspace.state.cashExpenses?.find(e=>e.id===id);
 if(id&&!existing){open('Витрату видалено','<button type="button" class="chip" data-action="close">Назад</button>');return;}
 const accounts=workspace.cashAccounts??[];
 if(!accounts.length){open('Витрата готівкою','<p class="quiet">Готівкових рахунків ще немає.</p><button type="button" class="chip" data-action="close">Назад</button>');return;}
 const today=cashToday(),account=accounts.find(a=>a.id===existing?.accountId)??accounts.find(a=>a.currency==='EUR')??accounts[0];
 const selectedCategory=existing?.category??category;
 open(existing?'Витрата готівкою':'Нова витрата',`<form id="cash-expense-form" data-id="${esc(existing?.id??crypto.randomUUID())}" data-mode="${existing?'update':'create'}" autocomplete="off">
 <div class="cash-amount-line"><label class="cash-amount-field" for="cash-amount"><span>Сума</span><div><input id="cash-amount" data-private name="cashAmount" inputmode="decimal" type="text" placeholder="0,00" maxlength="16" value="${existing?(existing.amountMinor/100).toFixed(2).replace('.',','):''}" required aria-label="Сума витрати"><span id="cash-currency">${esc(account.currency)}</span></div></label></div>
 <div class="form-pair cash-main-fields">${field('Звідки',`<select name="cashAccount">${accounts.map(a=>`<option value="${esc(a.id)}" ${a.id===account.id?'selected':''}>${esc(a.name)}</option>`).join('')}</select>`)}${field('Дата',`<input name="cashDate" type="date" value="${existing?.date??today}" max="${today}" ${account.openingDate?`min="${account.openingDate}"`:''} required>`)}</div>
 ${cashCategoryField('cashCategory',selectedCategory?categoryName(selectedCategory):'')}
 ${field('Опис · необов’язково',`<input name="cashDescription" value="${esc(existing?.description??'')}" placeholder="Наприклад, кава" maxlength="240">`)}
 <p class="cash-balance-hint quiet" id="cash-balance-hint"></p>
 <div class="form-actions cash-actions"><button class="button" type="submit">${existing?'Зберегти зміни':'Додати витрату'}</button><button class="chip" type="button" data-action="close">Скасувати</button>${existing?'<button class="link red" type="button" data-action="deleteExpense">Видалити</button>':''}</div></form>`);
 detailPage.dataset.layout='cash-expense';updateCashAccount();
}
function updateCashAccount(){
 const form=$('#cash-expense-form');if(!form)return;
 const account=workspace.cashAccounts.find(a=>a.id===form.elements.cashAccount.value);if(!account)return;
 $('#cash-currency').textContent=account.currency;
 if(account.openingDate)form.elements.cashDate.min=account.openingDate;else form.elements.cashDate.removeAttribute('min');
 const position=view.currentCapital.positions.find(p=>p.accountId===account.id),hint=$('#cash-balance-hint');
 hint.textContent=position?.nativeMinor!=null?`Облікований залишок: ${new Intl.NumberFormat('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(position.nativeMinor)/100)} ${account.currency}${position.status==='conflict'?' · потребує звірки':''}`:'Залишок готівки ще не підтверджено';
}
async function saveCashExpense(form,data){
 if(savingCash)return;
 const amountMinor=toCents(String(data.get('cashAmount')).trim().replace(',','.'));
 if(!Number.isSafeInteger(amountMinor)||amountMinor>1e12)throw new Error('AMOUNT_INVALID');if(amountMinor<=0)throw new Error('AMOUNT_NOT_POSITIVE');
 const label=cashCategoryValue(data,'cashCategory'),key=categoryKeys().find(c=>categoryName(c).toLocaleLowerCase('uk')===label.toLocaleLowerCase('uk'))??label;
 await changeCashExpense({action:'cashExpense',mode:form.dataset.mode,expense:{id:form.dataset.id,accountId:data.get('cashAccount'),date:data.get('cashDate'),amountMinor,category:key,description:data.get('cashDescription')}},String(data.get('cashDate')).slice(0,7));
}
async function deleteCashExpense(){
 const form=$('#cash-expense-form');if(!form||savingCash)return;
 await changeCashExpense({action:'deleteCashExpense',id:form.dataset.id},form.elements.cashDate.value.slice(0,7));
}
async function changeCashExpense(change,month){
 savingCash=true;
 const controls=[...$('#cash-expense-form').querySelectorAll('button,input,select')];controls.forEach(el=>el.disabled=true);
 try{
  await api('/api/change',{...change,revision:workspace.revision});
  workspace=await api('/api/workspace');loadCapitalHistory();
  const target=workspace.report.months.some(m=>m.month===month)?month:workspace.report.months.at(-1).month;
  formBaseline=formFingerprint();
  // Staying on the same period would otherwise keep the balances read before the change.
  if(target===period)await selectPeriod(period);
  await navigation.visit({...captureNavigation(),page:page==='cash'?'cash':'transactions',period:target,category:'',query:'',transactionStatus:'cash',transactionProvider:'',panel:null,scroll:0,focus:null},true);
  notice(change.action==='deleteCashExpense'?'Витрату видалено':'Витрату збережено');
 }catch(error){
  // Keep the entered form intact; refresh only the revision after a conflicting write.
  if(error.message==='REVISION_CONFLICT')try{workspace=await api('/api/workspace');}catch{}
  formError(error);
 }finally{savingCash=false;controls.forEach(el=>el.disabled=false);}
}
/** A balance, regular-expense or deletion change from Cash: the chapter and period stay, the panel closes. */
async function changeCashLedger(form,change,message){
 if(savingCash)return;savingCash=true;
 const controls=[...form.querySelectorAll('button,input,select')];controls.forEach(el=>el.disabled=true);
 try{
  await api('/api/change',{...change,revision:workspace.revision});
  formBaseline=formFingerprint();
  workspace=await api('/api/workspace');loadCapitalHistory();await selectPeriod(period);
  await navigation.visit({...captureNavigation(),panel:null,focus:null},true);
  notice(message);
 }catch(error){
  if(error.message==='REVISION_CONFLICT')try{workspace=await api('/api/workspace');}catch{}
  formError(error);
 }finally{savingCash=false;controls.forEach(el=>el.disabled=false);}
}
const cashToday=()=>view.currentCapital.asOf;
const amountText=minor=>(Number(minor)/100).toFixed(2).replace('.',',');
/** Month-end cash balance (CSH-03): one entry per account and month; a workbook month is shown read-only. */
function cashBalanceEdit(panel={}){
 const accounts=workspace.cashAccounts??[],entries=workspace.state.cashBalances??[],entry=panel.id?entries.find(b=>b.id===panel.id):null;
 if(panel.id&&!entry){open('Залишок видалено','<button type="button" class="chip" data-action="close">Назад</button>');return;}
 if(!accounts.length){open('Залишок готівки','<p class="quiet">Готівкових рахунків ще немає.</p><button type="button" class="chip" data-action="close">Назад</button>');return;}
 const closed=lastClosedMonth(cashToday()),observed=a=>(workspace.cashHistory??[]).some(o=>o.accountId===a.id);
 const account=accounts.find(a=>a.id===(entry?.accountId??panel.accountId))??accounts.find(observed)??accounts.find(a=>a.currency==='EUR')??accounts[0];
 open('Залишок готівки',`<form id="cash-balance-form" data-new-id="${esc(crypto.randomUUID())}" autocomplete="off">
 <div class="cash-amount-line"><label class="cash-amount-field" for="balance-amount"><span>Залишок на кінець місяця</span><div><input id="balance-amount" data-private name="balanceAmount" inputmode="decimal" type="text" placeholder="0,00" maxlength="16" required aria-label="Залишок готівки"><span id="balance-currency">${esc(account.currency)}</span></div></label></div>
 <div class="form-pair cash-main-fields">${field('Готівка',`<select name="balanceAccount">${accounts.map(a=>`<option value="${esc(a.id)}" ${a.id===account.id?'selected':''}>${esc(a.name)}</option>`).join('')}</select>`)}${field('Місяць',`<select name="balanceMonth" data-selected="${esc(entry?.period??panel.period??closed)}"></select>`)}</div>
 <p class="cash-balance-hint quiet" id="balance-hint"></p>
 <div class="form-actions cash-actions"><button class="button" type="submit">Зберегти залишок</button><button class="chip" type="button" data-action="close">Скасувати</button><button class="link red" type="button" data-action="deleteBalance" hidden>Видалити</button></div></form>`);
 detailPage.dataset.layout='cash-expense';updateCashBalance(true);
}
/** Months of the selected account, newest first, and the state of the selected month: new, owner entry or workbook. */
function updateCashBalance(initial=false){
 const form=$('#cash-balance-form');if(!form)return;
 const account=workspace.cashAccounts.find(a=>a.id===form.elements.balanceAccount.value);if(!account)return;
 const closed=lastClosedMonth(cashToday()),first=account.openingDate?account.openingDate.slice(0,7):cashShift(closed,-119),select=form.elements.balanceMonth;
 const wanted=initial?select.dataset.selected:select.value;
 const months=[];for(let m=closed;m>=first&&months.length<240;m=cashShift(m,-1))months.push(m);
 if(wanted&&!months.includes(wanted)&&wanted<=closed&&wanted>=first)months.push(wanted);
 select.innerHTML=months.sort().reverse().map(m=>`<option value="${m}" ${m===wanted?'selected':''}>${esc(cashMonth(m))}</option>`).join('');
 const month=select.value,history=(workspace.cashHistory??[]).filter(o=>o.accountId===account.id);
 const workbook=history.find(o=>o.period===month&&o.origin!=='owner'),entry=(workspace.state.cashBalances??[]).find(b=>b.accountId===account.id&&b.period===month);
 const previous=history.filter(o=>o.period<month&&o.amountMinor!==null).sort((a,b)=>b.period.localeCompare(a.period))[0];
 const amount=form.elements.balanceAmount,save=form.querySelector('[type=submit]'),remove=form.querySelector('[data-action=deleteBalance]');
 $('#balance-currency').textContent=account.currency;
 form.dataset.id=entry?.id??form.dataset.newId;form.dataset.mode=entry?'update':'create';
 if(workbook){amount.value=workbook.amountMinor===null?'':amountText(workbook.amountMinor);amount.readOnly=true;}
 else{amount.readOnly=false;if(entry)amount.value=amountText(entry.amountMinor);else if(form.dataset.filled)amount.value='';}
 form.dataset.filled=workbook||entry?'1':'';
 save.disabled=Boolean(workbook);remove.hidden=!entry;
 $('#balance-hint').textContent=workbook?`${cashMonth(month)} уже є в таблиці — тут його не змінити.`:previous?`Попередній: ${cashAmount(previous.amountMinor,account.currency)} за ${cashMonthLower(previous.period)}${previous.origin==='owner'?' · внесено вручну':' · з таблиці'}`:'Перший залишок цієї готівки.';
 if(initial)formBaseline=formFingerprint();
}
async function saveCashBalance(form,data){
 const text=String(data.get('balanceAmount')).trim().replace(/\s/gu,'').replace(',','.');
 const minor=toCents(text);if(!Number.isSafeInteger(minor)||minor<0||minor>1e12)throw new Error('AMOUNT_INVALID');
 await changeCashLedger(form,{action:'cashBalance',mode:form.dataset.mode,balance:{id:form.dataset.id,accountId:data.get('balanceAccount'),period:data.get('balanceMonth'),amountMinor:String(minor)}},'Залишок збережено');
}
/** Regular cash expense (CSH-02): EUR cash, monthly from the first payment, counted in the budget (CSH-07). */
function cashRecurringEdit(id=null){
 const existing=(workspace.state.cashRecurring??[]).find(r=>r.id===id);
 if(id&&!existing){open('Щомісячну витрату видалено','<button type="button" class="chip" data-action="close">Назад</button>');return;}
 const accounts=(workspace.cashAccounts??[]).filter(a=>a.currency==='EUR');
 if(!accounts.length){open('Щомісячна витрата','<p class="quiet">Немає готівки в EUR.</p><button type="button" class="chip" data-action="close">Назад</button>');return;}
 const today=cashToday(),account=accounts.find(a=>a.id===existing?.accountId)??accounts[0],start=existing?.startDate??today;
 const ends=[];for(let m=cashShift(today.slice(0,7),12);m>=start.slice(0,7)&&ends.length<60;m=cashShift(m,-1))ends.push(m);
 if(existing?.endMonth&&!ends.includes(existing.endMonth))ends.push(existing.endMonth);
 open(existing?'Щомісячна витрата':'Нова щомісячна витрата',`<form id="cash-recurring-form" data-id="${esc(existing?.id??crypto.randomUUID())}" data-mode="${existing?'update':'create'}" autocomplete="off">
 <div class="cash-amount-line"><label class="cash-amount-field" for="recurring-amount"><span>Сума щомісяця</span><div><input id="recurring-amount" data-private name="recurringAmount" inputmode="decimal" type="text" placeholder="0,00" maxlength="16" value="${existing?amountText(existing.amountMinor):''}" required aria-label="Сума щомісячної витрати"><span>EUR</span></div></label></div>
 <div class="form-pair cash-main-fields">${field('Звідки',`<select name="recurringAccount">${accounts.map(a=>`<option value="${esc(a.id)}" ${a.id===account.id?'selected':''}>${esc(a.name)}</option>`).join('')}</select>`)}${field('Перша оплата',`<input name="recurringStart" type="date" value="${esc(start)}" ${account.openingDate?`min="${account.openingDate}"`:''} required>`)}</div>
 ${cashCategoryField('recurringCategory',existing?categoryName(existing.category):'')}
 <div class="form-pair cash-main-fields">${field('Опис · необов’язково',`<input name="recurringDescription" value="${esc(existing?.description??'')}" placeholder="Наприклад, спортзал" maxlength="240">`)}${field('Остання оплата',`<select name="recurringEnd"><option value="">Без кінця</option>${ends.sort().reverse().map(m=>`<option value="${m}" ${m===existing?.endMonth?'selected':''}>${esc(cashMonth(m))}</option>`).join('')}</select>`)}</div>
 <p class="cash-balance-hint quiet">Списується з готівки щомісяця в день першої оплати й враховується в бюджеті.</p>
 <div class="form-actions cash-actions"><button class="button" type="submit">${existing?'Зберегти зміни':'Додати'}</button><button class="chip" type="button" data-action="close">Скасувати</button>${existing?'<button class="link red" type="button" data-action="deleteRecurring">Видалити</button>':''}</div></form>`);
 detailPage.dataset.layout='cash-expense';
}
async function saveCashRecurring(form,data){
 const amountMinor=toCents(String(data.get('recurringAmount')).trim().replace(/\s/gu,'').replace(',','.'));
 if(!Number.isSafeInteger(amountMinor)||amountMinor>1e12)throw new Error('AMOUNT_INVALID');if(amountMinor<=0)throw new Error('AMOUNT_NOT_POSITIVE');
 const label=cashCategoryValue(data,'recurringCategory'),key=categoryKeys().find(c=>categoryName(c).toLocaleLowerCase('uk')===label.toLocaleLowerCase('uk'))??label;
 await changeCashLedger(form,{action:'cashRecurring',mode:form.dataset.mode,recurring:{id:form.dataset.id,accountId:data.get('recurringAccount'),amountMinor,category:key,description:data.get('recurringDescription'),startDate:data.get('recurringStart'),endMonth:data.get('recurringEnd')||null}},'Щомісячну витрату збережено');
}
function shiftBudgetMonth(month,delta){const n=Number(month.slice(0,4))*12+Number(month.slice(5,7))-1+delta;return `${String(Math.floor(n/12)).padStart(4,'0')}-${String(n%12+1).padStart(2,'0')}`;}
let bpState=null;
const bpMonthLabel=m=>`${monthAbbr[Number(m.slice(5))-1]} ${m.slice(0,4)}`;
function bpLabel(from,to){return from?`${bpMonthLabel(from)} — ${to?bpMonthLabel(to):'без кінця'}`:'Обрати період';}
function bpRangeField(from,to){
 const hidden=(name,value)=>`<input type="hidden" name="${name}Month" value="${value?value.slice(5,7):''}"><input type="hidden" name="${name}Year" value="${value?value.slice(0,4):''}">`;
 return `<div class="bp-range"><span class="budget-month-title">Період</span><button type="button" class="bp-range-trigger" data-bp-open aria-haspopup="dialog" aria-expanded="false">${periodIcon('calendar','bp-icon')}<span class="bp-range-text">${esc(bpLabel(from,to))}</span>${periodIcon('down','bp-chevron')}</button>${hidden('budgetFrom',from)}${hidden('budgetTo',to)}</div>`;
}
function bpValues(row){return {from:budgetMonthValue(row,'budgetFrom')||'',to:budgetMonthValue(row,'budgetTo')||''};}
function bpCalendar(){
 const {row,anchor,right}=bpState,{from,to}=bpValues(row),left=String(Number(right)-1);
 const selected=anchor?{from:anchor,to:anchor}:from?{from,to:to||from}:null;
 const grid=y=>`<div class="period-year-block"><div class="period-year-head"><strong>${y}</strong></div><div class="period-month-grid" role="group" aria-label="Місяці ${y}">${monthAbbr.map((label,i)=>{
  const p=`${y}-${String(i+1).padStart(2,'0')}`,inside=!!selected&&p>=selected.from&&p<=selected.to;
  const cls=[selected&&p===selected.from?'is-start':'',selected&&p===selected.to?'is-end':'',inside&&p!==selected.from&&p!==selected.to?'in-range':''].filter(Boolean).join(' ');
  return `<button type="button" class="period-option period-month ${cls}" data-bp-month="${p}" aria-label="${fullMonths[i]} ${y}" aria-pressed="${inside}">${label}</button>`;
 }).join('')}</div></div>`;
 const hint=anchor?`З ${bpMonthLabel(anchor)} — обери кінець або «Без кінця»`:'Обери початок і кінець';
 return `<div class="period-calendar-heading"><button type="button" class="period-year-step" data-bp-year="${Number(right)-1}" aria-label="Попередній рік">${periodIcon('prev')}</button><span class="period-range-hint" aria-live="polite">${hint}</span><button type="button" class="period-year-step" data-bp-year="${Number(right)+1}" aria-label="Наступний рік">${periodIcon('next')}</button></div><div class="period-years">${grid(left)}${grid(right)}</div><div class="bp-popover-actions"><button type="button" class="chip" data-bp-open-end ${anchor||from?'':'disabled'}>Без кінця</button><button type="button" class="link" data-bp-close>Готово</button></div>`;
}
function bpRender(){const pop=bpState?.row.querySelector('.bp-popover');if(pop)pop.innerHTML=bpCalendar();}
function bpClose(focus=false){if(!bpState)return;const row=bpState.row,trigger=row.querySelector('.bp-range-trigger');row.querySelector('.bp-popover')?.remove();trigger?.setAttribute('aria-expanded','false');bpState=null;if(focus)trigger?.focus({preventScroll:true});}
function bpOpen(row){
 bpClose();
 const {from,to}=bpValues(row),fromYear=Number((from||String(new Date().getFullYear())).slice(0,4)),toYear=Number((to||from||String(fromYear)).slice(0,4));
 bpState={row,anchor:null,right:String(Math.max(toYear,fromYear+1))};
 row.insertAdjacentHTML('beforeend','<div class="bp-popover" role="dialog" aria-label="Період бюджету"></div>');
 bpRender();row.querySelector('.bp-range-trigger').setAttribute('aria-expanded','true');
 (row.querySelector('.bp-popover .is-start')??row.querySelector('.bp-popover [data-bp-month]'))?.focus({preventScroll:true});
}
function bpSet(from,to){const row=bpState.row;setBudgetMonthValue(row,'budgetFrom',from);setBudgetMonthValue(row,'budgetTo',to||'');}
document.addEventListener('mouseover',event=>{
 const b=event.target.closest?.('[data-bp-month]');if(!b||!bpState?.anchor)return;
 const [a,z]=[bpState.anchor,b.dataset.bpMonth].sort();
 bpState.row.querySelectorAll('[data-bp-month]').forEach(el=>{const m=el.dataset.bpMonth;el.classList.toggle('in-preview',m>a&&m<z);el.classList.toggle('is-preview-end',m===b.dataset.bpMonth&&m!==bpState.anchor);});
});
function budgetMonthValue(row,name){
 const month=row.querySelector(`[name=${name}Month]`).value,year=row.querySelector(`[name=${name}Year]`).value;
 if(!month&&!year)return '';
 return /^(0[1-9]|1[0-2])$/u.test(month)&&/^\d{1,4}$/u.test(year)&&Number(year)>0?`${year.padStart(4,'0')}-${month}`:null;
}
function setBudgetMonthValue(row,name,value){row.querySelector(`[name=${name}Month]`).value=value.slice(5,7);row.querySelector(`[name=${name}Year]`).value=value.slice(0,4);const text=row.querySelector('.bp-range-text');if(text)text.textContent=bpLabel(budgetMonthValue(row,'budgetFrom')||'',budgetMonthValue(row,'budgetTo')||'');}
function budgetMonthError(){const error=$('#form-error');error.hidden=false;error.textContent='Обери місяць і рік для кожної межі; «По» можна залишити порожнім.';}
function budgetPeriodRow(p){return `<fieldset class="budget-period"><legend>Період</legend><div class="budget-period-fields">${bpRangeField(p.from,p.to??'')}<label class="budget-amount"><span class="budget-month-title">На місяць</span><span class="budget-amount-input"><input data-private name="budgetAmount" type="number" min="0" max="10000000" step="0.01" value="${(p.amount/100).toFixed(2)}" aria-label="Бюджет на місяць, EUR" required><em>EUR</em></span></label></div><button type="button" class="budget-period-remove" data-action="removeBudgetPeriod" aria-label="Прибрати період" title="Прибрати період"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button></fieldset>`;}
function labelBudgetPeriods(){const rows=[...$('#budget-periods').children];rows.forEach((row,i)=>row.querySelector('legend').textContent=`Період ${i+1}`);$('#budget-period-empty').hidden=rows.length>0;amountPrivacy.refresh();}
function addBudgetPeriod(){
 const rows=[...$('#budget-periods').children],last=rows.at(-1),today=workspace.today??new Date().toISOString().slice(0,10);
 let year=Number(today.slice(0,4)),amount=0;
 if(last){const from=budgetMonthValue(last,'budgetFrom'),to=budgetMonthValue(last,'budgetTo');if(!from||to===null){budgetMonthError();return;}year=Math.max(year,Number((to||from).slice(0,4))+1);if(year>9999){const error=$('#form-error');error.hidden=false;error.textContent='Максимальний рік — 9999.';return;}if(!to)setBudgetMonthValue(last,'budgetTo',`${year-1}-12`);const value=last.querySelector('[name=budgetAmount]').value;try{amount=toCents(value);}catch{}}
 $('#budget-periods').insertAdjacentHTML('beforeend',budgetPeriodRow({from:`${year}-01`,to:`${year}-12`,amount}));labelBudgetPeriods();$('#budget-periods').lastElementChild.querySelector('.bp-range-trigger').focus();
}
function budgetEdit(cat='') {
 const versions=workspace.state.budgets.filter(b=>b.category===cat).sort((a,b)=>a.from.localeCompare(b.from)).map(b=>({...b}));
 const managed=(workspace.state.budgetCategories??[]).includes(cat),start=workspace.report.coverage.start.slice(0,7);
 if(!managed&&Object.hasOwn(workspace.report.plan,cat)&&(!versions.length||versions[0].from>start))versions.unshift({from:start,amount:workspace.report.plan[cat]});
 const periods=versions.map((p,i)=>{const next=versions[i+1];return {...p,to:next&&(!p.to||p.to>=next.from)?shiftBudgetMonth(next.from,-1):p.to};});
 open('Періоди бюджету',`<form id="budget-form" data-category="${esc(cat)}">${cat?`<div class="budget-form-category"><span>Категорія</span><strong>${esc(categoryName(cat))}</strong><input type="hidden" name="category" value="${esc(categoryName(cat))}"></div>`:field('Категорія','<input name="category" required maxlength="240">')}<p class="quiet budget-form-hint">Межі включно; порожнє «По» — бюджет без кінцевої дати.</p><div id="budget-periods">${periods.map(budgetPeriodRow).join('')}</div><p id="budget-period-empty" class="quiet" ${periods.length?'hidden':''}>Періодів немає — бюджет не задано.</p><button type="button" class="chip" data-action="addBudgetPeriod">+ Додати період</button><div class="form-actions"><button type="submit" class="button">Зберегти</button><button type="button" class="chip" data-action="close">Скасувати</button></div></form>`);
 labelBudgetPeriods();
}
function saveBudgetPeriods(form,data){
 const periods=[...form.querySelectorAll('.budget-period')].map(row=>({from:budgetMonthValue(row,'budgetFrom'),to:budgetMonthValue(row,'budgetTo'),amount:toCents(row.querySelector('[name=budgetAmount]').value)}));
 if(periods.some(p=>!p.from||p.to===null)){budgetMonthError();return;}
 periods.sort((a,b)=>a.from.localeCompare(b.from));periods.forEach(p=>{if(!p.to)p.to=undefined;});
 const error=$('#form-error');
 if(periods.some(p=>p.to&&p.to<p.from)){error.hidden=false;error.textContent='Місяць «По» має бути не раніше місяця «З».';return;}
 if(periods.some((p,i)=>i>0&&(!periods[i-1].to||periods[i-1].to>=p.from))){error.hidden=false;error.textContent='Періоди перетинаються. Заверши попередній до початку наступного.';return;}
 return mutate({action:'budgetPeriods',category:form.dataset.category||categoryKeys().find(c=>categoryName(c).toLocaleLowerCase('uk')===String(data.get('category')).trim().toLocaleLowerCase('uk'))||data.get('category'),periods});
}
function purchaseRowMoney(r){return euro(r.eur,2);}
function purchaseMoney(t,kind){return euro(t[kind],2);}
function canSplit(r){return ['ledger','zen_statement'].includes(r.source)&&r.eur>0&&!r.excluded&&r.nativeMinor&&r.currency&&Number(r.nativeMinor)<0&&!r.purchaseId&&!workspace.report.rows.some(x=>x.purchaseId===r.id)&&!workspace.state.collections.some(c=>c.rowIds.includes(r.id)||(c.payments??[]).some(p=>p.linkedRowId===r.id));}
function operationSplitView(r){
 const split=workspace.state.operationSplits[r.id],parts=allRows().filter(p=>p.splitParentId===r.id),confirmed=parts.filter(p=>!p.excluded).reduce((n,p)=>n+p.eur,0);
 open(displayName(r),`<div class="op-summary"><div class="op-amount"><span>Списання · EUR</span><strong>${euro(r.eur,2)}</strong><small>Оригінал: ${cashMoney(-Number(r.nativeMinor),split.currency)} · ${date(r.date)}</small></div></div><h2>Склад оплати</h2><ul class="split-breakdown">${parts.map(p=>`<li><div><strong>${esc(p.description)}</strong><small>${p.unresolved?'Нерозподілено · поза підтвердженими витратами':esc(categoryName(p.group))}</small>${operationPurchaseLinks(p)}</div><div><b>${euro(p.eur,2)}</b><small>Оригінал: ${cashMoney(-Number(p.nativeMinor),split.currency)}</small></div></li>`).join('')}</ul><p>Підтверджені витрати: <b>${euro(confirmed,2)}</b></p><p class="quiet">EUR-оцінку списання розподілено пропорційно; повне списання у витрати вдруге не входить.</p>${split.note?`<div class="flat-note"><p>${esc(split.note)}</p></div>`:''}${bankText(r)&&bankText(r)!==r.description?`<p class="op-bank-text">У виписці: <span>${esc(bankText(r))}</span></p>`:''}<div class="form-actions"><button type="button" class="button" data-split="${esc(r.id)}">Редагувати розподіл</button></div>`);
}
function splitPartFields(part,currency){
 return `<fieldset class="split-part" data-id="${esc(part.id)}"><legend>Частина оплати</legend>${field('Назва частини',`<input data-private name="splitName" value="${esc(part.name)}" maxlength="240" required>`)}<div class="form-pair">${field('Сума, '+esc(currency),`<input data-private name="splitAmount" type="number" min="0.01" step="0.01" max="10000000000" value="${part.amountMinor?(part.amountMinor/100).toFixed(2):''}" required>`)}${field('Облік',`<select name="splitKind"><option value="expense" ${part.kind==='expense'?'selected':''}>Підтверджена витрата</option><option value="unresolved" ${part.kind==='unresolved'?'selected':''}>Нерозподілено · поза витратами</option></select>`)}</div>${field('Категорія частини',`<select name="splitCategory">${categoryOptions(part.category)}</select>`)}${field('Покупка',`<select name="splitPurchase" ${part.kind==='unresolved'?'disabled':''}><option value="">Без прив’язки</option>${workspace.state.collections.filter(c=>c.kind==='purchase'&&!c.manualPayment).map(c=>`<option value="${esc(c.id)}" ${c.id===part.collectionId?'selected':''}>${esc(c.name)}</option>`).join('')}</select>`)}<button type="button" class="link red" data-action="removeSplitPart">Прибрати частину</button></fieldset>`;
}
function operationSplitEdit(id){
 const r=workspace.report.rows.find(r=>r.id===id);if(!r)return;
 const split=workspace.state.operationSplits?.[id]??{currency:r.currency,note:'',parts:[{id:crypto.randomUUID(),name:'',amountMinor:0,kind:'expense',category:r.homeGroup??r.group},{id:crypto.randomUUID(),name:'Нерозподілена частина',amountMinor:0,kind:'unresolved',category:r.homeGroup??r.group}]};
 open('Розподіл оплати',`<p>${esc(r.description)} · ${date(r.date)}</p><p>Списання: <b>${euro(r.eur,2)}</b></p><p class="quiet">Суми частин вводяться у валюті оригіналу: <span data-private>${cashMoney(-Number(r.nativeMinor),split.currency)}</span>. У витратах вони відображаються в EUR.</p><form id="operation-split-form" data-id="${esc(id)}" data-currency="${esc(split.currency)}" data-total="${-Number(r.nativeMinor)}"><div id="split-parts">${split.parts.map(p=>splitPartFields(p,split.currency)).join('')}</div><button type="button" class="chip" data-action="addSplitPart">+ Частина</button><p id="split-total" aria-live="polite"></p>${field('Нотатка про розподіл',`<textarea data-private name="splitNote" maxlength="2000" rows="3">${esc(split.note)}</textarea>`)}<p class="quiet">Нерозподілена частина не входить у підтверджені витрати й не змінює готівку чи борги. EUR-оцінка розподіляється пропорційно.</p><div class="form-actions"><button type="submit" class="button">Зберегти розподіл</button><button type="button" class="chip" data-action="close">Скасувати</button>${workspace.state.operationSplits?.[id]?`<button type="button" class="link red" data-remove-split="${esc(id)}">Прибрати розподіл</button>`:''}</div></form>`);updateSplitTotal();
}
function updateSplitTotal(){
 const form=detailPage.querySelector('#operation-split-form');if(!form)return;
 let sum=0;try{for(const input of form.querySelectorAll('[name=splitAmount]'))sum+=input.value?toCents(input.value):0;}catch{form.querySelector('#split-total').textContent='Перевір суми частин.';return;}
 const remaining=Number(form.dataset.total)-sum;
 form.querySelector('#split-total').innerHTML=`Розподілено: <span data-private>${cashMoney(sum,form.dataset.currency)}</span> · ${remaining===0?'Сума збігається':`Різниця: <span data-private>${cashMoney(remaining,form.dataset.currency)}</span>`}`;
}
function rowEdit(id) {
 const regular=/^cash-recurring:(.+):\d{4}-\d{2}$/u.exec(id);if(regular){cashRecurringEdit(regular[1]);return;}
 const r=allRows().find(r=>r.id===id),override=workspace.state.overrides[id];
 if(!r){const parent=id.startsWith('split:')&&workspace.report.rows.find(p=>id.startsWith(`split:${p.id}:`));if(parent){rowEdit(parent.id);return;}open('Операцію не знайдено','<p class="quiet">Ця операція більше недоступна або посилання неправильне.</p><button type="button" class="button" data-action="close">До операцій</button>');return;}
 if(id.startsWith('cash:')){cashExpenseEdit(id.slice(5));return;}
 if(id.startsWith('user:')){const c=workspace.state.collections.find(c=>c.id===r.collectionId),p=c?.payments?.find(p=>`user:${c.id}:${p.id}`===id);if(p)paymentEdit(c.id,p.id);else collectionEdit(r.collectionId??id.slice(5),'purchase',true);return;}
 if(r.splitParentId){rowEdit(r.splitParentId);return;}
 if(r.splitParent){operationSplitView(r);return;}
 const type=rowOperationType(r),native=r.nativeMinor&&r.currency?`${new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2}).format(Math.abs(Number(r.nativeMinor))/100)} ${r.currency}`:r.nativeEur!=null?euro(Math.abs(r.nativeEur),2):null;
 const day=r.date.length===10?transactionDayLabel(r.date):paymentDate(r.date),amount=euro(r.eur,2);
 const types=Object.entries(operationLabels).filter(([key])=>key!=='cash_fx'||r.eur>0),checked=types.some(([key])=>key===type)?type:'expense';
 const shown=displayName(r),raw=bankText(r);
 const extra=operationPurchaseLinks(r)+(canSplit(r)?`<button type="button" class="link" data-split="${esc(id)}">Розподілити оплату</button>`:'');
 // UIV-02: headline, the category's month, the fields; Save appears once something changes.
 open(shown||'Операція',`<p class="op-sub">${esc([day,prettyProvider(r.provider),r.trip].filter(Boolean).join(' · '))}</p>
 <div class="op-hero${r.eur<0?' is-refund':''}"><span class="op-hero-amount" data-private><span class="op-hero-currency">${amount.startsWith('−')?'−€':'€'}</span>${esc(amount.replace(/^−?€/u,''))}</span>${native&&r.currency!=='EUR'?`<span class="op-hero-native" data-private>${esc(native)}</span>`:''}</div>
 <div id="op-budget" class="op-budget" hidden></div>
 <form id="row-form" class="op-form" data-id="${esc(id)}">
 <div class="op-pair"><div id="operation-category">${field('Категорія',`<select name="category">${categoryOptions(override?.category??r.baseCategory??r.homeGroup??r.group)}</select>`)}</div>${field('Тип',`<select name="operationType" aria-describedby="operation-effect">${types.map(([key,text])=>`<option value="${key}" ${key===checked?'selected':''}>${esc(text)}</option>`).join('')}</select>`)}</div>
 <p id="operation-effect" class="operation-effect" aria-live="polite"></p>
 ${override?'<p class="op-hint">Змінено вручну</p>':''}
 ${field('Назва',`<input name="name" value="${esc(shown)}" data-shown="${esc(shown)}" data-stored="${esc(r.description)}" maxlength="4000" required>`)}${raw&&raw!==shown?`<p class="op-bank-text">У виписці: <span>${esc(raw)}</span></p>`:''}
 ${operationTripField(r)}
 ${field('Нотатка',`<textarea name="note" rows="2" maxlength="2000" placeholder="Необов’язково">${esc(override?.name!==undefined?override.note:'')}</textarea>`)}
 <div class="form-actions op-actions" hidden><button type="submit" class="button">Зберегти</button><button type="button" class="chip" data-action="resetRecord">Скасувати</button></div></form>
 ${extra?`<div class="op-extra">${extra}</div>`:''}`);
 updateOperationForm();fillOperationBudget(r);
}
function operationTripField(r){
 const current=workspace.state.collections.find(c=>c.kind!=='purchase'&&c.rowIds.includes(r.id));
 const eligible=!r.excluded&&!r.unresolved&&!r.splitParent&&!r.splitParentId;
 if(!eligible&&!current)return '';
 const choices=workspace.state.collections.filter(c=>c.kind!=='purchase').sort((a,b)=>b.start.localeCompare(a.start));
 // The explicit «for» keeps the label on the select: the ⓘ button inside it is labelable too (UIP-08).
 return `<label class="field" for="trip-choice"><span>Поїздка / подія${infoTip('Оплата може бути до або після поїздки')}</span><select id="trip-choice" name="tripId" aria-label="Поїздка / подія"><option value="">Без прив’язки</option>${choices.map(c=>`<option value="${esc(c.id)}" ${c.id===current?.id?'selected':''}>${esc(c.name)} · ${esc(tripDates(c))}</option>`).join('')}</select></label>`;
}
function updateOperationForm(){
 const type=detailPage.querySelector('[name=operationType]')?.value??'expense';
 $('#operation-category').hidden=type!=='expense';
 if(type!=='expense')$('#op-budget').hidden=true;
 else if($('#op-budget').hasChildNodes())$('#op-budget').hidden=false;
 const effect=$('#operation-effect');
 effect.textContent=type==='cash_fx'?'Поза витратами · без зміни залишку готівки':type==='expense'?'':'Не входить у витрати';
 effect.hidden=!effect.textContent;
}
/** Save and Cancel of an operation appear only after a change. */
function syncRecordActions(){const actions=detailPage.querySelector('.op-actions');if(actions)actions.hidden=formBaseline===formFingerprint();}
const monthViews=new Map();
function monthView(month){
 const key=`${month}|${workspace.revision}`;
 if(!monthViews.has(key))monthViews.set(key,api(`/api/period?period=${encodeURIComponent(month)}`).catch(error=>{monthViews.delete(key);throw error;}));
 return monthViews.get(key);
}
/** The operation's category in its month, from the same period read model as the Budget page. */
async function fillOperationBudget(r){
 const month=r.date.slice(0,7),slot=$('#op-budget');
 if(!slot||rowOperationType(r)!=='expense'||!validPeriod(month))return;
 try{
  const v=await monthView(month),c=v.categories?.find(c=>c.category===r.group);
  if(!c||!slot.isConnected||v.revision!==workspace.revision||detailPage.querySelector('[name=operationType]')?.value!=='expense')return;
  const label=fullMonths[Number(month.slice(5))-1].toLocaleLowerCase('uk-UA')+(month.slice(0,4)===(workspace.today??new Date().toISOString()).slice(0,4)?'':' '+month.slice(0,4));
  const width=c.plan>0?Math.min(100,Math.max(0,c.actual)/c.plan*100):0;
  slot.innerHTML=`<div class="op-budget-head"><span>${esc(categoryName(c.category))} · ${esc(label)}</span><span><b>${euro(c.actual,2)}</b>${c.plan>0?` з ${euro(c.plan,2)}`:' · Бюджет не задано'}</span></div>${c.plan>0?`<svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="op-track" width="100" height="6"/><rect class="${c.actual>c.plan?'op-over':'op-fill'}" width="${width.toFixed(2)}" height="6"/></svg>`:''}`;
  slot.hidden=false;
 }catch{/* The line is context only; the operation stays editable without it. */}
}

function purchaseLinkInfo(c){return workspace.purchaseLinkAudit?.links[c.id]??{status:'review',transactionCount:0,amountVerified:false,reason:'unavailable'};}
function purchaseLinkBadge(c,detail=false){
 const info=purchaseLinkInfo(c),labels={matched:info.amountVerified?'Транзакцію звірено':'З транзакцією',unmatched:'Без транзакції',cash:'Сплачено готівкою',review:'Потребує звірки'};
 const reasons={cash_confirmed:'Оплату готівкою підтверджено користувачем. Сума за джерелом; банківська транзакція не очікується.',no_transaction:'Банківську оплату ще не прив’язано.',missing_row:'Прив’язана транзакція відсутня у звіті.',shared_row:'Транзакція прив’язана до кількох покупок.',no_debit:'Прив’язані операції є поверненнями або поза витратами. Перевір склад оплат.',merchant_mismatch:'Початковий опис банку не підтверджує оплату Amazon.',unknown_order:'Amazon не підтверджує статус замовлення.',amount_unavailable:'Не вистачає початкової суми в EUR для звірки.',amount_mismatch:'Сума замовлення не збігається з початковою сумою оплати.',unavailable:'Статус зв’язку ще не завантажено.'};
 return `<span class="purchase-link-status is-${info.status}">${labels[info.status]}${info.transactionCount?' · '+info.transactionCount+' транз.':''}</span>${detail&&info.reason?`<p class="quiet">${reasons[info.reason]??''}</p>`:''}`;
}
function operationPurchaseLinks(r){
 const audit=workspace.purchaseLinkAudit;if(!audit)return '';
 const linked=(audit.rowLinks[r.id]??[]).map(id=>workspace.state.collections.find(c=>c.id===id)).filter(Boolean);
 if(linked.length)return `<div class="operation-purchase-links">${linked.map(c=>`<button type="button" class="link" data-collection="${esc(c.id)}">Покупка: ${esc(c.name)}</button>`).join('')}</div>`;
 return audit.unmatchedRetailerRows.includes(r.id)?'<span class="purchase-link-status is-unmatched">Без прив’язаної покупки</span>':'';
}
function purchaseReference(c){
 const orders=c.purchaseDetails?.sources.filter(s=>s.kind==='amazon'&&s.status!=='replacement')??[];
 if(orders.length){const values=orders.map(s=>s.amounts.find(a=>a.label==='Grand Total')?.eur);return values.every(Number.isSafeInteger)?values.reduce((n,v)=>n+v,0):null;}
 return c.referenceAmount??null;
}
function purchaseItems(c){
 const p=c.purchaseDetails;if(!p)return '';
 const amountLabels={'Item(s) Subtotal':'Товари','Postage & Packing':'Доставка','Total':'Разом','Grand Total':'До сплати','Promotion Applied':'Знижка','Gift Card Amount':'Подарунковий баланс','VAT':'ПДВ','Estimated VAT':'Розрахований ПДВ','Total Before VAT':'До ПДВ','Total before VAT':'До ПДВ','Reference':'У таблиці'};
 return `<section class="purchase-items"><h2 title="Ціни товарів наведені з джерела. Доставка, ПДВ та знижки можуть змінювати підсумок замовлення.">${esc(p.category)}</h2><div class="table-wrap"><table class="data purchase-items-table"><thead><tr><th>Товар / послуга</th><th>Категорія</th><th>Кількість</th><th>Ціна у джерелі, EUR</th></tr></thead><tbody>${p.items.map(i=>`<tr><td><strong>${esc(i.name)}</strong><div class="item-source"><p>${esc(i.sourceTitle)}</p>${i.seller?`<p>Продавець: ${esc(i.seller)}</p>`:''}${i.asin?`<a href="https://www.amazon.de/dp/${encodeURIComponent(i.asin)}" target="_blank" rel="noreferrer">Amazon · ${esc(i.asin)}</a>`:''}</div></td><td>${esc(i.category)}${i.classification==='inferred'?'<small class="subline display-block">За описом товару</small>':''}</td><td>${i.quantity??'—'}</td><td>${i.displayedUnitPrice===null?'—':euro(i.displayedUnitPrice,2)}</td></tr>`).join('')}</tbody></table></div><section class="flat-detail purchase-sources"><h3 class="flat-title" title="Суми джерел не додаються до витрат. Витрати визначають прив’язані оплати.">Джерела та суми замовлень</h3>${p.sources.map(s=>`<section><h3>${esc(s.label)}${s.date?' · '+date(s.date):''}</h3>${s.status==='unknown'?'<p>Amazon не показує поточний статус цього замовлення.</p>':s.status==='replacement'?'<p>Безкоштовна заміна початкового товару.</p>':''}${s.orderId?`<a href="https://www.amazon.de/gp/your-account/order-details?orderID=${encodeURIComponent(s.orderId)}" target="_blank" rel="noreferrer">Замовлення ${esc(s.orderId)}</a>`:`<p>${esc(s.reference)}</p>`}${s.amounts.map(a=>`<div class="line"><span>${esc(amountLabels[a.label]??a.label)}</span><strong>${euro(a.eur,2)}</strong></div>`).join('')}</section>`).join('')}</section></section>`;
}
function purchaseItemsEdit(c){
 const p=c.purchaseDetails;if(!p)return '';
 return `<section class="flat-detail form-detail purchase-items-edit"><h3 class="flat-title">Товари та категорії</h3>${field('Категорія покупки',`<input name="purchaseCategory" value="${esc(p.category)}" maxlength="240" required>`)}${p.items.map((i,n)=>`<fieldset data-purchase-item="${n}"><legend>Позиція ${n+1}</legend>${field('Назва товару / послуги',`<input name="itemName" value="${esc(i.name)}" maxlength="240" required>`)}${field('Категорія',`<input name="itemCategory" value="${esc(i.category)}" maxlength="240" required>`)}</fieldset>`).join('')}</section>`;
}
function purchaseItemsFromForm(form){
 const p=workspace.state.collections.find(c=>c.id===form.dataset.id)?.purchaseDetails;if(!p)return undefined;
 return {...p,category:form.querySelector('[name=purchaseCategory]').value,items:[...form.querySelectorAll('[data-purchase-item]')].map(row=>{const i=p.items[Number(row.dataset.purchaseItem)],name=row.querySelector('[name=itemName]').value,category=row.querySelector('[name=itemCategory]').value;return {...i,name,category,classification:name!==i.name||category!==i.category?'user':i.classification};})};
}
/** COL-01: the end can't precede the start. The field says so before sending; the server would refuse it with a generic error (QA, 2026-10-07). */
function collectionDates(form){const {start,end}=form.elements;end.min=start.value;end.setCustomValidity(start.value&&end.value&&end.value<start.value?'Дата завершення раніше за початок. Вибери пізнішу дату.':'');}
function collectionEdit(id,kind='trip',editing=false) {
 const c=workspace.state.collections.find(c=>c.id===id)??{id:crypto.randomUUID(),kind,name:'',start:view.capital.asOf,end:view.capital.asOf,budget:null,note:'',rowIds:[],season:false,referenceAmount:null};
 if(id&&!editing)return open(c.name,c.kind==='purchase'?purchaseCards(c):tripCards(c));
 selectedRowIds=new Set(c.rowIds);
 open(c.name||'Новий запис',`<form id="collection-form" data-id="${esc(c.id)}" data-reference="${c.referenceAmount??''}"><div class="mw-form-main">${field('Назва',`<input name="name" value="${esc(c.name)}" maxlength="240" required>`)}${field('Тип',`<select name="kind">${[['trip','Відпустка / подорож'],['event','Подія'],['purchase','Велика покупка']].map(([v,l])=>`<option value="${v}" ${v===c.kind?'selected':''}>${l}</option>`).join('')}</select>`)}<div class="form-pair">${field('Дата початку / покупки',`<input name="start" type="date" value="${c.start}" required>`)}${field('Дата завершення',`<input name="end" type="date" value="${c.end}" min="${c.start}" required>`)}</div>${field('Бюджет, EUR',`<input data-private name="budget" type="number" min="0" max="10000000" step="0.01" value="${c.budget===null?'':(c.budget/100).toFixed(2)}" placeholder="Ще не визначено">`)}<section class="flat-detail form-detail"><h3 class="flat-title">Додатково</h3>${field('Нотатка',`<textarea name="note" maxlength="2000">${esc(c.note)}</textarea>`)}<label class="checkline"><input name="season" type="checkbox" ${c.season?'checked':''}> Святковий сезон</label>${c.kind==='purchase'?`<label class="checkline"><input name="archived" type="checkbox" ${c.archived?'checked':''}> В архіві</label>`:''}</section>${purchaseItemsEdit(c)}${c.referenceAmount!==null?`<p class="quiet">У ручній таблиці: ${euro(c.referenceAmount,2)} (довідково).</p>`:''}<div class="form-actions"><button type="submit" class="button">Зберегти</button><button type="button" class="chip" data-action="close">Скасувати</button>${id?`<button type="button" class="link red" data-delete="${esc(id)}">Видалити</button>`:''}</div></div><div class="mw-form-side">${c.manualPayment?`<section class="flat-detail"><h3 class="flat-title">Ручна оплата</h3><p class="quiet">Не дублюй оплату з виписки.</p>${field('Сплачено вручну, EUR',`<input data-private name="manualAmount" type="number" min="0.01" max="10000000" step="0.01" value="${c.manualPayment?(c.manualPayment.eur/100).toFixed(2):''}" placeholder="Без ручної оплати">`)}${field('Дата ручної оплати',`<input name="manualDate" type="date" value="${c.manualPayment?.date??c.start}">`)}</section>`:paymentList(c)}${collectionLinkFields(c)}</div></form>`);renderLinks('');
}
let linkLimit=60;
function collectionLinkFields(c){
 linkLimit=60;
 return `<section class="flat-detail trip-link-editor"><h3 class="flat-title">Оплати з виписок</h3><p class="quiet">Обери оплати для прив’язки. Квитки й бронювання до поїздки та пізні повернення шукай в усій історії.</p><label class="field"><span>Показати оплати</span><select id="link-scope"><option value="dates" ${c.kind!=='purchase'?'selected':''}>За датами події</option><option value="all" ${c.kind==='purchase'?'selected':''}>Уся історія</option></select></label><input class="search full-width" id="link-search" type="search" aria-label="Пошук оплат для прив’язки" placeholder="Назва, банк або YYYY-MM"><div id="link-list"></div></section>`;
}
function collectionLinkEdit(id){
 const c=workspace.state.collections.find(c=>c.id===id);if(!c)return;
 selectedRowIds=new Set(c.rowIds);
 open('Прив’язати оплату',`<form id="collection-links-form" data-id="${esc(c.id)}"><p>${esc(c.name)} · ${esc(tripDates(c))}</p>${collectionLinkFields(c)}<div class="form-actions"><button type="submit" class="button">Зберегти прив’язки</button><button type="button" class="chip" data-action="close">Скасувати</button></div></form>`);renderLinks('');
}
/** Date bounds are suggestions only. Explicit links and search span the report's entire history. */
function collectionLinkCandidates(rows,collections,c,selected,search,scope){
 const q=search.trim().toLocaleLowerCase('uk-UA');
 const domain=other=>other.id!==c.id&&(other.kind==='purchase')===(c.kind==='purchase');
 const occupied=new Map(collections.filter(domain).flatMap(other=>other.rowIds.map(id=>[id,other.name])));
 const pinned=new Set((c.payments??[]).flatMap(p=>p.linkedRowId?[p.linkedRowId]:[]));
 return rows.filter(r=>r.source!=='user'&&!/^cash(-recurring)?:/u.test(r.id)&&!r.splitParent&&!r.splitParentId&&(selected.has(r.id)||!r.excluded&&!r.unresolved&&r.eur!==0&&(q?`${r.description} ${r.date} ${r.provider} ${prettyProvider(r.provider)}`.toLocaleLowerCase('uk-UA').includes(q):scope==='all'||r.date>=c.start&&r.date<=c.end)))
 .sort((a,b)=>Number(selected.has(b.id))-Number(selected.has(a.id))||b.date.localeCompare(a.date))
 .map(r=>({...r,linkReason:pinned.has(r.id)?'пов’язане джерело з таблиці':occupied.has(r.id)?`уже в «${occupied.get(r.id)}»`:c.manualPayment&&r.eur>0&&!selected.has(r.id)?'спочатку прибери дубль ручної оплати':''}));
}
function renderLinks(search) {
 const form=detailPage.querySelector('#collection-form,#collection-links-form');if(!form)return;
 const original=workspace.state.collections.find(c=>c.id===form.dataset.id);
 const c={...original,id:form.dataset.id,kind:form.querySelector('[name=kind]')?.value??original?.kind,start:form.querySelector('[name=start]')?.value??original?.start,end:form.querySelector('[name=end]')?.value??original?.end};
 const rows=collectionLinkCandidates(allRows(),workspace.state.collections,c,selectedRowIds,search,$('#link-scope').value),selected=allRows().filter(r=>selectedRowIds.has(r.id));
 const shown=rows.slice(0,Math.max(linkLimit,selectedRowIds.size));
 $('#link-list').innerHTML=`<p class="quiet" aria-live="polite">${selectedRowIds.size} прив’язано · ${euro(selected.reduce((n,r)=>n+(c.kind==='trip'?r.purchaseValue.eur:r.eur),0),2)}${search.trim()?' · пошук в усій історії':''}</p><div class="link-options">${shown.map(r=>`<label class="link-option"><input type="checkbox" data-link-id="${esc(r.id)}" ${selectedRowIds.has(r.id)?'checked':''} ${r.linkReason?'disabled':''}><span>${esc(r.description)}<small>${date(r.date)} · ${esc(prettyProvider(r.provider))}${r.linkReason?' · '+esc(r.linkReason):r.date<c.start?' · до події':r.date>c.end?' · після події':''}</small></span><b>${euro(c.kind==='trip'?r.purchaseValue.eur:r.eur,2)}</b></label>`).join('')}</div>${rows.length>shown.length?'<button type="button" class="chip" data-action="moreLinks">Показати ще</button>':''}${!rows.length?'<p class="quiet">Оплат не знайдено. Обери всю історію або введи назву чи банк.</p>':''}`;
 amountPrivacy.refresh();
}

function brokerageDetails() {
 const b=workspace.report.brokerage;if(!b)return '';
 const p=selectedCapital().positions.find(p=>p.providerCode==='ibkr'),o=b.observations.filter(o=>o.date<=selectedCapital().asOf).at(-1);
 const usd=v=>new Intl.NumberFormat('uk-UA',{style:'currency',currency:'USD'}).format(v/100);
 const s=b.statistics;
 return `<section class="brokerage-detail"><h2>Interactive Brokers</h2>${o?`<p><strong data-private>${usd(o.nav)}</strong> · ${o.source==='owner'?'Гроші на брокерському рахунку · підтверджено власником':'NAV за випискою'} · ${date(o.date)}</p><p class="quiet">${p?.carriedForward?'Залишок перенесено з останнього підтвердження. ':''}Гроші <span data-private>${usd(o.cash)}</span> · акції <span data-private>${usd(o.equities)}</span> · облігації <span data-private>${usd(o.fixedIncome)}</span></p>`:'<p class="quiet">На вибрану дату ще немає спостереження IBKR.</p>'}<h3>Статистика виписки · ${dateRange(b.start,b.end)}</h3><p class="quiet">Показники в USD. TWR — дохідність портфеля без впливу внесків і виведень.</p>${stats([['Дохідність TWR',`<span data-private>${s.twr}%</span>`],['Макс. просідання',`<span data-private>${s.drawdown}%</span>`]])}<div class="table-wrap"><table class="data"><tbody>${[['Зміна ринкової вартості (MTM)',s.mtm],['Внесення мінус виведення',s.netDeposits],['Дивіденди',s.dividends],['Відсотки',s.interest],['Комісії',s.fees],['Інше',s.other],['NAV наприкінці виписки',s.endingNav]].map(([label,value])=>`<tr><td>${label}</td><td data-private>${usd(value)}</td></tr>`).join('')}</tbody></table></div><p class="quiet">Річний TWR: ${s.annualReturns.map(r=>`${r.year}: <span data-private>${r.twr}%</span>`).join(' · ')}</p></section>`;
}
function showAccounts(provider) {
 const c=selectedCapital(), positions=c.positions.filter(p=>!provider||p.provider===provider);
 open(provider||'Рахунки',`${(!provider||provider==='Interactive Brokers')?brokerageDetails():''}<p class="quiet">на ${date(c.asOf)}</p>${positions.map(p=>`<div class="account-detail"><div class="account-detail-head"><span>${esc(p.name)}<small>${esc(p.provider)} · ${p.currency} · ${p.scope==='SOLE_PROPRIETOR'?'ФОП':'особистий'}</small></span><b>${euro(p.reportMinor,2)}</b></div><p class="quiet">${p.nativeMinor===null?'Залишок невідомий':esc(new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2}).format(Number(p.nativeMinor)/100))+' '+esc(p.currency)} · ${p.precision==='month'?esc(p.observedAt):date(p.observedAt)} · ${p.status==='known'?'Оцінено':p.status==='conflict'?'Суперечливі джерела':p.status==='missing_rate'?'Бракує курсу':'Бракує залишку'}${p.carriedForward?' · перенесено з попередньої дати':''} · курс <span data-private>${esc(p.rate??'—')}</span> ${esc(p.rateSource??'—')}, ${date(p.publicationDate)}${p.rateStale?' · старший за 7 днів':''}</p></div>`).join('')}`);
}
const savingsCache=new Map(),savingsPending=new Map();
const afterFx=(remainder,fx)=>remainder===null||remainder===undefined?null:remainder-(fx??0);
/** The overview line reads the period bridge alone; the savings report adds the monthly breakdown (UIN-08). A loaded breakdown also serves the line. */
function loadSavings(detail=false) {
 const base=`${period}|${workspace.revision}`,key=`${base}|${detail?'months':'bridge'}`;
 const ready=savingsCache.get(key)??(detail?null:savingsCache.get(`${base}|months`));
 if(ready)return Promise.resolve(ready);
 if(savingsPending.has(key))return savingsPending.get(key);
 const promise=api(`/api/savings?period=${encodeURIComponent(period)}${detail?'':'&months=0'}`).then(value=>{if(value.revision===workspace.revision){savingsCache.set(key,value);while(savingsCache.size>4)savingsCache.delete(savingsCache.keys().next().value);}return value;}).finally(()=>savingsPending.delete(key));
 savingsPending.set(key,promise);
 return promise;
}
const savingsTip='Зміна залишків на рахунках за період, без переоцінки валют';
function savingsLine() {
 const base=`${period}|${workspace.revision}`,s=savingsCache.get(`${base}|bridge`)??savingsCache.get(`${base}|months`)??null;
 if(!s){
  loadSavings().then(()=>{const slot=$('#ov-savings');if(slot)slot.outerHTML=savingsLine();}).catch(()=>{$('#ov-savings')?.remove();});
  return '<button type="button" class="line total-line ov-savings" id="ov-savings" data-action="savings"><span class="ov-line-label"><span>Заощадження</span></span><strong class="muted"><i class="mw-skel-line" aria-hidden="true"></i><span class="mw-status">Завантаження</span></strong></button>';
 }
 const b=s.bridge,rest=b?afterFx(b.remainder,b.fx):null;if(!b||rest===null)return '';
 return `<button type="button" class="line total-line ov-savings ${b.saved<0?'red':'green'}" id="ov-savings" data-action="savings" data-tip="${savingsTip}"><span class="ov-line-label"><span>Заощадження${infoIcon}<span class="mw-sr">. ${savingsTip}</span></span></span><strong>${euro(b.saved)}</strong>${view.income>0?`<span class="ov-line-share">${Math.round(b.saved/view.income*100)}%</span>`:''}</button>`;
}
async function showSavings() {
 const s=await loadSavings(true),b=s.bridge;
 if(!b){open('Заощадження','<p class="quiet">За цей період даних немає.</p>');return;}
 const own=s.accounts.filter(a=>a.workspace),other=s.accounts.filter(a=>!a.workspace);
 const money=v=>v===null||v===undefined?'—':euro(v);
 const signed=v=>v===null||v===undefined?'—':signedEuro(Number(v));
 const step=(label,value,cls='',note='',plain=false)=>`<div class="sv-step ${cls}"><span>${label}${note?`<small>${note}</small>`:''}</span><strong>${plain?money(value):signed(value)}</strong></div>`;
 const otherNames=[...new Set(other.map(a=>prettyProvider(a.provider)))].join(', ')||'інших рахунках';
 const rest=afterFx(b.remainder,b.fx),gap=rest===null?null:b.saved-rest;
 const bridge=rest===null?'<p class="quiet">За цей період є лише ручні оплати, тож «Не витрачено» не розраховується.</p>':
  step('Не витрачено',rest,'sv-base',`дохід мінус витрати, податки й комісії${b.fx===null?' (курсову різницю не оцінено)':' та курсова різниця'}${fxCoverageNote(b)?`. ${esc(fxCoverageNote(b))}`:''}`,true)
  +step(`${b.otherAccounts<0?'Знято з':'Лишилось на'} ${esc(otherNames)}`,-b.otherAccounts,'',`зміна їхніх залишків${b.unknownOtherAccounts?` · без залишку: ${b.unknownOtherAccounts}`:''}`)
  +step('Перекази без призначення',-b.unassigned,'','вийшли з рахунків, але не рахуються витратами')
  +step('Мало б заощадитись',b.expected,'sv-total','',true)
  +step('Заощадження',b.saved,'sv-total','Erste, Wise, Revolut, ZEN, готівка · без крипти',true)
  +step('Непояснено',b.unexplained,'sv-unexplained','готівка без записів, перекази на рахунки поза обліком чи на крипту, надходження в сусідньому місяці');
 const row=a=>`<tr><td>${esc(a.name)}<small>${esc(prettyProvider(a.provider))} · ${esc(a.currency)}${a.calculatedFrom?` · розраховано з операцій після ${esc(date(a.calculatedFrom.slice(0,10)))}`:a.carriedForward?' · залишок перенесено з попередньої дати':''}${a.differenceMinor?` · різниця з розрахунком <span data-private>${esc(cashAmount(a.differenceMinor,a.currency,{signed:true}))}</span>`:''}</small></td><td>${money(a.startMinor)}</td><td>${money(a.endMinor)}</td><td class="${Number(a.savedMinor)<0?'red':Number(a.savedMinor)>0?'green':''}">${a.savedMinor===null?'<span class="muted">немає залишку</span>':signed(a.savedMinor)}</td><td class="muted">${a.revaluationMinor===null||a.revaluationMinor==='0'?'—':signed(a.revaluationMinor)}</td></tr>`;
 const head=`<thead><tr><th>Рахунок</th><th>${date(s.startAsOf)}</th><th>${date(s.endAsOf)}</th><th>Заощаджено</th><th>Переоцінка</th></tr></thead>`;
 const accounts=`<div class="table-wrap"><table class="data sv-accounts">${head}<tbody>${own.map(row).join('')}</tbody><tfoot><tr><th>Разом</th><td></td><td></td><td>${signed(b.saved)}</td><td class="muted">${b.revaluation?signed(b.revaluation):'—'}</td></tr></tfoot></table></div>`;
 const otherTable=other.length?`<section class="flat-detail sv-other"><h3 class="flat-title">${esc(otherNames)} · поза заощадженнями · зміна ${signed(b.otherAccounts)}</h3><div class="table-wrap"><table class="data sv-accounts">${head}<tbody>${other.map(row).join('')}</tbody></table></div></section>`:'';
 const months=s.months.length>1?`<section class="sv-months"><h2>По місяцях</h2><div class="table-wrap"><table class="data sv-month-table"><thead><tr><th>Місяць</th><th>Не витрачено</th><th>Заощаджено</th><th>Різниця</th><th>Непояснено</th></tr></thead><tbody>${s.months.map(m=>{const r=afterFx(m.remainder,m.fx),d=r===null?null:m.saved-r;return `<tr><td>${monthAbbr[Number(m.month.slice(5))-1]} ${m.month.slice(0,4)}</td><td>${money(r)}</td><td>${money(m.saved)}</td><td class="${d===null?'':d<0?'red':'green'}">${signed(d)}</td><td class="muted">${signed(m.unexplained)}</td></tr>`;}).join('')}</tbody></table></div></section>`:'';
 open('Заощадження',`<p class="quiet">${dateRange(s.from,s.to)} · залишки на ${date(s.startAsOf)} і ${date(s.endAsOf)}. Заощаджено — зміна залишків без переоцінки валют.</p>${stats([['Не витрачено',money(rest)],['Заощадження',money(b.saved)],['Різниця',signed(gap),gap===null?'':gap<0?'red':'green']])}<section class="sv-bridge"><h2>Звідки різниця</h2>${bridge}${b.revaluation?`<p class="quiet sv-note">Окремо: переоцінка валют ${signed(b.revaluation)} — зміна вартості USD у EUR.</p>`:''}</section><section class="sv-accounts-section"><h2>Рахунки</h2>${accounts}${otherTable}</section>${months}`);
}
function showMonthly() {
 // UIN-07: a note shared by every month is printed once, in its column's heading.
 const fxEverywhere=view.months.length>1&&view.months.every(m=>m.fx===null&&!m.manualOnly);
 // UIP-12: exact month figures shared by the chart and the table; the unspent share exists only with a positive income.
 const spent=new Map(view.months.map(m=>[m.month,monthSpending(m)]));
 const series=monthlySeries(view.months,m=>spent.get(m.month)),byMonth=new Map(series.map(p=>[p.month,p]));
 const chart=series.length>=2?'<figure class="monthly-chart"><div class="monthly-chart-canvas" data-monthly-chart tabindex="0" role="img" aria-label="Дохід, витрати й податки та не витрачена частка доходу за місяцями. Стрілки вліво й вправо перемикають місяці"></div><p class="capital-live" aria-live="polite"></p></figure>':'';
 open('За місяцями',`${chart}<div class="table-wrap"><table class="data monthly-report"><thead><tr><th>Місяць</th><th>Зароблено</th><th>Витрати</th><th>Податки й комісії${fxEverywhere?infoTip('Курсову різницю ще не оцінено'):''}</th><th>Не витрачено</th></tr></thead><tbody>${view.months.map(m=>{const current=spent.get(m.month),costs=BigInt(m.tax)+BigInt(m.bank)+BigInt(m.fx??0),point=byMonth.get(m.month);return `<tr><td>${esc(paymentDate(m.month))}</td><td data-label="Дохід">${euro(m.manualOnly?null:m.income)}</td><td data-label="Витрати">${exactEuro(current,0)}</td><td data-label="Податки й комісії">${exactEuro(m.manualOnly?null:costs,0)}${m.fx===null&&!m.manualOnly&&!fxEverywhere?'<small class="subline display-block">курсова різниця не оцінена</small>':''}</td><td data-label="Не витрачено">${exactEuro(point?.remainderMinor,0)}${point?.rateTenths!=null?`<small class="subline display-block monthly-rate" data-private>${rateText(point.rateTenths)}</small>`:''}</td></tr>`;}).join('')}</tbody></table></div>${view.unknown?`<p class="quiet">Нерозібрані перекази · ${euro(view.unknown)}</p>`:''}`);
 mountMonthlyChart(detailPage,series,{money:exactEuro});
}
function showCosts() {
 open('Податки й комісії',stats([['Від доходу',percent(view.tax+view.bank,view.income)],['Сплачено',euro(view.tax+view.bank,2)]])+line('Податки',view.tax)+line('Банк',view.bank)+line(`Курсова різниця (${view.fx===null?'—':percent(view.fx,view.income)} доходу)`,view.fx)+`<div class="line total-line"><span>Разом із курсовою різницею · від доходу</span><strong>${view.fx===null?'—':percent(view.tax+view.bank+view.fx,view.income)}</strong></div><div class="flat-note inline-detail"><span class="flat-label">Розрахунок</span><p class="quiet">База: дохід ${euro(view.income,2)} · ${esc(titlePeriod())}. Курсова різниця — оцінка відхилення від офіційного курсу.${fxCoverageNote(view)?` ${esc(fxCoverageNote(view))}`:''}</p></div><div class="table-wrap"><table class="data cost-records"><thead><tr><th>Дата</th><th>Складова</th><th>EUR</th></tr></thead><tbody>${view.costRows.map(r=>`<tr><td>${date(r.date)}</td><td>${esc(r.label)}</td><td>${euro(r.eur,2)}</td></tr>`).join('')}</tbody></table></div>`);
}
let budgetYearsData=[];
const budgetVariance=value=>value===null?'—':`<span class="${value>0?'red':value<0?'green':'muted'}">${signedEuro(value)}</span>`;
async function showBudgetYears(){
 const data=await api('/api/budget-years');
 if(data.revision!==workspace.revision){workspace=await api('/api/workspace');if(workspace.revision!==data.revision)throw new Error('DATA_CHANGED');}
 budgetYearsData=data.years;
 if(!budgetYearsData.length){open('Бюджети за роками','<p class="quiet">Ще немає періодів бюджету або історії витрат.</p>');return;}
 const current=Number((workspace.today??new Date().toISOString()).slice(0,4)),last=budgetYearsData.filter(y=>y.year<=current).at(-1)??budgetYearsData.at(-1),prior=budgetYearsData.filter(y=>y.year<last.year).at(-1)??last;
 const first=activePanel?.firstYear??prior.year,second=activePanel?.secondYear??last.year;
 const options=value=>budgetYearsData.map(y=>`<option value="${y.year}" ${y.year===value?'selected':''}>${y.year}</option>`).join('');
 const dash='<span class="muted">—</span>';
 const yearRow=y=>{
  const status=y.complete?'Повний рік':y.actual===null?'Факту ще немає':`Неповний · ${y.coveredMonths} міс.`;
  return `<tr class="${y.complete?'':'is-partial'}"><th><strong>${y.year}</strong><small>${status}</small></th><td class="by-yr-bar">${y.plan>0&&y.actual!==null?budgetBar({plan:y.plan,actual:y.actual}):dash}</td><td>${euro(y.actual)}</td><td>${euro(y.plan)}</td><td class="by-monthly-plan">${y.plan?euro(y.monthlyPlan):dash}</td><td>${y.variance===null?dash:budgetVariance(y.variance)}</td><td>${y.monthlyActual===null?dash:euro(y.monthlyActual)}</td></tr>`;
 };
 open('Бюджети за роками',`<p class="quiet by-intro">Витрати проти бюджету за рік; для неповних років різницю не показано.</p><div class="table-wrap by-years"><table class="data by-years-table"><colgroup><col class="by-col-year"><col class="by-col-bar"><col span="5"></colgroup><thead><tr><th>Рік</th><th>Використано</th><th>Витрачено</th><th>Бюджет на рік</th><th title="Річний бюджет, поділений на 12">Бюджет на місяць</th><th>Різниця</th><th>Витрачено на місяць</th></tr></thead><tbody>${budgetYearsData.map(yearRow).join('')}</tbody></table></div><section class="by-compare"><div class="section-head"><h2>Порівняння років</h2><div class="by-compare-pick"><select id="budget-year-first" aria-label="Перший рік">${options(first)}</select><span aria-hidden="true">→</span><select id="budget-year-second" aria-label="Другий рік">${options(second)}</select></div></div><div id="budget-year-comparison"></div></section>`);
 renderBudgetYearComparison();
}
function renderBudgetYearComparison(){
 const first=Number($('#budget-year-first').value),second=Number($('#budget-year-second').value),a=budgetYearsData.find(y=>y.year===first),b=budgetYearsData.find(y=>y.year===second);
 if(!a||!b)return;
 if(activePanel){activePanel.firstYear=first;activePanel.secondYear=second;navigation.remember();}
 const comparable=a.complete&&b.complete,dash='<span class="muted">—</span>';
 const pick=(year,category)=>year.categories.find(c=>c.category===category)??{plan:0,actual:year.actual===null?null:0};
 const rows=[...new Set([...a.categories.map(c=>c.category),...b.categories.map(c=>c.category)])].map(category=>({category,x:pick(a,category),y:pick(b,category)}))
  .sort((p,q)=>(q.y.plan-p.y.plan)||((q.y.actual??0)-(p.y.actual??0))||categoryName(p.category).localeCompare(categoryName(q.category),'uk'));
 const yearCells=(year,v,sep)=>{const cls=[sep?'by-sep':'',year.complete&&v.actual!==null&&v.actual>v.plan?'by-over':''].filter(Boolean).join(' ');return `<td${cls?` class="${cls}"`:''}>${euro(v.actual)}</td><td>${euro(v.plan)}</td><td class="by-monthly-plan">${v.plan?euro(v.plan/12):dash}</td>`;};
 const change=(x,y)=>{
  const plan=y.plan-x.plan,planCell=plan===0?dash:signedEuro(plan);
  const fact=x.actual!==null&&y.actual!==null?y.actual-x.actual:null,factCell=fact===null||fact===0?dash:budgetVariance(fact);
  return comparable?`<td class="by-sep">${factCell}</td><td>${planCell}</td>`:`<td class="by-sep">${planCell}</td>`;
 };
 const row=(label,x,y)=>`<tr><th class="by-cat">${label}</th>${yearCells(a,x,false)}${yearCells(b,y,true)}${change(x,y)}</tr>`;
 const mark=year=>`${year.year}${year.complete?'':'*'}`;
 const notes=['Бюджет на місяць — річний бюджет, поділений на 12.',comparable?`Зміна — від ${first} до ${second}.`:'* Неповний рік: витрати лише за покриті місяці, тому зміну не показано.',a.complete||b.complete?'Червоним — понад бюджет за повний рік.':''].filter(Boolean).join(' ');
 $('#budget-year-comparison').innerHTML=`<div class="table-wrap"><table class="data by-table"><colgroup><col class="by-col-cat"><col span="${comparable?8:7}"></colgroup><thead><tr><th rowspan="2" class="by-cat">Категорія</th><th colspan="3" class="by-group">${mark(a)}</th><th colspan="3" class="by-group by-sep">${mark(b)}</th><th colspan="${comparable?2:1}" class="by-group by-sep">Зміна</th></tr><tr><th>Витрачено</th><th>Бюджет</th><th title="Річний бюджет, поділений на 12">На місяць</th><th class="by-sep">Витрачено</th><th>Бюджет</th><th title="Річний бюджет, поділений на 12">На місяць</th>${comparable?'<th class="by-sep">Витрачено</th><th>Бюджет</th>':'<th class="by-sep">Бюджет</th>'}</tr></thead><tbody>${rows.map(r=>row(`<button type="button" class="link" data-budget="${esc(r.category)}">${esc(categoryName(r.category))}</button>`,r.x,r.y)).join('')}</tbody><tfoot>${row('Разом',{plan:a.plan,actual:a.actual},{plan:b.plan,actual:b.actual})}</tfoot></table></div><p class="by-note">${notes}</p>`;
 amountPrivacy.refresh();
}
/* UIP-11: bulk edit of the chosen operations. The bar shows only while something is chosen and sits over the list. */
const operationsWord=n=>n%10===1&&n%100!==11?'операцію':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'операції':'операцій';
function bulkBarHtml(){
 const n=selectedTxIds.size,trips=workspace.state.collections.filter(c=>c.kind!=='purchase').sort((a,b)=>b.start.localeCompare(a.start));
 return `<div class="tx-bulk-bar" role="region" aria-label="Масові дії"><span class="tx-bulk-count" aria-live="polite">Обрано ${n}</span><select class="select" data-bulk-category aria-label="Змінити категорію"><option value="" selected>Категорія…</option>${categoryKeys().map(c=>`<option value="${esc(c)}">${esc(categoryName(c))}</option>`).join('')}</select><select class="select" data-bulk-trip aria-label="Прив’язати до поїздки"><option value="" selected>Поїздка…</option>${trips.map(c=>`<option value="${esc(c.id)}">${esc(c.name)} · ${esc(tripDates(c))}</option>`).join('')}<option value="" data-remove-trip>Прибрати з поїздки</option></select><button type="button" class="tx-bulk-clear" data-action="clearTxSelection" aria-label="Скасувати вибір" title="Скасувати вибір">×</button></div>`;
}
function syncBulkBar(){
 const screen=$('#screen'),show=page==='transactions'&&selectedTxIds.size>0&&Boolean(workspace);
 document.body.classList.toggle('has-tx-selection',show);
 const bar=screen.querySelector(':scope>.tx-bulk-bar');
 if(!show){bar?.remove();return;}
 if(bar&&bar.contains(document.activeElement)){bar.querySelector('.tx-bulk-count').textContent=`Обрано ${selectedTxIds.size}`;return;}
 if(bar)bar.outerHTML=bulkBarHtml();else screen.insertAdjacentHTML('beforeend',bulkBarHtml());
}
/** A chapter or period change closes the category list and forgets the chosen operations. */
function resetPowerTools(samePage){inlinePicker?.close(false);if(!samePage){selectedTxIds.clear();document.body.classList.remove('has-tx-selection');$('#screen>.tx-bulk-bar')?.remove();}}
function clearTxSelection(focus=true){
 selectedTxIds.clear();
 document.querySelectorAll('#screen .tx-select:checked').forEach(box=>{box.checked=false;box.closest('.tx-row')?.classList.remove('is-selected');});
 syncBulkBar();if(focus)$('#search')?.focus({preventScroll:true});
}
async function bulkChange(patch){
 const ids=[...selectedTxIds].filter(id=>reportRow(id));if(!ids.length){clearTxSelection();return;}
 if(bulkSaving)return;
 const y=window.scrollY,started=navigationRender;
 const controls=[...document.querySelectorAll('.tx-bulk-bar select,.tx-bulk-bar button')];
 bulkSaving=true;controls.forEach(el=>{el.disabled=true;});
 try{
  await api('/api/change',{action:'bulkRow',ids,...patch,revision:workspace.revision});
  if(started===navigationRender)for(const id of ids)selectedTxIds.delete(id);
  await reload();
  if(started===navigationRender){window.scrollTo(0,y);$('#search')?.focus({preventScroll:true});}
  notice(`Оновлено ${ids.length} ${operationsWord(ids.length)}`,{undo:true});
 }catch(error){
  failure(error);
  for(const control of controls)if(control.tagName==='SELECT')control.selectedIndex=0;
 }finally{bulkSaving=false;controls.forEach(el=>{el.disabled=false;});}
}
/* UIP-11: one click on a bank expense's category opens a short list beside it; other rows keep the record modal. */
function openInlinePicker(button){
 const id=button.dataset.row,r=allRows().find(x=>x.id===id),bank=reportRow(id);
 if(!inlineCategoryEligible(r,bank))return false;
 // A second click on the same category closes the list (its press already closed it) instead of reopening it.
 if(inlineClosed?.anchor===button&&window.performance.now()-inlineClosed.at<500){inlineClosed=null;return true;}
 inlinePicker?.close(false);
 const override=Object.hasOwn(workspace.state.overrides,id)?workspace.state.overrides[id]:undefined;
 const current=override?.category??r.baseCategory??r.homeGroup??r.group;
 const categories=[...new Set([...categoryKeys(),current])].map(key=>({key,name:categoryName(key),tone:categoryIdentity(categoryName(key),key).tone}));
 inlinePicker=openInlineCategory({anchor:button,categories,current,onSelect:key=>saveInlineCategory(id,key),onClose:reason=>{inlinePicker=null;inlineClosed=reason==='outside'?{anchor:button,at:window.performance.now()}:null;}});
 return true;
}
async function saveInlineCategory(id,category){
 const bank=reportRow(id);if(!bank)return;
 const override=Object.hasOwn(workspace.state.overrides,id)?workspace.state.overrides[id]:undefined,y=window.scrollY,started=navigationRender;
 try{
  await api('/api/change',{...inlineRowChange(override,bank,category),revision:workspace.revision});
  await reload();notice('Збережено',{undo:true});
  if(started===navigationRender){window.scrollTo(0,y);document.querySelector(`#screen .tx-cat[data-row="${CSS.escape(id)}"]`)?.focus({preventScroll:true});}
 }catch(error){failure(error);}
}
/* UIP-11: ⌘K / Ctrl+K quick search over the loaded page state; it sends no request of its own. */
const paletteChapters=['overview','investments','budget','events','purchases','transactions','cash','accounts','citizenship'];
function paletteSources(){
 const hidden=$('#amount-privacy')?.getAttribute('aria-pressed')==='true';
 const chapters=paletteChapters.map(p=>({label:pages[p],search:'розділ сторінка',run:{type:'page',page:p}}));
 const action=(label,run,search='')=>({label,search:`дія ${search}`,run});
 const actions=workspace?[
  action('+ Витрата готівкою',{type:'panel',page:'cash',panel:{type:'cashExpense',id:null}},'нова готівка'),
  action('+ Щомісячна витрата',{type:'panel',page:'cash',panel:{type:'cashRecurring',id:null}},'нова регулярна готівка'),
  action('Оновити залишок готівки',{type:'panel',page:'cash',panel:{type:'cashBalance',id:null,accountId:null,period:null}},'готівка'),
  action('+ Поїздка',{type:'panel',page:'events',panel:{type:'collection',kind:'trip'}},'нова подія'),
  action('+ Покупка',{type:'panel',page:'purchases',panel:{type:'collection',kind:'purchase'}},'нова'),
  action('Оновити курси та індекси',{type:'rates'},'котирування крипто'),
  action(hidden?'Показати суми':'Приховати суми',{type:'privacy'},'приховати показати суми'),
  action('Історія правок',{type:'history'},'зміни'),
  action('Скасувати останню правку',{type:'undo'},'відмінити'),
 ]:[action(hidden?'Показати суми':'Приховати суми',{type:'privacy'},'приховати показати суми')];
 if(!workspace)return {chapters,actions,countries:paletteCountries()};
 // UIP-12: while something needs attention, the inbox leads the actions.
 const inbox=page==='citizenship'?0:inboxItems().length;
 if(inbox)actions.unshift(action(inboxLabel(inbox),{type:'inbox'},'потребує уваги звірка'));
 const categories=categoryKeys().map(key=>({label:categoryName(key),search:key,tone:categoryIdentity(categoryName(key),key).tone,run:{type:'category',key}}));
 const collections=[...workspace.state.collections].sort((a,b)=>b.start.localeCompare(a.start)).map(c=>({label:c.name,meta:`${c.kind==='purchase'?'Покупка':'Поїздка'} · ${tripDates(c)}`,run:{type:'collection',id:c.id,kind:c.kind}}));
 const rows=allRows().filter(r=>!r.splitParent&&r.reportingScope!=='trip_only').sort((a,b)=>b.date.localeCompare(a.date)).map(r=>({label:displayName(r)||r.description,meta:`${date(r.date)} · ${accountLabel(r)}`,amount:euro(r.eur,2),search:`${r.description} ${bankText(r)??''} ${r.provider} ${prettyProvider(r.provider)} ${r.date}`,run:{type:'row',id:r.id}}));
 return {chapters,actions,categories,collections,rows,countries:paletteCountries()};
}
const paletteCountries=()=>(citizenshipData?.countries??[]).map(c=>({label:c.name,meta:c.code,search:c.code,run:{type:'country',code:c.code}}));
function openPalette(){
 if(palette){palette.close();return;}
 // An open form with unsaved edits keeps the keyboard; the shortcut does nothing over it.
 if(!detailPage.hidden&&formBaseline!==formFingerprint())return;
 infoPopovers.hideTip();inlinePicker?.close(true);closePeriodPicker(true);
 const background=[...MODAL_BACKGROUND,'#detail-page','#record-backdrop'].map(s=>document.querySelector(s)).filter(Boolean);
 palette=openCommandPalette({sources:paletteSources,background,onRun:runPaletteItem,onClose:()=>{palette=null;infoPopovers.hideTip();}});
}
const chapterReset={query:'',category:'',collectionQuery:'',collectionKind:'all',transactionStatus:'all',transactionProvider:'',allCollections:false,seasonOnly:false,openCollection:'',transactionLimit:80};
async function runPaletteItem(item){
 const run=item.run;if(!navigation&&!['privacy'].includes(run.type))return;
 try{
  if(run.type==='page')await navigate({page:run.page,...chapterReset});
  else if(run.type==='panel'){if(page===run.page&&!openCollection)await showPanel(run.panel);else await navigate({page:run.page,...chapterReset,panel:run.panel});}
  else if(run.type==='category')await navigate({page:'transactions',...chapterReset,category:run.key,transactionStatus:'expenses'});
  else if(run.type==='collection')await navigate({page:run.kind==='purchase'?'purchases':'events',...chapterReset,openCollection:run.id});
  else if(run.type==='row'){if(page==='transactions'&&!activePanel)await showPanel({type:'row',id:run.id},true);else await navigate({page:'transactions',...chapterReset,panel:{type:'row',id:run.id}});}
  else if(run.type==='country')await navigate({page:'citizenship',citizenship:{...citizenshipState,view:'country',country:run.code},focus:'#cit-page-title'});
  else if(run.type==='rates')await refreshCrypto(true);
  else if(run.type==='privacy')$('#amount-privacy')?.click();
  else if(run.type==='history')await showPanel({type:'history'});
  else if(run.type==='inbox')await showPanel({type:'inbox'});
  else if(run.type==='undo')await mutate({action:'undo'});
 }catch(error){failure(error);}
}
async function showHistory() {
 const records=await api('/api/history');
 const labels={operationSplit:'Розподіл оплати',cashExpense:'Витрата готівкою',deleteCashExpense:'Видалення готівкової витрати',cashRecurring:'Щомісячна витрата готівкою',deleteCashRecurring:'Видалення щомісячної витрати',cashBalance:'Залишок готівки',deleteCashBalance:'Видалення залишку готівки',row:'Назва та категорія операції',bulkRow:'Масова правка операцій',categoryName:'Назва категорії',budget:'Бюджет категорії',budgetPeriods:'Періоди бюджету',collection:'Подія або покупка',deleteCollection:'Видалення запису',undo:'Скасування правки',report_refresh:'Оновлення фінансового звіту',statementUpload:'Збереження виписки',gift_category_split:'Подарунки — окрема категорія',wave_history_projection:'Оновлення історії хвиль',crypto_quote_refresh:'Оновлення криптооцінки',crypto_daily_close:'Денні ціни криптовалют'};
 open('Історія правок',`<p class="quiet">Виписки ${date(workspace.statementCoverage.start)}–${date(workspace.statementCoverage.end)}</p>${records[0]&&!['undo','report_refresh','statementUpload','crypto_quote_refresh','crypto_daily_close'].includes(records[0].action)?'<button type="button" class="button outline" data-action="undo">Скасувати останню</button>':''}${records.map(r=>`<div class="line"><span title="${esc(r.action)}">${esc(labels[r.action]??'Службове оновлення даних')}<small class="subline display-block">${new Date(r.createdAt).toLocaleString('uk-UA')}</small></span><b>v${r.revision}</b></div>`).join('')||'<p class="empty">Правок немає</p>'}`);
}
function paymentList(c) {
 const payments=c.payments??[];
 return `<section class="manual-payments">${payments.length?`<section class="flat-detail"><h3 class="flat-title">Додаткові оплати · ${payments.length}</h3><div class="table-wrap"><table class="data"><tbody>${payments.map(p=>`<tr><td><button type="button" data-payment="${esc(c.id)}" data-payment-id="${esc(p.id)}">${esc(p.description)}</button><small class="subline display-block">${paymentDate(p.date)} · ${p.disposition==='deposit'?'депозит':p.payer==='other'?esc(p.payerName||'Інший платник'):p.linkedRowId?'пов’язано з випискою':'власна оплата'}</small></td><td>${euro(p.eur,2)}</td></tr>`).join('')}</tbody></table></div></section>`:''}${workspace.state.collections.some(x=>x.id===c.id)?`<button type="button" class="chip" ${c.kind==='purchase'?'data-payment':'data-link-payments'}="${esc(c.id)}">${c.kind==='purchase'?'+ Оплата':'Прив’язати оплату'}</button>`:''}</section>`;
}
function paymentEdit(collectionId,id) {
 const c=workspace.state.collections.find(x=>x.id===collectionId);if(!c)return;
 if(!id&&c.kind!=='purchase'){collectionLinkEdit(collectionId);return;}
 const existing=c.payments?.find(p=>p.id===id);
 const p=existing??{id:crypto.randomUUID(),date:c.start.slice(0,7),description:'',eur:0};
 const options=allRows().filter(r=>c.rowIds.includes(r.id));
 open(existing?'Редагувати оплату':'Додати оплату',`<form id="payment-form" data-collection="${esc(c.id)}" data-id="${esc(p.id)}">${field('Назва',`<input name="paymentName" value="${esc(p.description)}" maxlength="4000" required>`)}<div class="form-pair">${field('Тип запису',`<select name="paymentKind"><option value="expense" ${p.eur>=0&&p.disposition!=='deposit'?'selected':''}>Оплата</option><option value="refund" ${p.eur<0?'selected':''}>Повернення</option><option value="deposit" ${p.disposition==='deposit'?'selected':''}>Депозит / блокування</option></select>`)}${field('Сума, EUR',`<input data-private name="paymentAmount" type="number" min="0.01" max="10000000" step="0.01" value="${p.eur?Math.abs(p.eur/100).toFixed(2):''}" required>`)}</div><div class="form-pair">${field('Точність дати',`<select name="paymentPrecision"><option value="month" ${p.date.length===7?'selected':''}>Відомий місяць</option><option value="date" ${p.date.length===10?'selected':''}>Точна дата</option></select>`)}${field('Коли оплачено',`<input name="paymentDate" type="${p.date.length===7?'month':'date'}" value="${esc(p.date)}" data-original="${esc(p.date)}" required>`)}</div><div class="form-pair">${field('Хто сплатив',`<select name="paymentPayer"><option value="self" ${p.payer!=='other'?'selected':''}>Я</option><option value="other" ${p.payer==='other'?'selected':''}>Інша людина</option></select>`)}${field('Ім’я іншого платника',`<input name="paymentPayerName" value="${esc(p.payerName??'')}" maxlength="120">`)}</div>${field('Категорія',`<select name="paymentType">${Object.entries(tripTypes).map(([key,name])=>`<option value="${key}" ${(p.spendingType??'other')===key?'selected':''}>${name}</option>`).join('')}</select>`)}${field('Оплата у виписці',`<select name="paymentLink" ${p.linkedRowId?'disabled':''}><option value="">Окрема оплата</option>${options.map(r=>`<option value="${esc(r.id)}" ${r.id===p.linkedRowId?'selected':''}>${date(r.date)} · ${esc(r.description)} · ${euro(r.eur,2)}</option>`).join('')}</select>`)}<p class="quiet">Інші платники та депозити — поза витратами.</p>${p.sourceRefs?.length?`<div class="flat-note"><span class="flat-label">Джерело</span><p class="quiet">${esc(p.sourceRefs.map(r=>`${r.artifactAlias??r.source??'Таблиця'} · рядок ${r.row??'—'}`).join('; '))}</p></div>`:''}<div class="form-actions"><button type="submit" class="button">Зберегти</button><button type="button" class="chip" data-action="close">Скасувати</button>${existing?`<button type="button" class="link red" data-remove-payment="${esc(p.id)}" data-payment-owner="${esc(c.id)}">Видалити</button>`:''}</div></form>`);
}
function toCents(value){ const s=String(value);if(!/^\d+(?:\.\d{1,2})?$/.test(s))throw new Error('AMOUNT_INVALID');const [a,b='']=s.split('.');return Number(a)*100+Number(b.padEnd(2,'0')); }
document.addEventListener('click',async event=>{
 const link=event.target.closest('a[data-page]');
 if(link){
  if(!navigation||!shouldNavigateInPlace(event)||link.hasAttribute('download')||(link.target&&link.target!=='_self'))return;
  event.preventDefault();
  // The Поїздки tab also leads back from an open trip to its list.
  if(link.dataset.page!==page||activePanel||openCollection)await navigate({page:link.dataset.page,query:'',category:'',collectionQuery:'',collectionKind:'all',transactionStatus:'all',transactionProvider:'',allCollections:false,seasonOnly:false,openCollection:'',transactionLimit:80});
  return;
 }
 if(bpState&&!event.target.closest('.bp-popover,.bp-range-trigger'))bpClose();
 if(!event.target.closest('.period-control'))closePeriodPicker();
 const b=event.target.closest('button');if(!b||b.disabled)return;
 // A record opened from the page replaces the one in the panel; one opened inside the panel adds a history entry.
 const fromPage=Boolean(b.closest('#screen,#page-heading'));
 if(b.dataset.waveShow){selectOverviewWave(b.dataset.waveShow,b.dataset.waveGroup??'');return;}
 if(b.dataset.action==='moreLinks'){linkLimit+=60;renderLinks($('#link-search').value);return;}
 if(b.dataset.action==='resetRecord'){await showActivePanel();$('#detail-title')?.focus({preventScroll:true});return;}
 if(b.dataset.step){await stepRecord(Number(b.dataset.step));return;}
 if(b.dataset.action==='actionInbox'){await showPanel({type:'inbox'});return;}
 if(b.dataset.inbox){const item=inboxItems().find(i=>i.id===b.dataset.inbox);if(item)await navigate({...chapterReset,...item.actionPayload});return;}
 if(b.dataset.cashRecurring){showPanel({type:'cashRecurring',id:b.dataset.cashRecurring},fromPage);return;}
 if(b.dataset.action==='cashBalance'){showPanel({type:'cashBalance',id:null,accountId:b.dataset.cashAccount??null,period:b.dataset.cashPeriod??null},fromPage);return;}
 if(b.dataset.cashCurrency){cashCurrency=b.dataset.cashCurrency;render();document.querySelector(`[data-cash-currency="${CSS.escape(cashCurrency)}"]`)?.focus({preventScroll:true});return;}
 if(b.hasAttribute('data-bp-open')){const row=b.closest('.budget-period');if(bpState?.row===row)bpClose(true);else bpOpen(row);return;}
 if(b.dataset.bpYear){bpState.right=b.dataset.bpYear;const label=b.getAttribute('aria-label');bpRender();bpState.row.querySelector(`.bp-popover [aria-label="${label}"]`)?.focus({preventScroll:true});return;}
 if(b.dataset.bpMonth){const month=b.dataset.bpMonth;if(!bpState.anchor){bpState.anchor=month;bpRender();bpState.row.querySelector(`[data-bp-month="${month}"]`)?.focus({preventScroll:true});return;}const [from,to]=[bpState.anchor,month].sort();bpSet(from,to);bpClose(true);return;}
 if(b.hasAttribute('data-bp-open-end')){const from=bpState.anchor||bpValues(bpState.row).from;if(from)bpSet(from,'');bpClose(true);return;}
 if(b.hasAttribute('data-bp-close')){bpClose(true);return;}
 if(b.dataset.action==='removeBudgetPeriod'){b.closest('.budget-period').remove();labelBudgetPeriods();return;}
 if(b.dataset.action==='addBudgetPeriod'){addBudgetPeriod();return;}
 if(b.dataset.tripSettings){await showPanel({type:'collectionSettings',id:b.dataset.tripSettings});if(b.hasAttribute('data-focus-budget'))detailPage.querySelector('[name=budget]')?.focus();return;}
 if(b.dataset.removePayment){const c=workspace.state.collections.find(x=>x.id===b.dataset.paymentOwner);if(c)await mutate({action:'collection',collection:{...c,payments:(c.payments??[]).filter(p=>p.id!==b.dataset.removePayment)}});return;}
 if(b.dataset.rangeMonth){const month=b.dataset.rangeMonth;if(!rangeAnchor){rangeAnchor=month;$('#period-calendar').innerHTML=periodCalendar($('#period-calendar .period-range-picker')?.dataset.right);$(`[data-range-month="${month}"]`)?.focus({preventScroll:true});return;}const [from,to]=[rangeAnchor,month].sort();rangeAnchor=null;const next=from===to?from:from.slice(0,4)===to.slice(0,4)&&from.slice(5)==='01'&&to.slice(5)==='12'?from.slice(0,4):`${from}..${to}`;closePeriodPicker(true);if(next!==period||allCollections||activePanel)await navigate({period:next,allCollections:false,scroll:window.scrollY,focus:'#period-trigger'});return;}
 if(b.dataset.calendarYear){const label=b.getAttribute('aria-label');$('#period-calendar').innerHTML=periodCalendar(b.dataset.calendarYear);const same=$('#period-calendar').querySelector(`[aria-label="${label}"]`);(same&&!same.disabled?same:$('#period-calendar .period-year-option')).focus({preventScroll:true});return;}
 if(b.dataset.period){closePeriodPicker(true);if(b.dataset.period!==period||allCollections||activePanel)await navigate({period:b.dataset.period,allCollections:false,scroll:window.scrollY,focus:b.id===''?'#period-trigger':'#'+CSS.escape(b.id)});return;}
 if(b.dataset.budgetSort){const key=b.dataset.budgetSort;budgetSortDirection=budgetSort===key?(budgetSortDirection==='asc'?'desc':'asc'):key==='name'?'asc':'desc';budgetSort=key;render();document.querySelector(`[data-budget-sort="${key}"]`)?.focus({preventScroll:true});return;}
 if(b.dataset.action==='toggleOutliers'){budgetOutliersExpanded=!budgetOutliersExpanded;render();navigation?.remember();document.querySelector('[data-action="toggleOutliers"]')?.focus({preventScroll:true});return;}
 if(b.dataset.outlier){await showPanel({type:'budgetOutlier',id:b.dataset.outlier},fromPage);return;}
 if(b.dataset.category){await navigate({page:'transactions',category:b.dataset.category,query:'',transactionStatus:'expenses',transactionProvider:'',transactionLimit:80});return;}
 if(b.dataset.renameCategory){showPanel({type:'categoryName',category:b.dataset.renameCategory});return;}
 if(b.dataset.budget){showPanel({type:'budget',category:b.dataset.budget},fromPage);return;}
 if(b.dataset.split){showPanel({type:'operationSplit',id:b.dataset.split});return;}
 if(b.dataset.action==='addSplitPart'){detailPage.querySelector('#split-parts').insertAdjacentHTML('beforeend',splitPartFields({id:crypto.randomUUID(),name:'',amountMinor:0,kind:'expense',category:categoryKeys()[0]},detailPage.querySelector('form').dataset.currency));updateSplitTotal();return;}
 if(b.dataset.action==='removeSplitPart'){b.closest('.split-part').remove();updateSplitTotal();return;}
 if(b.dataset.removeSplit){await mutate({action:'operationSplit',id:b.dataset.removeSplit,split:null});return;}
 if(b.matches('#screen .tx-cat')&&openInlinePicker(b))return;
 if(b.dataset.row){await showPanel({type:'row',id:b.dataset.row},Boolean(b.closest('#screen')));if(!pendingLeave&&b.matches('.tx-cat,.category-badge')){const field=detailPage.querySelector('[name=category],[name=cashCategory]');if(field?.getClientRects().length)field.focus({preventScroll:true});}return;}
 if(b.dataset.linkPayments){showPanel({type:'collectionLinks',id:b.dataset.linkPayments},fromPage);return;}
 if(b.dataset.payment){showPanel({type:'payment',collectionId:b.dataset.payment,id:b.dataset.paymentId??null},fromPage);return;}
 if(b.dataset.collection){const c=workspace.state.collections.find(x=>x.id===b.dataset.collection);if(c)await navigate({page:c.kind==='purchase'?'purchases':'events',openCollection:c.id});else showPanel({type:'collection',id:b.dataset.collection});return;}
 if(b.dataset.collectionFilter){const value=b.dataset.collectionFilter;seasonOnly=value==='season';collectionKind=seasonOnly?'all':value;render();document.querySelector(`[data-collection-filter="${value}"]`)?.focus({preventScroll:true});return;}
 if(b.dataset.new){showPanel({type:'collection',kind:b.dataset.new});return;}
 if(b.dataset.nearPage){nearLedgerPage=Math.max(0,nearLedgerPage+Number(b.dataset.nearPage));open('Крипто',cryptoBox());return;}
 if(b.dataset.provider){showPanel({type:'accounts',provider:b.dataset.provider});return;}
 if(b.dataset.delete){await mutate({action:'deleteCollection',id:b.dataset.delete});return;}
 const actions={retryNearLedger:()=>{nearLedgerFailed=false;loadNearLedger();open('Крипто',cryptoBox());},transactionFilters:()=>{transactionFiltersOpen=!transactionFiltersOpen;render();document.querySelector('.tx-filter-toggle')?.focus({preventScroll:true});},retryInvestmentCash,retryCategoryInsights:()=>{categoryInsightKey='';loadCategoryInsights();},retryCapitalHistory:()=>{loadCapitalHistory();render();},retryWaves,newExpense:()=>showPanel({type:'cashExpense',id:null},fromPage),cashOperations:()=>navigate({page:'transactions',category:'',query:'',transactionStatus:'cash',transactionProvider:'',transactionLimit:80}),cashFxOperations:()=>navigate({page:'transactions',category:'',query:'',transactionStatus:'cash_fx',transactionProvider:'',transactionLimit:80}),deleteExpense:()=>deleteCashExpense(),newRecurring:()=>showPanel({type:'cashRecurring',id:null},fromPage),deleteRecurring:()=>{const form=$('#cash-recurring-form');if(form)return changeCashLedger(form,{action:'deleteCashRecurring',id:form.dataset.id},'Щомісячну витрату видалено');},deleteBalance:()=>{const form=$('#cash-balance-form');if(form)return changeCashLedger(form,{action:'deleteCashBalance',id:form.dataset.id},'Залишок видалено');},back:goBack,forward:()=>navigation.forward(),categories:()=>showPanel({type:'categories'},fromPage),budgetYears:()=>showPanel({type:'budgetYears'}),originalCategoryName:()=>{detailPage.querySelector('[name=name]').value=detailPage.querySelector('form').dataset.category;},close:()=>close(),discard:()=>{const resume=pendingLeave;pendingLeave=null;if(resume)resume();else close(true);},keepEditing:()=>{pendingLeave=null;$('#discard-changes').hidden=true;detailPage.querySelector('input,select')?.focus();},resetTransactions:()=>{category='';query='';transactionStatus='all';transactionProvider='';transactionLimit=80;render();$('#search').focus();navigation.remember();},resetCollectionFilters:()=>{collectionQuery='';seasonOnly=false;collectionKind='all';render();},accounts:()=>showPanel({type:'accounts'}),monthly:()=>showPanel({type:'monthly'}),costs:()=>showPanel({type:'costs'}),savings:()=>showPanel({type:'savings'}),spending:()=>navigate({page:'transactions',category:'',query:'',transactionStatus:'expenses',transactionProvider:'',transactionLimit:80}),crypto:()=>showPanel({type:'crypto'}),refreshMarketRates:()=>refreshCrypto(true),periodPicker:togglePeriodPicker,newBudget:()=>showPanel({type:'budget'}),allCollections:()=>navigate({period:'all',allCollections:false}),more:()=>{transactionLimit+=80;render();},undo:()=>mutate({action:'undo'}),clearTxSelection:()=>clearTxSelection(),commandPalette:openPalette};
 if(actions[b.dataset.action])await actions[b.dataset.action]();
});
document.addEventListener('wave-root-select',event=>{waveRoot=event.detail;fillOverviewWaves(event.target.closest?.('.wv-flow')?.dataset.waveFlow);navigation?.remember();$('.wv-detail:not([hidden]) h4')?.focus({preventScroll:true});});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&bpState){event.preventDefault();bpClose(true);return;}
 if(event.key==='Escape'&&$('#period-popover')&&!$('#period-popover').hidden){event.preventDefault();closePeriodPicker(true);return;}
 if(event.key==='Escape'&&recordModal()&&!detailPage.hidden){event.preventDefault();if(!$('#discard-changes').hidden){pendingLeave=null;$('#discard-changes').hidden=true;detailPage.querySelector('input,select')?.focus();}else close();return;}
 if(isPaletteShortcut(event)){if(detailPage.hidden||formBaseline===formFingerprint()){event.preventDefault();openPalette();}return;}
 if(event.key==='Escape'&&page==='transactions'&&selectedTxIds.size&&detailPage.hidden&&!inlinePicker){event.preventDefault();clearTxSelection();}
});
document.addEventListener('focusin',event=>{if(!event.target.closest('.period-control'))closePeriodPicker();});
document.addEventListener('input',event=>{
 if(event.target.closest('#row-form'))syncRecordActions();
 if(event.target.id==='search'){const field=event.target,caret=field.selectionStart;query=field.value;transactionLimit=80;render();keepSearchFocus(field,'#search',caret);navigation.remember();}
 if(event.target.closest('#operation-split-form'))updateSplitTotal();
 if(event.target.id==='link-search'){linkLimit=60;renderLinks(event.target.value);}
 if(event.target.closest('#collection-form')&&['start','end'].includes(event.target.name)){collectionDates(event.target.form);linkLimit=60;renderLinks($('#link-search').value);}
 if(event.target.id==='collection-search'){const field=event.target,caret=field.selectionStart;collectionQuery=field.value;render();keepSearchFocus(field,'#collection-search',caret);navigation.remember();}
});
document.addEventListener('change',async event=>{
 if(event.target.matches?.('[data-tx-select]')){
  const box=event.target,id=box.dataset.txSelect;
  if(box.checked&&selectedTxIds.size>=200){box.checked=false;notice('Можна обрати до 200 операцій');return;}
  if(box.checked)selectedTxIds.add(id);else selectedTxIds.delete(id);
  box.closest('.tx-row')?.classList.toggle('is-selected',box.checked);syncBulkBar();return;
 }
 if(event.target.matches?.('[data-bulk-category]')){if(event.target.value)await bulkChange({category:event.target.value});return;}
 if(event.target.matches?.('[data-bulk-trip]')){const option=event.target.selectedOptions[0];if(option?.hasAttribute('data-remove-trip'))await bulkChange({tripId:null});else if(event.target.value)await bulkChange({tripId:event.target.value});return;}
 if(event.target.matches?.('.bg-sort-select')){const [key,direction]=event.target.value.split(':');budgetSort=key;budgetSortDirection=direction;render();document.querySelector('.bg-sort-select')?.focus({preventScroll:true});return;}
 if(event.target.closest('#row-form'))syncRecordActions();
 if(event.target.name==='budgetFromMonth'||event.target.name==='budgetToMonth'){const row=event.target.closest('.budget-period'),kind=event.target.name.slice(0,-5),year=row?.querySelector(`[name=${kind}Year]`);if(year&&!event.target.value&&kind==='budgetTo')year.value='';else if(year&&event.target.value&&!year.value)year.value=row.querySelector('[name=budgetFromYear]')?.value||String(new Date().getFullYear());}
 if(['budget-year-first','budget-year-second'].includes(event.target.id)){renderBudgetYearComparison();return;}
 if(event.target.matches?.('[data-cash-category]')){syncCashCategory(event.target);return;}
 if(event.target.name==='cashAccount'){updateCashAccount();return;}
 if(event.target.name==='balanceAccount'||event.target.name==='balanceMonth'){updateCashBalance();return;}
 if(event.target.name==='splitKind'){const part=event.target.closest('.split-part'),select=part.querySelector('[name=splitPurchase]');if(event.target.value==='unresolved')select.value='';select.disabled=event.target.value==='unresolved';updateSplitTotal();return;}
 if(event.target.name==='operationType'){updateOperationForm();return;}
 if(event.target.name==='paymentPrecision'){const input=detailPage.querySelector('[name=paymentDate]');input.type=event.target.value;input.value=event.target.value==='month'?input.dataset.original.slice(0,7):(input.dataset.original.length===10?input.dataset.original:'');return;}
 if(event.target.id==='transaction-status'){transactionStatus=event.target.value;transactionLimit=80;render();$('#transaction-status').focus();navigation.remember();}
 if(event.target.id==='bank-filter'){transactionProvider=event.target.value;transactionLimit=80;render();$('#bank-filter').focus();}
 if(event.target.id==='category-filter'){category=event.target.value;transactionLimit=80;render();$('#category-filter').focus();navigation.remember();}
 if(event.target.id==='link-scope'||event.target.closest('#collection-form')&&['start','end','kind'].includes(event.target.name)){linkLimit=60;renderLinks($('#link-search').value);}
 if(event.target.dataset.linkId){if(event.target.checked)selectedRowIds.add(event.target.dataset.linkId);else selectedRowIds.delete(event.target.dataset.linkId);renderLinks($('#link-search').value);}
});
document.addEventListener('submit',async event=>{
 event.preventDefault();const form=event.target,data=new FormData(form);
 try{
 if(form.id==='operation-split-form'){const parts=[...form.querySelectorAll('.split-part')].map(p=>({id:p.dataset.id,name:p.querySelector('[name=splitName]').value,amountMinor:toCents(p.querySelector('[name=splitAmount]').value),kind:p.querySelector('[name=splitKind]').value,category:p.querySelector('[name=splitCategory]').value,collectionId:p.querySelector('[name=splitPurchase]').value||undefined}));await mutate({action:'operationSplit',id:form.dataset.id,split:{currency:form.dataset.currency,note:data.get('splitNote'),parts}});return;}
 if(form.id==='cash-expense-form'){await saveCashExpense(form,data);return;}
 if(form.id==='cash-balance-form'){await saveCashBalance(form,data);return;}
 if(form.id==='cash-recurring-form'){await saveCashRecurring(form,data);return;}
 if(form.id==='payment-form'){
  const c=workspace.state.collections.find(x=>x.id===form.dataset.collection),old=c.payments?.find(p=>p.id===form.dataset.id);
  const payment={...old,id:form.dataset.id,description:data.get('paymentName'),date:data.get('paymentDate'),eur:toCents(data.get('paymentAmount'))*(data.get('paymentKind')==='refund'?-1:1),payer:data.get('paymentPayer'),payerName:data.get('paymentPayerName'),disposition:data.get('paymentKind')==='deposit'?'deposit':'expense',spendingType:data.get('paymentType'),linkedRowId:old?.linkedRowId||data.get('paymentLink')||undefined};
  await mutate({action:'collection',collection:{...c,payments:[...(c.payments??[]).filter(p=>p.id!==payment.id),payment]}});
 }
 if(form.id==='budget-form')await saveBudgetPeriods(form,data);
 if(form.id==='category-form')await mutate({action:'categoryName',category:form.dataset.category,name:data.get('name')});
 if(form.id==='collection-links-form'){const c=workspace.state.collections.find(c=>c.id===form.dataset.id);if(c)await mutate({action:'collection',collection:{...c,rowIds:[...selectedRowIds]}});}
 if(form.id==='row-form'){const nameField=form.querySelector('[name=name]'),name=data.get('name');await mutate({action:'row',...(data.has('tripId')?{tripId:data.get('tripId')||null}:{}),id:form.dataset.id,category:data.get('category'),name:nameField&&name===nameField.dataset.shown?nameField.dataset.stored:name,note:data.get('note'),operationType:data.get('operationType'),excluded:data.get('operationType')!=='expense'});}
 if(form.id==='collection-form')await mutate({action:'collection',collection:{...(workspace.state.collections.find(c=>c.id===form.dataset.id)??{}),...(workspace.state.collections.find(c=>c.id===form.dataset.id&&c.start===data.get('start')&&c.end===data.get('end'))?.dateLabel?{dateLabel:workspace.state.collections.find(c=>c.id===form.dataset.id).dateLabel}:{dateLabel:undefined,datePrecision:undefined}),purchaseDetails:purchaseItemsFromForm(form),id:form.dataset.id,name:data.get('name'),kind:data.get('kind'),start:data.get('start'),end:data.get('end'),budget:data.get('budget')===''?null:toCents(data.get('budget')),note:data.get('note'),season:data.has('season'),archived:data.get('kind')==='purchase'?data.has('archived'):undefined,rowIds:[...selectedRowIds],manualPayment:data.get('manualAmount')?{date:data.get('manualDate'),eur:toCents(data.get('manualAmount'))}:null,referenceAmount:form.dataset.reference===''?null:Number(form.dataset.reference)}});
 }catch(error){formError(error);}
});
$('#history').addEventListener('click',()=>showPanel({type:'history'}));
window.addEventListener('beforeunload',event=>{if(statementDraft()||!detailPage.hidden&&formBaseline!==formFingerprint()){event.preventDefault();event.returnValue='';}});
async function start(){
 try{
  if(!/^\/citizenship\/?$/u.test(location.pathname))workspace=await api('/api/workspace');
  const initial=locationNavigation();
  ({page,period}=initial);
  history.scrollRestoration='manual';
  navigation=createNavigation({history,listen:handler=>window.addEventListener('popstate',handler),capture:captureNavigation,restore:restoreNavigation,fallback:locationNavigation,url:navigationUrl,dirty:()=>statementDraft()||!detailPage.hidden&&formBaseline!==formFingerprint(),confirm:requestLeave,changed:renderNavigation});
  if(workspace){loadCapitalHistory();void probeReportRefresh();}
  navigation.start(initial);
  await restoreNavigation(initial);
 }catch(error){$('#screen').innerHTML='<p class="empty">Не вдалося відкрити дані. Онови сторінку після запуску локального сервера.</p>';failure(error);}
}
start();

document.addEventListener('keydown',marketTickerKey);
/** Tab lists (UIP-08): arrows, Home and End move to the neighbouring tab and select it, like a click. */
function tabKey(event){
 const tab=event.target.closest?.('[role=tablist]>[role=tab]');if(!tab||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
 const tabs=[...tab.parentElement.querySelectorAll(':scope>[role=tab]:not(:disabled)')],i=tabs.indexOf(tab);
 const next=tabs[event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
 event.preventDefault();if(!next||next===tab)return;
 // A switch that renders the page again focuses its new tab itself; an in-place switch keeps the same element.
 next.click();if(next.isConnected)next.focus({preventScroll:true});
}
document.addEventListener('keydown',tabKey);

document.addEventListener('change',event=>{if(event.target.matches('[data-near-filter]')){nearLedgerFilter=event.target.value;nearLedgerPage=0;open('Крипто',cryptoBox());}});
