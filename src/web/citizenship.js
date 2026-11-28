import {selfTaxEstimate,withTaxScores} from './citizenship-tax.js';
import {budgetScenario,decisionRows,exactQualityScore,formatRatingScore,marketRent,rentInEuro,taxReturnValue,taxRoiWeights} from './citizenship-model.js';
import {budgetMetrics,renderDecisionModel,scaleHtml} from './citizenship-model-ui.js';
import {esc,shortMonths} from './format.js';
// CIT-11–36: shared rankings and requirements across all citizenship views.
const date=value=>{const m=/^(\d{4})-(\d{2})(?:-(\d{2}))?$/u.exec(String(value??''));return m?`${m[3]?`${Number(m[3])} `:''}${shortMonths[Number(m[2])-1]} ${m[1]}`:esc(value);};
const statuses={current:'Чинна',future:'Ухвалена на майбутнє',proposal:'Пропозиція',uncertain:'Потребує уточнення'};
const dualNames={allowed:['Так','ok',0],exception:['Виняток','warn',1],renounce:['Відмова','neg',2]};
const freeKinds={talent:'Talent',self:'Фриланс',nomad:'Nomad'};
const routeNames={employment:'Найм',self:'Самозайнятість',business:'Підприємництво',talent:'Talent',study:'Навчання',nomad:'Nomad'};
const summaryPaths={language:'naturalisation.language',processing:'naturalisation.processing',permanent:'naturalisation.permanentRequired',incomeTax:'tax.employment',selfEmployment:'tax.self',funds:'tax.funds',crypto:'tax.crypto',english:'life.english'};
const labels={'permanent':'Постійний статус','residenceClock':'Початок відліку','absences':'Відсутності та втрата статусу','naturalisation.clock':'Строк до права подання','naturalisation.conditions':'Умови натуралізації','naturalisation.language':'Мова й іспити','naturalisation.permanentRequired':'Чи потрібен ПМП','naturalisation.processing':'Розгляд заяви','naturalisation.fees':'Збори','naturalisation.accelerated':'Прискорені маршрути','dual.host':'Подвійне громадянство','dual.ukraine':'Подвійне громадянство: український бік','tax.residence':'Податкове резидентство','tax.employment':'Найм','tax.self':'Місцева самозайнятість','tax.foreignClients':'Іноземні клієнти / український ФОП','tax.contributions':'Соціальні й медичні внески','tax.administration':'Обов’язкове адміністрування','tax.incentives':'Пільги та обмеження','tax.funds':'ETF, дивіденди й інвестиційні рахунки','tax.crypto':'Продаж і обмін криптоактивів','tax.staking':'Стейкінг та інші rewards','tax.wealthExit':'Майнові податки й переїзд','life.health':'Медицина','life.education':'Освіта англійською','life.english':'Англійська в побуті','life.safety':'Безпека','life.mobility':'Транспорт, клімат і зв’язок','life.career':'Кар’єра','life.economy':'Економіка'};
const langRank={'—':0,'без рівня':1,'A1':1,'A2':2,'базова':2,'A2/B1':2.5,'B1':3,'тест':3.5,'іспит':3.5,'інтерв’ю':3.5,'B2':4,'Test 3':4};
const at=(c,path)=>path.split('.').reduce((o,k)=>o?.[k],c);
const pct=v=>{const s=String(v?.value??''),m=/(\d+(?:\.\d+)?)/u.exec(s);return s.includes('%')&&m?Number(m[1]):500;};
const free=c=>c.routes.filter(r=>r.independentEntry&&!r.sponsor&&freeKinds[r.kind]);
const commonPaths=catalog=>Object.keys(labels).filter(p=>catalog.countries.every(c=>at(c,p)?.text===at(catalog.countries[0],p)?.text));
const tier=score=>score>=8.5?4:score>=6.5?3:score>=4.5?2:score>=2.5?1:0;
// A weighted average compresses the range, so the overall rating has its own steps.
const tierTotal=score=>score>=6?4:score>=5?3:score>=4?2:score>=3?1:0;

function shortCell(v,{note=true,compactTax=false}={}){
 if(!v)return '<span class="cit-q">?</span>';
 const value=v.value===null?'<span class="cit-q">?</span>':`<span class="cit-v${v.status==='uncertain'?' cit-unc':''}">${esc(v.value)}</span>`;
 const parts=v.taxBasis||v.contributions?`<span class="cit-tax-parts"><span>База: ${esc(v.taxBasis??'потребує уточнення')}</span><span>${compactTax?'+ ':'Внески / збори: '}${esc(v.contributions??'потребують уточнення')}</span></span>`:'';
 return value+(v.conditional?'<sup class="cit-cond" title="За умовами">*</sup>':'')+(note&&v.note?` <span class="cit-n">${esc(v.note)}</span>`:'')+(v.yearly?` <span class="cit-yr">${esc(v.yearly)}</span>`:'')+parts;
}
/** Matrix tax cell on one line: headline + short base; the full base, contributions and conditions go to the title. */
export function shortBasis(basis){
 const first=String(basis??'').replaceAll('*','').split(';')[0].trim()
  .replace(/^фіксована база класу$/u,'фікс. база').replace(/^фіксоване місячне пасмо$/u,'фікс. платіж')
  .split(/ \/ | \+ | після /u)[0].replace(/ (?:мінус|−) (?:внески|пільга)$/u,'').trim();
 return first==='прибуток'?'':first;
}
function taxLine(v){
 if(!v)return '<span class="cit-q">?</span>';
 const headline=String(v.value??'').replace(/ в ISA$/u,'').replace(/ пакет$/u,'');
 const value=v.value===null?'<span class="cit-q">?</span>':`<span class="cit-v${v.status==='uncertain'?' cit-unc':''}">${esc(headline)}</span>`;
 return `<span class="cit-line"><span class="cit-lv">${value}</span></span>`;
}
const taxTitle=v=>v?[v.note,v.yearly,v.taxBasis?`База: ${v.taxBasis}`:'',v.contributions?`Внески / збори: ${v.contributions}`:'',v.conditional?'За умовами':''].filter(Boolean).join(' · '):'';
const info=(id,label,body,trigger,hover)=>`<button type="button" class="cit-info${trigger?' cit-score-trigger':''}" popovertarget="${id}" aria-label="${esc(label)}"${hover?` title="${esc(hover)}"`:''}>${trigger??'ⓘ'}</button><div id="${id}" class="cit-pop" popover role="dialog" aria-label="${esc(label)}"><button type="button" class="cit-pop-close" popovertarget="${id}" popovertargetaction="hide" aria-label="Закрити пояснення">×</button>${body}</div>`;
const entryNames={offer:'Потрібен офер',conditions:'За умовами',unconfirmed:'Уточнити вхід'};
const entryOf=(advice,code)=>advice?.entry?.[code]??{status:'unconfirmed',why:'Особисту відповідність умовам дозволу ще не підтверджено.'};
const entryCell=(advice,code,reason=false)=>{const e=entryOf(advice,code);return `<span class="cit-entry cit-entry-${e.status}">${entryNames[e.status]}</span>${reason?` <span class="cit-n">${esc(e.why)}</span>`:''}`;};
// National residence clocks retain their conditions in the table and full views.
const yearsCell=(c,full=false)=>{
 const note=c.naturalisation.clockNote??(c.code==='US'?'Відлік від Green Card':'');
 return c.naturalisation.years===null?'<span class="cit-q">?</span>':`<span class="cit-v">${c.naturalisation.years}</span> <span class="cit-q">р.</span>${note?full?` <span class="cit-n">${esc(note)}</span>`:`<sup class="cit-cond" title="${esc(note)}">*</sup>`:''}`;
};
const dualCell=c=>{const [text,tone]=dualNames[c.dual.policy];return `<span class="cit-v cit-${tone}">${text}</span>`;};
const freeCell=c=>{const r=free(c);return r.length?`<span class="cit-v" title="${esc(r.map(x=>x.name).join(' · '))}">${r.map(x=>freeKinds[x.kind]).join(' · ')}</span>`:'<span class="cit-q">—</span>';};
const rentCell=c=>c.life.cities.map(x=>`<span class="${x.rent?'cit-v':'cit-q'}">${esc(x.rent?.value??'?')}</span> <span class="cit-n">${esc(x.name)}</span>`).join('<br>')||'<span class="cit-q">?</span>';
function tip(c,path,summary){
 const f=path?at(c,path):null,parts=[summary?.taxBasis?taxTitle(summary):summary?.note??'',f?`${f.status!=='current'?`${statuses[f.status]}: `:''}${f.text}`:'',summary?.detail??''].filter(Boolean);
 return parts.length?` title="${esc(parts.join(' · '))}"`:'';
}
const factColumns=[
 {key:'years',label:'Років',group:'Громадянство',title:'Років до права подання за базовим маршрутом; розгляд не входить',fact:'naturalisation.clock',cell:c=>yearsCell(c),sort:c=>c.naturalisation.years??99,ref:()=>'<span class="cit-q">—</span>'},
 {key:'dual',label:'Подвійне',title:'Чи вимагає країна відмови від українського громадянства',fact:'dual.host',cell:dualCell,sort:c=>dualNames[c.dual.policy][2],ref:()=>'<span class="cit-q">—</span>'},
 {key:'lang',label:'Мова',title:'Мовна вимога натуралізації',summary:'language',compact:true,sort:c=>langRank[c.summary.language.value]??9,ref:()=>'<span class="cit-v">рідна</span>'},
 {key:'free',label:'Без роботодавця',group:'Вхід',title:'Самостійні маршрути без роботодавця-спонсора; підприємництво й навчання — на сторінці країни',cell:freeCell,sort:c=>-free(c).length,ref:()=>'<span class="cit-v">ФОП</span>'},
 {key:'pit',label:'Зарплата',group:'Податки',title:'Верхня ставка податку на доходи від найму; без внесків. Місто й надбавки — у підказці клітинки',summary:'incomeTax',compact:true,sort:c=>pct(c.summary.incomeTax)},
 {key:'self',label:'ФОП',title:'≈ — ефективне навантаження за твоїм доходом, разом із внесками; натисни для бази й припущень. Діапазон — альтернативи режиму; бал за верхньою межею.',summary:'selfEmployment'},
 {key:'etf',label:'ETF',title:'Податок на ETF і дивіденди; «щороку» — навіть без продажу. Різні бази й умови не мають спільного числового порядку.',summary:'funds'},
 {key:'crypto',label:'Крипта',title:'Податок на продаж і обмін криптоактивів. Строки володіння, вид діяльності та база різняться; ставки не впорядковують загальне навантаження.',summary:'crypto'},
].map(col=>col.summary?{...col,fact:summaryPaths[col.summary],cell:c=>['self','etf','crypto'].includes(col.key)?taxLine(c.summary[col.summary]):shortCell(c.summary[col.summary],{note:!col.compact})}:col);
// CIT-53: derived tax return («Віддача»), shown only with the personal tax scenario and all four public-service criteria.
const roiLabels={health:'Медицина',family:'Соцзахист і пенсія',education:'Освіта',safety:'Безпека'};
const roiAvailable=advice=>Boolean(advice?.taxScenario)&&Object.keys(roiLabels).every(id=>advice.criteria?.some(k=>k.id===id));
const roiOf=(c,advice)=>roiAvailable(advice)?taxReturnValue(c.code,advice,selfTaxEstimate(c.code,advice.taxScenario)):null;
const roiColumn={key:'taxRoi',label:'Віддача',title:'Віддача податків: медицина, соцзахист, освіта й безпека з поправкою на ефективне навантаження ФОП. Похідний індекс, у «Загалом» не входить.',ref:()=>'<span class="cit-q">—</span>'};
const columnsFor=advice=>roiAvailable(advice)?factColumns.flatMap(col=>col.key==='self'?[col,{...roiColumn,sort:c=>-(roiOf(c,advice)?.score??0)}]:[col]):factColumns;

/** CIT-19: the owner's overall rating is the weighted sum of the private criteria. */
export function overallScore(advice,code){const score=exactQualityScore(advice,code);return score===null?null:Number(formatRatingScore(score));}
const decisionFor=(advice,country,state={})=>decisionRows({countries:[country]},state,advice)[0];
const scoreOf=(advice,code,id)=>advice?.scores[code]?.[id];
const weights=(advice,state={})=>advice.criteria.map(k=>`${k.short} ${(k.weight*(state.ranking==='budget'?100-(state.budgetWeight??15):100)).toLocaleString('uk',{maximumFractionDigits:2})}%`).concat(state.ranking==='budget'?[`Спроможність ${state.budgetWeight??15}%`]:[]).join(' · ');
const ratingColumns=(advice,state={})=>advice?.criteria.length?[
 {key:'total',label:state.ranking==='budget'?'З бюджетом':'Загалом',group:'Рейтинг',title:state.ranking==='budget'?`${100-(state.budgetWeight??15)}% якості життя + ${state.budgetWeight??15}% купівельної спроможності`:`Твій рейтинг якості життя: ${weights(advice,state)}`,rating:'total',sort:c=>-(decisionFor(advice,c,state).total??0)},
 ...(state.ranking==='budget'?[{key:'power',label:'Спроможність',title:'Net після житла / зіставний побутовий кошик; сценарна шкала 1–10',rating:'budget',sort:c=>-(decisionFor(advice,c,state).finance.score??0)}]:[]),
 ...advice.criteria.map(k=>({key:`r-${k.id}`,id:k.id,label:k.short,title:`${k.title}: ${k.basis}`,rating:'criterion',sort:c=>-(scoreOf(advice,c.code,k.id)?.score??0)})),
]:[];
const ratingChip=(value,top=false,decimals=false)=>value==null?'<span class="cit-q">—</span>':`<span class="cit-score cit-t${decimals?tierTotal(value):tier(value)} cit-s${Math.max(1,Math.min(10,Math.round(value)))}${top?' cit-top':''}">${decimals?formatRatingScore(value):Number.isInteger(value)?value:formatRatingScore(value)}</span>`;
// The table's overall rating: the number with a 0–10 scale bar (width in 5% CSS steps; inline styles are blocked by CSP).
const roiTitle=(c,roi)=>`${c.name} · Віддача податків · ${formatRatingScore(roi.score)} / 10`;
const roiChip=roi=>`<span class="cit-roi cit-t${tier(roi.score)}">${formatRatingScore(roi.score)}</span>`;
const roiSummary=(roi,est)=>`Держсервіс ${formatRatingScore(roi.service)} / 10 при ефективному навантаженні ≈${percent(roi.taxRate)} (${eurAmount(est.total)}/рік із бази сценарію).`;
const roiParts=roi=>Object.entries(roiLabels).map(([id,label])=>`${label} ${Math.round(taxRoiWeights[id]*100)}%: ${formatRatingScore(roi.parts[id])}`);
const roiCaveat='Похідний індекс держсервісу на сплачений податок: у «Загалом» окремо не перезважується й не є актуарною віддачею в євро. Покриття тяжких хвороб, зокрема онкології, та інвалідності залежить від статусу резидента й страхової схеми.';
function roiDetails(c,roi,est,catalog,heading=true){
 return `${heading?`<h3>${esc(roiTitle(c,roi))}</h3>`:''}<p>${esc(roiSummary(roi,est))}</p><ul>${roiParts(roi).map(x=>`<li>${esc(x)} / 10</li>`).join('')}</ul><p class="cit-n">Держсервіс ${formatRatingScore(roi.service)} × (1 − ${percent(roi.taxRate)}) = ${roi.raw.toFixed(2)}; опори шкали: 2 → 1, 3 → 3, 4 → 5, 5 → 7, 6 → 9, 7 → 10.</p><p class="cit-n">${roiCaveat}</p>${factHtml(c.family.health,catalog,'Медицина й покриття лікування')}${factHtml(c.family.protection,catalog,'Соцзахист і тривала хвороба')}${factHtml(c.life.safety,catalog,'Безпека')}`;
}
function roiCell(c,advice,catalog,id){
 const roi=roiOf(c,advice);if(!roi)return '<span class="cit-q">—</span>';
 return info(id,roiTitle(c,roi),roiDetails(c,roi,selfTaxEstimate(c.code,advice.taxScenario),catalog),roiChip(roi));
}
const totalCell=value=>value==null?'<span class="cit-q">—</span>':`<span class="cit-total-v cit-t${tierTotal(value)}"><span class="cit-total-n">${formatRatingScore(value)}</span><span class="cit-meter" aria-hidden="true"><span class="cit-w${Math.max(0,Math.min(100,Math.round(value*2)*5))}"></span></span></span>`;

function sourceLink(source){return /^https:\/\//u.test(source?.url??'')?`<li><a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title)}</a> <span class="cit-n">${esc(source.publisher)} · ${date(source.checkedAt)}</span></li>`:'';}
function evidence(f,catalog){
 const sources=f.sources.map(id=>catalog.sources.find(s=>s.id===id)).filter(Boolean);
 return `<div class="cit-evidence"><p class="cit-evidence-head"><span class="cit-status-${esc(f.status)}">${f.assessment?`Оцінка${f.status==='current'?'':` · ${esc(statuses[f.status])}`}`:esc(statuses[f.status])}</span> · джерела: ${sources.length}</p><ul>${sources.map(sourceLink).join('')}</ul></div>`;
}
function factHtml(f,catalog,label){
 if(!f)return '';
 return `<div class="cit-fact">${label?`<h4>${esc(label)}</h4>`:''}<p>${esc(f.text)}</p>${evidence(f,catalog)}</div>`;
}
const percent=value=>`${value.toLocaleString('uk',{maximumFractionDigits:1,minimumFractionDigits:1})}%`;
const eurAmount=value=>value.toLocaleString('uk',{style:'currency',currency:'EUR',maximumFractionDigits:0});
const taxPercent=result=>result.rateLow!==undefined&&Math.round(result.rateLow*10)!==Math.round(result.rate*10)?`≈${percent(result.rateLow).slice(0,-1)}–${percent(result.rate)}`:`≈${percent(result.rate)}`;
const taxBreakdown=result=>`${esc(result.taxLabel)}: ${percent(result.taxRate)} · ${eurAmount(result.tax)}/рік.<br>Соціальні/медичні внески: ${percent(result.socialRate)} · ${eurAmount(result.social)}/рік.${result.extra?`<br>${esc(result.extraLabel)}: ${percent(result.extraRate)} · ${eurAmount(result.extra)}/рік.`:''}`;
function personalTaxDetails(c,advice){
 const scenario=advice?.taxScenario,result=selfTaxEstimate(c.code,scenario);
 if(!result)return '<p class="cit-n">Немає перевіреного розрахунку для цього доходу й режиму; невідомий податок не прирівняно до нуля.</p>';
 const variants=result.alternatives?`<p>${esc(result.rangeReason)}</p>${result.alternatives.map(v=>`<h4>${esc(v.regime)} · ${taxPercent(v)}</h4><p>${taxBreakdown(v)}</p>`).join('')}`:`<h4>${esc(result.regime)} · ${taxPercent(result)}</h4><p>${taxBreakdown(result)}</p>`;
 return `<div class="cit-fact">${variants}<p>${result.alternatives?'Верхня межа':'Разом'}: ${eurAmount(result.total)}/рік із ${eurAmount(scenario.annualIncomeEur)} доходу. Знаменник — повний річний дохід, не верхня податкова смуга.</p><p class="cit-n">База: ${date(scenario.periodStart)} — ${date(scenario.periodEnd)}. ${esc(scenario.source)} Зріз: ${date(scenario.observedAt)}. Повний рік місцевої самозайнятості; фактичні бізнес-витрати в сценарії €0, ПДВ та інвестиції окремо. Це порівняльна оцінка за відомим доходом, не твоя податкова декларація.</p><p>${esc(result.note)}</p><p class="cit-n">Бал податків = 10 − навантаження / 5, округлений до 1–10${result.alternatives?'; для діапазону використано верхню межу':''}; вигоди для сім’ї оцінено окремо.</p><div class="cit-evidence"><p class="cit-evidence-head">Правила розрахунку · перевірено ${date(result.checkedAt??'2026-10-23')}</p><ul>${result.sources.map(x=>`<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a></li>`).join('')}</ul></div></div>`;
}
function personalTaxCell(c,advice,disclosure,more=''){
 const result=selfTaxEstimate(c.code,advice?.taxScenario);
 if(!result)return info(`cit-self-rate-${c.code}`,`ФОП: ${c.name}`,personalTaxDetails(c,advice)+more,'<span class="cit-q">—</span>');
 const hover=`${result.regime}. ${result.rangeReason??''} Податок ${percent(result.taxRate)}, внески ${percent(result.socialRate)}${result.extra?`, ${result.extraLabel} ${percent(result.extraRate)}`:''}. ${result.note}`;
 const value=`<span class="cit-v"${disclosure?'':` title="${esc(hover)}"`}>${taxPercent(result)}</span>`;
 return disclosure?info(`cit-self-rate-${c.code}`,`ФОП: ${c.name} · ${taxPercent(result)} з внесками`,personalTaxDetails(c,advice)+more,value,hover):value;
}
const familyLabels={age:'Вік державної пенсії',pension:'Після 20 страхових років',health:'Медицина',education:'Освіта для дітей',protection:'Соціальний захист'};
const familyScope='20 страхових років — сценарій накопичення прав, не пенсія з 60. Частка повної державної пенсії не є часткою зарплати. Сума залежить від внесків, страхового стажу та майбутніх правил; іноземні періоди зараховуються лише за застосовними угодами. Пенсія роботодавця й власні інвестиції — окремо.';
const familyProtectionHtml=(c,catalog)=>`<p class="cit-n">${familyScope}</p>${['age','pension','protection'].map(key=>factHtml(c.family[key],catalog,`${familyLabels[key]} · ${c.family[key].value}`)).join('')}`;
const criterionBasis=(k,state)=>`<p>${esc(k.basis)}</p><p class="cit-n">Вага в якості життя: ${(k.weight*100).toLocaleString('uk',{maximumFractionDigits:2})}%${state.ranking==='budget'?` · у рейтингу з бюджетом ${(k.weight*(100-(state.budgetWeight??15))).toLocaleString('uk',{maximumFractionDigits:2})}%`:''}</p>`;
function criterionDetails(c,k,advice,catalog,state={}){
 const s=scoreOf(advice,c.code,k.id);
 const parts=k.components?.map(part=>{const v=s?.components?.[part.id];return `<div class="cit-component"><h4>${esc(part.title)} · ${Math.round(part.weight*100)}% категорії</h4><p>${ratingChip(v?.score)} ${esc(v?.why??'Оцінка відсутня')}</p><p class="cit-n">${esc(part.basis)} · ${(k.weight*part.weight*(state.ranking==='budget'?100-(state.budgetWeight??15):100)).toLocaleString('uk',{maximumFractionDigits:2})}% загального рейтингу</p></div>`;}).join('')??'';
 const facts={passport:()=>factHtml(c.naturalisation.clock,catalog,'Строк і умови')+factHtml(c.naturalisation.language,catalog,'Мова')+factHtml(c.naturalisation.permanentRequired,catalog,'Постійний статус'),career:()=>factHtml(c.life.career,catalog,'Кар’єра'),english:()=>factWithSummary(c,'life.english',catalog,'Англійська в побуті'),mobility:()=>factHtml(c.life.mobility,catalog,'Мобільність'),family:()=>familyProtectionHtml(c,catalog),health:()=>factHtml(c.life.health,catalog,'Медицина'),education:()=>factHtml(c.family.education,catalog,'Освіта'),sea:()=>factHtml(c.life.place.climate,catalog,'Клімат')+factHtml(c.life.place.sea,catalog,'Море')+factHtml(c.life.place.air,catalog,'Повітря'),tax:()=>personalTaxDetails(c,advice)+['tax.self','tax.contributions','tax.incentives'].map(p=>factWithSummary(c,p,catalog)).join(''),culture:()=>factHtml(c.life.place.culture,catalog,'Культура'),city:()=>factHtml(c.life.place.urban,catalog,'Велике місто'),safety:()=>factHtml(c.life.safety,catalog,'Злочинність і район')+factHtml(c.life.integration,catalog,'Міграція та інтеграція'),invest:()=>['tax.funds','tax.crypto','tax.staking'].map(p=>factWithSummary(c,p,catalog)).join('')};
 return `${criterionBasis(k,state)}<p>Оцінка: ${esc(s?.why??'—')}</p><div class="cit-model-detail"><h4 class="cit-model-title">Шкала 1–10 · редакційна оцінка</h4>${scaleHtml(k)}<p class="cit-n">Парні бали — між опорами; 10 — верхня опора без істотних застережень. Перевірка ±1 доступна в моделі. Шкала не засвідчує повторне калібрування старих оцінок.</p></div>${parts}${facts[k.id]?.()??''}`;
}
/** A researched short value (CIT-14/18) is shown with its own evidence next to the prose fact. */
function factWithSummary(c,path,catalog,label=labels[path]){
 const key=Object.keys(summaryPaths).find(k=>summaryPaths[k]===path),v=key?c.summary[key]:null;
 return factHtml(at(c,path),catalog,label)+(v?.detail?factHtml({text:v.detail,sources:v.sources,status:v.status},catalog,label?`${label} · уточнення`:'Уточнення'):'');
}

/** The active sort key: the overall rating by default, years without private advice (CIT-16/19). */
export function citizenshipSortKey(state,advice){
 const keys=new Set(['name',...columnsFor(advice).filter(c=>c.sort).map(c=>c.key),...ratingColumns(advice,state).map(c=>c.key)]);
 return keys.has(state.sort)?state.sort:advice?.criteria.length?'total':'years';
}
export function sortCitizenshipCountries(list,state,advice=null){
 const key=citizenshipSortKey(state,advice),col=[...ratingColumns(advice,state),...columnsFor(advice)].find(c=>c.key===key);
 const roi=key==='taxRoi'?new Map(list.map(c=>[c.code,roiOf(c,advice)?.score??null])):null;
 const records=new Map(decisionRows({countries:list},state,advice).map(row=>[row.code,row])),gateOrder={pass:0,unknown:1,fail:2};
 return [...list].sort((a,b)=>{
  if(key==='total'||key==='power'){
   const ra=records.get(a.code),rb=records.get(b.code),gates=gateOrder[ra.gate.status]-gateOrder[rb.gate.status];
   if(gates)return gates;
   const av=key==='total'?ra.total:ra.finance.score??null,bv=key==='total'?rb.total:rb.finance.score??null;
   if(av===null||bv===null){if(av!==bv)return av===null?1:-1;}
   else if(Math.abs(av-bv)>1e-9)return (bv-av)*state.dir;
  }else{
   if(key.startsWith('r-')||roi){
    // Missing ratings and missing tax returns stay last in either direction.
    const id=key.slice(2),av=roi?roi.get(a.code):scoreOf(advice,a.code,id)?.score,bv=roi?roi.get(b.code):scoreOf(advice,b.code,id)?.score;
    if(av==null||bv==null){if(av!==bv)return av==null?1:-1;}
   }
   const order=col?(col.sort(a)-col.sort(b))*state.dir:a.name.localeCompare(b.name,'uk')*state.dir;if(order)return order;
  }
  return dualNames[a.dual.policy][2]-dualNames[b.dual.policy][2]||a.name.localeCompare(b.name,'uk');
 });
}

function referenceRow(catalog,cols,advice){
 const r=catalog.reference;if(!r)return '';
 const keyOf={pit:'incomeTax',self:'selfEmployment',etf:'funds',crypto:'crypto',en:'english'};
 return `<tr class="cit-ref"><td><div class="cit-cty"><span class="cit-refname"><span class="cit-name"${r.rent?` title="${esc(`Оренда 1к у центрі: ${r.rent.city} ${r.rent.value} · Numbeo · ${r.rent.observedAt}`)}"`:''}>${esc(r.name)}</span>${r.rent?info('cit-ref-rent','Україна: оренда',`<p>${esc(r.rent.city)} · ${esc(r.rent.value)} · ${date(r.rent.observedAt)}</p><ul>${r.rent.sources.map(id=>sourceLink(catalog.sources.find(s=>s.id===id))).join('')}</ul>`):''}</span> <span class="cit-n">для порівняння</span></div></td>${cols.map((k,i)=>{
  const gs=k.group&&!k.rating||i===0?' cit-gs':'';
  if(k.rating)return `<td class="cit-rc${gs}"><span class="cit-q">—</span></td>`;
  if(k.key==='self'&&advice?.taxScenario)return `<td class="cit-taxc cit-tax-self">${personalTaxCell(r,advice,true)}</td>`;
  if(k.ref)return `<td class="${gs.trim()}">${k.ref()}</td>`;
  // The baseline uses the same one-line cells; components and dated evidence open behind its ⓘ.
  const v=r.summary[keyOf[k.key]],tax=['self','etf','crypto'].includes(k.key);return `<td class="${gs.trim()}${tax?` cit-taxc cit-tax-${k.key}`:''}"${v?` title="${esc(taxTitle(v))}"`:''}>${k.key==='self'?`<span class="cit-line"><span class="cit-v">6%</span></span>`:tax?taxLine(v):shortCell(v,{note:false})}${v?info(`cit-ref-${k.key}`,`Україна: ${k.label}`,`<p>${esc(v.detail??v.note??'')}</p>${v.taxBasis?`<p>${esc(taxTitle(v))}</p>`:''}${evidence(v,catalog)}`):''}</td>`;
 }).join('')}</tr>`;
}
function table(catalog,state,advice){
 const cols=[...ratingColumns(advice,state),...columnsFor(advice)];
 const list=sortCitizenshipCountries(catalog.countries,state,advice),key=citizenshipSortKey(state,advice);
 const decisions=new Map(decisionRows(catalog,state,advice).map(row=>[row.code,row]));
 const eligible=catalog.countries.filter(c=>decisions.get(c.code).gate.status==='pass');
 const top=Object.fromEntries(cols.filter(c=>c.rating).map(c=>[c.key,Math.max(...eligible.map(x=>c.rating==='total'?decisions.get(x.code).total??-Infinity:c.rating==='budget'?decisions.get(x.code).finance.score??-Infinity:scoreOf(advice,x.code,c.id)?.score??-Infinity))]));
 const groups=[];for(const c of cols){if(c.group)groups.push({label:c.group,span:1,rating:Boolean(c.rating)});else groups[groups.length-1].span++;}
 const used=advice?[...new Set(advice.criteria.flatMap(k=>k.uses))].map(i=>advice.profile[i]?.text).filter(Boolean):[];
 const best=k=>k.startsWith('r-')||k==='total'||k==='power'||k==='taxRoi';
 const sortAttr=k=>key===k?` aria-sort="${(state.dir>0)!==best(k)?'ascending':'descending'}"`:'';
 const cell=(c,k,i)=>{
  const result=decisions.get(c.code),passes=result.gate.status==='pass';
  if(k.rating==='total'){const v=result.total;return `<td class="cit-rc cit-gs cit-total${passes&&v===top.total?' cit-total-top':''}">${totalCell(v)}</td>`;}
  if(k.rating==='budget')return `<td class="cit-rc">${info(`cit-power-${c.code}`,`Купівельна спроможність: ${c.name}`,`${budgetMetrics(result.finance)}<button type="button" class="cit-link" data-cit-budget-country="${c.code}">Редагувати сценарій</button>`,ratingChip(result.finance.score,passes&&result.finance.score===top.power,true))}</td>`;
  if(k.rating){const s=scoreOf(advice,c.code,k.id),criterion=advice.criteria.find(x=>x.id===k.id),chip=ratingChip(s?.score,passes&&s?.score===top[k.key]);return `<td class="cit-rc${i===0?' cit-gs':''}"${s?` title="${esc(s.why)}"`:''}>${info(`cit-${k.id}-${c.code}`,`${criterion.title}: ${c.name} · ${s?.score??'—'} із 10`,`<h3>${esc(c.name)} · ${esc(criterion.title)}</h3>${criterionDetails(c,criterion,advice,catalog,state)}`,chip)}</td>`;}
  if(k.key==='taxRoi')return `<td class="cit-roic">${roiCell(c,advice,catalog,`cit-tax_roi-${c.code}`)}</td>`;
  if(k.key==='self'&&advice?.taxScenario)return `<td class="cit-taxc cit-tax-self">${personalTaxCell(c,advice,true,selfTaxEstimate(c.code,advice.taxScenario)?'':factWithSummary(c,'tax.self',catalog,'Самозайнятість'))}</td>`;
  return `<td class="${k.group?'cit-gs':''}${['self','etf','crypto'].includes(k.key)?` cit-taxc cit-tax-${k.key}`:''}"${k.fact?tip(c,k.fact,k.summary?c.summary[k.summary]:null):''}>${k.cell(c)}</td>`;
 };
 const rows=list.map((c,i)=>`<tr class="cit-row" data-cit-row="${c.code}"><td><div class="cit-cty"><span class="cit-rank" aria-hidden="true">${advice&&decisions.get(c.code).total===null?'—':i+1}</span><div><span class="cit-nm"><button type="button" class="cit-name" id="cit-open-${c.code}" data-cit-open="${c.code}"${c.code==='GB'?` aria-label="${esc(c.name)}"`:''}>${esc(c.code==='GB'?'Британія':c.name)}</button></span>${advice?entryCell(advice,c.code):''}</div></div></td>${cols.map((k,i)=>cell(c,k,i)).join('')}</tr>`).join('');
 const ratingInfo=advice?`<p>${esc(weights(advice,state))}</p><p>Бали — редакційна оцінка відповідності пріоритетам, не фінансовий розрахунок повернення податків.</p>${advice.criteria.map(k=>`<p><strong>${esc(k.title)}</strong><br>${esc(k.basis)}${k.components?`<br>${k.components.map(p=>`${esc(p.title)} ${Math.round(p.weight*100)}% категорії`).join(' · ')}`:''}</p>`).join('')}${used.length?`<p><strong>Враховано</strong></p><ul>${used.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}`:'';
 return `<div class="cit-card"><div class="cit-scroll" role="region" aria-label="Країни" tabindex="0"><table class="cit-m" data-cit-active-sort="${key}"><colgroup><col class="cit-col-name">${cols.map(c=>`<col class="cit-col-${esc(c.key)}">`).join('')}</colgroup><caption class="sr-only">Країни: рейтинг, громадянство, вхід, податки, англійська</caption><thead><tr class="cit-grp"><th rowspan="2" scope="col"${sortAttr('name')}><button type="button" class="cit-sort" id="cit-sort-name" data-cit-sort="name"><span>Країна</span></button></th>${groups.map(g=>`<th colspan="${g.span}" scope="colgroup" class="cit-gs">${g.label}${g.rating?` ${info('cit-rating-method','Ваги, критерії та контекст',ratingInfo)}`:''}</th>`).join('')}</tr>
 <tr>${cols.map(c=>`<th scope="col" class="${c.group?'cit-gs':''}${c.rating?' cit-rh':''}"${sortAttr(c.key)}>${c.sort?`<button type="button" class="cit-sort" id="cit-sort-${c.key}" data-cit-sort="${c.key}" title="${esc(c.title)}"><span>${esc(c.label).replace('Мобільність','Мобіль&shy;ність')}</span></button>`:`<span class="cit-th-label">${esc(c.label)} ${info(`cit-tax-${c.key}`,`${c.label}: умови порівняння`,`<p>${esc(c.title)}</p>`)}</span>`}</th>`).join('')}</tr></thead>
 <tbody>${rows}${referenceRow(catalog,cols,advice)}</tbody></table></div></div>`;
}

const cityRest=text=>text.split('Numbeo. ')[1]??'';
function countryPage(catalog,state,advice){
 const c=catalog.countries.find(x=>x.code===state.country)??catalog.countries[0],common=commonPaths(catalog),mine=Boolean(advice);
 const f=(path,label)=>factWithSummary(c,path,catalog,label);
 const key=(label,html,path,summary)=>`<div class="cit-key"${path?tip(c,path,summary):''}><span class="cit-key-l">${label}</span><span class="cit-key-v">${html}</span></div>`;
 const step=(n,title,body)=>`<li class="cit-step"><span class="cit-step-n" aria-hidden="true">${n}</span><div class="cit-step-b"><h4>${title}</h4>${body}</div></li>`;
 const freeRoutes=free(c),employer=c.routes.filter(r=>r.kind==='employment'),others=c.routes.filter(r=>!freeRoutes.includes(r)&&r.kind!=='employment');
 const route=r=>`<div class="cit-route">${factHtml(r.entry,catalog,`${routeNames[r.kind]} · ${!r.independentEntry?'не окремий вхід':r.sponsor?'потрібен роботодавець':'без спонсора'}`)}<div class="cit-next"><h5 class="cit-next-title">Робота, продовження, постійний статус</h5>${factHtml(r.work,catalog,'Робота')}${factHtml(r.renewal,catalog,'Продовження')}${factHtml(r.settlement,catalog,'Шлях до постійного статусу')}</div></div>`;
 const taxCard=(title,summary,paths)=>summary==='selfEmployment'&&advice?.taxScenario?`<article class="cit-tax"><h4>${title}</h4><div class="cit-tax-v">${personalTaxCell(c,advice,true,paths.map(p=>f(p,'')).join(''))}</div></article>`:`<article class="cit-tax"><h4>${title}</h4><div class="cit-tax-v">${shortCell(c.summary[summary])}</div>${paths.map(p=>f(p,'')).join('')}</article>`;
 const future=catalog.shared.filter(s=>s.countries?.includes(c.code)).map(s=>factHtml(s.fact,catalog,s.title)).join('');
 const restTax=['tax.residence','tax.contributions','tax.incentives','tax.wealthExit'].filter(p=>!common.includes(p));
 const decision=decisionFor(advice,c,state),total=decision.total,roi=roiOf(c,advice);
 const roiCard=roi?`<article class="cit-tax cit-tax-roi"><h4>Віддача податків</h4><div class="cit-tax-v">${info(`cit-country-tax_roi-${c.code}`,roiTitle(c,roi),roiDetails(c,roi,selfTaxEstimate(c.code,advice.taxScenario),catalog),roiChip(roi))} <span class="cit-n">/ 10</span></div><p>${esc(roiSummary(roi,selfTaxEstimate(c.code,advice.taxScenario)))}</p><p class="cit-n">${esc(roiParts(roi).join(' · '))}</p><p class="cit-n">${roiCaveat}</p></article>`:'';
 const ratings=mine&&advice.scores[c.code]?`<div class="cit-ratings"><div class="cit-rating cit-rating-total cit-t${tierTotal(total??0)}" title="${esc(weights(advice,state))}"><span class="cit-rating-l">${state.ranking==='budget'?'З бюджетом':'Загалом для тебе'} ${info('cit-country-weights','Ваги рейтингу',`<p>${esc(weights(advice,state))}</p>`)}</span><span class="cit-rating-s">${total===null?'—':formatRatingScore(total)}<span class="cit-n">/10</span></span></div>${advice.criteria.map(k=>{const s=scoreOf(advice,c.code,k.id);return `<div class="cit-rating cit-t${tier(s?.score??0)}" title="${esc(k.basis)}"><span class="cit-rating-l">${esc(k.title)} ${info(`cit-country-${k.id}`,k.title,criterionDetails(c,k,advice,catalog,state))}</span><span class="cit-rating-s">${s?.score==null?'—':Number.isInteger(s.score)?s.score:formatRatingScore(s.score)}<span class="cit-n">/10</span></span><span class="cit-rating-w">${esc(s?.why??'')}</span></div>`;}).join('')}</div>`:'';
 return `<div class="cit-page">
 <div class="cit-page-top"><button type="button" class="cit-link" id="cit-back" data-cit-back>← Усі країни</button><select id="cit-country-select" aria-label="Країна" data-cit-country-select>${[...catalog.countries].sort((a,b)=>a.name.localeCompare(b.name,'uk')).map(x=>`<option value="${x.code}" ${x.code===c.code?'selected':''}>${esc(x.name)}</option>`).join('')}</select></div>
 <header class="cit-hero"><h2 id="cit-page-title" tabindex="-1">${esc(c.name)}</h2><p class="cit-verdict">${esc(advice?.notes[c.code]??c.fit)}</p></header>
 ${ratings}
 ${state.ranking==='budget'?budgetMetrics(decision.finance):''}<p><button type="button" class="cit-link" data-cit-budget-country="${c.code}">Бюджетний сценарій →</button></p>
 <div class="cit-keys">${key('Паспорт',yearsCell(c,true),'naturalisation.clock')}${key('Подвійне',dualCell(c),'dual.host')}${key('Мова',shortCell(c.summary.language),summaryPaths.language,c.summary.language)}${key('Потрібен ПМП',shortCell(c.summary.permanent),summaryPaths.permanent,c.summary.permanent)}${key('Розгляд',shortCell(c.summary.processing),summaryPaths.processing,c.summary.processing)}${mine?key('Вхід',entryCell(advice,c.code,true)):key('Без роботодавця',freeCell(c))}${key('Англійська',shortCell(c.summary.english),summaryPaths.english,c.summary.english)}${key('Оренда 1к, центр',rentCell(c))}</div>
 <section class="cit-sec" aria-labelledby="cit-h-path"><h3 id="cit-h-path">${mine?'Твій шлях':'Шлях'}</h3><ol class="cit-steps">
  ${step(1,'Вхід',`${freeRoutes.length?`<p class="cit-sub">${mine?'Без роботодавця — з твоїм американським клієнтом':'Без роботодавця'}</p>${freeRoutes.map(route).join('')}`:'<p class="cit-sub">Без роботодавця — лише бізнес-маршрут</p>'}${employer.length?`<p class="cit-sub">З офером</p>${employer.map(route).join('')}`:''}${others.length?`<div class="cit-next"><h5 class="cit-next-title">Інші маршрути: ${others.map(r=>esc(routeNames[r.kind])).join(', ')}</h5>${others.map(route).join('')}</div>`:''}`)}
  ${step(2,'Постійний статус',`${f('permanent','')}${f('residenceClock','Початок відліку')}<div class="cit-next"><h5 class="cit-next-title">Відсутності та втрата статусу</h5>${f('absences','')}</div>`)}
  ${step(3,`Паспорт · ${yearsCell(c,true)}`,`${f('naturalisation.clock','')}${f('dual.host','Українське громадянство')}${f('naturalisation.language','Мова й іспити')}<div class="cit-next"><h5 class="cit-next-title">Умови, розгляд, збори, прискорені маршрути</h5>${['naturalisation.conditions','naturalisation.permanentRequired','naturalisation.processing','naturalisation.fees','naturalisation.accelerated'].map(p=>f(p)).join('')}</div>`)}
 </ol></section>
 <section class="cit-sec" aria-labelledby="cit-h-tax"><h3 id="cit-h-tax">${mine?'Твої податки':'Податки'}</h3><div class="cit-taxes">
  ${taxCard(mine?'Твій ФОП → тут':'Самозайнятість','selfEmployment',['tax.self'])}${taxCard('Зарплата','incomeTax',['tax.employment'])}${taxCard(mine?'ETF на S&P 500':'ETF','funds',['tax.funds'])}${taxCard(mine?'NEAR і крипта':'Крипта','crypto',['tax.crypto','tax.staking'])}
 </div>${roiCard}${restTax.length?`<div class="cit-next"><h5 class="cit-next-title">Резидентство, внески, пільги, майнові податки й переїзд</h5><div class="cit-facts">${restTax.map(p=>f(p)).join('')}</div></div>`:''}</section>
 <section class="cit-sec" aria-labelledby="cit-h-family"><h3 id="cit-h-family">Пенсія та соціальний захист</h3><div class="cit-facts">${familyProtectionHtml(c,catalog)}</div></section>
 <section class="cit-sec"><h3>Медицина</h3>${factHtml(c.family.health,catalog,'')}</section>
 <section class="cit-sec"><h3>Освіта</h3>${factHtml(c.family.education,catalog,'')}</section>
 <section class="cit-sec" aria-labelledby="cit-h-cities"><h3 id="cit-h-cities">Міста</h3><div class="cit-cities">${c.life.cities.map(x=>`<article class="cit-city"><h4>${esc(x.name)}</h4><div class="cit-city-rent">${x.rent?`<span class="cit-v">${esc(x.rent.value)}</span> <span class="cit-n">1к, центр · Numbeo · ${date(x.rent.observedAt)}</span>`:'<span class="cit-q">Оренда: ?</span>'}</div>${cityRest(x.housing.text)||!x.rent?`<p>${esc(x.rent?cityRest(x.housing.text):x.housing.text)}</p>`:''}<p>${esc(x.character.text)}</p>${evidence({...x.housing,sources:[...new Set([...x.housing.sources,...x.character.sources])]},catalog)}${x.localTax?factHtml(x.localTax,catalog,'Місцеві податки'):''}</article>`).join('')}</div></section>
 <section class="cit-sec" aria-labelledby="cit-h-life"><h3 id="cit-h-life">Життя</h3><div class="cit-facts">${['life.career','life.english','life.economy'].map(p=>f(p)).join('')}${factHtml(c.life.place.climate,catalog,'Клімат')}${factHtml(c.life.place.sea,catalog,'Море')}${factHtml(c.life.place.culture,catalog,'Культура')}${factHtml(c.life.place.air,catalog,'Повітря')}${factHtml(c.life.place.urban,catalog,'Велике місто')}${factHtml(c.life.safety,catalog,'Безпека')}${factHtml(c.life.integration,catalog,'Міграція та інтеграція')}</div></section>
 <section class="cit-sec cit-first" aria-labelledby="cit-h-first"><h3 id="cit-h-first">Перший крок</h3><p class="cit-first-step">${esc(c.entryGate)}</p><p class="cit-n">Компроміс: ${esc(c.tradeoff)}</p></section>
 ${future?`<section class="cit-sec" aria-labelledby="cit-h-future"><h3 id="cit-h-future">Майбутні зміни</h3><div class="cit-facts">${future}</div></section>`:''}
 </div>`;
}

const morePaths=['permanent','residenceClock','absences','naturalisation.conditions','naturalisation.fees','naturalisation.accelerated','tax.residence','tax.contributions','tax.incentives','tax.staking','tax.wealthExit','life.safety','life.mobility','life.career','life.economy'];
const compareGroups=(advice,state)=>[
 ...(advice?[{title:'Рейтинг',rows:[{id:'total',label:state.ranking==='budget'?'З бюджетом':'Загалом',cell:c=>ratingChip(decisionFor(advice,c,state).total,false,true)},...(state.ranking==='budget'?[{id:'power',label:'Купівельна спроможність',cell:c=>ratingChip(decisionFor(advice,c,state).finance.score,false,true),more:c=>`${budgetMetrics(decisionFor(advice,c,state).finance)}<button type="button" class="cit-link" data-cit-budget-country="${c.code}">Редагувати сценарій</button>`}]:[]),...advice.criteria.map(k=>({id:`r-${k.id}`,label:k.title,more:(c,catalog)=>criterionDetails(c,k,advice,catalog,state),cell:c=>{const s=scoreOf(advice,c.code,k.id);return `${ratingChip(s?.score)}${s?` <span class="cit-n">${esc(s.why)}</span>`:''}`;}}))]}]:[]),
 {title:'Оцінка',rows:[{id:'fit',label:'Підходить',cell:c=>esc(c.fit)},{id:'tradeoff',label:'Компроміс',cell:c=>esc(c.tradeoff)}]},
 {title:'Вхід',rows:[...(advice?[{id:'entry',label:'Умови входу',cell:c=>entryCell(advice,c.code,true)}]:[]),{id:'entryGate',label:'Перший крок',cell:c=>esc(c.entryGate)},{id:'free',label:'Без роботодавця',cell:freeCell,more:(c,catalog)=>free(c).map(r=>factHtml(r.entry,catalog,routeNames[r.kind])).join('')}]},
 {title:'Громадянство',rows:[{id:'years',label:'Паспорт',cell:c=>yearsCell(c,true),fact:'naturalisation.clock'},{id:'dual',label:'Подвійне',cell:dualCell,fact:'dual.host'},{id:'permanent',label:'Потрібен ПМП',cell:c=>shortCell(c.summary.permanent),fact:summaryPaths.permanent},{id:'lang',label:'Мова',cell:c=>shortCell(c.summary.language),fact:summaryPaths.language},{id:'processing',label:'Розгляд заяви',cell:c=>shortCell(c.summary.processing),fact:summaryPaths.processing}]},
 {title:'Податки',rows:[{id:'pit',label:'Зарплата, верхня ставка',cell:c=>shortCell(c.summary.incomeTax),fact:summaryPaths.incomeTax},{id:'self',label:'ФОП · ефективне навантаження',cell:c=>advice?.taxScenario?personalTaxCell(c,advice,false):shortCell(c.summary.selfEmployment,{note:false}),more:(c,catalog)=>personalTaxDetails(c,advice)+factWithSummary(c,summaryPaths.selfEmployment,catalog,'')},...(roiAvailable(advice)?[{id:'tax-roi',label:'Віддача податків',cell:c=>{const roi=roiOf(c,advice);return roi?`${roiChip(roi)} <span class="cit-n">Держсервіс ${formatRatingScore(roi.service)} / 10 · ≈${percent(roi.taxRate)}</span>`:'<span class="cit-q">—</span>';},more:(c,catalog)=>{const roi=roiOf(c,advice);return roi?roiDetails(c,roi,selfTaxEstimate(c.code,advice.taxScenario),catalog,false):'<p class="cit-n">Немає повних оцінок держсервісу або перевіреного податкового розрахунку; невідоме не прирівняно до нуля.</p>';}}]:[]),{id:'etf',label:'ETF',cell:c=>shortCell(c.summary.funds),fact:summaryPaths.funds},{id:'crypto',label:'Крипта',cell:c=>shortCell(c.summary.crypto),fact:summaryPaths.crypto}]},
 {title:`Користь для сім’ї ${info('cit-family-scope','Як читати пенсійні права',`<p>${familyScope}</p>`)}`,rows:Object.entries(familyLabels).map(([key,label])=>({id:`family-${key}`,label,cell:c=>shortCell(c.family[key]),more:(c,catalog)=>factHtml(c.family[key],catalog,'')}))},
 {title:'Життя',rows:[{id:'culture',label:'Культура',cell:c=>esc(c.life.place.city),more:(c,catalog)=>factHtml(c.life.place.culture,catalog,'')},{id:'sea',label:'Клімат',cell:c=>esc(c.life.place.city),more:(c,catalog)=>factHtml(c.life.place.climate,catalog,'')+factHtml(c.life.place.sea,catalog,'Море')+factHtml(c.life.place.air,catalog,'Повітря')},{id:'city',label:'Велике місто',cell:c=>esc(c.life.place.city),more:(c,catalog)=>factHtml(c.life.place.urban,catalog,'')},{id:'safety',label:'Безпека',cell:c=>esc(c.life.place.city),more:(c,catalog)=>factHtml(c.life.safety,catalog,'')+factHtml(c.life.integration,catalog,'Міграція та інтеграція')},{id:'en',label:'Англійська',cell:c=>shortCell(c.summary.english),fact:summaryPaths.english},{id:'rent',label:'Оренда 1к, центр',cell:rentCell,more:(c,catalog)=>c.life.cities.map(x=>factHtml(x.housing,catalog,x.name)).join('')}]},
];
// Owner, 2026-10-22: no tab strips. The table is home; comparison and settings are pages with one way back.
const pageTop=(id,title,extra='')=>`<div class="cit-page-top"><button type="button" class="cit-link" id="cit-back" data-cit-back>← Усі країни</button>${extra}</div><header class="cit-hero"><h2 id="${id}" tabindex="-1">${title}</h2></header>`;
function compare(catalog,state,advice){
 const cs=state.compare.map(code=>catalog.countries.find(c=>c.code===code)).filter(Boolean),n=cs.length,common=commonPaths(catalog);
 const options=selected=>[...catalog.countries].sort((a,b)=>a.name.localeCompare(b.name,'uk')).map(c=>`<option value="${c.code}" ${c.code===selected?'selected':''} ${c.code!==selected&&state.compare.includes(c.code)?'disabled':''}>${esc(c.name)}</option>`).join('');
 const row=(id,label,cells,more,facts)=>{
  const same=cells.every(x=>x===cells[0])&&(!more||more.every(x=>x===more[0]))&&(!facts||facts.every(x=>x===facts[0]));if(same&&state.diff)return '';
  const open=state.open.includes(id),toggle=more?`<button type="button" class="cit-xrow" id="cit-x-${id.replaceAll('.','-')}" data-cit-xrow="${id}" aria-expanded="${open}"><span class="cit-chev" aria-hidden="true"></span>${esc(label)}</button>`:esc(label);
  const body=same?`<td colspan="${n}">${cells[0]}${more&&open?`<div class="cit-prose">${more[0]}</div>`:''}</td>`:cells.map((x,i)=>`<td>${x}${more&&open?`<div class="cit-prose">${more[i]}</div>`:''}</td>`).join('');
  return `<tr class="${same?'cit-same':''}${open?' cit-open':''}"><th scope="row">${toggle}</th>${body}</tr>`;
 };
 const groups=compareGroups(advice,state).map(g=>{
  const body=g.rows.map(r=>{
   const summary=Object.keys(summaryPaths).find(k=>summaryPaths[k]===r.fact);
   return row(r.id,r.label,cs.map(r.cell),r.more?cs.map(c=>r.more(c,catalog)):r.fact?cs.map(c=>factWithSummary(c,r.fact,catalog,'')):null,r.fact?cs.map(c=>JSON.stringify([at(c,r.fact),summary?c.summary[summary]:null])):null);
  }).join('');
  return body?`<tbody><tr class="cit-g"><th scope="rowgroup" colspan="${n+1}">${g.title}</th></tr>${body}</tbody>`:'';
 }).join('');
 const moreRows=morePaths.filter(p=>!common.includes(p)).map(p=>row(p,labels[p],cs.map(c=>`<div class="cit-clamp">${esc(at(c,p)?.text??'—')}</div>`),cs.map(c=>at(c,p)?evidence(at(c,p),catalog):''))).join('');
 return `${pageTop('cit-compare-title','Порівняння',`<label class="cit-chk"><input type="checkbox" id="cit-diff" data-cit-flag="diff" ${state.diff?'checked':''}>Лише відмінності</label>`)}
 <div class="cit-card"><div class="cit-scroll" role="region" aria-label="Країни поруч" tabindex="0"><table class="cit-c cit-c${n}"><colgroup><col class="cit-lab">${cs.map(()=>'<col>').join('')}</colgroup>
 <thead><tr><th scope="col">${n<4?'<button type="button" class="cit-link" id="cit-add" data-cit-add>+ Країна</button>':''}</th>${cs.map((c,i)=>`<th scope="col"><div class="cit-slot"><select id="cit-compare-${i}" aria-label="Країна ${i+1}" data-cit-compare="${i}">${options(c.code)}</select><button type="button" class="cit-x" id="cit-page-${c.code}" data-cit-open="${c.code}" title="Сторінка країни" aria-label="Сторінка країни: ${esc(c.name)}">→</button>${n>2?`<button type="button" class="cit-x" id="cit-remove-${i}" data-cit-remove="${i}" aria-label="Прибрати: ${esc(c.name)}">×</button>`:''}</div></th>`).join('')}</tr></thead>
 ${groups}${moreRows?`<tbody class="cit-more"><tr class="cit-g"><th scope="rowgroup" colspan="${n+1}"><button type="button" class="cit-xrow" id="cit-more" data-cit-more aria-expanded="${state.more}"><span class="cit-chev" aria-hidden="true"></span>Інші факти</button></th></tr>${state.more?moreRows:''}</tbody>`:''}</table></div></div>`;
}

// CIT-49: no control can clear a filter or requirement, so values in an old link are ignored.
const noFilters={search:'',region:'',cand:false,dual:false,free:false,gateStatus:'all',maxYears:0,minCity:0,minSafety:0,minHealth:0,minEducation:0,route:'',noSponsor:false,hostDual:false,filters:false};
export function renderCitizenship(catalog,input,error=false,advice=null){
 const state={...input,...noFilters};
 advice=withTaxScores(advice);
 const heading='<div class="head"><h1 tabindex="-1">Громадянство</h1></div>';
 if(error)return `${heading}<section class="citizenship"><p role="alert">Не вдалося завантажити дослідження.</p><button type="button" class="chip" data-cit-retry>Спробувати ще раз</button></section>`;
 if(!catalog)return `${heading}<section class="citizenship" aria-busy="true"><p role="status">Завантаження дослідження…</p></section>`;
 if(state.view==='country')return `${heading}<section class="citizenship" data-public-research>${countryPage(catalog,state,advice)}</section>`;
 const body=state.view==='model'?`<div class="cit-page">${pageTop('cit-model-title','Налаштування рейтингу')}${renderDecisionModel(catalog,state,advice)}</div>`:state.view==='compare'?`<div class="cit-page">${compare(catalog,state,advice)}</div>`:`<div class="cit-home">${table(catalog,state,advice)}</div>`;
 return `${heading}<section class="citizenship" data-public-research>${body}</section>`;
}
/** No horizontal scroller (owner, 2026-10-23): a table wider than its card scales down as a whole to fit, keeping its
    columns and headers; below 70 % (tablets) the card scrolls instead. Only a width change refits, so height can't loop. */
export function fitCitizenshipTables(root){
 for(const box of root.querySelectorAll('.cit-scroll')){
  const table=box.querySelector('table');if(!table)continue;
  table.style.zoom='';
  const natural=table.getBoundingClientRect().width,room=box.clientWidth,scale=natural>room&&room>0?room/natural:1;
  const roiWidth=table.querySelector?.('col.cit-col-taxRoi')?table.querySelector('#cit-sort-taxRoi')?.closest?.('th')?.getBoundingClientRect?.().width||72:0;
  const base=roiWidth&&natural>roiWidth?natural-roiWidth:natural;
  if(scale<1&&room>=.7*base)table.style.zoom=String(Math.floor(scale*1000)/1000);
 }
}
let fitWatch=null,fitWidth=0;
export function mountCitizenship(root,{state,catalog,onChange,onLocal,onDraft,onRetry}){
 fitCitizenshipTables(root);fitWidth=root.clientWidth;fitWatch?.disconnect();
 fitWatch=globalThis.ResizeObserver?new globalThis.ResizeObserver(()=>{if(root.clientWidth!==fitWidth){fitWidth=root.clientWidth;fitCitizenshipTables(root);}}):null;fitWatch?.observe(root);
 const open=code=>onChange({...state,view:'country',country:code},'cit-page-title');
 const click=event=>{
  const button=event.target.closest('button'),target=button&&root.contains(button)?button:null;
  if(!target){const row=event.target.closest('tr[data-cit-row]');if(row&&root.contains(row)&&!event.target.closest('input,a,label,[popover]'))open(row.dataset.citRow);return;}
  const d=target.dataset;
  if('citGoModel' in d)onChange({...state,view:'model',modelPart:''},'cit-model-title');
  else if(d.citBudgetCountry)onChange({...state,view:'model',modelPart:'budget',scenarioCountry:d.citBudgetCountry},'cit-scenario-country');
  else if('citResetBudget' in d){const scenarios={...state.scenarios};delete scenarios[state.scenarioCountry];onLocal({...state,scenarios},'cit-budget-mode');}
  else if('citCopyRent' in d){
   const country=catalog?.countries.find(c=>c.code===state.scenarioCountry),scenario=state.scenarios?.[state.scenarioCountry]??{};
   const rent=country?rentInEuro(marketRent(country),scenario.fx):null;
   if(rent!==null)onLocal({...state,scenarios:{...state.scenarios,[state.scenarioCountry]:{...scenario,rent:String(rent),rentCopied:true}}},'cit-budget-rent');
  }
  else if(d.citSort){const active=root.querySelector('[data-cit-active-sort]')?.dataset.citActiveSort;onLocal({...state,sort:d.citSort,dir:active===d.citSort?-state.dir:1},target.id);}
  else if(d.citOpen)open(d.citOpen);
  else if('citBack' in d)onChange({...state,view:'overview'},state.view==='country'?`cit-open-${state.country}`:'cit-sort-name');
  else if('citAdd' in d){const next=['IE','PT','IT','ES','NL','GB','HR','DE'].find(k=>!state.compare.includes(k));if(next)onChange({...state,compare:[...state.compare,next]},'cit-add');}
  else if(d.citRemove)onChange({...state,compare:state.compare.filter((_,i)=>i!==Number(d.citRemove))},'cit-compare-0');
  else if(d.citXrow)onLocal({...state,open:state.open.includes(d.citXrow)?state.open.filter(x=>x!==d.citXrow):[...state.open,d.citXrow]},target.id);
  else if('citMore' in d)onLocal({...state,more:!state.more},target.id);
  else if('citRetry' in d)onRetry();
 };
 const change=event=>{
  const el=event.target,d=el.dataset;
  if(d.citSetting)onChange({...state,[d.citSetting]:el.type==='checkbox'?el.checked:el.value,...(d.citSetting==='hostDual'?{dual:false}:d.citSetting==='noSponsor'?{free:false}:{})},el.id);
  else if(d.citBudget==='mode'){
   const scenario=state.scenarios?.[state.scenarioCountry]??{};
   onLocal({...state,scenarios:{...state.scenarios,[state.scenarioCountry]:{...scenario,[d.citBudget]:el.value,...(['rent','fx'].includes(d.citBudget)?{rentCopied:false}:{})}}},el.id);
  }
  else if(d.citFlag)onLocal({...state,[d.citFlag]:el.checked,...(d.citFlag==='dual'?{hostDual:false}:d.citFlag==='free'?{noSponsor:false}:{})},el.id);
  else if('citCountrySelect' in d)onChange({...state,view:'country',country:el.value},'cit-page-title');
  else if(d.citCompare){const next=[...state.compare];next[Number(d.citCompare)]=el.value;if(new Set(next).size===next.length)onChange({...state,compare:next},el.id);else el.value=state.compare[Number(d.citCompare)];}
 };
 const input=event=>{
  const el=event.target,key=el.dataset.citBudget;
  if(key&&key!=='mode'){
   const scenario={...state.scenarios?.[state.scenarioCountry],[key]:el.value,...(['rent','fx'].includes(key)?{rentCopied:false}:{})};
   state={...state,scenarios:{...state.scenarios,[state.scenarioCountry]:scenario}};onDraft(state);
   // Update only outputs: replacing the form on blur would steal Tab/click focus.
   const output=root.querySelector('#cit-budget-output');if(output)output.innerHTML=budgetMetrics(budgetScenario(scenario));
   if(!scenario.rentCopied)root.querySelector('#cit-rent-provenance')?.remove();
   const country=catalog?.countries.find(c=>c.code===state.scenarioCountry),button=root.querySelector('[data-cit-copy-rent]');
   if(button&&country){const amount=rentInEuro(marketRent(country),scenario.fx);button.disabled=amount===null;button.textContent=amount===null?'Взяти оренду':`Взяти ${amount.toLocaleString('uk',{maximumFractionDigits:0})} €`;}
  }
 };
 root.addEventListener('click',click);root.addEventListener('change',change);root.addEventListener('input',input);
 return ()=>{root.removeEventListener('click',click);root.removeEventListener('change',change);root.removeEventListener('input',input);};
}
