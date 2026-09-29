import {cashAnalysisHtml,brokerHistoryHtml} from './investment-analytics.js';
import {investmentHistoryHtml} from './capital-chart.js';
import {nearPerformanceHtml} from './near-performance.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=(v,digits=2)=>Number(v).toLocaleString('uk-UA',{maximumFractionDigits:digits});
const usd=v=>v==null?'—':`${Number(v)<0?'−':''}$${number(Math.abs(Number(v))/100)}`;
const signedUsd=v=>`${Number(v)>0?'+':''}${usd(v)}`;
const pct=v=>v==null?'—':`${v>0?'+':''}${number(v)}%`;
const quantityLabel=part=>part.quantity==null?'—':/^-?\d+(?:\.\d+)?$/u.test(part.quantity)?`${number(part.quantity,6)}${part.asset?' '+part.asset:''}`:part.quantity;
const assetClass={Stocks:'Акції',ETFs:'ETF',Options:'Опціони'};
// Card header shared by every block of the page, as on the overview: a title with a quiet subtitle.
const cardHead=(id,title,subtitle)=>`<div class="invest-card-head"><div class="invest-card-title"><h2 id="${id}">${esc(title)}</h2><span>${subtitle}</span></div></div>`;
/** Overview-style headline: a small currency sign and cents around the exact formatted amount. */
function heroAmount(text){
 const match=/^([−-]?)([€$])(.+?)(,\d+)?$/u.exec(text);
 if(!match)return esc(text);
 const [,sign,currency,whole,cents='']=match;
 return `<span class="invest-currency">${sign}${currency}</span>${esc(whole)}${cents?`<span class="invest-cents">${esc(cents)}</span>`:''}`;
}

/** Select existing server totals; never recalculate financial totals in the browser. */
export function investmentPoints(history,range,asOf){
 return history.filter(p=>p.asOf>=range.from&&p.asOf<=range.to&&p.asOf<=asOf&&(p.brokerMinor!=null||p.cryptoValuedCount>0||p.bankValuedCount>0));
}

/** Adds the same-flow S&P 500 alternatives (EUR, per source scope) to the capital points of the same date.
    Exact server strings only: no interpolation, conversion or arithmetic. */
export function withBenchmarks(points,comparisons){
 const series=key=>new Map((comparisons?.[key]?.points??[]).filter(p=>p.eurMinor!=null).map(p=>[p.date,p.eurMinor])),broker=series('broker'),near=series('near');
 if(!broker.size&&!near.size)return points;
 return points.map(p=>({...p,brokerSpxMinor:broker.get(p.asOf)??null,nearSpxMinor:near.get(p.asOf)??null}));
}

/** The capital chart's components with their server subtotals, in the chart's colours; unvalued components show a dash. */
function capitalParts(capital,{money}){
 const positions=capital.positions??[],brokers=positions.filter(p=>p.type==='brokerage'),cash=positions.filter(p=>p.type!=='brokerage'),crypto=capital.crypto??[];
 const parts=[];
 if(brokers.length)parts.push(['IBKR','ibkr',brokers.some(p=>p.reportMinor!=null)?capital.brokerMinor:null]);
 if(crypto.length)parts.push(['Крипто','crypto',crypto.some(p=>p.eurMinor!=null)?capital.cryptoMinor:null]);
 if(cash.length)parts.push(['Кеш','banks',cash.some(p=>p.reportMinor!=null)?capital.bankNetMinor:null]);
 if(!parts.length)return '';
 return `<div class="invest-parts">${parts.map(([label,tone,value])=>`<div class="invest-part capital-line-${tone}"><span><i aria-hidden="true"></i>${label}</span><strong data-private>${esc(value==null?'—':money(value,0))}</strong></div>`).join('')}</div>`;
}

function holdings(capital,{money,date}){
 const brokers=(capital.positions??[]).filter(p=>p.type==='brokerage');
 const positions=[...brokers.map(p=>({name:p.name,tone:'ibkr',value:p.reportMinor,stamp:p.observedAt,
  detail:`${esc(p.currency)} · ${esc(p.source==='owner_cash_confirmation'?'підтверджений кеш':'брокерський NAV')}`,
  parts:`<div class="invest-position-part"><span>Баланс ${esc(p.currency)}</span><strong data-private>${esc(usd(p.nativeMinor))}</strong></div>`})),
 ...(capital.crypto??[]).map(p=>({name:p.chain==='near'?'NEAR':p.chain==='ethereum'?'Ethereum':p.chain,tone:'crypto',value:p.eurMinor,stamp:p.observedAt.slice(0,10),
  detail:p.market?`Ціна ${esc(date(p.market.capturedAt))}`:p.historical?'Історична оцінка':'Збережена оцінка',
  parts:p.parts.map(part=>`<div class="invest-position-part"><span>${esc(part.label)}</span><strong data-private>${esc(quantityLabel(part))}</strong></div>`).join(''),
 }))];
 if(!positions.length)return '<p class="empty">На цю дату немає інвестиційних позицій.</p>';
 return `<div class="invest-holdings">${positions.map(p=>`<details class="invest-holding"><summary><i class="invest-dot capital-line-${p.tone}" aria-hidden="true"></i><span class="invest-holding-name"><strong>${esc(p.name)}</strong><small class="invest-holding-meta">${p.detail}</small></span><strong class="invest-holding-value" data-private>${esc(money(p.value,2))}</strong><span class="invest-chevron" aria-hidden="true">⌄</span></summary><div class="invest-holding-detail">${p.parts}<span class="invest-caption">Залишок на ${esc(date(p.stamp))}</span></div></details>`).join('')}</div>`;
}

function brokerResults(broker,{date,trades,comparison}){
 if(!broker)return comparison?.points.length?`<section class="invest-card invest-broker" aria-labelledby="invest-broker-title">${cardHead('invest-broker-title','IBKR · історія','USD')}${brokerHistoryHtml(null,comparison)}</section>`:'';
 const attribution=broker.attribution;
 const top=attribution?.instruments.filter(p=>p.realized>0).slice(0,5)??[];
 const max=top[0]?.realized??1;
 return `<section class="invest-card invest-broker" aria-labelledby="invest-broker-title">${cardHead('invest-broker-title','Результат IBKR',`${esc(date(broker.start))} — ${esc(date(broker.end))} · USD`)}
 <div class="invest-result-grid"><div class="invest-result-main"><span class="invest-label">Прибуток після витрат</span><strong class="invest-result-value" data-private>${esc(signedUsd(broker.profitMinor))}</strong><span class="invest-caption">До особистих податків</span><dl class="invest-result-metrics"><div><dt>TWR</dt><dd data-private>${pct(broker.twr)}</dd></div><div><dt>Просідання у звіті</dt><dd data-private>−${number(broker.drawdown)}%</dd></div></dl></div><div class="invest-contributors"><h3>Внесок у реалізований результат</h3>${top.map(p=>`<div class="invest-contributor"><span>${esc(p.symbol)}</span><svg viewBox="0 0 100 7" preserveAspectRatio="none" aria-hidden="true"><rect width="${(p.realized/max*100).toFixed(2)}" height="7" rx="3.5"/></svg><strong data-private>${esc(signedUsd(p.realized))}</strong></div>`).join('')}</div></div>
 ${brokerHistoryHtml(trades,comparison)}
 <details class="invest-source-detail"><summary>Усі результати й джерело <span aria-hidden="true">+</span></summary><div class="invest-source-body"><dl class="invest-source-metrics"><div><dt>Внесено</dt><dd data-private>${esc(usd(broker.depositsMinor))}</dd></div><div><dt>Виведено</dt><dd data-private>${esc(usd(broker.withdrawalsMinor))}</dd></div><div><dt>Комісії та відсотки, нетто</dt><dd data-private>${esc(usd(broker.costsMinor))}</dd></div></dl><div class="invest-annual">${broker.annualReturns.map(r=>`<div><span>${r.year}</span><strong data-private>${pct(r.twr)}</strong></div>`).join('')}</div>${attribution?`<div class="table-wrap"><table class="data invest-attribution"><thead><tr><th>Інструмент</th><th>Тип</th><th>Реалізовано, USD</th><th>Нереалізовано, USD</th></tr></thead><tbody>${attribution.instruments.map(p=>`<tr><td>${esc(p.symbol)}<small>${esc(p.name)}</small></td><td>${assetClass[p.assetClass]}</td><td data-private>${esc(signedUsd(p.realized))}</td><td data-private>${esc(signedUsd(p.unrealized))}</td></tr>`).join('')}</tbody><tfoot><tr><th>Разом</th><td></td><td data-private>${esc(signedUsd(attribution.realized))}</td><td data-private>${esc(signedUsd(attribution.unrealized))}</td></tr></tfoot></table></div>`:''}</div></details></section>`;
}

export function renderInvestments(data,capital,{money,date,hasHistory,benchmark=false}){
 if(!data)return '<div class="head"><h1 tabindex="-1">Інвестиції</h1></div><p class="empty">Завантаження…</p>';
 const {broker,near}=data;
 const hasHoldings=capital.positions?.some(p=>p.reportMinor!=null)||capital.crypto?.some(p=>p.eurMinor!=null);
 return `<div class="head"><h1 tabindex="-1">Інвестиції</h1></div><div class="investments-page">
 <section class="invest-card invest-portfolio" aria-labelledby="invest-capital-title">${cardHead('invest-capital-title','Інвестиційний капітал',`на ${esc(date(capital.asOf))}`)}
 <div class="invest-capital" data-private>${hasHoldings?heroAmount(money(capital.knownNetMinor,2)):'—'}</div>${hasHoldings?capitalParts(capital,{money}):''}
 ${holdings(capital,{money,date})}${hasHistory?investmentHistoryHtml({benchmark}):''}
 ${!data.nearPerformance&&near?.rewards!=null?`<div class="invest-rewards"><span>Винагороди стейкінгу</span><strong data-private>+${number(near.rewards)} NEAR</strong><small>${esc(date(near.from))} — ${esc(date(near.through))}</small></div>`:''}
 </section>
 ${cashAnalysisHtml(data,capital,{money,date})}${nearPerformanceHtml(data.nearPerformance,{money,date,benchmark:data.comparisons?.near})}
 ${brokerResults(broker,{date,trades:data.brokerTrades,comparison:data.comparisons?.broker})}
 </div>`;
}
