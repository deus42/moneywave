/* Period selector (UIP-10): the toolbar with ‹ period ›, its popover of presets and the two-year month-range calendar.
   Every function receives the state it reads, so the picker renders and is tested without the rest of the site.
   State: `period` (selected key), `months` (calendar months with data, ascending `YYYY-MM`), `range` ({from,to} dates of the
   selected view), `today` (`YYYY-MM-DD` of the current capital), `validPeriod(key)` and, while a range is being chosen, `rangeAnchor`. */
import {esc,monthAbbr,fullMonths,shortMonths} from './format.js';

const periodIcons={prev:'<path d="m15 18-6-6 6-6"/>',next:'<path d="m9 18 6-6-6-6"/>',down:'<path d="m6 9 6 6 6-6"/>',check:'<path d="M20 6 9 17l-5-5"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18"/>'};
export const periodIcon=(name,cls='')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${periodIcons[name]}</svg>`;
export const shiftMonthKey=(month,n)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-1+n,1)).toISOString().slice(0,7);
export const monthCount=(from,to)=>(Number(to.slice(0,4))-Number(from.slice(0,4)))*12+Number(to.slice(5,7))-Number(from.slice(5,7))+1;
/** A custom range key `YYYY-MM..YYYY-MM`, or null. */
export const monthRange=value=>{const match=/^(\d{4}-(?:0[1-9]|1[0-2]))\.\.(\d{4}-(?:0[1-9]|1[0-2]))$/u.exec(value??'');return match&&match[1]<=match[2]?{from:match[1],to:match[2]}:null;};
const shortDate=v=>{const [y,m,d]=String(v??'').slice(0,10).split('-');return y&&m?`${d?`${Number(d)} `:''}${shortMonths[Number(m)-1]} ${y}`:y||'—';};
const yearsOf=months=>[...new Set(months.map(m=>m.slice(0,4)))];

/** The selected period in words: «Вересень 2090», «2090», «Січ 2090 — Бер 2090», «Весь період». */
export function titlePeriod(period){
 const range=monthRange(period);
 if(range)return `${monthAbbr[Number(range.from.slice(5))-1]} ${range.from.slice(0,4)} — ${monthAbbr[Number(range.to.slice(5))-1]} ${range.to.slice(0,4)}`;
 return period==='all'?'Весь період':period==='last12'?'Останні 12 місяців':period.length===4?period:`${fullMonths[Number(period.slice(5))-1]} ${period.slice(0,4)}`;
}

/** The ‹ and › targets: the same-length range before and after, the neighbouring year or month; null where there is none. */
export function periodNeighbours({period,months,validPeriod}){
 const range=monthRange(period);
 if(range){const n=monthCount(range.from,range.to),prev=`${shiftMonthKey(range.from,-n)}..${shiftMonthKey(range.to,-n)}`,next=`${shiftMonthKey(range.from,n)}..${shiftMonthKey(range.to,n)}`;return [validPeriod(prev)?prev:null,validPeriod(next)?next:null];}
 const adjacent=period.length===4?yearsOf(months):months,index=adjacent.indexOf(period);
 return [adjacent[index-1]??null,index>=0?adjacent[index+1]??null:null];
}

/** Two years of month buttons ending at `year` (the last year with data when `year` has none). */
export function periodCalendarHtml({year,period,months,range,today,validPeriod,rangeAnchor=null}){
 const years=yearsOf(months),right=years.includes(year)?year:years.at(-1),index=years.indexOf(right),left=years[index-1]??null,current=today.slice(0,7),available=new Set(months);
 const selected=rangeAnchor?{from:rangeAnchor,to:rangeAnchor}:period==='all'?null:{from:range.from.slice(0,7),to:range.to.slice(0,7)};
 const grid=y=>`<div class="period-year-block"><div class="period-year-head"><strong>${y}</strong><button type="button" class="period-option period-year-option" data-period="${y}" aria-pressed="${period===y}" ${validPeriod(y)?'':'disabled'}>Весь рік</button></div><div class="period-month-grid" role="group" aria-label="Місяці ${y}">${monthAbbr.map((label,i)=>{
  const p=`${y}-${String(i+1).padStart(2,'0')}`,inside=!!selected&&p>=selected.from&&p<=selected.to;
  const cls=[p===current?'is-current':'',selected&&p===selected.from?'is-start':'',selected&&p===selected.to?'is-end':'',inside&&p!==selected.from&&p!==selected.to?'in-range':''].filter(Boolean).join(' ');
  return `<button type="button" class="period-option period-month ${cls}" data-range-month="${p}" aria-label="${fullMonths[i]} ${y}" aria-pressed="${inside}" ${available.has(p)?'':'disabled'}>${label}</button>`;
 }).join('')}</div></div>`;
 const hint=rangeAnchor?`З ${monthAbbr[Number(rangeAnchor.slice(5))-1]} ${rangeAnchor.slice(0,4)} — обери кінець`:'Обери початок і кінець діапазону';
 return `<div class="period-range-picker" data-right="${right}"><div class="period-calendar-heading"><button type="button" class="period-year-step" data-calendar-year="${years[index-1]??''}" aria-label="Попередній рік" ${index>0?'':'disabled'}>${periodIcon('prev')}</button><span class="period-range-hint" aria-live="polite">${hint}</span><button type="button" class="period-year-step" data-calendar-year="${years[index+1]??''}" aria-label="Наступний рік" ${index>=0&&index<years.length-1?'':'disabled'}>${periodIcon('next')}</button></div><div class="period-years">${left?grid(left):''}${grid(right)}</div></div>`;
}

/** The whole period toolbar: ‹ trigger ›, and the hidden popover with presets and the calendar. */
export function renderPeriodToolbar(state){
 const {period,months,range,today,validPeriod}=state;
 const years=yearsOf(months),currentMonth=today.slice(0,7),currentYear=today.slice(0,4);
 const priorMonth=shiftMonthKey(currentMonth,-1);
 const year=monthRange(period)?.to.slice(0,4)??(/^\d{4}/u.test(period)?period.slice(0,4):years.includes(currentYear)?currentYear:years.at(-1));
 const short=m=>`${monthAbbr[Number(m.slice(5))-1]} ${m.slice(0,4)}`;
 const choices=[['Цей місяць',currentMonth,short(currentMonth)],['Минулий місяць',priorMonth,short(priorMonth)],['Цей рік',currentYear,currentYear],['Останні 12 місяців','last12','12 міс.'],['Весь період','all',`з ${years[0]}`]];
 const [prev,next]=periodNeighbours(state);
 return `<div class="period-toolbar"><div class="period-control"><div class="period-bar"><button type="button" id="period-previous" class="period-step" data-period="${prev??''}" aria-label="Попередній період" ${prev?'':'disabled'}>${periodIcon('prev')}</button><button type="button" id="period-trigger" class="period-trigger" data-action="periodPicker" aria-haspopup="dialog" aria-expanded="false" aria-controls="period-popover">${periodIcon('calendar','period-icon')}<span class="period-trigger-text"><strong>${esc(titlePeriod(period))}</strong><small>${shortDate(range.from)} – ${shortDate(range.to)}</small></span>${periodIcon('down','period-chevron')}</button><button type="button" id="period-next" class="period-step" data-period="${next??''}" aria-label="Наступний період" ${next?'':'disabled'}>${periodIcon('next')}</button></div><div id="period-popover" class="period-popover" role="dialog" aria-label="Вибрати період" hidden><div class="period-presets" role="group" aria-label="Швидкий вибір"><span class="period-label">Швидкий вибір</span>${choices.map(([label,value,hint])=>`<button type="button" class="period-option period-preset" data-period="${value}" aria-pressed="${period===value}" ${validPeriod(value)?'':'disabled'}><span>${label}</span><small>${esc(hint)}</small>${periodIcon('check','period-check')}</button>`).join('')}</div><div id="period-calendar" class="period-calendar">${periodCalendarHtml({...state,year})}</div></div></div></div>`;
}

/** While a range start is chosen, shades the months between it and the hovered or focused one. */
export function previewRange(root,rangeAnchor,target){
 const month=target?.closest?.('[data-range-month]')?.dataset.rangeMonth;
 if(!rangeAnchor||!month)return;
 const [from,to]=[rangeAnchor,month].sort();
 root.querySelectorAll('#period-calendar [data-range-month]').forEach(el=>{const m=el.dataset.rangeMonth;el.classList.toggle('in-preview',m>from&&m<to);el.classList.toggle('is-preview-end',m===month&&m!==rangeAnchor);});
}

/** Opens the popover and focuses the selected choice; false when it was already open. */
export function openPeriodPopover(root){
 const popover=root.querySelector('#period-popover');if(!popover||!popover.hidden)return false;
 popover.hidden=false;root.querySelector('#period-trigger')?.setAttribute('aria-expanded','true');
 (popover.querySelector('[aria-pressed=true]')??popover.querySelector('button:not(:disabled)'))?.focus({preventScroll:true});
 return true;
}

/** Hides the popover; false when it was not open. */
export function closePeriodPopover(root){
 const popover=root.querySelector('#period-popover');if(!popover||popover.hidden)return false;
 popover.hidden=true;root.querySelector('#period-trigger')?.setAttribute('aria-expanded','false');
 return true;
}
