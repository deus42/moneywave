// CIT-11–23: one table (private ratings + short values), country pages, comparison and the Ukraine baseline.
const esc=value=>String(value??'').replace(/[&<>"']/gu,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const months=['січ','лют','бер','кві','тра','чер','лип','сер','вер','жов','лис','гру'];
const date=value=>{const m=/^(\d{4})-(\d{2})(?:-(\d{2}))?$/u.exec(String(value??''));return m?`${m[3]?`${Number(m[3])} `:''}${months[Number(m[2])-1]} ${m[1]}`:esc(value);};
const regions={west:'Західна Європа',north:'Північна Європа',south:'Південна Європа',central:'Центральна Європа',baltic:'Балтія',america:'Північна Америка'};
const statuses={current:'Чинна',future:'Ухвалена на майбутнє',proposal:'Пропозиція',uncertain:'Потребує уточнення'};
const dualNames={allowed:['Так','ok',0],exception:['Виняток','warn',1],renounce:['Відмова','neg',2]};
const freeKinds={talent:'Talent',self:'Фриланс',nomad:'Nomad'};
const routeNames={employment:'Найм',self:'Самозайнятість',business:'Підприємництво',talent:'Talent',study:'Навчання',nomad:'Nomad'};
const summaryPaths={language:'naturalisation.language',processing:'naturalisation.processing',permanent:'naturalisation.permanentRequired',incomeTax:'tax.employment',selfEmployment:'tax.self',funds:'tax.funds',crypto:'tax.crypto',english:'life.english'};
const labels={'permanent':'Постійний статус','residenceClock':'Початок відліку','absences':'Відсутності та втрата статусу','naturalisation.clock':'Строк до права подання','naturalisation.conditions':'Умови натуралізації','naturalisation.language':'Мова й іспити','naturalisation.permanentRequired':'Чи потрібен ПМП','naturalisation.processing':'Розгляд заяви','naturalisation.fees':'Збори','naturalisation.accelerated':'Прискорені маршрути','dual.host':'Подвійне громадянство','dual.ukraine':'Подвійне громадянство: український бік','tax.residence':'Податкове резидентство','tax.employment':'Найм','tax.self':'Місцева самозайнятість','tax.foreignClients':'Іноземні клієнти / український ФОП','tax.contributions':'Соціальні й медичні внески','tax.administration':'Обов’язкове адміністрування','tax.incentives':'Пільги та обмеження','tax.funds':'ETF, дивіденди й інвестиційні рахунки','tax.crypto':'Продаж і обмін криптоактивів','tax.staking':'Стейкінг та інші rewards','tax.wealthExit':'Майнові податки й переїзд','life.health':'Медицина','life.education':'Освіта англійською','life.english':'Англійська в побуті','life.safety':'Безпека','life.mobility':'Транспорт, клімат і зв’язок','life.career':'Кар’єра','life.economy':'Економіка'};
const langRank={'—':0,'без рівня':1,'A1':1,'A2':2,'базова':2,'A2/B1':2.5,'B1':3,'тест':3.5,'іспит':3.5,'інтерв’ю':3.5,'B2':4,'Test 3':4};
const enRank={'Рідна':0,'Офіційна':1,'Дуже висока':2,'Висока':3,'Лише в роботі':4};
const at=(c,path)=>path.split('.').reduce((o,k)=>o?.[k],c);
const pct=v=>{const s=String(v?.value??''),m=/(\d+(?:\.\d+)?)/u.exec(s);return s.includes('%')&&m?Number(m[1]):500;};
/** EF EPI score breaks ties inside an English level (higher first). */
const efScore=c=>Number(/EF 2025: (\d+)/u.exec(c.life.english.text)?.[1]??0);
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
 const value=v.value===null?'<span class="cit-q">?</span>':`<span class="cit-v${v.status==='uncertain'?' cit-unc':''}">${esc(v.value)}</span>`;
 const extra=v.taxBasis?shortBasis(v.taxBasis):[v.note,v.yearly].filter(Boolean).join(' ');
 return `<span class="cit-line"><span class="cit-lv">${value}${v.conditional?'<sup class="cit-cond">*</sup>':''}</span>${extra?`<span class="cit-n${v.yearly&&!v.taxBasis?' cit-yr':''}">${v.taxBasis?'· ':''}${esc(extra)}</span>`:''}</span>`;
}
const taxTitle=v=>v?[v.note,v.yearly,v.taxBasis?`База: ${v.taxBasis}`:'',v.contributions?`Внески / збори: ${v.contributions}`:'',v.conditional?'За умовами':''].filter(Boolean).join(' · '):'';
const info=(id,label,body)=>`<button type="button" class="cit-info" popovertarget="${id}" aria-label="${esc(label)}">ⓘ</button><div id="${id}" class="cit-pop" popover role="dialog" aria-label="${esc(label)}"><button type="button" class="cit-pop-close" popovertarget="${id}" popovertargetaction="hide" aria-label="Закрити пояснення">×</button>${body}</div>`;
const entryNames={offer:'Потрібен офер',conditions:'За умовами',unconfirmed:'Уточнити вхід'};
const entryOf=(advice,code)=>advice?.entry?.[code]??{status:'unconfirmed',why:'Особисту відповідність умовам дозволу ще не підтверджено.'};
const entryCell=(advice,code,reason=false)=>{const e=entryOf(advice,code);return `<span class="cit-entry">${entryNames[e.status]}</span>${reason?` <span class="cit-n">${esc(e.why)}</span>`:''}`;};
// The US clock starts at the Green Card: a marker in the table, the words elsewhere.
const yearsCell=(c,full=false)=>c.naturalisation.years===null?'<span class="cit-q">?</span>':`<span class="cit-v">${c.naturalisation.years}</span> <span class="cit-q">р.</span>${c.code==='US'?full?' <span class="cit-n">від Green Card</span>':'<sup class="cit-cond" title="Відлік від Green Card">*</sup>':''}`;
const dualCell=c=>{const [text,tone]=dualNames[c.dual.policy];return `<span class="cit-v cit-${tone}">${text}</span>`;};
const freeCell=c=>{const r=free(c);return r.length?`<span class="cit-v" title="${esc(r.map(x=>x.name).join(' · '))}">${r.map(x=>freeKinds[x.kind]).join(' · ')}</span>`:'<span class="cit-q">—</span>';};
const rentCell=c=>c.life.cities.map(x=>`<span class="cit-v">${esc(x.rent.value)}</span> <span class="cit-n">${esc(x.name)}</span>`).join('<br>')||'<span class="cit-q">?</span>';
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
 {key:'self',label:'ФОП',title:'Податок, база й внески для IT B2B. Це компоненти режиму, не сукупна ефективна ставка; сортування потребує однакового сценарію доходу.',summary:'selfEmployment'},
 {key:'etf',label:'ETF',title:'Податок на ETF і дивіденди; «щороку» — навіть без продажу. Різні бази й умови не мають спільного числового порядку.',summary:'funds'},
 {key:'crypto',label:'Крипта',title:'Податок на продаж і обмін криптоактивів. Строки володіння, вид діяльності та база різняться; ставки не впорядковують загальне навантаження.',summary:'crypto'},
 {key:'en',label:'Англійська',group:'Життя',title:'Англійська в побуті; усередині рівня — за EF EPI',summary:'english',sort:c=>(enRank[c.summary.english.value]??9)*1000-efScore(c)},
].map(col=>col.summary?{...col,fact:summaryPaths[col.summary],cell:c=>['self','etf','crypto'].includes(col.key)?taxLine(c.summary[col.summary]):shortCell(c.summary[col.summary],{note:!col.compact})}:col);

/** CIT-19: the owner's overall rating is the weighted sum of the private criteria. */
export function overallScore(advice,code){const row=advice?.scores[code];return row?Math.round(advice.criteria.reduce((s,k)=>s+k.weight*(row[k.id]?.score??0),0)*10)/10:null;}
const scoreOf=(advice,code,id)=>advice?.scores[code]?.[id];
const weights=advice=>advice.criteria.map(k=>`${k.short} ${Math.round(k.weight*100)}%`).join(' · ');
const ratingColumns=advice=>advice?.criteria.length?[
 {key:'total',label:'Загалом',group:'Рейтинг',title:`Твій загальний рейтинг: ${weights(advice)}`,rating:'total',sort:c=>-(overallScore(advice,c.code)??0)},
 ...advice.criteria.map(k=>({key:`r-${k.id}`,id:k.id,label:k.short,title:`${k.title}: ${k.basis}`,rating:'criterion',sort:c=>-(scoreOf(advice,c.code,k.id)?.score??0)})),
]:[];
const ratingChip=(value,top=false,decimals=false)=>value==null?'<span class="cit-q">—</span>':`<span class="cit-score cit-t${decimals?tierTotal(value):tier(value)}${top?' cit-top':''}">${decimals?value.toFixed(1):value}</span>`;

function sourceLink(source){return /^https:\/\//u.test(source?.url??'')?`<li><a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title)}</a> <span class="cit-n">${esc(source.publisher)} · ${date(source.checkedAt)}</span></li>`:'';}
function evidence(f,catalog){
 const sources=f.sources.map(id=>catalog.sources.find(s=>s.id===id)).filter(Boolean);
 return `<details class="cit-evidence"><summary><span class="cit-status-${esc(f.status)}">${f.assessment?`Оцінка${f.status==='current'?'':` · ${esc(statuses[f.status])}`}`:esc(statuses[f.status])}</span> · джерела: ${sources.length}</summary><ul>${sources.map(sourceLink).join('')}</ul></details>`;
}
function factHtml(f,catalog,label){
 if(!f)return '';
 return `<div class="cit-fact">${label?`<h4>${esc(label)}</h4>`:''}<p>${esc(f.text)}</p>${evidence(f,catalog)}</div>`;
}
/** A researched short value (CIT-14/18) is shown with its own evidence next to the prose fact. */
function factWithSummary(c,path,catalog,label=labels[path]){
 const key=Object.keys(summaryPaths).find(k=>summaryPaths[k]===path),v=key?c.summary[key]:null;
 return factHtml(at(c,path),catalog,label)+(v?.detail?factHtml({text:v.detail,sources:v.sources,status:v.status},catalog,label?`${label} · уточнення`:'Уточнення'):'');
}

/** Search, region and the three CIT-11 filters. */
export function filterCitizenshipCountries(countries,state,candidates=new Set()){
 const query=state.search.trim().toLocaleLowerCase('uk');
 return countries.filter(c=>(!query||`${c.name} ${c.englishName} ${c.code}`.toLocaleLowerCase('uk').includes(query))&&(!state.region||c.region===state.region)&&(!state.cand||candidates.has(c.code))&&(!state.dual||c.dual.policy==='allowed')&&(!state.free||free(c).length>0));
}
/** The active sort key: the overall rating by default, years without private advice (CIT-16/19). */
export function citizenshipSortKey(state,advice){
 const keys=new Set(['name',...factColumns.filter(c=>c.sort).map(c=>c.key),...ratingColumns(advice).map(c=>c.key)]);
 return keys.has(state.sort)?state.sort:advice?.criteria.length?'total':'years';
}
export function sortCitizenshipCountries(list,state,advice=null){
 const key=citizenshipSortKey(state,advice),col=[...ratingColumns(advice),...factColumns].find(c=>c.key===key);
 return [...list].sort((a,b)=>(col?(col.sort(a)-col.sort(b))*state.dir:a.name.localeCompare(b.name,'uk')*state.dir)||dualNames[a.dual.policy][2]-dualNames[b.dual.policy][2]||a.name.localeCompare(b.name,'uk'));
}

function referenceRow(catalog,cols){
 const r=catalog.reference;if(!r)return '';
 const keyOf={pit:'incomeTax',self:'selfEmployment',etf:'funds',crypto:'crypto',en:'english'};
 return `<tr class="cit-ref"><td><div class="cit-cty"><span class="cit-refname"><span class="cit-name"${r.rent?` title="${esc(`Оренда 1к у центрі: ${r.rent.city} ${r.rent.value} · Numbeo · ${r.rent.observedAt}`)}"`:''}>${esc(r.name)}</span>${r.rent?info('cit-ref-rent','Україна: оренда',`<p>${esc(r.rent.city)} · ${esc(r.rent.value)} · ${date(r.rent.observedAt)}</p><ul>${r.rent.sources.map(id=>sourceLink(catalog.sources.find(s=>s.id===id))).join('')}</ul>`):''}</span> <span class="cit-n">для порівняння</span></div></td>${cols.map((k,i)=>{
  const gs=k.group&&!k.rating||i===0?' cit-gs':'';
  if(k.rating)return `<td class="cit-rc${gs}"><span class="cit-q">—</span></td>`;
  if(k.ref)return `<td class="${gs.trim()}">${k.ref()}</td>`;
  // The baseline uses the same one-line cells; components and dated evidence open behind its ⓘ.
  const v=r.summary[keyOf[k.key]],tax=['self','etf','crypto'].includes(k.key);return `<td class="${gs.trim()}${tax?` cit-taxc cit-tax-${k.key}`:''}"${v?` title="${esc(taxTitle(v))}"`:''}>${tax?taxLine(v):shortCell(v,{note:false})}${v?info(`cit-ref-${k.key}`,`Україна: ${k.label}`,`<p>${esc(v.detail??v.note??'')}</p>${v.taxBasis?`<p>${esc(taxTitle(v))}</p>`:''}${evidence(v,catalog)}`):''}</td>`;
 }).join('')}</tr>`;
}
function table(catalog,state,advice){
 const candidates=new Set(catalog.conclusions.flatMap(c=>c.countries)),cols=[...ratingColumns(advice),...factColumns];
 const list=sortCitizenshipCountries(filterCitizenshipCountries(catalog.countries,state,candidates),state,advice),key=citizenshipSortKey(state,advice);
 const top=Object.fromEntries(cols.filter(c=>c.rating).map(c=>[c.key,Math.max(...catalog.countries.map(x=>c.rating==='total'?overallScore(advice,x.code)??0:scoreOf(advice,x.code,c.id)?.score??0))]));
 const groups=[];for(const c of cols){if(c.group)groups.push({label:c.group,span:1,rating:Boolean(c.rating)});else groups[groups.length-1].span++;}
 const used=advice?[...new Set(advice.criteria.flatMap(k=>k.uses))].map(i=>advice.profile[i]?.text).filter(Boolean):[];
 const best=k=>k.startsWith('r-')||k==='total';
 const sortAttr=k=>key===k?` aria-sort="${(state.dir>0)!==best(k)?'ascending':'descending'}"`:'';
 const full=state.picked.length>=4;
 const cell=(c,k,i)=>{
  if(k.rating==='total'){const v=overallScore(advice,c.code);return `<td class="cit-rc cit-gs cit-total">${ratingChip(v,v===top.total,true)}</td>`;}
  if(k.rating){const s=scoreOf(advice,c.code,k.id);return `<td class="cit-rc${i===0?' cit-gs':''}"${s?` title="${esc(s.why)}"`:''}>${ratingChip(s?.score,s?.score===top[k.key])}</td>`;}
  return `<td class="${k.group?'cit-gs':''}${['self','etf','crypto'].includes(k.key)?` cit-taxc cit-tax-${k.key}`:''}"${k.fact?tip(c,k.fact,k.summary?c.summary[k.summary]:null):''}>${k.cell(c)}</td>`;
 };
 const rows=list.map(c=>`<tr class="cit-row" data-cit-row="${c.code}"><td><div class="cit-cty"><input type="checkbox" id="cit-pick-${c.code}" data-cit-pick="${c.code}" aria-label="Порівняти: ${esc(c.name)}" ${state.picked.includes(c.code)?'checked':full?'disabled':''}><div><button type="button" class="cit-name" id="cit-open-${c.code}" data-cit-open="${c.code}"${c.code==='GB'?` aria-label="${esc(c.name)}"`:''}>${esc(c.code==='GB'?'Британія':c.name)}</button>${advice?entryCell(advice,c.code):''}</div></div></td>${cols.map((k,i)=>cell(c,k,i)).join('')}</tr>`).join('');
 const ratingInfo=advice?`<p>${esc(weights(advice))}</p>${advice.criteria.map(k=>`<p><strong>${esc(k.title)}</strong><br>${esc(k.basis)}</p>`).join('')}${used.length?`<p><strong>Враховано</strong></p><ul>${used.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}`:'';
 return `<div class="cit-bar"><input type="search" id="cit-search" maxlength="100" autocomplete="off" placeholder="Країна" aria-label="Пошук країни" value="${esc(state.search)}" data-cit-search>
 <select id="cit-region" aria-label="Регіон" data-cit-filter="region"><option value="">Усі регіони</option>${Object.entries(regions).map(([k,v])=>`<option value="${k}" ${state.region===k?'selected':''}>${v}</option>`).join('')}</select>
 ${[['cand','Кандидати'],['dual','Без відмови від громадянства'],['free','Без роботодавця']].map(([k,v])=>`<label class="cit-chk"><input type="checkbox" id="cit-${k}" data-cit-flag="${k}" ${state[k]?'checked':''}>${v}</label>`).join('')}
 <span class="cit-grow"></span><button type="button" class="cit-btn" id="cit-go-compare" data-cit-go-compare ${state.picked.length<2?'disabled':''}>Порівняти${state.picked.length?` · ${state.picked.length}`:''}</button></div>
 <div class="cit-card"><div class="cit-scroll" role="region" aria-label="Країни" tabindex="0"><table class="cit-m" data-cit-active-sort="${key}"><caption class="sr-only">Країни: рейтинг, громадянство, вхід, податки, англійська</caption><thead><tr class="cit-grp"><th rowspan="2" scope="col"${sortAttr('name')}><button type="button" id="cit-sort-name" data-cit-sort="name">Країна</button></th>${groups.map(g=>`<th colspan="${g.span}" scope="colgroup" class="cit-gs">${g.label}${g.rating?` ${info('cit-rating-method','Ваги, критерії та контекст',ratingInfo)}`:''}</th>`).join('')}</tr>
 <tr>${cols.map(c=>`<th scope="col" class="${c.group?'cit-gs':''}${c.rating?' cit-rh':''}"${sortAttr(c.key)}>${c.sort?`<button type="button" id="cit-sort-${c.key}" data-cit-sort="${c.key}" title="${esc(c.title)}">${esc(c.label)}</button>`:`${esc(c.label)} ${info(`cit-tax-${c.key}`,`${c.label}: умови порівняння`,`<p>${esc(c.title)}</p>`)}`}</th>`).join('')}</tr></thead>
 <tbody>${rows||`<tr><td colspan="${cols.length+1}" class="cit-empty" role="status">Немає країн за цими умовами. <button type="button" class="cit-link" data-cit-reset>Скинути фільтри</button></td></tr>`}${referenceRow(catalog,cols)}</tbody></table></div></div>`;
}

const cityRest=text=>text.split('Numbeo. ')[1]??'';
function countryPage(catalog,state,advice){
 const c=catalog.countries.find(x=>x.code===state.country)??catalog.countries[0],common=commonPaths(catalog),mine=Boolean(advice);
 const f=(path,label)=>factWithSummary(c,path,catalog,label);
 const key=(label,html,path,summary)=>`<div class="cit-key"${path?tip(c,path,summary):''}><span class="cit-key-l">${label}</span><span class="cit-key-v">${html}</span></div>`;
 const step=(n,title,body)=>`<li class="cit-step"><span class="cit-step-n" aria-hidden="true">${n}</span><div class="cit-step-b"><h4>${title}</h4>${body}</div></li>`;
 const freeRoutes=free(c),employer=c.routes.filter(r=>r.kind==='employment'),others=c.routes.filter(r=>!freeRoutes.includes(r)&&r.kind!=='employment');
 const route=r=>`<div class="cit-route">${factHtml(r.entry,catalog,`${routeNames[r.kind]} · ${!r.independentEntry?'не окремий вхід':r.sponsor?'потрібен роботодавець':'без спонсора'}`)}<details class="cit-next"><summary>Робота, продовження, постійний статус</summary>${factHtml(r.work,catalog,'Робота')}${factHtml(r.renewal,catalog,'Продовження')}${factHtml(r.settlement,catalog,'Шлях до постійного статусу')}</details></div>`;
 const taxCard=(title,summary,paths)=>`<article class="cit-tax"><h4>${title}</h4><div class="cit-tax-v">${shortCell(c.summary[summary])}</div>${paths.map(p=>f(p,'')).join('')}</article>`;
 const future=catalog.shared.filter(s=>s.countries?.includes(c.code)).map(s=>factHtml(s.fact,catalog,s.title)).join('');
 const restTax=['tax.residence','tax.contributions','tax.incentives','tax.wealthExit'].filter(p=>!common.includes(p));
 const total=overallScore(advice,c.code);
 const ratings=mine?`<div class="cit-ratings"><div class="cit-rating cit-rating-total cit-t${tierTotal(total??0)}" title="${esc(weights(advice))}"><span class="cit-rating-l">Загалом для тебе ${info('cit-country-weights','Ваги рейтингу',`<p>${esc(weights(advice))}</p>`)}</span><span class="cit-rating-s">${total?.toFixed(1)??'—'}<span class="cit-n">/10</span></span></div>${advice.criteria.map(k=>{const s=scoreOf(advice,c.code,k.id);return `<div class="cit-rating cit-t${tier(s?.score??0)}" title="${esc(k.basis)}"><span class="cit-rating-l">${esc(k.title)} ${info(`cit-country-${k.id}`,k.title,`<p>${esc(k.basis)}</p>`)}</span><span class="cit-rating-s">${s?.score??'—'}<span class="cit-n">/10</span></span><span class="cit-rating-w">${esc(s?.why??'')}</span></div>`;}).join('')}</div>`:'';
 return `<div class="cit-page">
 <div class="cit-page-top"><button type="button" class="cit-link" id="cit-back" data-cit-back>← Усі країни</button><select id="cit-country-select" aria-label="Країна" data-cit-country-select>${[...catalog.countries].sort((a,b)=>a.name.localeCompare(b.name,'uk')).map(x=>`<option value="${x.code}" ${x.code===c.code?'selected':''}>${esc(x.name)}</option>`).join('')}</select></div>
 <header class="cit-hero"><h2 id="cit-page-title" tabindex="-1">${esc(c.name)}</h2><p class="cit-verdict">${esc(advice?.notes[c.code]??c.fit)}</p></header>
 ${ratings}
 <div class="cit-keys">${key('Паспорт',yearsCell(c,true),'naturalisation.clock')}${key('Подвійне',dualCell(c),'dual.host')}${key('Мова',shortCell(c.summary.language),summaryPaths.language,c.summary.language)}${key('Потрібен ПМП',shortCell(c.summary.permanent),summaryPaths.permanent,c.summary.permanent)}${key('Розгляд',shortCell(c.summary.processing),summaryPaths.processing,c.summary.processing)}${mine?key('Вхід',entryCell(advice,c.code,true)):key('Без роботодавця',freeCell(c))}${key('Англійська',shortCell(c.summary.english),summaryPaths.english,c.summary.english)}${key('Оренда 1к, центр',rentCell(c))}</div>
 <section class="cit-sec" aria-labelledby="cit-h-path"><h3 id="cit-h-path">${mine?'Твій шлях':'Шлях'}</h3><ol class="cit-steps">
  ${step(1,'Вхід',`${freeRoutes.length?`<p class="cit-sub">${mine?'Без роботодавця — з твоїм американським клієнтом':'Без роботодавця'}</p>${freeRoutes.map(route).join('')}`:'<p class="cit-sub">Без роботодавця — лише бізнес-маршрут</p>'}${employer.length?`<p class="cit-sub">З офером</p>${employer.map(route).join('')}`:''}${others.length?`<details class="cit-next"><summary>Інші маршрути: ${others.map(r=>esc(routeNames[r.kind])).join(', ')}</summary>${others.map(route).join('')}</details>`:''}`)}
  ${step(2,'Постійний статус',`${f('permanent','')}${f('residenceClock','Початок відліку')}<details class="cit-next"><summary>Відсутності та втрата статусу</summary>${f('absences','')}</details>`)}
  ${step(3,`Паспорт · ${yearsCell(c,true)}`,`${f('naturalisation.clock','')}${f('dual.host','Українське громадянство')}${f('naturalisation.language','Мова й іспити')}<details class="cit-next"><summary>Умови, розгляд, збори, прискорені маршрути</summary>${['naturalisation.conditions','naturalisation.permanentRequired','naturalisation.processing','naturalisation.fees','naturalisation.accelerated'].map(p=>f(p)).join('')}</details>`)}
 </ol></section>
 <section class="cit-sec" aria-labelledby="cit-h-tax"><h3 id="cit-h-tax">${mine?'Твої податки':'Податки'}</h3><div class="cit-taxes">
  ${taxCard(mine?'Твій ФОП → тут':'Самозайнятість','selfEmployment',['tax.self'])}${taxCard('Зарплата','incomeTax',['tax.employment'])}${taxCard(mine?'ETF на S&P 500':'ETF','funds',['tax.funds'])}${taxCard(mine?'NEAR і крипта':'Крипта','crypto',['tax.crypto','tax.staking'])}
 </div>${restTax.length?`<details class="cit-next"><summary>Резидентство, внески, пільги, майнові податки й переїзд</summary><div class="cit-facts">${restTax.map(p=>f(p)).join('')}</div></details>`:''}</section>
 <section class="cit-sec" aria-labelledby="cit-h-cities"><h3 id="cit-h-cities">Міста</h3><div class="cit-cities">${c.life.cities.map(x=>`<article class="cit-city"><h4>${esc(x.name)}</h4><div class="cit-city-rent"><span class="cit-v">${esc(x.rent.value)}</span> <span class="cit-n">1к, центр · Numbeo · ${date(x.rent.observedAt)}</span></div>${cityRest(x.housing.text)?`<p>${esc(cityRest(x.housing.text))}</p>`:''}<p>${esc(x.character.text)}</p>${evidence(x.housing,catalog)}${x.localTax?factHtml(x.localTax,catalog,'Місцеві податки'):''}</article>`).join('')}</div></section>
 <section class="cit-sec" aria-labelledby="cit-h-life"><h3 id="cit-h-life">Життя</h3><div class="cit-facts">${['life.career','life.english','life.education','life.health','life.safety','life.economy'].map(p=>f(p)).join('')}</div></section>
 <section class="cit-sec cit-first" aria-labelledby="cit-h-first"><h3 id="cit-h-first">Перший крок</h3><p class="cit-first-step">${esc(c.entryGate)}</p><p class="cit-n">Компроміс: ${esc(c.tradeoff)}</p></section>
 ${future?`<section class="cit-sec" aria-labelledby="cit-h-future"><h3 id="cit-h-future">Майбутні зміни</h3><div class="cit-facts">${future}</div></section>`:''}
 </div>`;
}

const morePaths=['permanent','residenceClock','absences','naturalisation.conditions','naturalisation.fees','naturalisation.accelerated','tax.residence','tax.contributions','tax.incentives','tax.staking','tax.wealthExit','life.health','life.education','life.safety','life.mobility','life.career','life.economy'];
const compareGroups=advice=>[
 ...(advice?[{title:'Рейтинг',rows:[{id:'total',label:'Загалом',cell:c=>ratingChip(overallScore(advice,c.code),false,true)},...advice.criteria.map(k=>({id:`r-${k.id}`,label:k.title,cell:c=>{const s=scoreOf(advice,c.code,k.id);return `${ratingChip(s?.score)}${s?` <span class="cit-n">${esc(s.why)}</span>`:''}`;}}))]}]:[]),
 {title:'Оцінка',rows:[{id:'fit',label:'Підходить',cell:c=>esc(c.fit)},{id:'tradeoff',label:'Компроміс',cell:c=>esc(c.tradeoff)}]},
 {title:'Вхід',rows:[...(advice?[{id:'entry',label:'Умови входу',cell:c=>entryCell(advice,c.code,true)}]:[]),{id:'entryGate',label:'Перший крок',cell:c=>esc(c.entryGate)},{id:'free',label:'Без роботодавця',cell:freeCell,more:(c,catalog)=>free(c).map(r=>factHtml(r.entry,catalog,routeNames[r.kind])).join('')}]},
 {title:'Громадянство',rows:[{id:'years',label:'Паспорт',cell:c=>yearsCell(c,true),fact:'naturalisation.clock'},{id:'dual',label:'Подвійне',cell:dualCell,fact:'dual.host'},{id:'permanent',label:'Потрібен ПМП',cell:c=>shortCell(c.summary.permanent),fact:summaryPaths.permanent},{id:'lang',label:'Мова',cell:c=>shortCell(c.summary.language),fact:summaryPaths.language},{id:'processing',label:'Розгляд заяви',cell:c=>shortCell(c.summary.processing),fact:summaryPaths.processing}]},
 {title:'Податки',rows:[{id:'pit',label:'Зарплата, верхня ставка',cell:c=>shortCell(c.summary.incomeTax),fact:summaryPaths.incomeTax},{id:'self',label:'Самозайнятість',cell:c=>shortCell(c.summary.selfEmployment),fact:summaryPaths.selfEmployment},{id:'etf',label:'ETF',cell:c=>shortCell(c.summary.funds),fact:summaryPaths.funds},{id:'crypto',label:'Крипта',cell:c=>shortCell(c.summary.crypto),fact:summaryPaths.crypto}]},
 {title:'Життя',rows:[{id:'en',label:'Англійська',cell:c=>shortCell(c.summary.english),fact:summaryPaths.english},{id:'rent',label:'Оренда 1к, центр',cell:rentCell,more:(c,catalog)=>c.life.cities.map(x=>factHtml(x.housing,catalog,x.name)).join('')}]},
];
function compare(catalog,state,advice){
 const cs=state.compare.map(code=>catalog.countries.find(c=>c.code===code)).filter(Boolean),n=cs.length,common=commonPaths(catalog);
 const options=selected=>[...catalog.countries].sort((a,b)=>a.name.localeCompare(b.name,'uk')).map(c=>`<option value="${c.code}" ${c.code===selected?'selected':''} ${c.code!==selected&&state.compare.includes(c.code)?'disabled':''}>${esc(c.name)}</option>`).join('');
 const row=(id,label,cells,more,facts)=>{
  const same=cells.every(x=>x===cells[0])&&(!more||more.every(x=>x===more[0]))&&(!facts||facts.every(x=>x===facts[0]));if(same&&state.diff)return '';
  const open=state.open.includes(id),toggle=more?`<button type="button" class="cit-xrow" id="cit-x-${id.replaceAll('.','-')}" data-cit-xrow="${id}" aria-expanded="${open}"><span class="cit-chev" aria-hidden="true"></span>${esc(label)}</button>`:esc(label);
  const body=same?`<td colspan="${n}">${cells[0]}${more&&open?`<div class="cit-prose">${more[0]}</div>`:''}</td>`:cells.map((x,i)=>`<td>${x}${more&&open?`<div class="cit-prose">${more[i]}</div>`:''}</td>`).join('');
  return `<tr class="${same?'cit-same':''}${open?' cit-open':''}"><th scope="row">${toggle}</th>${body}</tr>`;
 };
 const groups=compareGroups(advice).map(g=>{
  const body=g.rows.map(r=>{
   const summary=Object.keys(summaryPaths).find(k=>summaryPaths[k]===r.fact);
   return row(r.id,r.label,cs.map(r.cell),r.more?cs.map(c=>r.more(c,catalog)):r.fact?cs.map(c=>factWithSummary(c,r.fact,catalog,'')):null,r.fact?cs.map(c=>JSON.stringify([at(c,r.fact),summary?c.summary[summary]:null])):null);
  }).join('');
  return body?`<tbody><tr class="cit-g"><th scope="rowgroup" colspan="${n+1}">${g.title}</th></tr>${body}</tbody>`:'';
 }).join('');
 const moreRows=morePaths.filter(p=>!common.includes(p)).map(p=>row(p,labels[p],cs.map(c=>`<div class="cit-clamp">${esc(at(c,p)?.text??'—')}</div>`),cs.map(c=>at(c,p)?evidence(at(c,p),catalog):''))).join('');
 return `<div class="cit-bar"><label class="cit-chk"><input type="checkbox" id="cit-diff" data-cit-flag="diff" ${state.diff?'checked':''}>Лише відмінності</label></div>
 <div class="cit-card"><div class="cit-scroll" role="region" aria-label="Країни поруч" tabindex="0"><table class="cit-c cit-c${n}"><colgroup><col class="cit-lab">${cs.map(()=>'<col>').join('')}</colgroup>
 <thead><tr><th scope="col">${n<4?'<button type="button" class="cit-link" id="cit-add" data-cit-add>+ Країна</button>':''}</th>${cs.map((c,i)=>`<th scope="col"><div class="cit-slot"><select id="cit-compare-${i}" aria-label="Країна ${i+1}" data-cit-compare="${i}">${options(c.code)}</select><button type="button" class="cit-x" id="cit-page-${c.code}" data-cit-open="${c.code}" title="Сторінка країни" aria-label="Сторінка країни: ${esc(c.name)}">→</button>${n>2?`<button type="button" class="cit-x" id="cit-remove-${i}" data-cit-remove="${i}" aria-label="Прибрати: ${esc(c.name)}">×</button>`:''}</div></th>`).join('')}</tr></thead>
 ${groups}${moreRows?`<tbody class="cit-more"><tr class="cit-g"><th scope="rowgroup" colspan="${n+1}"><button type="button" class="cit-xrow" id="cit-more" data-cit-more aria-expanded="${state.more}"><span class="cit-chev" aria-hidden="true"></span>Інші факти</button></th></tr>${state.more?moreRows:''}</tbody>`:''}</table></div></div>`;
}

export function renderCitizenship(catalog,state,error=false,advice=null){
 const heading='<div class="head"><h1 tabindex="-1">Громадянство</h1></div>';
 if(error)return `${heading}<section class="citizenship"><p role="alert">Не вдалося завантажити дослідження.</p><button type="button" class="chip" data-cit-retry>Спробувати ще раз</button></section>`;
 if(!catalog)return `${heading}<section class="citizenship" aria-busy="true"><p role="status">Завантаження дослідження…</p></section>`;
 if(state.view==='country')return `${heading}<section class="citizenship" data-public-research>${countryPage(catalog,state,advice)}</section>`;
 const views={overview:'Огляд',compare:'Порівняння'};
 return `${heading}<section class="citizenship" data-public-research><div class="cit-tabs" role="tablist" aria-label="Представлення">${Object.entries(views).map(([k,v])=>`<button type="button" role="tab" id="cit-view-${k}" aria-selected="${state.view===k}" tabindex="${state.view===k?0:-1}" data-cit-view="${k}">${v}</button>`).join('')}</div><div role="tabpanel" aria-labelledby="cit-view-${state.view}">${state.view==='compare'?compare(catalog,state,advice):table(catalog,state,advice)}</div></section>`;
}
export function mountCitizenship(root,{state,onChange,onLocal,onSearch,onRetry}){
 const open=code=>onChange({...state,view:'country',country:code},'cit-page-title');
 const click=event=>{
  const button=event.target.closest('button'),target=button&&root.contains(button)?button:null;
  if(!target){const row=event.target.closest('tr[data-cit-row]');if(row&&root.contains(row)&&!event.target.closest('input,a,summary,label,[popover]'))open(row.dataset.citRow);return;}
  const d=target.dataset;
  if(d.citView)onChange({...state,view:d.citView},target.id);
  else if(d.citSort){const active=root.querySelector('[data-cit-active-sort]')?.dataset.citActiveSort;onLocal({...state,sort:d.citSort,dir:active===d.citSort?-state.dir:1},target.id);}
  else if(d.citOpen)open(d.citOpen);
  else if('citBack' in d)onChange({...state,view:'overview'},`cit-open-${state.country}`);
  else if('citGoCompare' in d)onChange({...state,view:'compare',compare:state.picked,open:[]},'cit-view-compare');
  else if('citAdd' in d){const next=['IE','PT','IT','ES','NL','GB','HR','DE'].find(k=>!state.compare.includes(k));if(next)onChange({...state,compare:[...state.compare,next]},'cit-add');}
  else if(d.citRemove)onChange({...state,compare:state.compare.filter((_,i)=>i!==Number(d.citRemove))},'cit-compare-0');
  else if(d.citXrow)onLocal({...state,open:state.open.includes(d.citXrow)?state.open.filter(x=>x!==d.citXrow):[...state.open,d.citXrow]},target.id);
  else if('citMore' in d)onLocal({...state,more:!state.more},target.id);
  else if('citReset' in d)onLocal({...state,search:'',region:'',cand:false,dual:false,free:false},'cit-search');
  else if('citRetry' in d)onRetry();
 };
 const change=event=>{
  const el=event.target,d=el.dataset;
  if(d.citPick){const k=d.citPick,picked=el.checked?[...state.picked,k].slice(0,4):state.picked.filter(x=>x!==k);onLocal({...state,picked},el.id);}
  else if(d.citFilter)onLocal({...state,[d.citFilter]:el.value},el.id);
  else if(d.citFlag)onLocal({...state,[d.citFlag]:el.checked},el.id);
  else if('citCountrySelect' in d)onChange({...state,view:'country',country:el.value},'cit-page-title');
  else if(d.citCompare){const next=[...state.compare];next[Number(d.citCompare)]=el.value;if(new Set(next).size===next.length)onChange({...state,compare:next},el.id);else el.value=state.compare[Number(d.citCompare)];}
 };
 const input=event=>{if(event.target.hasAttribute('data-cit-search'))onSearch(event.target.value);};
 const key=event=>{
  const tab=event.target.closest('[role=tab]');if(!tab||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  const tabs=[...tab.parentElement.querySelectorAll('[role=tab]')],index=tabs.indexOf(tab);
  const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
  event.preventDefault();tabs[next].focus();tabs[next].click();
 };
 root.addEventListener('click',click);root.addEventListener('change',change);root.addEventListener('input',input);root.addEventListener('keydown',key);
 return ()=>{root.removeEventListener('click',click);root.removeEventListener('change',change);root.removeEventListener('input',input);root.removeEventListener('keydown',key);};
}
