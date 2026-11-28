// CIT-32–36. Pure, local decision calculations: no storage, network or ledger access.
const criterionGates={minCity:['city','Велике місто'],minSafety:['safety','Безпека'],minHealth:['health','Медицина'],minEducation:['education','Освіта']};
const epsilon=1e-9;
const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));
/** Display only: neutralise binary floating-point drift at a decimal half-step. */
export const formatRatingScore=value=>(Math.round((value+Number.EPSILON*100)*10)/10).toFixed(1);

/** Fixed interpretive anchors, not retrospectively certified measurements. */
export const scoreScales={
 english:['Без місцевої мови повсякденне спілкування майже недоступне.','Англійська допомагає в окремих туристичних ситуаціях.','Англійська переважно в міжнародному робочому середовищі; побут вимагає місцевої мови.','Високий рівень англійської; частина послуг та установ потребує місцевої мови.','Англійська офіційна й широко доступна; 10 — основна мова повсякдення.'],
 overland:['До континентальної Європи потрібен літак або пором.','Дуже довгий сухопутний об’їзд; літак/пором часто практичніші.','Є фіксоване сполучення або периферійне розташування, але поїздки потребують суттєвого планування.','Кілька практичних наземних напрямків; дальні подорожі довші або з пересадками.','Зручні незалежні дорожні й залізничні напрямки до кількох сусідніх країн.'],
 connections:['Дуже обмежений вибір альтернативних маршрутів.','Мало альтернатив, потрібні довгі під’їзди або пересадки.','Регіональні зв’язки; міжнародний вибір обмежений.','Добрий вибір залізничних, автобусних або авіамаршрутів.','Великий міжнародний вузол із широким вибором альтернатив.'],
 passport:['Звичайний шлях фактично недоступний або неприйнятна відмова від громадянства.','Довгий шлях (зазвичай 10+ років) із суттєвими бар’єрами.','Реалістичний шлях, але 7–10 років або значні мовні/правові умови.','Приблизно 5–7 років кваліфікованого проживання, зрозумілі умови.','Близько 5 років або менше, передбачуваний шлях і сумісне громадянство.'],
 career:['Майже немає релевантного місцевого IT-ринку.','Невеликий ринок; вузький вибір роботодавців та senior-ролей.','Є місцевий IT-кластер, але обмежені міжнародні ролі та зміна роботи.','Кілька міжнародних роботодавців, доступні senior/architect ролі англійською.','Глобальний технологічний центр, багато незалежних варіантів роботи й росту.'],
 family:['Слабкий доступ до пенсійних і соціальних прав навіть після тривалої участі.','Вузьке покриття, великі прогалини або складні умови накопичення прав.','Базова пенсійна й соціальна підтримка за виконання страхових умов.','Широке покриття та зрозумілі права після тривалої участі.','Сильний захист сім’ї, зрозуміле накопичення та переносимість прав.'],
 health:['Базова допомога важкодоступна або фінансово недосяжна.','Суттєві прогалини доступу, довгі затримки чи значні власні витрати.','Базова допомога доступна; спеціалісти або черги потребують компромісу.','Якісна система та реальний доступ; окремі черги або доплати.','Висока якість, швидкий доступ і передбачувані витрати для резидента.'],
 education:['Немає реалістичного доступу до потрібної дитячої освіти.','Вузький вибір; англійська переважно в дорогих приватних закладах.','Сильна місцева освіта, але англомовний маршрут обмежений або дорогий.','Добра освіта, доступні англомовні варіанти та підтримка адаптації.','Сильна й доступна освіта англійською від школи до університету.'],
 safety:['Високий повсякденний ризик насильства й обмежена свобода пересування.','Поширені серйозні ризики; безпечні район і транспорт важко підібрати.','Потрібен уважний вибір району; помітні ризики крадіжок чи нічних поїздок.','Загалом безпечно, ризики зосереджені в окремих районах/ситуаціях.','Низькі ризики насильства та крадіжок, безпечно ввечері й у транспорті.'],
 sea:['Тривалий холод/темрява або екстремальна спека; суттєві екологічні ризики.','Холодна темна зима або довга виснажлива спека; море не усуває сезонні обмеження.','Помірний комфорт, але хмарність, холод, спека чи відстань до моря потребують компромісу.','Тепле міжсезоння й м’яка зима; доступне море, помірні ризики спеки й забруднення.','М’який теплий клімат, сонце, комфортне літо й море поруч із підтверджено добрим повітрям.'],
 culture:['Дуже обмежений місцевий вибір музеїв, вистав і концертів.','Невелика або переважно сезонна програма.','Регулярна місцева культурна програма, обмежений міжнародний вибір.','Сильні музеї, театри й концерти протягом року.','Дуже широкий міжнародний вибір музеїв, сцен і подій протягом року.'],
 tax:['Дуже високе сукупне навантаження: орієнтир 45% і вище.','Високе навантаження: орієнтир 35%.','Середнє навантаження: орієнтир 25%.','Помірне навантаження: орієнтир 15%.','Низьке навантаження: орієнтир 5%.'],
 city:['Мале місто з обмеженим транспортом і вибором послуг.','Компактне місто; міське життя є, але вибір і масштаб обмежені.','Помітний регіональний центр із послугами й транспортом.','Велика агломерація з різними районами, міжнародним життям і добрим транспортом.','Глобальний мегаполіс із великим вибором районів, послуг і міжнародних зв’язків.'],
 etf:['Високе й складне оподаткування, регулярний податок без продажу або обтяжливі правила фондів.','Істотний податок і складний облік, мало практичних пільг.','Звичайне оподаткування продажу/дивідендів; зрозумілий облік.','Помірне навантаження або практичні довгострокові пільги й рахунки.','Широкі законні пільги для довгострокового ETF-портфеля за доступних умов.'],
 near:['Високі податки й складний облік продажу, обмінів і rewards.','Істотне навантаження та кілька оподатковуваних подій.','Зрозуміле звичайне оподаткування з розмежуванням приросту й rewards.','Помірне навантаження або доступна пільга за строком/типом операції.','Дуже сприятливий режим приватного володіння й продажу за чітких умов.'],
};

export function decisionGates(country,advice,state){
 const checks=[];
 const add=(key,status,reason)=>checks.push({key,status,reason});
 for(const [key,[criterion,title]] of Object.entries(criterionGates)){
  const minimum=Number(state[key]??0);if(!minimum)continue;
  const value=advice?.scores[country.code]?.[criterion]?.score;
  add(key,Number.isFinite(value)?value>=minimum?'pass':'fail':'unknown',`${title}: ${value??'немає оцінки'} / мінімум ${minimum} (редакційна шкала).`);
 }
 if(state.maxYears){
  const years=country.naturalisation.years,known=Number.isFinite(years)&&country.naturalisation.clock.status==='current';
  const statusClock=['US','CA','NZ'].includes(country.code);
  add('maxYears',statusClock||!known?'unknown':years<=state.maxYears?'pass':'fail',statusClock?`${country.name}: ${country.naturalisation.clockNote??'5 років лише після Green Card'}; строк до отримання статусу не визначено.`:`${years??'?'} років від початку кваліфікованого відліку, максимум ${state.maxYears}; розгляд заяви додатково.`);
 }
 if(state.hostDual||state.dual){
  const policy=country.dual.policy;
  add('hostDual',policy==='exception'||country.dual.host.status!=='current'?'unknown':policy==='allowed'?'pass':'fail',policy==='allowed'?'Країна дозволяє інше громадянство; український бік перевіряється окремо.':policy==='exception'?'Потрібне підтвердження особистого винятку з відмови від громадянства.':'Звичайна натуралізація вимагає відмови від попереднього громадянства.');
 }
 if(state.route||state.noSponsor||state.free){
  const possible=country.routes.filter(r=>(!state.route||r.kind===state.route)&&(!(state.noSponsor||state.free)||!r.sponsor)&&(!state.free||['self','talent','nomad'].includes(r.kind))&&r.independentEntry);
  const current=possible.filter(r=>r.entry.status==='current');
  add('route',current.length?'pass':possible.length?'unknown':'fail',current.length?`${current.map(r=>r.name).join('; ')}. Наявність маршруту не підтверджує особисту відповідність.`:possible.length?'Відповідний маршрут потребує уточнення або ще не діє.':'Немає окремого маршруту, що одночасно відповідає обраному типу та вимозі спонсора.');
 }
 return {status:checks.some(c=>c.status==='fail')?'fail':checks.some(c=>c.status==='unknown')?'unknown':'pass',checks};
}

export function exactQualityScore(advice,code){
 const criteria=advice?.criteria??[],row=advice?.scores?.[code];
 if(!row||!criteria.length||criteria.some(k=>!Number.isFinite(row[k.id]?.score)))return null;
 const sum=criteria.reduce((s,k)=>s+k.weight,0);
 return sum>0?criteria.reduce((s,k)=>s+k.weight*row[k.id].score,0)/sum:null;
}

/** CIT-53: fixed anchors map the tax-adjusted public-service base onto 1–10; unrounded. */
export function taxRoiScore(raw){
 if(!Number.isFinite(raw))return null;
 const anchors=[[2,1],[3,3],[4,5],[5,7],[6,9],[7,10]];
 if(raw<=anchors[0][0])return 1;
 for(let i=1;i<anchors.length;i++){
  const [x,y]=anchors[i],[px,py]=anchors[i-1];
  if(raw<=x)return clamp(py+(raw-px)/(x-px)*(y-py),1,10);
 }
 return 10;
}
/** CIT-53: derived public-service return on the effective tax burden. Never part of the overall rating; missing is null, not zero. */
export const taxRoiWeights={health:.35,family:.30,education:.20,safety:.15};
export function taxReturnValue(code,advice,taxEstimate){
 const row=advice?.scores?.[code],rate=taxEstimate?.rate;
 if(!advice?.taxScenario||!row||!Number.isFinite(rate)||rate<0)return null;
 if(Array.isArray(advice.criteria)&&!Object.keys(taxRoiWeights).every(id=>advice.criteria.some(k=>k.id===id)))return null;
 const parts={};
 for(const id of Object.keys(taxRoiWeights)){
  const score=row[id]?.score;
  if(!Number.isFinite(score)||score<1||score>10)return null;
  parts[id]=score;
 }
 const service=Object.entries(taxRoiWeights).reduce((sum,[id,weight])=>sum+parts[id]*weight,0),raw=service*(1-rate/100);
 return {score:taxRoiScore(raw),raw,service,taxRate:rate,parts};
}
/** Empty is not zero. Monetary assumptions are EUR per month, bounded and finite. */
export function scenarioNumber(value){
 if(typeof value!=='string'&&typeof value!=='number')return null;
 const raw=String(value).trim().replace(',','.');
 if(!/^\d+(?:\.\d{1,8})?$/u.test(raw))return null;
 const number=Number(raw);return Number.isFinite(number)&&number<=1e9?number:null;
}
export function purchasingScore(coverage){
 if(!Number.isFinite(coverage))return null;
 const anchors=[[0,1],[0.5,3],[1,5],[1.5,7],[2,9],[3,10]];
 if(coverage<=0)return 1;
 for(let i=1;i<anchors.length;i++){
  const [x,y]=anchors[i],[px,py]=anchors[i-1];
  if(coverage<=x)return py+(coverage-px)/(x-px)*(y-py);
 }
 return 10;
}
export function budgetScenario(input={}){
 const mode=input.mode==='gross'?'gross':'net',keys=mode==='gross'?['gross','business','tax','social','rent','utilities','basket']:['net','rent','utilities','basket'];
 const values=Object.fromEntries(keys.map(key=>[key,scenarioNumber(input[key])]));
 const missing=keys.filter(key=>values[key]===null||key==='basket'&&values[key]<=0);
 if(missing.length)return {complete:false,missing,mode};
 const profit=mode==='gross'?values.gross-values.business:null;
 const net=mode==='gross'?profit-values.tax-values.social:values.net,housing=values.rent+values.utilities;
 const afterHousing=net-housing,residual=afterHousing-values.basket,coverage=afterHousing/values.basket;
 return {complete:true,missing:[],mode,net,housing,basket:values.basket,afterHousing,residual,coverage,score:purchasingScore(coverage),deductionRate:profit>0?(values.tax+values.social)/profit:null,housingShare:net>0?housing/net:null};
}
/** Explicitly copy only the rent of the rating's city; never substitute another city. */
export function marketRent(country){
 const city=country.life.cities.find(c=>c.name===country.life.place.city);
 if(!city?.rent)return null;
 const value=city.rent.value.replaceAll(/\s/gu,''),currency=value.includes('€')?'EUR':value.includes('£')?'GBP':value.includes('$')?'USD':/CZK|DKK|SEK|PLN|HUF|RON/u.exec(value)?.[0];
 const amount=Number(value.replace(/[^\d.,]/gu,'').replace(',','.'));
 return currency&&Number.isFinite(amount)&&amount>0?{city:city.name,currency,amount,date:city.rent.observedAt,text:city.rent.value,sources:city.housing.sources}:null;
}
export function rentInEuro(quote,fx){
 if(!quote)return null;
 const rate=quote.currency==='EUR'?1:scenarioNumber(fx);
 return rate>0?Math.round(quote.amount*rate*100)/100:null;
}

export function decisionRows(catalog,state,advice){
 const financeWeight=(state.budgetWeight??15)/100,budget=state.ranking==='budget';
 return catalog.countries.map(country=>{
  const quality=exactQualityScore(advice,country.code),finance=budgetScenario(state.scenarios?.[country.code]);
  const total=quality===null?null:budget&&financeWeight>0?finance.complete?quality*(1-financeWeight)+finance.score*financeWeight:null:quality;
  return {country,code:country.code,gate:decisionGates(country,advice,state),finance,quality,total};
 });
}
function rankRanges(values){
 return values.map(value=>({min:1+values.filter(v=>v>value+epsilon).length,max:values.filter(v=>v>=value-epsilon).length}));
}
/** Exhaustive named OAT tests. Ranges are observed stress results, not probabilities. */
export function rankingRobustness(rows,state,advice){
 const eligible=rows.filter(row=>row.gate.status==='pass'&&row.total!==null),excluded=rows.filter(row=>!eligible.includes(row));
 const financeWeight=state.ranking==='budget'?(state.budgetWeight??15)/100:0,qualityWeight=1-financeWeight;
 const sum=advice?.criteria.reduce((s,k)=>s+k.weight,0)??0;
 const criteria=(advice?.criteria??[]).map(k=>({id:k.id,weight:k.weight/sum*qualityWeight,editorial:true}));
 if(financeWeight>0)criteria.push({id:'purchasing',weight:financeWeight,editorial:false});
 const scores=eligible.map(row=>criteria.map(k=>k.editorial?advice.scores[row.code][k.id].score:row.finance.score));
 const totals=(weights=criteria.map(k=>k.weight))=>scores.map(score=>score.reduce((s,value,i)=>s+value*weights[i],0));
 const base=totals(),ranks=rankRanges(base),results=eligible.map((row,i)=>({...row,rank:ranks[i],weightRange:{...ranks[i]},scoreRange:{...ranks[i]}}));
 const observe=(values,key)=>rankRanges(values).forEach((rank,i)=>{results[i][key].min=Math.min(results[i][key].min,rank.min);results[i][key].max=Math.max(results[i][key].max,rank.max);});
 let weightCases=0,scoreCases=0,budgetCases=0;
 if(eligible.length){
  criteria.forEach((criterion,index)=>{
   if(!criterion.weight)return;
   for(const factor of [0.8,1.2]){
    const raw=criteria.map((k,i)=>k.weight*(i===index?factor:1)),weightSum=raw.reduce((s,w)=>s+w,0);
    observe(totals(raw.map(w=>w/weightSum)),'weightRange');weightCases++;
   }
   if(!criterion.editorial)return;
   eligible.forEach((_,i)=>{for(const delta of [-1,1]){
    const values=[...base];values[i]+=(clamp(scores[i][index]+delta,1,10)-scores[i][index])*criterion.weight;
    observe(values,'scoreRange');scoreCases++;
   }});
  });
  if(financeWeight>0)eligible.forEach((row,i)=>{
   const adverse=purchasingScore((row.finance.net-Math.abs(row.finance.net)*0.1-row.finance.housing*1.1)/row.finance.basket),values=[...base];
   values[i]+=(adverse-row.finance.score)*financeWeight;observe(values,'scoreRange');budgetCases++;
  });
 }
 return {rows:results.map(row=>({...row,stableTop3:eligible.length>3&&Math.max(row.weightRange.max,row.scoreRange.max)<=3})).sort((a,b)=>a.rank.min-b.rank.min||a.country.name.localeCompare(b.country.name,'uk')),excluded,weightCases,scoreCases,budgetCases};
}
