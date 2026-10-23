import {budgetScenario,decisionRows,marketRent,purchasingScore,rankingRobustness,rentInEuro,scoreScales} from './citizenship-model.js';

const modelEscape=value=>String(value??'').replace(/[&<>"']/gu,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const modelMoney=value=>Number.isFinite(value)?`${value.toLocaleString('uk',{maximumFractionDigits:0})} €`:'—';
const modelPercent=value=>Number.isFinite(value)?`${(value*100).toLocaleString('uk',{maximumFractionDigits:1})}%`:'—';
const modelNames={budget:'Бюджетний сценарій',scales:'Шкали оцінок',stability:'Стійкість рейтингу'};
const gateNames={pass:'Проходить',unknown:'Уточнити',fail:'Не проходить'};
const modelRouteNames={employment:'Найм',self:'Самозайнятість',business:'Підприємництво',talent:'Talent',study:'Навчання',nomad:'Nomad'};
const budgetLabels={net:'Net після всіх податків і внесків',gross:'Gross / виручка',business:'Витрати діяльності',tax:'Податок на дохід',social:'Усі соціальні й медичні внески',rent:'Оренда',utilities:'Комунальні',basket:'Побутовий кошик без житла',fx:'EUR за 1 одиницю валюти'};
export const hasRequirements=state=>['maxYears','minCity','minSafety','minHealth','minEducation','route','noSponsor','hostDual','dual','free'].some(key=>Boolean(state[key]));
export function gateBadge(gate){
 return `<span class="cit-gate cit-gate-${gate.status}" title="${modelEscape(gate.checks.map(c=>c.reason).join(' '))}">${gateNames[gate.status]}</span>`;
}
/** A one-glyph gate status for table rows; the reasons stay in the row's popover. */
export const gateMark=gate=>`<span class="cit-gate-mark cit-gate-${gate.status}" aria-hidden="true">${{pass:'✓',unknown:'?',fail:'×'}[gate.status]}</span>`;
export const gateName=gate=>gateNames[gate.status];
export function gateDetails(gate){
 return `${gateBadge(gate)}${gate.checks.length?`<ul class="cit-checks">${gate.checks.map(check=>`<li><span class="cit-gate-${check.status}">${gateNames[check.status]}</span> · ${modelEscape(check.reason)}</li>`).join('')}</ul>`:'<p class="cit-n">Обов’язкові вимоги не задано.</p>'}`;
}
export function rankingSelector(state){
 return `<label class="cit-model-label">Рейтинг<select id="cit-ranking" data-cit-setting="ranking"><option value="quality" ${state.ranking!=='budget'?'selected':''}>Якість життя</option><option value="budget" ${state.ranking==='budget'?'selected':''}>З бюджетом</option></select></label>`;
}
/** Active constraints of the overview filter panel: plain filters and the CIT-32 requirement gates. */
export const filterCount=state=>[state.cand,state.dual||state.hostDual,state.free||state.noSponsor,state.maxYears,state.route,state.minCity,state.minSafety,state.minHealth,state.minEducation,state.gateStatus!=='all'].filter(Boolean).length;
// Owner, 2026-10-22: the requirements live in one filter panel under the overview toolbar, not in a model tab.
export function filterPanel(catalog,state,advice){
 const select=(key,label,options)=>`<label class="cit-model-label">${label}<select id="cit-setting-${key}" data-cit-setting="${key}">${options.map(([value,text])=>`<option value="${value}" ${String(state[key]??'')===String(value)?'selected':''}>${text}</option>`).join('')}</select></label>`;
 const minimum=[[0,'Без мінімуму'],...[1,2,3,4,5,6,7,8,9,10].map(n=>[n,`від ${n}`])];
 const rows=decisionRows(catalog,state,advice),counts=Object.fromEntries(['pass','unknown','fail'].map(status=>[status,rows.filter(row=>row.gate.status===status).length]));
 return `<div class="cit-filters" id="cit-filters"><div class="cit-filters-flags">${[['cand','Кандидати'],['dual','Без відмови від громадянства'],['free','Без роботодавця']].map(([k,v])=>`<label class="cit-chk"><input type="checkbox" id="cit-${k}" data-cit-flag="${k}" ${(state[k]||(k==='dual'?state.hostDual:k==='free'?state.noSponsor:false))?'checked':''}>${v}</label>`).join('')}</div>
 <div class="cit-filters-grid">${select('maxYears','До подання',[[0,'Без обмеження'],...Array.from({length:20},(_,i)=>[i+1,`до ${i+1} р.`])])}${select('route','Спосіб переїзду',[['','Будь-який'],...Object.entries(modelRouteNames)])}${[['minCity','Велике місто'],['minSafety','Безпека'],['minHealth','Медицина'],['minEducation','Освіта']].map(([key,label])=>select(key,label,minimum)).join('')}${hasRequirements(state)?select('gateStatus','Показати',[['all',`Усі · ${catalog.countries.length}`],...Object.entries(gateNames).map(([key,label])=>[key,`${label} · ${counts[key]}`])]):''}</div>
 ${filterCount(state)?'<button type="button" class="cit-link" data-cit-reset-requirements>Скинути фільтри</button>':''}</div>`;
}
export function scaleHtml(criterion){
 const parts=criterion.components??[criterion];
 return parts.map(part=>{
  const anchors=scoreScales[part.id];
  return `<div class="cit-scale"><h4>${modelEscape(part.title)}${criterion.components?` · ${Math.round(part.weight*100)}% категорії`:''}</h4>${anchors?`<dl>${anchors.map((text,i)=>`<dt>${i*2+1}</dt><dd>${modelEscape(text)}</dd>`).join('')}</dl>`:'<p>Для цього редакційного критерію шкалу ще не визначено.</p>'}</div>`;
 }).join('');
}
export function budgetMetrics(finance){
 if(!finance.complete)return `<p class="cit-n">Не розраховано: ${finance.missing.map(key=>budgetLabels[key]).join(', ')}. Порожнє поле не означає нуль.</p>`;
 const metrics=[['Net',modelMoney(finance.net)],['Після житла',modelMoney(finance.afterHousing)],['Після житла й кошика',modelMoney(finance.residual)],['Житло / net',modelPercent(finance.housingShare)],['Покриття кошика',`${finance.coverage.toLocaleString('uk',{maximumFractionDigits:2})}×`],['Бал спроможності',`${finance.score.toFixed(1)} / 10`]];
 if(finance.mode==='gross')metrics.push(['Податки + внески / прибуток',modelPercent(finance.deductionRate)]);
 return `<dl class="cit-budget-results" aria-live="polite">${metrics.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}
function budgetView(catalog,state){
 const country=catalog.countries.find(c=>c.code===state.scenarioCountry)??catalog.countries[0],scenario=state.scenarios?.[country.code]??{},mode=scenario.mode==='gross'?'gross':'net';
 const quote=marketRent(country),copy=rentInEuro(quote,scenario.fx),finance=budgetScenario(scenario);
 const input=key=>`<label class="cit-model-label">${budgetLabels[key]}<input type="number" min="0" max="1000000000" step="any" inputmode="decimal" autocomplete="off" id="cit-budget-${key}" data-cit-budget="${key}" value="${modelEscape(scenario[key]??'')}" placeholder="${key==='basket'?'Більше нуля':'Не задано'}"></label>`;
 const sources=(quote?.sources??[]).map(id=>catalog.sources.find(s=>s.id===id)).filter(Boolean);
 return `<div class="cit-model-bar"><label class="cit-model-label">Країна<select id="cit-scenario-country" data-cit-setting="scenarioCountry">${catalog.countries.map(c=>`<option value="${c.code}" ${c.code===country.code?'selected':''}>${modelEscape(c.name)}</option>`).join('')}</select></label><span>${modelEscape(country.life.place.city)} · EUR / місяць · одне домогосподарство</span><button type="button" class="cit-link" data-cit-reset-budget>Очистити сценарій</button></div>
 <div class="cit-model-bar"><label class="cit-model-label">Режим доходу<select id="cit-budget-mode" data-cit-budget="mode"><option value="net" ${mode==='net'?'selected':''}>Net уже відомий</option><option value="gross" ${mode==='gross'?'selected':''}>Gross із явними вирахуваннями</option></select></label></div>
 <p class="cit-n">Суми — твої припущення, не розрахунок податків країни. ${mode==='net'?'Net має вже враховувати всі податки та обов’язкові внески.':'Для найму витрати діяльності = 0; для B2B вкажи всі бізнес-витрати, податки й обов’язкові внески, зокрема медичні.'} Дані лише в пам’яті відкритої сторінки; Reload їх очищує.</p>
 <div class="cit-model-grid">${(mode==='gross'?['gross','business','tax','social']:['net']).map(input).join('')}${['rent','utilities','basket'].map(input).join('')}</div>
 <details class="cit-model-detail"><summary>Оренда з дослідження${quote?` · ${modelEscape(quote.text)}`:' · немає спостереження для цього міста'}</summary>${quote?`<p>${modelEscape(quote.city)} · 1к у центрі · ${modelEscape(quote.date)}. Це не сімейний бюджет; комунальні додаються окремо.</p>${quote.currency!=='EUR'?`<div class="cit-model-grid">${input('fx')}</div><p class="cit-n">Вкажи курс EUR за 1 ${quote.currency}; автоматичного FX-запиту немає.</p>`:''}<button type="button" class="cit-link" data-cit-copy-rent ${copy===null?'disabled':''}>Взяти ${copy===null?'оренду':modelMoney(copy)}</button><ul>${sources.map(source=>`<li><a href="${modelEscape(source.url)}" target="_blank" rel="noopener noreferrer">${modelEscape(source.title)}</a></li>`).join('')}</ul>`:'<p>Вкажи власний бюджет житла. Оренда іншого міста не підставляється.</p>'}</details>
 ${scenario.rentCopied&&quote?`<p id="cit-rent-provenance" class="cit-n">Оренда скопійована: ${modelEscape(quote.city)} · ${modelEscape(quote.date)} · ${modelEscape(quote.text)}${quote.currency!=='EUR'?` · курс ${modelEscape(scenario.fx)} EUR/${quote.currency}`:''}.</p>`:''}
 <p class="cit-n">Кошик: однаковий склад домогосподарства й рівень життя — харчування, транспорт, зв’язок, страхування/доплати, освіта та інші регулярні витрати. Уже враховані внески сюди не додавай. Заощадження не є витратою кошика.</p>
 <div id="cit-budget-output">${budgetMetrics(finance)}</div>
 <details class="cit-model-detail"><summary>Формула й податкові умови</summary><p>Net = gross − витрати діяльності − податки − всі внески. Після житла = net − оренда − комунальні. Покриття = залишок після житла / побутовий кошик. Це не офіційний PPP-індекс.</p><p>${modelEscape(country.tax.residence.text)}</p><p>${modelEscape(country.tax.contributions.text)}</p><button class="cit-link" data-cit-open="${country.code}">Податки та джерела країни →</button></details>
`;
}
function scalesView(advice,state){
 const multiplier=state.ranking==='budget'?1-(state.budgetWeight??15)/100:1;
 return `<p>Фіксовані опори шкали 1–10. Парні бали — між сусідніми опорами; 10 — верхня опора без істотних застережень. Більший бал завжди кращий.</p><p class="cit-n">Поточні оцінки редакційні: шкала пояснює їхній зміст, але не засвідчує повторне калібрування всіх країн. Де бракує доказів, потрібна перевірка; відсутність даних не дорівнює поганому результату. Тест ±1 показує чутливість до суб’єктивності. Ваги — пріоритети, не статистично «правильні» числа.</p>
 ${(advice?.criteria??[]).map(k=>`<details class="cit-model-detail"><summary>${modelEscape(k.title)} · ${(k.weight*multiplier*100).toLocaleString('uk',{maximumFractionDigits:2})}%${k.components?' · з підкатегоріями':''}</summary><p>${modelEscape(k.basis)}</p>${scaleHtml(k)}</details>`).join('')||'<p class="cit-n">Приватні оцінки недоступні; публічне дослідження лишається доступним.</p>'}
 <details class="cit-model-detail" open><summary>Купівельна спроможність · ${state.ranking==='budget'?state.budgetWeight??15:0}%</summary><p>Скільки місячних побутових кошиків покриває net після житла. Лінійна інтерполяція між опорами, межі 1–10.</p><dl class="cit-coverage-scale">${[0,0.5,1,1.5,2,3].map(value=>`<div><dt>${value}×</dt><dd>${purchasingScore(value)} балів</dd></div>`).join('')}</dl><p class="cit-n">1×: поточний побут покрито без запасу. 2×: після того самого кошика лишається ще один. За різного складу кошика порівняння втрачає сенс.</p></details>
 <details class="cit-model-detail"><summary>Методологічна основа</summary><ul><li><a href="https://analysisfunction.civilservice.gov.uk/policy-store/an-introductory-guide-to-mcda/" target="_blank" rel="noopener noreferrer">Government Analysis Function: MCDA</a> — вимоги, шкали, ваги й чутливість.</li><li><a href="https://www.oecd.org/en/publications/handbook-on-constructing-composite-indicators-methodology-and-user-guide_9789264043466-en.html" target="_blank" rel="noopener noreferrer">OECD / JRC: composite indicators</a> — агрегування та стійкість рейтингу.</li></ul><p class="cit-n">Перевірено 22.10.2026. Ці джерела обґрунтовують метод, а не конкретні персональні бали чи ваги.</p></details>`;
}
const rankLabel=rank=>rank.min===rank.max?String(rank.min):`${rank.min}–${rank.max}`;
function stabilityView(catalog,state,advice){
 const result=rankingRobustness(decisionRows(catalog,state,advice),state,advice);
 return `<p class="cit-n">У рейтингу ${result.rows.length} із ${catalog.countries.length} країн. Порівнюються всі країни, що проходять вимоги та мають підсумковий бал; пошук, регіон і короткий список не змінюють тест. Кожне відхилення застосовується окремо; вимоги зафіксовані.</p>
 <div class="cit-card cit-scroll"><table class="cit-model-table cit-stability"><caption class="sr-only">Стійкість рейтингу за сценаріями</caption><thead><tr><th scope="col">Країна</th><th scope="col">${state.ranking==='budget'?'З бюджетом':'Якість життя'}</th><th scope="col">Місце</th><th scope="col">Ваги ±20%</th><th scope="col">Оцінка ±1${state.ranking==='budget'?' / бюджет':''}</th><th scope="col">Топ-3</th></tr></thead><tbody>${result.rows.map(row=>`<tr><th scope="row"><button class="cit-link" data-cit-open="${row.code}">${modelEscape(row.country.name)}</button></th><td>${row.total.toFixed(1)}</td><td>${rankLabel(row.rank)}</td><td>${rankLabel(row.weightRange)}</td><td>${rankLabel(row.scoreRange)}</td><td>${row.stableTop3?'<span class="cit-ok">Стійкий</span>':result.rows.length<4?'Мало кандидатів':'—'}</td></tr>`).join('')||'<tr><td colspan="6" class="cit-empty">Немає кандидатів із повними даними, що проходять вимоги.</td></tr>'}</tbody></table></div>
 <details class="cit-model-detail"><summary>Що перевірено · ${result.weightCases+result.scoreCases+result.budgetCases} сценаріїв</summary><ul><li>Кожна вага ×0,8 і ×1,2, усі ваги повторно нормалізуються до 100% (${result.weightCases}).</li><li>Один батьківський бал однієї країни ±1 у межах 1–10; конкуренти теж змінюються (${result.scoreCases}). ETF і NEAR не додають повторних відхилень.</li>${state.ranking==='budget'?`<li>Для кожної країни окремо: net −10% і житло +10%, кошик незмінний (${result.budgetCases}).</li>`:''}</ul><p>Рахуємо без округлення. Рівність дає діапазон спільних місць. «Стійкий» означає, що найгірше місце, включно з кінцем нічиєї, лишилося в топ-3 серед щонайменше чотирьох кандидатів.</p><p class="cit-n">Це спостережені межі в заданих стрес-тестах, не ймовірність перемоги чи довірчий інтервал. Одночасні зміни кількох припущень можуть дати інший результат. Невизначені пороги перевіряй окремою зміною вимог.</p></details>
 <details class="cit-model-detail"><summary>Поза рейтингом · ${result.excluded.length}</summary><ul>${result.excluded.map(row=>`<li>${modelEscape(row.country.name)} — ${row.gate.status!=='pass'?gateNames[row.gate.status]:row.quality===null?'немає оцінок':'неповний бюджет'}</li>`).join('')||'<li>Усі країни включено.</li>'}</ul></details>`;
}
export function renderDecisionModel(catalog,state,advice){
 const weight=state.budgetWeight??15,section=(part,body)=>`<section class="cit-sec" aria-labelledby="cit-model-${part}"><h3 id="cit-model-${part}">${modelNames[part]}</h3>${body}</section>`;
 return `<div class="cit-model"><div class="cit-model-bar">${rankingSelector(state)}${state.ranking==='budget'?`<label class="cit-model-label">Вага спроможності, %<input type="number" id="cit-budget-weight" min="0" max="30" step="1" data-cit-setting="budgetWeight" value="${weight}"></label><span class="cit-n">${100-weight}% якості життя + ${weight}% спроможності. Без повного сценарію — без підсумкового бала.</span>`:''}</div>
 ${section('budget',budgetView(catalog,state))}${section('scales',scalesView(advice,state))}${section('stability',stabilityView(catalog,state,advice))}</div>`;
}
