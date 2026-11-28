/* Shared presentation helpers for the local website: escaping, Ukrainian month words, provider names, the
   ECharts locale and the ⓘ mark. Pure presentation helpers that tests can evaluate as a script prelude. */
export const esc=v=>String(v??'').replace(/[&<>"']/gu,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/** EUR minor units as exact cents, or rounded half away from zero for whole-euro displays. */
export function exactEuro(minor,digits=2){
 if(minor==null)return '—';
 const value=BigInt(minor),abs=value<0n?-value:value;
 const whole=(digits?abs:abs+50n)/100n;
 const fraction=digits?','+(abs%100n).toString().padStart(2,'0'):'';
 return `${value<0n?'−':''}€${whole.toLocaleString('uk-UA')}${fraction}`;
}
/** Dates in short words (UIP-01): «28 вер 2090». */
export const shortMonths=['січ','лют','бер','кві','тра','чер','лип','сер','вер','жов','лис','гру'];
/** Capitalised short months for chart axes and the period picker. */
export const monthAbbr=['Січ','Лют','Бер','Кві','Тра','Чер','Лип','Сер','Вер','Жов','Лис','Гру'];
export const fullMonths=['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'];
export const providerNames={privatbank:'ПриватБанк',monobank:'monobank',erste:'Erste',wise:'Wise',revolut:'Revolut',zen:'ZEN',ibkr:'IBKR',binance:'Binance',near:'NEAR',ethereum:'Ethereum',cash:'Готівка'};
export const prettyProvider=v=>providerNames[String(v).toLowerCase()]??v;
/** Ukrainian names for automatic ECharts time labels (capital, investment and NEAR charts). */
export const echartsLocale={time:{month:fullMonths,monthAbbr,dayOfWeek:['Неділя','Понеділок','Вівторок','Середа','Четвер','Пʼятниця','Субота'],dayOfWeekAbbr:['нд','пн','вт','ср','чт','пт','сб']}};
/** The ⓘ mark (UIP-01). */
export const infoIcon='<svg class="mw-info" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/></svg>';
/** An explanation moved off the page (UIP-01/UIP-08): a button whose `data-tip` opens on click, tap, hover or focus (app.js popover) and whose name reads it. */
export const infoTip=text=>`<button type="button" class="mw-tip" aria-label="${esc(text)}" data-tip="${esc(text)}">${infoIcon}</button>`;
