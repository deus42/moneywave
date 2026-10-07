import {cashAnalysisHtml} from './investment-analytics.js';
import {investmentHistoryHtml} from './capital-chart.js';
import {nearPerformanceHtml} from './near-performance.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=(v,digits=2)=>Number(v).toLocaleString('uk-UA',{maximumFractionDigits:digits});
const usd=v=>v==null?'—':`${Number(v)<0?'−':''}$${number(Math.abs(Number(v))/100)}`;
const pct=v=>v==null?'—':`${v>0?'+':''}${number(v)}%`;
const quantityLabel=part=>part.quantity==null?'—':/^-?\d+(?:\.\d+)?$/u.test(part.quantity)?`${number(part.quantity,6)}${part.asset?' '+part.asset:''}`:part.quantity;
// Card header shared by every block of the page, as on the overview: a title with a quiet subtitle.
const cardHead=(id,title,subtitle)=>`<div class="invest-card-head"><div class="invest-card-title"><h2 id="${id}">${esc(title)}</h2><span>${subtitle}</span></div></div>`;
/** Overview-style headline: a small currency sign and cents around the exact formatted amount. */
function heroAmount(text){
 const match=/^([+−-]?)([€$])(.+?)(,\d+)?$/u.exec(text);
 if(!match)return esc(text);
 const [,sign,currency,whole,cents='']=match;
 return `<span class="invest-currency">${sign}${currency}</span>${esc(whole)}${cents?`<span class="invest-cents">${esc(cents)}</span>`:''}`;
}

/** Select existing server totals; never recalculate financial totals in the browser. */
export function investmentPoints(history,range,asOf){
 return history.filter(p=>p.asOf>=range.from&&p.asOf<=range.to&&p.asOf<=asOf&&(p.brokerMinor!=null||p.cryptoValuedCount>0||p.bankValuedCount>0));
}

/** Adds the same-flow S&P 500 alternatives (EUR, per source scope; cash as the same stored euros) to the capital
    points of the same date. Exact server strings only: no interpolation, conversion or arithmetic. */
export function withBenchmarks(points,comparisons){
 const series=(list,key)=>new Map((list??[]).filter(p=>p[key]!=null).map(p=>[p.date,p[key]]));
 const broker=series(comparisons?.broker?.points,'eurMinor'),near=series(comparisons?.near?.points,'eurMinor'),cash=series(comparisons?.cash?.alternatives?.points,'spxMinor');
 if(!broker.size&&!near.size&&!cash.size)return points;
 return points.map(p=>({...p,brokerSpxMinor:broker.get(p.asOf)??null,nearSpxMinor:near.get(p.asOf)??null,bankSpxMinor:cash.get(p.asOf)??null}));
}

/** The capital chart's components with their server subtotals, in the chart's colours; unvalued components show a dash. */
function capitalParts(capital,{money}){
 const positions=capital.positions??[],brokers=positions.filter(p=>p.type==='brokerage'),cash=positions.filter(p=>p.type!=='brokerage'),crypto=capital.crypto??[];
 const parts=[];
 if(brokers.length)parts.push(['IBKR','ibkr',brokers.some(p=>p.reportMinor!=null)?capital.brokerMinor:null]);
 if(crypto.length)parts.push(['Крипто','crypto',crypto.some(p=>p.eurMinor!=null)?capital.cryptoMinor:null]);
 if(cash.length)parts.push(['Гроші','banks',cash.some(p=>p.reportMinor!=null)?capital.bankNetMinor:null]);
 if(!parts.length)return '';
 return `<div class="invest-parts">${parts.map(([label,tone,value])=>`<div class="invest-part capital-line-${tone}"><span><i aria-hidden="true"></i>${label}</span><strong data-private>${esc(value==null?'—':money(value,0))}</strong></div>`).join('')}</div>`;
}

function holdings(capital,{money,date}){
 const brokers=(capital.positions??[]).filter(p=>p.type==='brokerage');
 const positions=[...brokers.map(p=>({name:p.name,tone:'ibkr',value:p.reportMinor,stamp:p.observedAt,
  detail:`${esc(p.currency)} · ${esc(p.source==='owner_cash_confirmation'?'підтверджений кеш':'брокерський NAV')}`,
  parts:`<div class="invest-position-part"><span>Баланс ${esc(p.currency)}</span><strong data-private>${esc(usd(p.nativeMinor))}</strong></div>`})),
 ...(capital.crypto??[]).map(p=>({name:p.chain==='near'?'NEAR':p.chain==='ethereum'?'Ethereum':p.chain,tone:'crypto',value:p.eurMinor,stamp:p.observedAt.slice(0,10),ledger:p.ledgerNear?.day,
  detail:p.market?`Ціна ${esc(date(p.market.capturedAt))}`:p.historical?'Історична оцінка':'Збережена оцінка',
  parts:p.parts.map(part=>`<div class="invest-position-part"><span>${esc(part.label)}</span><strong data-private>${esc(quantityLabel(part))}</strong></div>`).join(''),
 }))];
 if(!positions.length)return '<p class="empty">На цю дату немає інвестиційних позицій.</p>';
 return `<div class="invest-holdings">${positions.map(p=>`<details class="invest-holding"><summary><i class="invest-dot capital-line-${p.tone}" aria-hidden="true"></i><span class="invest-holding-name"><strong>${esc(p.name)}</strong><small class="invest-holding-meta">${p.detail}</small></span><strong class="invest-holding-value" data-private>${esc(money(p.value,2))}</strong><span class="invest-chevron" aria-hidden="true">⌄</span></summary><div class="invest-holding-detail">${p.parts}<span class="invest-caption">${p.ledger&&p.ledger!==p.stamp?`NEAR на ${esc(date(p.ledger))} · решта на ${esc(date(p.stamp))}`:`Залишок на ${esc(date(p.stamp))}`}</span></div></details>`).join('')}</div>`;
}

const month=d=>`${d.slice(5,7)}.${d.slice(0,4)}`;
// Report amounts: whole dollars in figures and bars, exact cents in the headline; the sign and currency always shown.
const dollars=(v,digits=0)=>v==null?'—':`${Number(v)<0?'−':Number(v)>0?'+':''}$${(Math.abs(Number(v))/100).toLocaleString('uk-UA',{minimumFractionDigits:digits,maximumFractionDigits:digits})}`;
const plainDollars=v=>v==null?'—':`$${(Math.abs(Number(v))/100).toLocaleString('uk-UA',{maximumFractionDigits:0})}`;
// One horizontal bar per row, scaled to the largest magnitude; SVG widths keep the page free of inline styles.
const bars=rows=>{const max=Math.max(...rows.map(r=>Math.abs(r.value)),0)||1;return `<div class="ibkr-bars">${rows.map(r=>`<div class="ibkr-bar${r.value<0?' ibkr-bar-loss':''}"><span>${esc(r.label)}</span><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect width="${(Math.abs(r.value)/max*100).toFixed(2)}" height="8" rx="4"/></svg><strong data-private>${esc(r.text)}</strong></div>`).join('')}</div>`;};

/** IBKR report (owner request 2026-09-29): the source-period profit, return, flows and the lead over the same flows
    in S&P 500, then the years and the best closed positions. Exact source figures only; the browser never adds them up. */
function brokerReport(broker,lead,{date}){
 if(!broker)return '';
 const instruments=broker.attribution?.instruments??[],closed=instruments.filter(p=>p.realized!==0),winners=closed.filter(p=>p.realized>0);
 const best=[...winners].sort((a,b)=>b.realized-a.realized).slice(0,5),gain=v=>Number(v)>=0?'ibkr-gain':'ibkr-loss';
 return `<section class="invest-card invest-broker" aria-labelledby="invest-broker-title">${cardHead('invest-broker-title','IBKR · мої результати',`${esc(month(broker.start))} — ${esc(month(broker.end))} · USD`)}
 <div class="ibkr-hero"><div class="invest-capital ${gain(broker.profitMinor)}" data-private>${heroAmount(dollars(broker.profitMinor,2))}</div><span class="invest-caption">прибуток після комісій, до податків</span></div>
 <dl class="ibkr-figures"><div><dt>Дохідність · TWR</dt><dd class="${gain(broker.twr)}" data-private>${pct(broker.twr)}</dd></div><div><dt>Внесено</dt><dd data-private>${esc(plainDollars(broker.depositsMinor))}</dd></div><div><dt>Виведено</dt><dd data-private>${esc(plainDollars(broker.withdrawalsMinor))}</dd></div>${lead?`<div title="Ті самі внески й виведення в CSPX; після цієї дати S&amp;P-варіант уже не покрив би виведень"><dt>Проти S&amp;P 500</dt><dd class="${gain(lead.differenceMinor)}" data-private>${esc(dollars(lead.differenceMinor))}</dd><small>на ${esc(date(lead.date))}</small></div>`:''}</dl>
 <div class="ibkr-columns">${broker.annualReturns.length?`<div class="ibkr-block"><h3>По роках</h3>${bars(broker.annualReturns.map(r=>({label:String(r.year),value:r.twr,text:pct(r.twr)})))}</div>`:''}${best.length?`<div class="ibkr-block"><h3>Найкращі угоди</h3>${bars(best.map(p=>({label:p.symbol,value:p.realized,text:dollars(p.realized)})))}<p class="invest-caption" data-private>${winners.length} з ${closed.length} позицій у плюс</p></div>`:''}</div></section>`;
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
 ${cashAnalysisHtml(data,capital,{money,date})}${nearPerformanceHtml(data.nearPerformance,{money,date,benchmark:data.comparisons?.near,quote:data.nearQuote})}
 ${brokerReport(broker,data.comparisons?.broker?.lead??null,{date})}
 </div>`;
}
