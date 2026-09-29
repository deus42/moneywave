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

/** Select existing server totals; never recalculate financial totals in the browser. */
export function investmentPoints(history,range,asOf){
 return history.filter(p=>p.asOf>=range.from&&p.asOf<=range.to&&p.asOf<=asOf&&(p.brokerMinor!=null||p.cryptoValuedCount>0||p.bankValuedCount>0));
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
 return `<div class="invest-holdings">${positions.map(p=>`<details class="invest-holding"><summary><span class="invest-holding-name"><i class="capital-line-${p.tone}" aria-hidden="true"></i><strong>${esc(p.name)}</strong></span><span class="invest-holding-meta">${p.detail}</span><strong class="invest-holding-value" data-private>${esc(money(p.value,2))}</strong><span class="invest-chevron" aria-hidden="true">⌄</span></summary><div class="invest-holding-detail">${p.parts}<span class="invest-caption">Залишок на ${esc(date(p.stamp))}</span></div></details>`).join('')}</div>`;
}

function strategy(journal){
 if(!journal)return '';
 const s=journal.strategy;
 return `<section class="invest-strategy"><div class="section-head"><h2>Мій план</h2><span class="invest-caption">Намір</span></div>
 <div class="invest-plan-path"><div class="invest-plan-origin"><span class="invest-step">01</span><h3>Концентровані ставки</h3><p>${esc(s.trigger)}</p></div><div class="invest-plan-arrow" aria-hidden="true">→</div><div class="invest-plan-targets"><div class="invest-plan-core"><span class="invest-step">02 · Основа</span><h3>${esc(s.core)}</h3><strong class="invest-horizon">${s.horizonMinYears}–${s.horizonMaxYears} <span>років</span></strong><p>${esc(s.coreNote)}</p></div><div class="invest-plan-satellite"><h3>${esc(s.satellite)}</h3><p>${esc(s.satelliteNote)}</p></div></div></div></section>`;
}

function brokerResults(broker,{date,trades,comparison}){
 if(!broker)return comparison?.points.length?`<section class="invest-broker"><div class="section-head"><h2>IBKR · історія</h2></div>${brokerHistoryHtml(null,comparison)}</section>`:'';
 const attribution=broker.attribution;
 const top=attribution?.instruments.filter(p=>p.realized>0).slice(0,5)??[];
 const max=top[0]?.realized??1;
 return `<section class="invest-broker"><div class="section-head"><h2>Результат IBKR</h2><span class="invest-caption">${esc(date(broker.start))} — ${esc(date(broker.end))} · USD</span></div>
 <div class="invest-result-grid"><div class="invest-result-main"><span class="invest-label">Прибуток після витрат</span><strong class="invest-result-value" data-private>${esc(signedUsd(broker.profitMinor))}</strong><span class="invest-caption">До особистих податків</span><dl class="invest-result-metrics"><div><dt>TWR</dt><dd data-private>${pct(broker.twr)}</dd></div><div><dt>Просідання у звіті</dt><dd data-private>−${number(broker.drawdown)}%</dd></div></dl></div><div class="invest-contributors"><h3>Внесок у реалізований результат</h3>${top.map(p=>`<div class="invest-contributor"><span>${esc(p.symbol)}</span><svg viewBox="0 0 100 7" preserveAspectRatio="none" aria-hidden="true"><rect width="${(p.realized/max*100).toFixed(2)}" height="7" rx="3.5"/></svg><strong data-private>${esc(signedUsd(p.realized))}</strong></div>`).join('')}</div></div>
 <details class="invest-source-detail"><summary>Усі результати й джерело <span aria-hidden="true">+</span></summary><div class="invest-source-body"><dl class="invest-source-metrics"><div><dt>Внесено</dt><dd data-private>${esc(usd(broker.depositsMinor))}</dd></div><div><dt>Виведено</dt><dd data-private>${esc(usd(broker.withdrawalsMinor))}</dd></div><div><dt>Комісії та відсотки, нетто</dt><dd data-private>${esc(usd(broker.costsMinor))}</dd></div></dl><div class="invest-annual">${broker.annualReturns.map(r=>`<div><span>${r.year}</span><strong data-private>${pct(r.twr)}</strong></div>`).join('')}</div>${attribution?`<div class="table-wrap"><table class="data invest-attribution"><thead><tr><th>Інструмент</th><th>Тип</th><th>Реалізовано, USD</th><th>Нереалізовано, USD</th></tr></thead><tbody>${attribution.instruments.map(p=>`<tr><td>${esc(p.symbol)}<small>${esc(p.name)}</small></td><td>${assetClass[p.assetClass]}</td><td data-private>${esc(signedUsd(p.realized))}</td><td data-private>${esc(signedUsd(p.unrealized))}</td></tr>`).join('')}</tbody><tfoot><tr><th>Разом</th><td></td><td data-private>${esc(signedUsd(attribution.realized))}</td><td data-private>${esc(signedUsd(attribution.unrealized))}</td></tr></tfoot></table></div>`:''}</div></details>${brokerHistoryHtml(trades,comparison)}</section>`;
}

function review(journal){
 if(!journal?.insights.length)return '';
 return `<details class="invest-source-detail invest-review"><summary>Розбір підходу <span aria-hidden="true">+</span></summary><div class="invest-review-grid">${['strength','lesson'].map(kind=>`<div><h3>${kind==='strength'?'Що спрацювало':'Що вдосконалити'}</h3>${journal.insights.filter(i=>i.kind===kind).map(i=>`<div class="invest-insight"><strong>${esc(i.title)}</strong><p>${esc(i.body)}</p></div>`).join('')}</div>`).join('')}</div></details>`;
}

export function renderInvestments(data,capital,{money,date,hasHistory}){
 if(!data)return '<div class="head"><h1 tabindex="-1">Інвестиції</h1></div><p class="empty">Завантаження…</p>';
 const {journal,broker,near}=data;
 const hasHoldings=capital.positions?.some(p=>p.reportMinor!=null)||capital.crypto?.some(p=>p.eurMinor!=null);
 return `<div class="head"><h1 tabindex="-1">Інвестиції</h1></div><div class="investments-page">
 <section class="invest-portfolio"><div class="invest-portfolio-heading"><div><span class="invest-label">Інвестиційний капітал</span><strong class="invest-capital" data-private>${esc(hasHoldings?money(capital.knownNetMinor,2):'—')}</strong></div><div class="invest-portfolio-context"><span>${esc(date(capital.asOf))}</span></div></div>
 ${hasHistory?investmentHistoryHtml():''}${holdings(capital,{money,date})}
 ${!data.nearPerformance&&near?.rewards!=null?`<div class="invest-rewards"><span>Винагороди стейкінгу</span><strong data-private>+${number(near.rewards)} NEAR</strong><small>${esc(date(near.from))} — ${esc(date(near.through))}</small></div>`:''}
 </section>
 ${cashAnalysisHtml(data,capital,{money,date})}${nearPerformanceHtml(data.nearPerformance,{money,date,benchmark:data.comparisons?.near})}
 ${strategy(journal)}${brokerResults(broker,{date,trades:data.brokerTrades,comparison:data.comparisons?.broker})}${review(journal)}
 ${journal?`<details class="invest-source-detail invest-philosophy"><summary>Мій підхід <span aria-hidden="true">+</span></summary><div class="invest-source-body"><p>${esc(journal.approach)}</p><span class="invest-caption">Мої нотатки · ${esc(date(journal.recordedAt))}</span></div></details>`:''}
 </div>`;
}
