/* Presentation only. All monetary facts and eligibility come from the category reader. */
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Dates in short words like the rest of the site (UIP-01): «5 жов», «жов 2026», ranges with an en dash.
const months=['січ','лют','бер','кві','тра','чер','лип','сер','вер','жов','лис','гру'];
const axisMonths=['Січ','Лют','Бер','Кві','Тра','Чер','Лип','Сер','Вер','Жов','Лис','Гру'];
const monthLabel=m=>`${months[Number(m.slice(5,7))-1]} ${m.slice(0,4)}`;
const dayLabel=d=>`${Number(d.slice(8))} ${months[Number(d.slice(5,7))-1]}`;
const rangeLabel=(from,to)=>from===to?monthLabel(from):from.slice(0,4)===to.slice(0,4)?`${months[Number(from.slice(5,7))-1]} – ${monthLabel(to)}`:`${monthLabel(from)} – ${monthLabel(to)}`;
const provider=v=>({erste:'Erste',wise:'Wise',privatbank:'ПриватБанк',monobank:'monobank',revolut:'Revolut',zen:'ZEN'})[v]??v;
const reasons={previous_incomplete:'немає повних даних за попередній місяць',current_incomplete:'немає повних даних за цей місяць',account_scope_unknown:'не підтверджено, що звіт охоплює всі рахунки Бюджету',account_evidence_missing:'для рахунку немає датованих даних у звіті',account_evidence_stale:'дані рахунку ще не охоплюють цей місяць',day_precision_missing:'є оплата без точної дати'};
const knownNote='Пораховано лише відомі операції за однакові дні. Вікно закінчується найранішою датою даних серед рахунків Бюджету. Повнота виписок не підтверджена.';
/** Previous-month comparison as the fourth fact of the category card. */
export function renderCategoryComparison(comparison,{money}){
 if(!comparison)return '';
 if(!comparison.available&&comparison.reason==='monthly_only')return '';
 const accounts=(comparison.limiters??[]).map(a=>`${esc(provider(a.provider))}${a.multiple?` · ${esc(a.name)} (${esc(a.currency)})`:''}`).join(', ');
 const through=comparison.limiters?.[0]?.through;
 const limiter=accounts?`<small class="ci-limiter">дані <a href="/accounts" data-page="accounts" title="Відкрити Виписки">${accounts}</a>${through?' до '+dayLabel(through):' · дата невідома'}</small>`:'';
 if(!comparison.available)return `<div class="ci-comparison ci-unavailable"><span>До минулого місяця</span><strong>—</strong><small>${esc(reasons[comparison.reason]??'порівняння недоступне')}</small>${limiter}</div>`;
 const c=comparison,known=c.basis==='known_payments';
 const percent=c.percent===null?'':`<em data-private>${c.percent>0?'+':''}${c.percent.toLocaleString('uk-UA',{maximumFractionDigits:1})}%</em>`;
 const base=`<span data-private>${money(c.previous.actual,2)}</span>`;
 const window=known?`1–${dayLabel(c.current.to)} проти 1–${dayLabel(c.previous.to)} · було ${base}`:`було ${base} у ${monthLabel(c.previous.from.slice(0,7))}`;
 return `<div class="ci-comparison"${known?` title="${knownNote}"`:''}><span>До минулого місяця</span><strong><b data-private>${c.delta>0?'+':''}${money(c.delta,2)}</b>${percent}</strong><small>${window}</small>${known?'<small class="ci-known">повнота виписок не підтверджена</small>':''}${limiter}</div>`;
}
function inspection(point,money){
 if(!point)return '';
 const value=point.actual===null?'даних немає':`<span data-private>${money(point.actual,2)}</span>`;
 const plan=point.plan===null?' · бюджет не задано':`${point.actual===null?' · бюджет ':' із '}<span data-private>${money(point.plan,2)}</span>`;
 return `<b>${esc(monthLabel(point.month))}</b> · ${value}${plan}${point.excess>0?` · <span class="ci-over" data-private>+${money(point.excess,2)}</span> понад бюджет`:''}${point.status==='partial'?' · неповні дані':''}${point.edge?' · місяць у періоді частково':''}`;
}
function chart(points,selected,money){
 const values=points.flatMap(p=>[p.actual??0,p.plan??0]);
 const round=v=>{if(!v)return 200;const unit=10**Math.floor(Math.log10(Math.abs(v)/100));return Math.max(200,Math.ceil(Math.abs(v)/100/unit)*unit*100);};
 const max=Math.ceil(round(Math.max(0,...values))/200)*200,min=values.some(v=>v<0)?-Math.ceil(round(Math.min(...values))/200)*200:0,span=max-min;
 const y=v=>100-(v-min)/span*100,step=100/points.length;
 let path='',previous=null;
 for(let i=0;i<points.length;i++){
  const point=points[i];if(point.plan===null){previous=null;continue;}
  const start=i*step,end=(i+1)*step,height=y(point.plan);
  path+=previous===null?`M${start},${height} `:`V${height} `;path+=`H${end} `;previous=height;
 }
 const mid=(max+min)/2;
 return `<div class="ci-plot${points.length>6?' is-dense':''}"><div class="ci-axis" data-private><span>${money(max,0)}</span><span>${money(mid,0)}</span><span>${money(min,0)}</span></div><div class="ci-grid"><svg class="ci-step" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="100" y1="${y(0)}" y2="${y(0)}"/><path d="${path}"/></svg>${points.map(p=>{
  const value=p.actual??0,height=Math.abs(value)/span*100,top=y(Math.max(0,value)),cap=(p.excess??0)/span*100;
  return `<button type="button" class="ci-month${p.status==='partial'?' is-partial':''}${p.month===selected?' is-selected':''}" data-ci-month="${p.month}" aria-pressed="${p.month===selected}" aria-label="${esc(monthLabel(p.month))}: ${p.actual===null?'даних немає':money(p.actual,2)}, бюджет ${p.plan===null?'не задано':money(p.plan,2)}"><svg class="ci-column" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><rect class="ci-bar${value<0?' is-refund':''}" x="22" y="${top}" width="56" height="${p.actual===null?0:Math.max(height,0.7)}" rx="3"/>${cap>0?`<rect class="ci-cap" x="22" y="${top}" width="56" height="${cap}" rx="3"/>`:''}</svg>${p.actual===null?'<em class="ci-gap">—</em>':''}<span class="ci-month-name">${axisMonths[Number(p.month.slice(5,7))-1]}</span></button>`;
 }).join('')}</div></div>`;
}
export function renderCategoryInsights(data,{money,title,prefix='ci-side',inline=false,selected,open={},name=r=>r.description}){
 if(!data)return '<div class="ci-pending" role="status">Завантаження історії…</div>';
 if(data.error)return '<div class="ci-pending"><p>Історію не вдалося завантажити. Операції залишаються доступними.</p><button type="button" class="link" data-action="retryCategoryInsights">Повторити</button></div>';
 // Months before the first data are outside the history, not gaps; gaps inside it stay visible.
 const points=data.months.slice(Math.max(0,data.months.findIndex(p=>p.status!=='missing')));
 if(!points.some(p=>p.month===selected))selected=[...points].reverse().find(p=>p.actual!==null)?.month??points.at(-1)?.month;
 const point=points.find(p=>p.month===selected),top=data.top;
 // Side blocks are always shown; only the inline (narrow) copies collapse. Phones start collapsed, middle widths open.
 const openDefault=typeof globalThis.matchMedia==='function'&&globalThis.matchMedia('(min-width:701px)').matches;
 const block=(kind,label,body)=>inline
  ?`<details class="ci-block ci-${kind}" data-ci-disclosure="${kind}" ${(open[kind]??openDefault)?'open':''}><summary>${label}<span aria-hidden="true">⌄</span></summary><div class="ci-body">${body}</div></details>`
  :`<section class="ci-block ci-${kind}" aria-labelledby="${prefix}-${kind}"><h3 id="${prefix}-${kind}">${label}</h3><div class="ci-body">${body}</div></section>`;
 const range=points.length?rangeLabel(points[0].month,points.at(-1).month):'';
 const history=`<p class="ci-sub">${esc(range)}</p>${chart(points,selected,money)}<div class="ci-legend"><span><i></i>Витрати</span><span><em></em>Бюджет</span>${points.some(p=>p.excess>0)?'<span><i class="ci-excess"></i>Перевищення</span>':''}</div><p class="ci-inspection" aria-live="polite">${inspection(point,money)}</p>`;
 const payments=`<p class="ci-sub">${esc(title)}${top.partial?' · неповні дані':''}</p>${top.items.map((r,i)=>`<div class="ci-payment"><button type="button" id="${prefix}-top-${i}" class="ci-toprow" data-ci-row="${esc(r.rowId)}"><span class="ci-rank">${i+1}</span><span class="ci-topname"><b>${esc(name(r))}</b><small>${esc(dayLabel(r.date))} · ${esc(provider(r.provider))}${r.split?' · частка категорії':''}</small></span><strong data-private>${money(r.amount,2)}</strong></button>${r.findings.map(f=>`<button type="button" class="ci-topflag" data-outlier="${esc(f.id)}">незвична${r.rowIds.length>1?' · окрема частина':''}</button>`).join('')}</div>`).join('')}${!top.items.length?'<p class="ci-sub">Підтверджених оплат за цей період немає.</p>':''}${top.count>3?`<div class="ci-topend"><span>Решта оплат</span><strong data-private>${money(top.remaining,2)}</strong></div>`:''}`;
 return `<div class="ci-blocks${inline?' ci-inline':''}">${block('history','Витрати по місяцях',history)}${block('top','Найбільші оплати',payments)}</div>`;
}
export function mountCategoryInsights(root,data,{money,onSelect,onDisclosure,onOpen}){
 if(!root||!data)return;
 root.querySelectorAll('[data-ci-month]').forEach(button=>button.addEventListener('click',()=>{
  const month=button.dataset.ciMonth;onSelect(month);
  root.querySelectorAll('[data-ci-month]').forEach(b=>{const current=b.dataset.ciMonth===month;b.classList.toggle('is-selected',current);b.setAttribute('aria-pressed',String(current));});
  root.querySelectorAll('.ci-inspection').forEach(p=>{p.innerHTML=inspection(data.months.find(p=>p.month===month),money);});
 }));
 root.querySelectorAll('[data-ci-disclosure]').forEach(details=>details.addEventListener('toggle',()=>onDisclosure(details.dataset.ciDisclosure,details.open)));
 root.querySelectorAll('[data-ci-row]').forEach(button=>button.addEventListener('click',()=>onOpen(button.dataset.ciRow,'#'+button.id)));
}
