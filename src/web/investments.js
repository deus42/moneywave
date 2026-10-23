import {cashAnalysisHtml,shares} from './investment-analytics.js';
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

/** One position row, expandable to its parts and dates (IBKR brokers and crypto wallets). */
function position(p,{money,date}){
 return `<details class="invest-holding"><summary><i class="invest-dot capital-line-${p.tone}" aria-hidden="true"></i><span class="invest-holding-name"><strong>${esc(p.name)}</strong><small class="invest-holding-meta">${p.detail}</small></span><strong class="invest-holding-value" data-private>${esc(money(p.value,2))}</strong><span class="invest-chevron" aria-hidden="true">⌄</span></summary><div class="invest-holding-detail">${p.parts}<span class="invest-caption">${p.ledger&&p.ledger!==p.stamp?`NEAR на ${esc(date(p.ledger))} · решта на ${esc(date(p.stamp))}`:`Залишок на ${esc(date(p.stamp))}`}</span></div></details>`;
}

/** Dashboard allocation (2026-10-07): the components with their server subtotals and display shares, an allocation bar,
    and each component's positions under it. Unvalued components show a dash and no share. */
function allocation(capital,{money,date}){
 const positions=capital.positions??[],brokers=positions.filter(p=>p.type==='brokerage'),cash=positions.filter(p=>p.type!=='brokerage'),crypto=capital.crypto??[];
 const groups=[];
 if(brokers.length)groups.push({label:'IBKR',tone:'ibkr',value:brokers.some(p=>p.reportMinor!=null)?capital.brokerMinor:null,items:brokers.map(p=>({name:p.name,tone:'ibkr',value:p.reportMinor,stamp:p.observedAt,
  detail:`${esc(p.currency)} · ${esc(p.source==='owner_cash_confirmation'?'підтверджений кеш':'брокерський NAV')}`,
  parts:`<div class="invest-position-part"><span>Баланс ${esc(p.currency)}</span><strong data-private>${esc(usd(p.nativeMinor))}</strong></div>`}))});
 if(crypto.length)groups.push({label:'Крипто',tone:'crypto',value:crypto.some(p=>p.eurMinor!=null)?capital.cryptoMinor:null,items:crypto.map(p=>({name:p.chain==='near'?'NEAR':p.chain==='ethereum'?'Ethereum':p.chain,tone:'crypto',value:p.eurMinor,stamp:p.observedAt.slice(0,10),ledger:p.ledgerNear?.day,
  detail:p.market?`Ціна ${esc(date(p.market.capturedAt))}`:p.historical?'Історична оцінка':'Збережена оцінка',
  parts:p.parts.map(part=>`<div class="invest-position-part"><span>${esc(part.label)}</span><strong data-private>${esc(quantityLabel(part))}</strong></div>`).join('')}))});
 if(cash.length)groups.push({label:'Гроші',tone:'banks',value:cash.some(p=>p.reportMinor!=null)?capital.bankNetMinor:null,items:[]});
 if(!groups.length)return '<p class="empty">На цю дату немає інвестиційних позицій.</p>';
 const share=shares(groups.map(g=>g.value)),total=groups.reduce((sum,g,i)=>share[i]?sum+Number(g.value):sum,0);
 // The bar draws the same split; widths are display geometry only.
 let x=0;
 const bar=total>0?`<svg class="invest-alloc" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">${groups.map((g,i)=>{if(!share[i])return '';const w=Number(g.value)/total*100,rect=`<rect class="capital-line-${g.tone}" x="${x.toFixed(3)}" width="${Math.max(0,w-.6).toFixed(3)}" height="8" rx="1.5"/>`;x+=w;return rect;}).join('')}</svg>`:'';
 // Only the components show; each one opens to its positions (owner, 2026-10-07: «виглядає дуже натикано»).
 const row=(g,i)=>`<span><i aria-hidden="true"></i>${g.label}</span><strong data-private>${esc(g.value==null?'—':money(g.value,0))}</strong><small data-private>${share[i]??''}</small>`;
 return `${bar}<div class="invest-holdings invest-allocation">${groups.map((g,i)=>g.items.length?`<details class="invest-group capital-line-${g.tone}"><summary class="invest-part">${row(g,i)}<span class="invest-chevron" aria-hidden="true">⌄</span></summary><div class="invest-group-items">${g.items.map(p=>position(p,{money,date})).join('')}</div></details>`:`<div class="invest-group capital-line-${g.tone}"><div class="invest-part">${row(g,i)}<span></span></div></div>`).join('')}</div>`;
}

/** Dashboard tiles: each subject's value, its period change (filled when the chart data mounts), one existing fact
    and a sparkline of the same series. A tile jumps to its card. */
function tiles(data,capital,{money}){
 const positions=capital.positions??[],brokers=positions.filter(p=>p.type==='brokerage'),cash=positions.filter(p=>p.type!=='brokerage');
 const near=data.nearPerformance?.usdt??data.nearPerformance,usdt=v=>v==null?'—':`${BigInt(v)<0n?'−':''}${number(Math.abs(Number(v))/100,0)} USDT`;
 const tone=v=>v!=null&&BigInt(v)<0n?'near-loss':'near-gain',loss=data.comparisons?.cash?.points?.at(-1)?.lossMinor??null;
 const list=[];
 if(brokers.length)list.push({id:'brokerMinor',name:'IBKR',tone:'ibkr',jump:'invest-broker-title',value:capital.brokerMinor==null?'—':money(capital.brokerMinor,0),
  fact:data.broker?`<span class="${tone(data.broker.profitMinor)}" data-private>${esc(dollars(data.broker.profitMinor))}</span> прибуток · звіт до ${esc(month(data.broker.end))}`:''});
 if(near?.latest)list.push({id:'near',name:'NEAR',tone:'crypto',jump:'near-performance-title',value:usdt(near.latest.valueMinor),
  fact:near.latest.profitMinor!=null?`результат <span class="${tone(near.latest.profitMinor)}" data-private>${BigInt(near.latest.profitMinor)>0n?'+':''}${esc(usdt(near.latest.profitMinor))}</span>`:''});
 if(cash.length)list.push({id:'bankMinor',name:'Гроші',tone:'banks',jump:'investment-cash-title',value:capital.bankNetMinor==null?'—':money(capital.bankNetMinor,0),
  fact:loss!=null?`інфляція <span class="near-loss" data-private>≈ −${esc(money(loss,0))}</span>`:''});
 if(!list.length)return '';
 return `<div class="invest-tiles">${list.map(t=>`<button type="button" class="invest-tile capital-line-${t.tone}" data-invest-jump="${t.jump}"><span class="invest-tile-name"><i aria-hidden="true"></i>${t.name}</span><strong class="invest-tile-value" data-private>${esc(t.value)}</strong><span class="invest-change invest-tile-change" data-invest-change="${t.id}" hidden></span>${t.fact?`<span class="invest-tile-fact">${t.fact}</span>`:''}<span class="invest-spark" data-invest-spark="${t.id}" aria-hidden="true"></span></button>`).join('')}</div>`;
}

const month=d=>`${d.slice(5,7)}.${d.slice(0,4)}`;
// Report amounts: whole dollars in figures and bars, exact cents in the headline; the sign and currency always shown.
const dollars=(v,digits=0)=>v==null?'—':`${Number(v)<0?'−':Number(v)>0?'+':''}$${(Math.abs(Number(v))/100).toLocaleString('uk-UA',{minimumFractionDigits:digits,maximumFractionDigits:digits})}`;
const plainDollars=v=>v==null?'—':`$${(Math.abs(Number(v))/100).toLocaleString('uk-UA',{maximumFractionDigits:0})}`;
// One horizontal bar per row, scaled to the largest magnitude; SVG widths keep the page free of inline styles.

/** IBKR report (owner request 2026-09-29): the source-period profit, return, flows and the lead over the same flows
    in S&P 500, then the years and the best closed positions. Exact source figures only; the browser never adds them up. */
function brokerReport(broker,lead,{date}){
 if(!broker)return '';
 const instruments=broker.attribution?.instruments??[],closed=instruments.filter(p=>p.realized!==0),winners=closed.filter(p=>p.realized>0);
 const best=[...winners].sort((a,b)=>b.realized-a.realized).slice(0,5),gain=v=>Number(v)>=0?'ibkr-gain':'ibkr-loss';
 return `<section class="invest-card invest-broker" aria-labelledby="invest-broker-title">${cardHead('invest-broker-title','IBKR · мої результати',`${esc(month(broker.start))} — ${esc(month(broker.end))} · USD`)}
 <div class="ibkr-hero"><div class="invest-capital ${gain(broker.profitMinor)}" data-private>${heroAmount(dollars(broker.profitMinor,2))}</div><span class="invest-caption">прибуток після комісій, до податків</span></div>
 <dl class="ibkr-figures"><div><dt>Дохідність · TWR</dt><dd class="${gain(broker.twr)}" data-private>${pct(broker.twr)}</dd></div><div><dt>Внесено</dt><dd data-private>${esc(plainDollars(broker.depositsMinor))}</dd></div><div><dt>Виведено</dt><dd data-private>${esc(plainDollars(broker.withdrawalsMinor))}</dd></div>${lead?`<div title="Ті самі внески й виведення в CSPX; після цієї дати S&amp;P-варіант уже не покрив би виведень"><dt>Проти S&amp;P 500</dt><dd class="${gain(lead.differenceMinor)}" data-private>${esc(dollars(lead.differenceMinor))}</dd><small>на ${esc(date(lead.date))}</small></div>`:''}</dl>
 <div class="ibkr-columns">${broker.annualReturns.length?`<div class="ibkr-block"><h3>По роках</h3><div class="ibkr-years" data-ibkr-years role="img" aria-label="Дохідність IBKR по роках"></div><ul class="sr-only">${broker.annualReturns.map(r=>`<li>${esc(String(r.year))}: <span data-private>${pct(r.twr)}</span></li>`).join('')}</ul></div>`:''}${best.length?`<div class="ibkr-block"><h3>Найкращі угоди</h3><div class="ibkr-rows">${best.map(p=>`<div class="ibkr-row"><span>${esc(p.symbol)}</span><strong class="${gain(p.realized)}" data-private>${esc(dollars(p.realized))}</strong></div>`).join('')}</div><p class="invest-caption" data-private>${winners.length} з ${closed.length} позицій у плюс</p></div>`:''}</div></section>`;
}

export function renderInvestments(data,capital,{money,date,hasHistory,historyState,benchmark=false}){
 if(!data)return '<div class="head"><h1 tabindex="-1">Інвестиції</h1></div><p class="empty">Завантаження…</p>';
 const {broker,near}=data;
 const hasHoldings=capital.positions?.some(p=>p.reportMinor!=null)||capital.crypto?.some(p=>p.eurMinor!=null);
 return `<div class="head"><h1 tabindex="-1">Інвестиції</h1></div><div class="investments-page">
 <section class="invest-card invest-portfolio" aria-labelledby="invest-capital-title"><div class="invest-summary">${cardHead('invest-capital-title','Інвестиційний капітал',`на ${esc(date(capital.asOf))}`)}
 <div class="invest-capital" data-private>${hasHoldings?heroAmount(money(capital.knownNetMinor,2)):'—'}</div>${hasHoldings?'<p class="invest-change" data-invest-change="knownMinor" hidden></p>':''}
 ${allocation(capital,{money,date})}</div>${hasHistory?investmentHistoryHtml({benchmark}):historyState==='loading'?'<p class="quiet" role="status">Завантаження історії…</p>':''}${historyState==='failed'?'<p class="quiet" role="alert">Не вдалося завантажити історію. <button type="button" class="link" data-action="retryCapitalHistory">Повторити</button></p>':''}
 ${!data.nearPerformance&&near?.rewards!=null?`<div class="invest-rewards"><span>Винагороди стейкінгу</span><strong data-private>+${number(near.rewards)} NEAR</strong><small>${esc(date(near.from))} — ${esc(date(near.through))}</small></div>`:''}
 </section>
 ${tiles(data,capital,{money})}
 <div class="invest-pair">${cashAnalysisHtml(data,capital,{money,date})}${nearPerformanceHtml(data.nearPerformance,{money,date,benchmark:data.comparisons?.near,quote:data.nearQuote})}</div>
 ${brokerReport(broker,data.comparisons?.broker?.lead??null,{date})}
 </div>`;
}
