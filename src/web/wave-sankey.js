const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>{if(v===null)return 'Немає оцінки';const n=BigInt(v),a=n<0n?-n:n;return (n<0n?'−':'')+(a/100n).toLocaleString('uk-UA')+','+(a%100n).toString().padStart(2,'0')+' EUR';};
const day=v=>v?v.split('-').reverse().join('.'):'Без дати';
const kindLabel={salary:'Зарплата',income:'Інший дохід',refund:'Повернення',loan_return:'Повернення позики',opening:'Залишок до початку виписок',unknown:'Невідоме джерело',external:'Інші джерела',advance:'Аванс',adjustment:'Коригування рахунку',investment:'Інвестиційні кошти',credit:'Кредитні кошти'};
const colors=['#2782cf','#e69a3b','#9563c5','#23a47d','#de697d','#4aaab5','#b79038','#627bcc'];
const tone=id=>{let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))>>>0;return colors[h%colors.length];};
const provider=p=>({privatbank:'Приват',monobank:'Mono',wise:'Wise',revolut:'Revolut',erste:'Erste',zen:'ZEN',cash:'Готівка',ibkr:'IBKR',near:'NEAR',binance:'Binance',ethereum:'Ethereum',p2p:'P2P'})[p]??p;
// Owner decision, 2026-09-27: P2P trading happens on Binance, so P2P hops and accounts are drawn as Binance.
const visualProvider=p=>p==='p2p'?'binance':p;
const institution=a=>a.visualInstitution?.id??(a.provider==='privatbank'?`privatbank:${a.scope==='SOLE_PROPRIETOR'?'fop':'personal'}`:visualProvider(a.provider));
// Salaries from one payer form one source block that expands in place, like a bank into its accounts.
const payerOf=r=>'payer:'+(r.label||'Зарплата');
// WAV-23 (owner, 2026-09-27): three separate Sankeys by route — funding into crypto, proceeds out of crypto, and the Privat flow.
const walletProviders=new Set(['near','ethereum']),exchangeProviders=new Set(['binance']),brokerProviders=new Set(['ibkr']);
export const waveFlows=[['in','Заведено в крипту'],['out','Виведено з крипти'],['privat','Приват']];
const cashFlow=['cash','Готівка'];
const displayCache=new WeakMap();
/** One displayed principal, with separate analytical attribution and canonical balances. */
const displayData=data=>{
 if(!data.estimatedFlow||data.estimatedView)return data;
 const cached=displayCache.get(data);if(cached)return cached;
 const result={...data,estimatedView:true,canonicalFlow:data.flow,flow:data.estimatedFlow.flow,graphScope:data.estimatedFlow.graphScope??data.graphScope,entries:[...data.entries,...data.estimatedFlow.entries],routes:[...data.routes,...data.estimatedFlow.routes]};
 displayCache.set(data,result);return result;
};
const intermediaryGroup=(data,label)=>data.intermediaryGroups?.find(g=>g.names.includes(label));
/** WAV-28 is a cash lens, not another partition: include every leg of a cash route, never an unrelated route sharing its source. */
export function waveCashLinks(data){
 const accounts=new Map(data.accounts.map(a=>[a.id,a])),entries=new Map(data.entries.map(e=>[e.id,e]));
 const cash=id=>accounts.get(id)?.type==='cash'||id==='boundary:cash';
 const relevant=e=>e&&(cash(e.accountId)||e.cashSignal||e.cashIntent==='exchange'||e.declaredDestination==='cash'||e.purpose==='cash_fx');
 const routeIds=new Set(data.flow.links.filter(l=>cash(l.from)||cash(l.to)||l.entryIds.some(id=>relevant(entries.get(id)))).map(l=>l.routeId));
 return data.flow.links.filter(l=>routeIds.has(l.routeId));
}
/** Canonical gaps stay canonical even when an estimated receipt supplies a displayed path. */
export function waveCashEvidence(data){
 const displayed=displayData(data),canonical=data.canonicalFlow??data.flow,cashIds=new Set(data.accounts.filter(a=>a.type==='cash').map(a=>a.id));
 const inRange=date=>!!date&&date>=data.range.from&&date<=data.range.to;
 const relevant=e=>cashIds.has(e.accountId)||e.cashSignal||e.cashIntent==='exchange'||e.declaredDestination==='cash'||e.purpose==='cash_fx';
 const entries=data.entries.filter(e=>!e.id.startsWith('estimated-cash:')&&relevant(e));
 const allLinks=waveCashLinks(displayed),visibleRoutes=new Set(allLinks.filter(l=>l.inPeriod).map(l=>l.routeId));
 const links=allLinks.filter(l=>visibleRoutes.has(l.routeId)),entryIds=new Set(links.flatMap(l=>l.entryIds));
 const unrepresented=entries.filter(e=>inRange(e.date)&&!entryIds.has(e.id)&&e.kind!=='terminal_personal_expense');
 const missing=entries.filter(e=>inRange(e.date)&&(e.missing||e.sourceConflict||(e.declaredDestination==='cash'||e.cashIntent==='exchange')&&!e.groupId));
 const funding=canonical.roots.filter(r=>r.kind==='unknown'&&cashIds.has(r.accountId)&&inRange(r.date));
 const observations=(data.cash??[]).filter(c=>c.to>=data.range.from&&c.to<=data.range.to);
 const gaps=observations.filter(c=>c.residualMinor===null||BigInt(c.residualMinor)!==0n);
 const latest=data.accounts.filter(a=>a.type==='cash').map(a=>({account:a,observation:[...(data.cash??[]),...(data.contextCash??[])].filter(c=>c.accountId===a.id&&c.to<=data.range.to).sort((a,b)=>b.to.localeCompare(a.to))[0]??null}));
 return {links,missing,funding,observations,gaps,latest,unrepresented,undated:entries.filter(e=>!e.date),estimated:data.estimatedFlow?.estimates.filter(e=>inRange(e.conditionalDate))??[]};
}
export function renderCashWaveEvidence(data){
 const model=waveCashEvidence(data),month=date=>date?`${date.slice(5,7)}.${date.slice(0,4)}`:'невідомо';
 const row=(label,note,amount)=>`<div class="wave-flow-row"><span>${label}<small>${note}</small></span>${amount?`<b data-private>${amount}</b>`:''}</div>`;
 const entry=e=>row(`${day(e.date)} · ${esc(accountName(data,e.accountId))}`,`<span data-private>${esc(e.missing??(e.sourceConflict?'Суперечливі суми джерела':'Сума й дата передачі готівки не підтверджені'))}</span>`,esc(nativeMoney(e.amountMinor,e.currency,e.assetDecimals)));
 const block=(title,rows,empty)=>`<details class="wv-cash-gap-group"${rows.length?' open':''}><summary>${title} · ${rows.length}</summary>${rows.join('')||`<p>${empty}</p>`}</details>`;
 const funding=model.funding.map(r=>{
  const estimate=data.estimatedFlow?.coverage.find(c=>c.rootId===r.id);
  return row(`${day(r.date)} · ${esc(accountName(data,r.accountId))}`,`Бракує підтверджених попередніх надходжень${estimate&&BigInt(estimate.estimatedMinor)>0n?` · приблизно пояснює <span data-private>≈ ${esc(nativeMoney(estimate.estimatedMinor,estimate.currency))}</span>`:''}.`,esc(nativeMoney(r.amountMinor,r.currency)));
 });
 const gaps=model.gaps.map(c=>row(`${esc(c.currency)} · ${c.from?`${month(c.from)} — ${month(c.to)}`:month(c.to)}${c.approximate?' · приблизні залишки':''}`,c.residualMinor===null?(c.conflict?'Суперечливі спостереження':!c.accountId?'Залишок не прив’язаний до рахунку':'Немає попереднього залишку для порівняння'):`${BigInt(c.residualMinor)>0n?'Залишок більший, ніж пояснюють записи':'Залишок менший, ніж пояснюють записи'}${c.spansMonths?' · між спостереженнями є пропущені місяці':''}`,c.residualMinor===null?'—':(c.approximate?'≈ ':'')+esc(nativeMoney(c.residualMinor,c.currency))));
 const paths=model.links.length?renderWaveExpansion(data,{kind:'links',ids:model.links.map(l=>l.id),unfiltered:true}).replace('<details class="wave-operation-list">','<details class="wave-operation-list" open>').replace('Операції ·','Рухи готівки ·'):'<p>За цей період немає записаних маршрутів готівки.</p>';
 const unmapped=model.unrepresented.map(e=>row(`${day(e.date)} · ${esc(accountName(data,e.accountId))}`,`<span data-private>${esc(e.description)}</span> · Немає повного маршруту${e.reportMinor===null?' або EUR-оцінки':''}.`,esc(nativeMoney(e.amountMinor,e.currency,e.assetDecimals))));
 return `<div class="wv-cash-evidence"><p class="wv-cash-note">${model.estimated.length?'≈ Частина отримань приблизна: дата списання умовно використана як дата передачі готівки. ':''}Стрічки показують записані маршрути; прогалини нижче не є витратами чи комісіями.</p><div class="wv-detail wv-cash-paths">${paths}</div>${unmapped.length?block('Рухи без повного маршруту',unmapped,''):''}<section class="wv-cash-gaps" aria-label="Прогалини готівки"><h4>Де бракує пояснення</h4><p>Походження списань і різниці залишків можуть описувати ті самі гроші. Їх не додаємо; приблизне отримання не закриває прогалину в записах.</p>${block('Передача готівки не підтверджена',model.missing.map(entry),'Таких записів у вибраному періоді немає.')}${block('Непокрите походження списань',funding,'Непокритих списань у записаних рухах цього періоду немає. Це не підтверджує повноту історії.')}${block('Різниці залишків і брак даних',gaps,model.observations.length?'Порівнювані залишки збігаються із записаними рухами. Це не перевірка походження кожного надходження.':'Немає спостережень залишку для порівняння в цьому періоді.')}${model.undated.length?block('Готівкові записи без дати',model.undated.map(entry),''):''}<p class="wv-cash-note">${model.latest.map(({account,observation})=>`${esc(account.currency)}: ${observation?`останнє спостереження ${month(observation.to)}${observation.conflict?' · суперечливе':''}`:'немає спостережень залишку'}`).join(' · ')||'Немає спостережень залишку'}. Подальші рухи не підтверджують фактичну наявність готівки.</p></section></div>`;
}
const flowCache=new WeakMap();
/** Route membership partitions displayed links only; FIFO shares, dates and amounts are unchanged. */
export function waveFlowOf(data){
 const cached=flowCache.get(data);if(cached)return cached;
 const accounts=new Map(data.accounts.map(a=>[a.id,a])),entries=new Map(data.entries.map(e=>[e.id,e])),roots=new Map(data.flow.roots.map(r=>[r.id,r]));
 const legs=new Map();for(const l of data.flow.links)for(const end of [l.from,l.to])if(end.startsWith('junction:')){const j=legs.get(end)??{from:[],to:[]};if(l.to===end)j.from.push(l.from);else j.to.push(l.to);legs.set(end,j);}
 const place=id=>{const a=accounts.get(id);return a?institution(a):id.startsWith('boundary:')?visualProvider(id.slice(9)):'';};
 // A multi-leg transfer is judged by its real ends, not by its internal junction.
 const ends=l=>[l.from.startsWith('junction:')?place(legs.get(l.from)?.from[0]??''):place(l.from),l.to.startsWith('junction:')?place(legs.get(l.to)?.to[0]??''):place(l.to)];
 const origin=l=>{const route=l.entryIds.map(id=>entries.get(id)).find(e=>e?.sourceRoute?.length>1)?.sourceRoute;return route?visualProvider(route[0]):'';};
 const crypto=p=>walletProviders.has(p)||exchangeProviders.has(p);
 // Accounts that mostly receive straight from an exchange or wallet (for example ZEN) carry crypto proceeds onward.
 const inbound=new Map();for(const l of data.flow.links){const [from,to]=ends(l);if(!to||crypto(to))continue;const c=inbound.get(to)??{crypto:0,other:0};if(crypto(from)||crypto(origin(l)))c.crypto++;else c.other++;inbound.set(to,c);}
 const landing=new Set([...inbound].filter(([,c])=>c.crypto>c.other).map(([p])=>p)),flows=new Map();
 for(const l of data.flow.links){
  const [from,to]=ends(l),start=origin(l)||from;
  flows.set(l.id,walletProviders.has(to)?'in':walletProviders.has(start)||walletProviders.has(from)?'out':exchangeProviders.has(from)&&!crypto(to)?'out':exchangeProviders.has(to)?'in':landing.has(from)?'out':brokerProviders.has(from)||brokerProviders.has(start)?'in':brokerProviders.has(to)&&l.allocations.length>0&&l.allocations.every(a=>roots.get(a.rootId)?.kind==='investment')?'in':'privat');
 }
 flowCache.set(data,flows);return flows;
}
/** Inline figures for each Sankey in the current period and scope: what reached or left crypto, Privat income and transfers, and explicit fees counted once per route in the Sankey that shows it. */
export function waveFlowStats(data){
 const f=data.flow,flows=waveFlowOf(data),historical=new Set(data.graphScope?.historicalLinkIds??[]),range=data.range??{from:'',to:'9999-12-31'},inRange=d=>!!d&&d>=range.from&&d<=range.to;
 const accounts=new Map(data.accounts.map(a=>[a.id,a])),entries=new Map(data.entries.map(e=>[e.id,e])),place=id=>{const a=accounts.get(id);return a?institution(a):id.startsWith('boundary:')?visualProvider(id.slice(9)):'';},abs=n=>n<0n?-n:n;
 const stats=Object.fromEntries(waveFlows.map(([id])=>[id,{moved:0n,income:0n,fees:new Map(),links:0}])),seenRoutes=new Set(),debits=new Set();
 for(const l of f.links){
  if(historical.has(l.id))continue;const flow=flows.get(l.id),s=stats[flow];if(!s)continue;
  if(!seenRoutes.has(l.routeId)){seenRoutes.add(l.routeId);for(const c of l.costs??[])if(c.method==='explicit_statement_fee'&&inRange(c.date??l.date))s.fees.set(c.currency,(s.fees.get(c.currency)??0n)+abs(BigInt(c.minor)));}
  if(!l.inPeriod||l.eurMinor===null)continue;
  s.links++;const eur=BigInt(l.eurMinor),from=place(l.from),to=place(l.to);
  if(flow==='in'&&walletProviders.has(to))s.moved+=eur;
  if(flow==='out'&&to&&!walletProviders.has(to)&&!exchangeProviders.has(to)&&(walletProviders.has(from)||exchangeProviders.has(from)))s.moved+=eur;
  if(flow==='privat')for(const id of l.debitIds)debits.add(id);
 }
 for(const id of debits){const e=entries.get(id);if(e&&inRange(e.date)&&e.reportMinor!==null)stats.privat.moved+=abs(BigInt(e.reportMinor));}
 for(const r of f.roots){if(!['salary','income','external'].includes(r.kind)||!inRange(r.date)||r.eurMinor===null)continue;const link=f.links.find(l=>l.from===`source:${r.id}`);if(link&&!historical.has(link.id)&&flows.get(link.id)==='privat')stats.privat.income+=BigInt(r.eurMinor);}
 return stats;
}
const bankLabel=(id,data)=>data?.intermediaryGroups?.find(g=>g.id===id)?.label??(id==='privatbank:fop'?'Приват ФОП':id==='privatbank:personal'?'Приват особистий':data?.accounts.find(a=>institution(a)===id&&a.scope==='OWNER_CONFIRMED_ROUTE')?.name??provider(id));
const accountName=(data,id)=>{const a=data.accounts.find(a=>a.id===id),siblings=a?data.accounts.filter(x=>x.provider===a.provider&&x.currency===a.currency&&x.scope===a.scope):[];return a?a.scope==='OWNER_CONFIRMED_ROUTE'?a.name:`${provider(a.provider)} · ${a.currency}${a.scope==='SOLE_PROPRIETOR'?' · ФОП':''}${siblings.length>1?' · '+(siblings.findIndex(x=>x.id===id)+1):''}`:id.startsWith('unknown:')?'Не зіставлено':id.startsWith('junction:')?'Спільний переказ':id.startsWith('origin:')?(id.split(':').slice(2).join(':')||kindLabel[id.split(':')[1]]||'Інший дохід'):id.startsWith('boundary:')?`${provider(visualProvider(id.slice(9)))} · рахунок не вказано`:id.startsWith('source:root:')?(()=>{const r=data.flow?.roots.find(r=>r.id===id.slice(7));return r?r.label||kindLabel[r.kind]||'Інший дохід':'Інший дохід';})():id.startsWith('source:')?'Не зіставлено':'Рахунок не вказано';};
const rootName=r=>`${r.kind==='salary'?r.label||'Зарплата':r.label} · ${day(r.date)}`;
// One Waves view for every period; a legacy `view=routes` link opens it too.
export const waveMode=()=>'waves';
const euro0=v=>{if(v===null||v===undefined)return '—';const n=BigInt(v),a=n<0n?-n:n,whole=(a+50n)/100n;return (n<0n?'−':'')+'€'+whole.toLocaleString('uk-UA');};
const shortDay=v=>v?v.slice(8,10)+'.'+v.slice(5,7):'—';
// Short salary date; the year is added only when the visible salaries span several years.
const stamper=roots=>{const years=new Set(roots.filter(r=>r.kind==='salary'&&r.date).map(r=>r.date.slice(0,4)));return v=>!v?'—':years.size>1?`${shortDay(v)}.${v.slice(2,4)}`:shortDay(v);};
// Short native amount for graph labels: whole fiat units, token quantities with a few significant digits.
const nativeShort=(minor,currency,decimals)=>{const value=Number(minor)/10**decimals,options=decimals<=2||value>=100?{maximumFractionDigits:0}:value>=1?{maximumFractionDigits:2}:{maximumSignificantDigits:3};return `${value.toLocaleString('uk-UA',options)} ${currency}`;};
const feeMoney=(minor,currency)=>{const digits=currency==='NEAR'?24:2,shown=Math.min(digits,6),n=BigInt(minor),a=n<0n?-n:n,scale=10n**BigInt(digits-shown),rounded=(a+scale/2n)/scale,base=10n**BigInt(shown),fraction=(rounded%base).toString().padStart(shown,'0').replace(/0+$/u,'');return a>0n&&rounded===0n?`<0,${'0'.repeat(shown-1)}1 ${currency}`:`${(rounded/base).toLocaleString('uk-UA')}${fraction?','+fraction:''} ${currency}`;};
export function waveAuditSelection(data,{entryId,rootId}){
 data=displayData(data);
 if(rootId)return data.flow.roots.some(r=>r.id===rootId)&&data.flow.links.some(l=>l.allocations.some(a=>a.rootId===rootId))?{kind:'root',id:rootId,audit:true,unfiltered:true}:null;
 const ids=data.flow.links.filter(l=>l.entryIds.includes(entryId)).map(l=>l.id);
 return ids.length?{kind:'links',ids,audit:true,unfiltered:true}:null;
}
export function renderWaveMappingAudit(data){
 const m=data.mapping;if(!m)return '';
 const entries=new Map(data.entries.map(e=>[e.id,e])),accounts=new Map(data.accounts.map(a=>[a.id,a]));
 const investmentProviders=new Set(['ibkr','near','binance','ethereum']),materialIds=new Set(m.materialBankTransfers.map(u=>u.entryId));
 const groups={material:[],minor:[],investment:[],other:[]};
 for(const item of m.unresolvedTransfers){const a=accounts.get(entries.get(item.entryId)?.accountId);groups[materialIds.has(item.entryId)?'material':investmentProviders.has(a?.provider)?'investment':a&&a.type!=='cash'?'minor':'other'].push(item);}
 const reason=value=>({source_not_mapped:'Не знайдено списання з рахунку-джерела',recipient_not_mapped:'Не знайдено зарахування на рахунок одержувача'})[value]??value;
 const row=item=>{const e=entries.get(item.entryId);if(!e)return `<p>Запис недоступний · ${esc(reason(item.reason))}</p>`;const actionable=waveAuditSelection(data,{entryId:e.id}),tag=actionable?'button':'div';return `<${tag} class="wave-flow-row" ${actionable?`type="button" data-wave-audit-entry="${esc(e.id)}"`:''} data-wave-audit-item="${esc(e.id)}"><span>${day(e.date)} · ${esc(accountName(data,e.accountId))}<small data-private>${esc(e.description)}</small><small data-private>${esc(reason(e.missing??item.reason))}</small></span><b data-private>${esc(nativeMoney(e.amountMinor,e.currency,e.assetDecimals))}</b></${tag}>`;};
 const section=(id,label,items,description='')=>`<details class="wave-audit-group" data-wave-audit-group="${id}"><summary>${label} · ${items.length}</summary>${description?`<p>${description}</p>`:''}${items.length?items.map(row).join(''):'<p>Немає таких записів.</p>'}</details>`;
 const known=data.entries.filter(e=>(e.origin||e.counterpartyProvider||e.purpose==='loan_principal')&&e.missing).map(e=>({entryId:e.id,reason:e.missing}));
 const gaps=new Set(m.uncoveredDebitRoots),roots=data.flow.roots.filter(r=>gaps.has(r.id));
 const credit=data.creditExplanations??[],estimated=data.estimatedFlow;
 const creditHtml=credit.length?`<details class="wave-audit-group" data-wave-audit-group="credit"><summary>Пояснені кредитні зміни · ${credit.length}</summary>${credit.map(c=>`<div class="wave-flow-row"><span>${esc(accountName(data,c.accountId))}<small>${day(c.from.slice(0,10))} — ${day(c.to.slice(0,10))} · ${c.kind==='neutral_migration'?'Нейтральна міграція рахунку':'Відновлена зміна ліміту; точний момент невідомий'}</small></span>${c.kind==='credit_limit_change'?`<b data-private>${esc(nativeMoney(c.differenceMinor,accounts.get(c.accountId)?.currency??'UAH'))}</b>`:''}</div>`).join('')}</details>`:'';
 const estimateHtml=estimated?`<details class="wave-audit-group" data-wave-audit-group="estimated"><summary>Оціночне покриття готівки · ${estimated.coverage.filter(c=>BigInt(c.estimatedMinor)>0n).length}</summary><p>Окремий приблизний розподіл. Фактичний залишок готівки й підтверджені зіставлення збережені. День списання використано як умовний день отримання.</p>${estimated.estimates.map(c=>`<div class="wave-flow-row"><span>${day(c.conditionalDate)} · ${esc(accountName(data,entries.get(c.entryId)?.accountId))}<small>${c.provenance==='owner_estimate'?'Приблизна сума зі слів власника':esc(c.rateSource??'Довідковий курс')+' · '+day(c.publicationDate)}</small></span><b data-private>≈ ${esc(nativeMoney(c.minor,c.currency))}</b></div>`).join('')}${estimated.coverage.map(c=>`<div class="wave-flow-row"><span>${day(entries.get(c.entryId)?.date)} · ${esc(entries.get(c.entryId)?.description??'Рух готівки')}<small>Непокрита частина після оцінки</small></span><b data-private>${esc(nativeMoney(c.remainingGapMinor,c.currency))}</b></div>`).join('')}${estimated.missing.length?`<p>Без придатної оцінки: ${estimated.missing.length}</p>`:''}</details>`:'';

 return `<details id="wave-mapping-audit" class="wave-mapping-audit"><summary>Не замаплено · ${m.unresolvedTransfers.length} записів</summary><p>За всю історію, незалежно від вибраного періоду. Клік на операцію з потоком розгортає її в графі.</p>${section('material','Банківські рухи від €100 без пари',groups.material,'Записи без EUR-оцінки також залишаються тут.')}${section('investment','Інвестиційні сторони без пари',groups.investment)}${section('minor','Дрібні банківські рухи',groups.minor,'Менше €100. Збережені в обліку та деталях; не відображаються в загальному графі.')}${groups.other.length?section('other','Інші рухи без пари',groups.other):''}<h3>Окремі прогалини доказів</h3><p>Ці показники можуть перетинатися з переліком вище. Вони не додаються до кількості незамаплених операцій.</p>${section('known','Відомі маршрути без повних документів',known,'Маршрут відомий; бракує конкретної другої сторони, дати, суми або виконання обміну. Це не нове невідоме джерело.')}
 <details class="wave-audit-group" data-wave-audit-group="fifo"><summary>Непокриті джерела списань FIFO · ${roots.length}</summary><p>Попередніх надходжень або початкового залишку недостатньо для розподілу. Це не комісія і не додатковий переказ.</p>${roots.map(r=>{const e=r.entryIds.map(id=>entries.get(id)).find(e=>e?.currency===r.currency),actionable=waveAuditSelection(data,{rootId:r.id}),tag=actionable?'button':'div';return `<${tag} class="wave-flow-row" data-wave-audit-gap="${esc(r.id)}" ${actionable?`type="button" data-wave-audit-root="${esc(r.id)}"`:''}><span>${day(r.date)} · ${esc(accountName(data,r.accountId))}<small data-private>${esc(e?.description??'Операція готівки')}</small><small data-private>${esc(r.missing)}</small></span><b data-private>${esc(nativeMoney(r.amountMinor,r.currency,e?.assetDecimals))}</b></${tag}>`;}).join('')||'<p>Немає таких записів.</p>'}</details>${creditHtml}${estimateHtml}</details>`;
}
/** Route Sankeys and the cash lens without a page heading; the overview's «Хвилі» card holds them (owner, 2026-09-27). */
export function renderFlowWaves(data){
 const stats=waveFlowStats(data),figure=(label,value,cls='')=>`<div${cls?` class="${cls}"`:''}><dt>${label}</dt><dd data-private>${value}</dd></div>`;
 const figures=id=>{const s=stats[id];if(!s||!s.links&&!s.fees.size)return '';const fees=[...s.fees].filter(([,n])=>n>0n).map(([currency,n])=>feeMoney(n.toString(),currency));return `<dl class="wv-figures">${id==='privat'?figure('Дохід',euro0(s.income.toString())):figure(id==='in'?'Дійшло в гаманці':'Повернулось у фіат',euro0(s.moved.toString()))}${figure('Комісії',fees.length?esc(fees.join(' · ')):'—','wv-fees')}</dl>`;};
 // The three partitions (WAV-23) and overlapping cash lens (WAV-28) each keep their own interactions.
 const flows=[...waveFlows,cashFlow].map(([id,title])=>`<section class="wv-flow" data-wave-flow="${id}" aria-labelledby="wave-title-${id}"><div class="wv-flow-head"><h3 id="wave-title-${id}" class="wv-flow-title">${title}</h3>${figures(id)}</div><div class="wv-canvas"><div class="wv-bar"><div class="wv-crumbs" data-wave-part="crumbs"></div><div class="wv-zoom" role="group" aria-label="Масштаб графіка"><button type="button" data-wave-zoom="out" aria-label="Зменшити">−</button><button type="button" data-wave-zoom="in" aria-label="Збільшити">+</button><button type="button" data-wave-zoom="reset" aria-label="Показати весь графік">Усе</button></div></div><div class="wv-keys" data-wave-part="keys" role="group" aria-label="Банки на графіку"></div><div class="wv-stage"><div id="wave-sankey-${id}" class="wave-sankey" role="img" aria-label="${title}: рух грошей між банками. Клік по банку розгортає його рахунки на цьому ж графіку."></div><svg class="wv-returns" data-wave-part="returns" aria-hidden="true"></svg></div><p class="wave-chart-empty" hidden>${id==='cash'?'Немає рухів із EUR-оцінкою для графіка. Наявні записи — нижче.':'За цей період руху немає.'}</p></div><section class="wv-detail" data-wave-part="detail" aria-live="polite" hidden></section>${id==='cash'?renderCashWaveEvidence(data):''}</section>`).join('');
 return `<div class="wv">${flows}</div>`;
}
/** Main view is institution-level; account identities remain intact in member links. */
export function waveGraphIdentity(data,id){const a=data.accounts.find(a=>a.id===id);return a?'bank:'+institution(a):id;}
export function waveGraphSelection(data,selection,root=''){
 data=displayData(data);
 const f=data.flow;if(!selection)return [];
 const visible=l=>selection.unfiltered||l.inPeriod||root&&l.allocations.some(a=>a.rootId===root);
 if(selection.kind==='bank')return f.links.filter(l=>visible(l)&&([l.from,l.to].some(id=>{const a=data.accounts.find(a=>a.id===id);return a&&institution(a)===selection.id;})||data.routes.find(r=>r.id===l.routeId)?.intermediaries?.some(n=>intermediaryGroup(data,n)?.id===selection.id||n===bankLabel(selection.id,data))||l.entryIds.some(id=>data.entries.find(e=>e.id===id)?.sourceRoute?.slice(0,-1).map(visualProvider).includes(selection.id))));
 if(selection.kind==='account')return f.links.filter(l=>visible(l)&&(l.from===selection.id||l.to===selection.id));
 if(selection.kind==='root')return f.links.filter(l=>l.allocations.some(a=>a.rootId===selection.id));
 const ids=new Set(selection.ids??[]);return f.links.filter(l=>ids.has(l.id));
}
export function waveSankeyOption(data,{root='',account='',query='',hidden=false,detailLinks=null,viewportWidth=950,expanded=[],focus=null,scope='',flow=''}={}){
 data=displayData(data);
 const open=new Set(expanded),focused=focus?new Set(focus):null,expandedAccount=id=>{const a=data.accounts.find(a=>a.id===id);return !!a&&!a.visualInstitution&&open.has(institution(a));};
 const f=data.flow,rs=new Map(f.roots.map(r=>[r.id,r])),needle=query.toLocaleLowerCase('uk-UA');
 const entryMap=new Map(data.entries.map(e=>[e.id,e])),routeMap=new Map(data.routes.map(r=>[r.id,r])),accountMap=new Map(data.accounts.map(a=>[a.id,a]));
 const materialIds=new Set((data.mapping?.materialBankTransfers??[]).map(e=>e.entryId)),minorIds=new Set((data.mapping?.unresolvedTransfers??[]).filter(u=>{const a=accountMap.get(entryMap.get(u.entryId)?.accountId);return !materialIds.has(u.entryId)&&a&&a.type!=='cash'&&!['ibkr','near','binance','ethereum'].includes(a.provider);}).map(u=>u.entryId));
 const declaredNames=new Map(),declaredId=(label,providerId)=>{
  const group=intermediaryGroup(data,label);if(group){const id='declared-bank:'+group.id;declaredNames.set(id,group.label);return id;}
  const locations=providerId?[...new Set(data.accounts.filter(a=>a.provider===providerId).map(institution))]:[];
  const a=providerId?null:data.accounts.find(a=>a.scope==='OWNER_CONFIRMED_ROUTE'&&a.name===label);
  // A declared institution proves neither its currency account nor its business/personal scope.
  const id=providerId?(locations.length>1?'origin:investment:'+label:'declared-bank:'+(locations[0]??providerId)):a?.id??'intermediary:'+label;
  declaredNames.set(id,label);return id;
 };
 // One location per bank: declared hops and provider-only boundaries join their institution. Inside an expanded bank they use its only account, otherwise an explicit "account not stated" part.
 const within=inst=>{if(!open.has(inst)||data.intermediaryGroups?.some(g=>g.id===inst))return 'bank:'+inst;const own=data.accounts.filter(a=>institution(a)===inst&&a.scope!=='OWNER_CONFIRMED_ROUTE');return own.length===1?own[0].id:'unspecified:'+inst;};
 const boundaryOf=id=>{if(!id.startsWith('boundary:')||accountMap.has(id))return null;const p=visualProvider(id.slice(9)),found=[...new Set(data.accounts.filter(a=>visualProvider(a.provider)===p).map(institution))];return found.length===1?found[0]:null;};
 // A multi-leg transfer's junction joins its single receiving (or else single sending) account, so no technical «Розподіл» node appears.
 const junctionSide=new Map();{const sides=new Map();for(const l of f.links)for(const [end,other,side] of [[l.from,l.to,'to'],[l.to,l.from,'from']])if(end.startsWith('junction:')){const s=sides.get(end)??{from:new Set(),to:new Set()};s[side].add(other);sides.set(end,s);}for(const [j,s] of sides){const one=s.to.size===1?[...s.to][0]:s.from.size===1?[...s.from][0]:null;if(one)junctionSide.set(j,one);}}
 const normalize=id=>{if(id.startsWith('junction:')&&!detailLinks&&junctionSide.has(id))return normalize(junctionSide.get(id));if(id.startsWith('declared-bank:'))return detailLinks?id:within(id.slice(14));if(id.startsWith('boundary:')&&!accountMap.has(id)){const edgeBank=boundaryOf(id);return detailLinks?id:edgeBank?within(edgeBank):'unspecified:'+visualProvider(id.slice(9));}if(id.startsWith('source:root:')){const r=rs.get(id.slice(7));if(r)return r.kind==='salary'?detailLinks||r.id===root||open.has(payerOf(r))?`salary:${r.id}`:payerOf(r):`origin:${r.kind}:${['salary','external','investment'].includes(r.kind)?r.label:''}`;}if(id.startsWith('unknown:'))return detailLinks&&id.startsWith('unknown:entry:')?id:'unknown:recipient';if(id.startsWith('source:'))return 'unknown:source';return detailLinks||expandedAccount(id)?id:waveGraphIdentity(data,id);};
 const historical=new Set(data.graphScope?.historicalLinkIds??[]),inScope=l=>!scope||!data.graphScope||(scope==='history')===historical.has(l.id),flowOf=flow&&flow!=='cash'&&!detailLinks?waveFlowOf(data):null,cashLinks=flow==='cash'&&!detailLinks?new Set(waveCashLinks(data).map(l=>l.id)):null;
 const cashRoutes=cashLinks?new Set(f.links.filter(l=>cashLinks.has(l.id)&&l.inPeriod).map(l=>l.routeId)):null;
 const selected=(detailLinks??f.links.filter(l=>(l.inPeriod||cashRoutes?.has(l.routeId)||root&&l.allocations.some(a=>a.rootId===root))&&(flow==='cash'||inScope(l)))).filter(l=>(!root||l.allocations.some(a=>a.rootId===root))&&(!account||l.from===account||l.to===account)&&(!needle||`${accountName(data,l.from)} ${accountName(data,l.to)}`.toLocaleLowerCase('uk-UA').includes(needle))&&(!cashLinks||cashLinks.has(l.id))&&(cashLinks||detailLinks||root||!l.entryIds.every(id=>minorIds.has(id)))&&(l.eurMinor!==null||hidden)&&(!flowOf||flowOf.get(l.id)===flow));
 const projected=selected.flatMap(l=>{
  const route=routeMap.get(l.routeId),es=l.entryIds.map(id=>entryMap.get(id)).filter(Boolean),source=es.find(e=>e.sourceRoute?.length>2),via=route?.intermediaries?.length===1?route.intermediaries[0]:null;
  let path=[l.from,l.to];
  const hops=source?.sourceRoute.slice(0,-1).map(visualProvider).filter((p,i,all)=>!i||p!==all[i-1])??[],destination=accountMap.get(l.to);
  if(source&&source.direction==='credit'&&l.creditIds.includes(source.id)&&hops.some(p=>p!==(destination?institution(destination):null)))path=[...hops.map((p,i)=>declaredId(i===0&&p==='privatbank'?source.origin??provider(p):provider(p),p)),l.to];
  // Through a named intermediary, a multi-leg transfer's junction is the intermediary: each sender pays it and it pays the receiver.
  else if(via&&l.to.startsWith('junction:'))return [{...l,to:declaredId(via),declaredHop:true}];
  else if(via&&l.from.startsWith('junction:'))return [{...l,from:declaredId(via),declaredHop:false}];
  else if(via&&l.creditIds.length)path=[l.from,declaredId(via),l.to];
  // The last hop reaches the observed credit; only the hops before it are declared.
  return path.slice(1).map((to,i)=>({...l,from:path[i],to,declaredHop:path.length>2&&i<path.length-2}));
 });
 const grouped=new Map(),internal=new Map(),nodeIds=new Set();
 for(const l of projected){
  const from=normalize(l.from),to=normalize(l.to);nodeIds.add(from);nodeIds.add(to);
  if(from===to){internal.set(from,[...(internal.get(from)??[]),l.id]);continue;}
  const k=JSON.stringify([from,to,l.status,l.inPeriod,!!l.declaredHop]),g=grouped.get(k)??{id:k,from,to,context:!l.inPeriod,status:l.status,declaredHop:!!l.declaredHop,value:0n,linkIds:[],shares:new Map()};
  g.value+=BigInt(l.eurMinor??0);g.linkIds.push(l.id);for(const a of l.allocations)g.shares.set(a.rootId,(g.shares.get(a.rootId)??0n)+BigInt(a.eurMinor??0));grouped.set(k,g);
 }
 const name=id=>declaredNames.get(id)??(id.startsWith('payer:')?id.slice(6):id.startsWith('unspecified:')?`${bankLabel(id.slice(12),data)} · рахунок не вказано`:id.startsWith('bank:')?bankLabel(id.slice(5),data):id.startsWith('salary:')?`${rs.get(id.slice(7))?.label??'Зарплата'} · ${day(rs.get(id.slice(7))?.date)}`:id.startsWith('unknown:entry:')?hidden?'Отримувач без пари':`? ${data.entries.find(e=>e.id===id.slice(14))?.description??'Отримувач без даних'}`:accountName(data,id));
 const stamp=stamper(f.roots.filter(r=>r.inPeriod));
 const chartName=(id,compact=false)=>{if(id.startsWith('origin:'))return name(id).split(' · ')[0];if(id.startsWith('salary:')){const r=rs.get(id.slice(7));return compact?stamp(r?.date):`${r?.label??'Зарплата'} · ${stamp(r?.date)}`;}const a=data.accounts.find(a=>a.id===id);if(!a)return name(id);const siblings=data.accounts.filter(x=>x.provider===a.provider&&x.currency===a.currency&&x.scope===a.scope),suffix=siblings.length>1?` · ${siblings.findIndex(x=>x.id===id)+1}`:'';return a.scope==='OWNER_CONFIRMED_ROUTE'?a.name:a.provider==='privatbank'?`${a.scope==='SOLE_PROPRIETOR'?'ФОП':'Приват'} ${a.currency}${suffix}`:`${provider(a.provider)} ${a.currency}${suffix}`;};
 const rank=id=>{if(id.startsWith('salary:')||id.startsWith('payer:')||id.startsWith('origin:')||id==='unknown:source')return 0;const p=id.startsWith('declared-bank:')?id.slice(14).split(':')[0]:id.startsWith('bank:')?id.slice(5).split(':')[0]:id.startsWith('unspecified:')?id.slice(12).split(':')[0]:data.accounts.find(a=>a.id===id)?.provider;return ({privatbank:1,monobank:2,wise:3,revolut:3,cash:3,ibkr:1,near:4,zen:4,erste:5,binance:4,olya:3})[p]??4;};
 const edges=[];
 for(const l of grouped.values()){
  const shares=new Map();
  for(const [id,value] of l.shares){if(root&&id!==root)continue;const r=rs.get(id),visualId=root||r?.kind==='salary'?id:`kind:${r?.kind??'unknown'}:${r?.kind==='external'?r.label:''}`;shares.set(visualId,(shares.get(visualId)??0n)+value);}
  const hit=!focused||l.linkIds.some(id=>focused.has(id));
  for(const [id,n] of shares){if(!hidden&&n<=0n)continue;edges.push({source:l.from,target:l.to,value:hidden?1:Number(n)/100,rootId:id,memberIds:l.linkIds,context:l.context,status:l.status,declaredHop:l.declaredHop,focused:!!focused&&hit,lineStyle:{color:tone(id),opacity:focused?hit?.82:.1:l.context?.2:.46,type:l.declaredHop||l.status==='owner_estimate'?'dashed':'solid'},emphasis:{focus:'self',lineStyle:{opacity:.9}}});}
 }
 // A declared hop never repeats an observed link between the same two places in this graph.
 const observed=new Set(edges.filter(e=>!e.declaredHop).map(e=>e.source+'\u0000'+e.target));
 for(let i=edges.length-1;i>=0;i--)if(edges[i].declaredHop&&observed.has(edges[i].source+'\u0000'+edges[i].target))edges.splice(i,1);
 // Keep one institution bar. Only cycle-closing ribbons use the return lane.
 const adjacency=new Map(),forward=[],returns=[];
 const reaches=(from,to,seen=new Set())=>from===to||!seen.has(from)&&(seen.add(from),[...(adjacency.get(from)??[])].some(next=>reaches(next,to,seen)));
 for(const edge of [...edges].sort((a,b)=>rank(a.source)-rank(b.source)||a.source.localeCompare(b.source)||a.target.localeCompare(b.target))){
  if(reaches(edge.target,edge.source)){returns.push({...edge,returnFlow:true});continue;}
  const next=adjacency.get(edge.source)??new Set();next.add(edge.target);adjacency.set(edge.source,next);forward.push(edge);
 }
 const ids=[...nodeIds].filter(id=>edges.some(e=>e.source===id||e.target===id)),depth=new Map(ids.map(id=>[id,0])),incoming=new Map(ids.map(id=>[id,0]));
 for(const edge of forward)incoming.set(edge.target,incoming.get(edge.target)+1);
 const ready=ids.filter(id=>!incoming.get(id));
 for(let i=0;i<ready.length;i++)for(const edge of forward.filter(e=>e.source===ready[i])){depth.set(edge.target,Math.max(depth.get(edge.target),depth.get(edge.source)+1));incoming.set(edge.target,incoming.get(edge.target)-1);if(!incoming.get(edge.target))ready.push(edge.target);}
 const columns=new Map();for(const d of depth.values())columns.set(d,(columns.get(d)??0)+1);
 // The canvas always fits the available width; narrow screens read top-down.
 const maxDepth=Math.max(1,...depth.values()),width=Math.max(300,Math.round(Number(viewportWidth)||950)),vertical=width<640,busiest=Math.max(1,...columns.values());
 const value=id=>Math.max(edges.filter(e=>e.source===id).reduce((n,e)=>n+e.value,0),edges.filter(e=>e.target===id).reduce((n,e)=>n+e.value,0));
 const returnValue=id=>returns.filter(e=>e.source===id).reduce((n,e)=>n+e.value,0);
 const columnValues=new Map();for(const id of ids)columnValues.set(depth.get(id),(columnValues.get(depth.get(id))??0)+value(id));
 const returnRatio=returns.reduce((n,e)=>n+e.value,0)/Math.max(1,...columnValues.values());
 // Return lanes sit below a horizontal flow and beside a vertical one.
 const plot=vertical?Math.max(300,(maxDepth+1)*120):Math.min(760,Math.max(220,busiest*62+100)),span=vertical?width-32:plot,lanes=returns.length?Math.round(span*returnRatio)+18+10*returns.length:0;
 const height=vertical?54+plot:38+plot+lanes,side=vertical?{left:16,right:16+lanes,top:14,bottom:40}:{left:Math.min(170,Math.round(width*.13)),right:Math.min(190,Math.round(width*.15)),top:14,bottom:24+lanes};
 const eur=n=>'€'+Math.round(n).toLocaleString('uk-UA');
 // Native money beside EUR: the node's own credits (or debits when it mainly sends); income sources show their original credits. EUR is already the headline.
 const linkMap=new Map(f.links.map(l=>[l.id,l]));
 const accountsOf=id=>id.startsWith('bank:')||id.startsWith('unspecified:')?data.accounts.filter(a=>institution(a)===id.slice(id.indexOf(':')+1)).map(a=>a.id):accountMap.has(id)?[id]:[];
 const salaryEdges=id=>id==='bank:privatbank:fop'?edges.filter(e=>e.target===id&&(e.source.startsWith('payer:')||e.source.startsWith('salary:'))):[];
 const headline=id=>salaryEdges(id).length?salaryEdges(id).reduce((n,e)=>n+e.value,0):value(id);
 const nativeText=id=>{
  if(accountsOf(id).some(a=>accountMap.get(a)?.currency==='EUR'))return '';
  const outV=edges.filter(e=>e.source===id).reduce((n,e)=>n+e.value,0),inV=edges.filter(e=>e.target===id).reduce((n,e)=>n+e.value,0),sending=!salaryEdges(id).length&&outV>=inV,own=new Set(accountsOf(id)),source=/^(salary|payer|origin):/u.test(id);
  const members=new Set((salaryEdges(id).length?salaryEdges(id):edges.filter(e=>sending?e.source===id:e.target===id)).flatMap(e=>e.memberIds)),sums=new Map(),seen=new Set();
  for(const m of members){const l=linkMap.get(m);if(!l)continue;for(const entryId of source||!sending?l.creditIds:l.debitIds){const e=entryMap.get(entryId);if(seen.has(entryId))continue;seen.add(entryId);if(!e||e.currency==='EUR'||!source&&!own.has(e.accountId))continue;const n=BigInt(e.amountMinor),s=sums.get(e.currency)??{minor:0n,decimals:e.assetDecimals??(e.currency==='NEAR'?24:2)};s.minor+=n<0n?-n:n;sums.set(e.currency,s);}}
  const parts=[...sums].filter(([,s])=>s.minor>0n).map(([currency,s])=>nativeShort(s.minor,currency,s.decimals));
  return parts.length>2?`${parts.slice(0,2).join(' · ')} · …`:parts.join(' · ');
 };
 // Inner labels never reach the next column: the box is capped by the column spacing, so long text truncates instead of the label being hidden.
 const colSpacing=vertical?0:(width-side.left-side.right-14)/Math.max(1,maxDepth),tight=colSpacing<150,innerWidth=Math.max(48,Math.round(colSpacing-(tight?26:36))),textWidth=(text,px)=>Math.ceil([...text].length*px*.6)+14;
 // A name that does not fit wraps at the space nearest its middle (Приват / ФОП, Приват / особистий) so similar names stay distinguishable.
 const nameLines=(text,px,cap=innerWidth)=>{if([...text].length*px*.62<=cap||!text.includes(' '))return [text];const words=text.split(' ');let best=null;for(let i=1;i<words.length;i++){const a=words.slice(0,i).join(' '),b=words.slice(i).join(' '),w=Math.max(a.length,b.length);if(!best||w<best.w)best={a,b,w};}return [best.a,best.b];};
 const label=id=>{
  const d=depth.get(id),first=d===0,last=d===maxDepth,compact=value(id)/Math.max(1,...columnValues.values())*plot<44,back=returnValue(id),text=chartName(id,vertical).replace(/[{}|]/g,''),amount=hidden?'':`${eur(headline(id))}${salaryEdges(id).length?' · зарплата':back?' · ↺ '+eur(back):''}`,native=hidden||tight?'':nativeText(id),withNative=native?`{v|${amount}}{u|  ·  ${native}}`:`{v|${amount}}`;
  const rich={n:{fontSize:vertical?12:tight?11.5:13,fontWeight:600,color:'#183942',lineHeight:vertical?15:17},v:{fontSize:vertical||tight?11:12,color:'#56696a',lineHeight:vertical?14:16},u:{fontSize:vertical?10.5:11.5,color:'#7b8d8e',lineHeight:vertical?14:16}},formatter=amount?`{n|${text}}\n${withNative}`:`{n|${text}}`;
  if(vertical)return {show:true,position:'bottom',distance:3,formatter:`${nameLines(text,12,78).map(t=>`{n|${t}}`).join('\n')}${amount?`\n${withNative}`:''}`,align:'center',...(text.length>10?{width:78,overflow:'truncate'}:{}),backgroundColor:'rgba(255,255,255,.8)',borderRadius:5,padding:[1,4],rich};
  const line=amount?`{n|${text}}  ${withNative}`:`{n|${text}}`;
  // The right margin keeps name and EUR on one line and the native amount beneath.
  if(last)return {show:true,position:'right',distance:10,formatter:amount?`{n|${text}}  {v|${amount}}${native?`\n{u|${native}}`:''}`:`{n|${text}}`,width:side.right-22,overflow:'truncate',rich};
  return first?{show:true,position:'left',distance:10,formatter,width:side.left-22,overflow:'truncate',align:'right',rich}:{show:true,position:'right',distance:tight?4:6,formatter:tight?`${nameLines(text,11.5).map(t=>`{n|${t}}`).join('\n')}${amount?`${compact?'  ':'\n'}${withNative}`:''}`:compact?line:formatter,width:Math.min(innerWidth,Math.max(textWidth(text,tight?12:13),textWidth(`${amount}${native?'  ·  '+native:''}`,tight?11:12))+(compact?textWidth(text,12):0)),overflow:'truncate',backgroundColor:'rgba(255,255,255,.82)',borderRadius:5,padding:tight?[2,3]:compact?[2,6]:[3,6],rich};
 };
 const nodeData=ids.map(id=>({name:id,identity:id,value:value(id),depth:depth.get(id),label:label(id),itemStyle:{color:id.startsWith('salary:')?tone(id.slice(7)):id.startsWith('unknown:')?'#b7c2c6':expandedAccount(id)||id.startsWith('unspecified:')?'#087a65':'#3f5a67',borderWidth:0,borderRadius:3},emphasis:{disabled:!id.startsWith('salary:'),focus:'none'},rootId:id.startsWith('salary:')?id.slice(7):null,memberIds:declaredNames.has(id)?projected.filter(l=>l.from===id||l.to===id).map(l=>l.id):[],internalIds:internal.get(id)??[]}));
 const rootLabel=id=>id.startsWith('kind:')?(kindLabel[id.split(':')[1]]??'Інший дохід'):(rs.has(id)?rootName(rs.get(id)):'');
 const salaries=id=>{const n=new Set(edges.filter(e=>e.source===id).map(e=>e.rootId)).size;return `${n} ${{one:'зарплата',few:'зарплати',many:'зарплат',other:'зарплати'}[new Intl.PluralRules('uk-UA').select(n)]}`;};
 const tooltip=p=>p.dataType==='edge'||p.data?.returnFlow?`${name(p.data.source)} → ${name(p.data.target)}${p.data.rootId?'\n'+rootLabel(p.data.rootId):''}${hidden?'':'\n'+money(String(Math.round(p.data.value*100)))}${p.data.context?'\nКонтекст поза періодом':''}${p.data.returnFlow?'\nЗворотний рух':''}${p.data.declaredHop?'\nПідтверджений маршрут · сума відомої сторони':''}${p.data.status==='owner_estimate'?'\n≈ Оціночне походження; сума й дата готівки умовні':''}\nНатисни — операції`:`${name(p.data.identity)}${p.data.internalIds?.length?'\n'+p.data.internalIds.length+' внутрішніх рухів':''}${p.data.identity?.startsWith('payer:')?`\n${salaries(p.data.identity)}\nНатисни — розгорнути зарплати`:p.data.identity?.startsWith('salary:')?'\nНатисни — шлях цієї зарплати':p.data.identity?.startsWith('unspecified:')?'\nКонкретний рахунок у доказах не вказано':p.data.identity?.startsWith('bank:')?'\nНатисни — розгорнути рахунки':expandedAccount(p.data.identity)?'\nНатисни — рухи рахунку':''}`;
 // W4: no adjacency/trajectory focus. A ribbon lights up only itself; the mount adds the same source's other shares.
 return {animation:true,animationDurationUpdate:450,animationEasingUpdate:'cubicInOut',waveLayout:{width,height,columns:maxDepth+1,nodeWidth:vertical?12:14,vertical,returnLinks:returns,names:Object.fromEntries(ids.map(id=>[id,name(id)])),internal:[...internal].map(([id,linkIds])=>({id,linkIds}))},tooltip:{trigger:'item',renderMode:'richText',confine:true,formatter:tooltip},series:[{id:'wave-forward',type:'sankey',orient:vertical?'vertical':'horizontal',...side,nodeWidth:vertical?12:14,nodeGap:vertical?14:20,nodeAlign:'left',layoutIterations:32,draggable:false,roam:true,scaleLimit:{min:1,max:4},labelLayout:{moveOverlap:'shiftY'},emphasis:{focus:'none'},blur:{lineStyle:{opacity:.07},itemStyle:{opacity:.4},label:{opacity:.5}},data:nodeData,links:forward,lineStyle:{curveness:.5},silent:false}]};
}
/** Return ribbons close cycles outside the flow, reusing the Sankey's ports and scale; no duplicate banks or ledger legs. Coordinates are in the roamed series space. */
export function waveReturnPaths(option,positions,box){
 const {vertical,returnLinks}=option.waveLayout;if(!returnLinks.length)return [];
 // Flow space: x follows the flow and y crosses it; a vertical chart swaps the axes.
 const flip=p=>vertical?{id:p.id,x:p.y,y:p.x,width:p.height,height:p.width,value:p.value}:p,num=v=>+v.toFixed(2),pt=(x,y)=>vertical?`${num(y)} ${num(x)}`:`${num(x)} ${num(y)}`;
 const nodes=positions.map(flip),byId=new Map(nodes.map(p=>[p.id,p])),frame=flip({id:'',x:box.x,y:box.y,width:box.width,height:box.height,value:0});
 const scale=Math.min(...nodes.filter(p=>p.value>0).map(p=>p.height/p.value)),out=new Map(),incoming=new Map();
 for(const e of option.series[0].links){out.set(e.source,(out.get(e.source)??0)+e.value);incoming.set(e.target,(incoming.get(e.target)??0)+e.value);}
 const placed=[];
 return returnLinks.flatMap(e=>{
  const a=byId.get(e.source),b=byId.get(e.target);if(!a||!b||!Number.isFinite(scale))return [];
  const t=Math.max(1.5,e.value*scale),x1=a.x+a.width,y1=a.y+(out.get(e.source)??0)*scale,x2=b.x,y2=b.y+(incoming.get(e.target)??0)*scale,k=16,from=x2-k-t,to=x1+k+t;
  // The lane runs just below the lowest bar between both ends, stacked under earlier overlapping lanes, never outside the frame.
  const floor=Math.max(y1+t,y2+t,...nodes.filter(p=>p.x<=to&&p.x+p.width>=from).map(p=>p.y+p.height)),l=Math.min(Math.max(floor+14,...placed.filter(p=>p.from<to&&p.to>from).map(p=>p.bottom+6)),frame.y+frame.height+18+placed.reduce((n,p)=>n+p.bottom-p.top+6,0));
  placed.push({from,to,top:l,bottom:l+t});
  out.set(e.source,(out.get(e.source)??0)+e.value);incoming.set(e.target,(incoming.get(e.target)??0)+e.value);
  // Outer edge: port top → lane bottom → port top; the inner edge keeps the band's thickness through both turns.
  const d=`M ${pt(x1,y1)} C ${pt(x1+k+t,y1)} ${pt(x1+k+t,l+t)} ${pt(x1,l+t)} L ${pt(x2,l+t)} C ${pt(x2-k-t,l+t)} ${pt(x2-k-t,y2)} ${pt(x2,y2)} L ${pt(x2,y2+t)} C ${pt(x2-k,y2+t)} ${pt(x2-k,l)} ${pt(x2,l)} L ${pt(x1,l)} C ${pt(x1+k,l)} ${pt(x1+k,y1+t)} ${pt(x1,y1+t)} Z`;
  return [{d,edge:e,lane:l}];
 });
}
export function waveSankeySize(option){return {width:option.waveLayout.width,height:option.waveLayout.height};}
const nativeMoney=(minor,currency,assetDecimals)=>{const digits=assetDecimals??(currency==='NEAR'?24:2),n=BigInt(minor),a=n<0n?-n:n,base=10n**BigInt(digits),fraction=(a%base).toString().padStart(digits,'0').replace(/0+$/u,'');return (n<0n?'−':'')+(a/base).toLocaleString('uk-UA')+(fraction?','+fraction:'')+' '+currency;};
export function renderWaveExpansion(data,selection,{root=''}={}){
 data=displayData(data);
 const links=waveGraphSelection(data,selection,root).filter(l=>!root||l.allocations.some(a=>a.rootId===root)),byId=new Map(data.entries.map(e=>[e.id,e])),routeIds=[...new Set(links.map(l=>l.routeId))];
 const title=selection.audit?'Докази та прогалини':selection.kind==='bank'?'Рухи банку':selection.kind==='account'?'Рухи рахунку':selection.kind==='root'?'Повний шлях джерела':'Операції';
 // One compact line per operation, newest first; the evidence opens under its own line.
 const sideName=(entries,fallback)=>entries.length?[...new Set(entries.map(e=>accountName(data,e.accountId)))].join(' + '):fallback;
 const total=entries=>{const sums=new Map();for(const e of entries){const n=BigInt(e.amountMinor),s=sums.get(e.currency)??{minor:0n,decimals:e.assetDecimals};s.minor+=n<0n?-n:n;sums.set(e.currency,s);}return [...sums].map(([currency,s])=>nativeMoney(s.minor.toString(),currency,s.decimals)).join(' + ');};
 const costName={explicit_statement_fee:'комісія',fx_spread_estimate:'FX-оцінка',unexplained_gap:'різниця'};
 const rows=routeIds.map(id=>{
  const ls=links.filter(l=>l.routeId===id),es=[...new Set(ls.flatMap(l=>l.entryIds))].map(id=>byId.get(id)).filter(Boolean),debits=es.filter(e=>e.direction==='debit'&&e.legKind!=='explicit_fee'),credits=es.filter(e=>e.direction==='credit'),route=data.routes.find(r=>r.id===id);
  const kind=route?.evidence==='owner_loan_return'?'повернення позики':route?.evidence==='owner_refund'?'повернення покупки':route?.fx?'обмін':es.some(e=>e.provenance==='owner_confirmed')?'підтверджено тобою':'';
  const date=[...debits,...credits].map(e=>e.date).filter(Boolean).sort()[0]??null,sent=total(debits),received=total(credits),amount=sent&&received&&sent!==received?`${sent} → ${received}`:received||sent;
  const estimate=data.estimatedFlow?.estimates.find(c=>es.some(e=>e.id===c.receiptId));
  const tags=[kind?esc(kind):'',ls.some(l=>l.status==='owner_estimate')?'≈ Оціночний шлях':'',route?.intermediaries?.length?`через ${esc(route.intermediaries.join(' · '))}`:'',...(route?.costs??ls[0]?.costs??[]).map(c=>`${esc(costName[c.method]??c.method)} <span data-private>${esc(nativeMoney(c.minor,c.currency))}</span>`),ls.every(l=>!l.inPeriod)?'поза періодом':'',estimate?`Умовне отримання: ${day(estimate.conditionalDate)}${estimate.provenance==='owner_estimate'?' · сума приблизна зі слів власника':` · ${esc(estimate.rateSource??'довідковий курс')} від ${day(estimate.publicationDate)}`}`:''].filter(Boolean);
  const evidence=es.map(e=>`<p><time>${day(e.date)}</time> ${esc(accountName(data,e.accountId))} <span data-private>${esc(nativeMoney(e.amountMinor,e.currency,e.assetDecimals))}</span><small data-private>${esc(e.description)}${e.missing?' · '+esc(e.missing):''}</small>${e.sourceMoney&&(e.sourceMoney.currency!==e.currency||BigInt(e.sourceMoney.minor)!==(BigInt(e.amountMinor)<0n?-BigInt(e.amountMinor):BigInt(e.amountMinor)))?`<small>Сума операції у виписці: <span data-private>${esc(nativeMoney(e.sourceMoney.minor,e.sourceMoney.currency))}</span></small>`:''}<small>${e.sources.map(s=>`${esc(s.parser)} · рядок ${s.row}`).join(' · ')}</small></p>`).join('');
  return {date,html:`<details class="wave-operation-path" data-wave-member="${esc(id)}"><summary><time>${day(date)}</time><span class="wv-op-route">${esc(sideName(debits,credits.some(e=>e.cashSignal==='deposit')?'Готівка · джерело не підтверджене':credits[0]?.origin??'Відправник не вказаний'))} → ${esc(sideName(credits,debits.some(e=>e.declaredDestination==='cash'||e.cashIntent==='exchange'||e.cashSignal==='withdrawal')?'Готівка · отримання не підтверджене':debits[0]?.counterpartyName??'Отримувача ще не зіставлено'))}${tags.map(t=>`<em>${t}</em>`).join('')}</span><b data-private>${esc(amount)}</b></summary><div class="wv-op-evidence">${evidence}</div></details>`};
 }).sort((a,b)=>(b.date??'').localeCompare(a.date??''));
 const cards=rows.map(r=>r.html).join('');
 const adjustments=selection.kind==='bank'||selection.kind==='account'?data.entries.filter(e=>e.inPeriod&&e.presentation==='account_detail'&&(selection.kind==='account'?e.accountId===selection.id:data.accounts.some(a=>a.id===e.accountId&&institution(a)===selection.id))):[];
 const detailLabel=e=>e.refundReportRowId?`Компенсація за готель${e.counterpartyName?' · '+e.counterpartyName:''}`:e.purpose==='loan_principal'?`Позика${e.counterpartyName?' · '+e.counterpartyName:''}`:e.purpose==='personal_outflow'?`Особистий вихідний переказ${e.counterpartyName?' · '+e.counterpartyName:' · мету не уточнено'}`:e.purpose==='personal_settlement'?`Особистий переказ${e.counterpartyName?' · '+e.counterpartyName:''}`:e.direction==='debit'?(e.kind==='explicit_fee'?'Комісія рахунку':'Коригування рахунку'):e.purpose==='account_adjustment'?'Зарахування відсотків':'Інше зарахування';
 const held=selection.kind==='account'?[selection.id]:selection.kind==='bank'&&!selection.audit?data.accounts.filter(a=>institution(a)===selection.id).map(a=>a.id):[],positions=(data.balances?.positions??[]).filter(p=>held.includes(p.id));
 const observed=p=>!p.observedAt?'дата невідома':p.precision==='month'?`${p.observedAt.slice(5,7)}.${p.observedAt.slice(0,4)}`:day(p.observedAt.slice(0,10)),sourceName={statement:'виписка',calculated_cash:'облік готівки',manual_cash:'ручний облік готівки',manual_document:'документ'};
 const creditDetail=p=>{const c=p.balanceBreakdown;if(!c||!(BigInt(c.creditLimitMinor??0)>0n||BigInt(c.debtMinor)>0n))return '';return `<small data-private>Власні кошти: ${esc(nativeMoney(c.ownFundsMinor,p.currency))} · Борг: ${esc(nativeMoney(c.debtMinor,p.currency))}${c.availableMinor!==null?' · Доступно: '+esc(nativeMoney(c.availableMinor,p.currency)):''}${c.creditLimitMinor!==null?' · Ліміт: '+esc(nativeMoney(c.creditLimitMinor,p.currency)):''}</small>`;};
 const balances=positions.length?`<div class="wave-balances" title="Залишок за доказами: окремо від обігу на графі й не рахується з його потоків."><span class="wv-bal-label">Залишок</span>${positions.map(p=>`<span class="wave-balance" data-wave-balance="${esc(p.id)}">${esc(accountName(data,p.id))} <b data-private>${p.nativeMinor===null?'не підтверджено':esc(nativeMoney(p.nativeMinor,p.currency))}</b>${creditDetail(p)}${p.nativeMinor===null?'':`<small>${observed(p)} · ${esc(sourceName[p.source]??p.source??'джерело невідоме')}${p.carriedForward?' · останнє відоме':''}</small>`}</span>`).join('')}</div>`:'';
 const repayments=(data.canonicalFlow??data.flow).repayments?.filter(r=>held.includes(r.accountId)&&r.date>=data.range.from&&r.date<=data.range.to)??[];
 const repaid=repayments.length?`<details class="wave-account-costs"><summary>Погашення кредитного боргу · ${repayments.length}</summary>${repayments.map(r=>`<p><time>${day(r.date)}</time><span>${esc(r.allocations.map(a=>(data.canonicalFlow??data.flow).roots.find(x=>x.id===a.rootId)?.label??'Відоме надходження').filter((v,i,all)=>all.indexOf(v)===i).join(' · '))}<small>Погашений основний борг; окремо від комісій.</small></span><b data-private>${esc(nativeMoney(r.minor,r.currency))}</b></p>`).join('')}</details>`:'';
 return `${balances}${repaid}<details class="wave-operation-list"><summary>${esc(title)} · ${routeIds.length} ${{one:'рух',few:'рухи',many:'рухів',other:'руху'}[new Intl.PluralRules('uk-UA').select(routeIds.length)]}</summary><div class="wave-operation-paths">${cards||'<p>Немає рухів за цим вибором.</p>'}</div></details>${adjustments.length?`<details class="wave-account-costs"><summary>Комісії, особисті перекази та коригування · ${adjustments.length}</summary>${adjustments.map(e=>`<p><time>${day(e.date)}</time><span>${esc(detailLabel(e))}${e.missing?`<small>${esc(e.missing)}</small>`:''}</span><b data-private>${esc(nativeMoney(e.amountMinor,e.currency,e.assetDecimals))}</b></p>`).join('')}</details>`:''}`;
}
let active=null,spending=null,memory={key:'',expanded:{}};
const disposeRoutes=()=>{active?.();active=null;};
/** Disposes every Sankey of the Waves card: the three route Sankeys and the spending Sankey. */
export function disposeWaveSankey(){disposeRoutes();spending?.();spending=null;}
// Escape acts on the graph used most recently, across the route Sankeys and the spending Sankey.
const graphs=new Set();let escapeBound=false;
function bindEscape(){
 if(escapeBound)return;escapeBound=true;
 document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||document.querySelector('#detail-page:not([hidden]),dialog[open]'))return;for(const g of [...graphs].sort((a,b)=>b.touched-a.touched))if(g.section.isConnected&&g.escape()){e.preventDefault();return;}});
}
const SERIES='wave-forward',clamp=(v,lo,hi)=>Math.min(Math.max(v,lo),hi),still=()=>!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** One interactive Sankey inside its flow section: in-place expansion, zoom, return ribbons and its own detail panel. */
function mountFlow(section,data,{root,flow,scope,hidden,expanded:initial,remember,rootFlow}){
 const el=section.querySelector('.wave-sankey'),stage=el.parentElement,canvas=stage.parentElement,overlay=section.querySelector('[data-wave-part="returns"]'),panel=section.querySelector('[data-wave-part="detail"]'),crumbs=section.querySelector('[data-wave-part="crumbs"]'),keys=section.querySelector('[data-wave-part="keys"]');
 const chart=globalThis.echarts.init(el,null,{renderer:'svg'});
 let expanded=initial.filter(id=>id.startsWith('payer:')||data.accounts.some(a=>institution(a)===id)),focus=null,audit=null,shown=null,option=null,width=0,returns=[],hot=null,lastTransform='';
 const model=()=>chart.getModel()?.getSeriesByIndex(0);
 const home=()=>{const b=model().layoutInfo;return [b.x+b.width/2,b.y+b.height/2];};
 const positions=()=>{const m=model(),nodes=m.getData(),box=m.layoutInfo;return option.series[0].data.map((n,i)=>{const p=nodes.getItemLayout(i);return {id:n.name,x:box.x+p.x,y:box.y+p.y,width:p.dx,height:p.dy,value:p.value};});};
 // The return overlay copies the series' live roam transform, including animation frames.
 const follow=()=>{const m=model(),g=m&&chart.getViewOfSeriesModel(m)?.group,t=g?`matrix(${g.scaleX} 0 0 ${g.scaleY} ${g.x} ${g.y})`:'';if(t!==lastTransform){lastTransform=t;overlay?.firstElementChild?.setAttribute('transform',t);}};
 const drawReturns=()=>{
  if(!overlay)return;returns=option.series[0].data.length?waveReturnPaths(option,positions(),model().layoutInfo):[];
  overlay.innerHTML=returns.length?`<g>${returns.map((r,i)=>{const e=r.edge,dashed=e.lineStyle.type==='dashed';return `<path d="${r.d}" fill="${e.lineStyle.color}" fill-opacity="${e.lineStyle.opacity}"${dashed?` stroke="${e.lineStyle.color}" stroke-dasharray="4 3"`:''} data-wave-return="${i}"><title>${esc(option.tooltip.formatter({dataType:'edge',data:e}))}</title></path>`;}).join('')}</g>`:'';
  lastTransform='';follow();
 };
 const viewTo=(zoom,center)=>{if(option)chart.setOption({series:[{id:SERIES,zoom,center}]});};
 const fit=(ids,min=1)=>{
  const ps=positions().filter(p=>ids.has(p.id));if(!ps.length)return null;
  const {width:W,height:H,vertical}=option.waveLayout,V=home(),pad=vertical?[30,44]:[150,30];
  const x0=Math.min(...ps.map(p=>p.x))-pad[0],x1=Math.max(...ps.map(p=>p.x+p.width))+pad[0],y0=Math.min(...ps.map(p=>p.y))-pad[1],y1=Math.max(...ps.map(p=>p.y+p.height))+pad[1];
  const zoom=clamp(Math.min(W/(x1-x0),H/(y1-y0))*.85,min,Math.max(min,1.8));
  return zoom<1.12?{zoom:1,center:V}:{zoom,center:[clamp((x0+x1)/2,V[0]/zoom,W-(W-V[0])/zoom),clamp((y0+y1)/2,V[1]/zoom,H-(H-V[1])/zoom)]};
 };
 const zoomBy=f=>{const m=model();if(!m||!option)return;const V=home(),z=clamp((m.option.zoom??1)*f,1,4),c=Array.isArray(m.option.center)?m.option.center.map(Number):V,{width:W,height:H}=option.waveLayout;viewTo(z,z===1?V:[clamp(c[0],V[0]/z,W-(W-V[0])/z),clamp(c[1],V[1]/z,H-(H-V[1])/z)]);};
 const groupLabel=id=>id.startsWith('payer:')?id.slice(6):bankLabel(id,data);
 const chrome=()=>{
  if(crumbs)crumbs.innerHTML=[...(audit?['<button type="button" class="wv-crumb" data-wave-crumb="audit">Докази та прогалини<span aria-hidden="true">✕</span></button>']:[]),...expanded.map(id=>`<button type="button" class="wv-crumb" data-wave-crumb="${esc(id)}" aria-label="Згорнути ${esc(groupLabel(id))}">${esc(groupLabel(id))}<span aria-hidden="true">✕</span></button>`)].join('');
  if(keys)keys.innerHTML=option.series[0].data.filter(n=>n.identity.startsWith('bank:')||n.identity.startsWith('payer:')).map(n=>`<button type="button" data-wave-key="${esc(n.identity.startsWith('bank:')?n.identity.slice(5):n.identity)}">Розгорнути ${esc(option.waveLayout.names[n.identity])}</button>`).join('');
 };
 const draw=({reset=false}={})=>{
  // Measure the card, which stays visible even while an empty flow hides its stage.
  width=Math.round(canvas.clientWidth||950);
  const m=model(),view=!reset&&m?{zoom:m.option.zoom??1,center:m.option.center??null}:{zoom:1,center:null};
  option=waveSankeyOption(data,{root:audit?'':root,hidden:hidden(),viewportWidth:width,expanded,focus:focus?.ids??null,scope:scope(),flow:audit?'':flow,detailLinks:audit?waveGraphSelection(data,audit,''):null});
  if(still())option.animation=false;
  Object.assign(option.series[0],view);hot=null;
  const empty=!option.series[0].data.length;section.classList.toggle('is-empty',empty);
  const note=canvas.querySelector('.wave-chart-empty');if(note)note.hidden=!empty;
  el.style.height=option.waveLayout.height+'px';chart.resize();chart.setOption(option,true);
  drawReturns();chrome();
 };
 const title=sel=>sel.title??(sel.kind==='root'?rootName(data.flow.roots.find(r=>r.id===sel.id)??{kind:'salary',label:'',date:null}):sel.audit?'Докази та прогалини':sel.kind==='bank'?bankLabel(sel.id,data):sel.kind==='account'?accountName(data,sel.id):'Вибраний потік');
 const show=(sel,{reveal=false}={})=>{
  shown=sel;if(!panel)return;
  if(!sel){panel.hidden=true;panel.innerHTML='';return;}
  const body=sel.kind==='root'?renderFlowDetail(data,sel.id)??'':renderWaveExpansion(data,sel,{root:sel.unfiltered?'':root}).replace('<details class="wave-operation-list">',sel.kind==='bank'?'<details class="wave-operation-list">':'<details class="wave-operation-list" open>');
  panel.innerHTML=`<div class="wv-detail-head"><h4 tabindex="-1">${esc(title(sel))}</h4><button type="button" class="wv-close" data-wave-close aria-label="Закрити деталі">✕</button></div>${body}`;panel.hidden=false;
  if(reveal&&panel.getBoundingClientRect().top>window.innerHeight-96)panel.scrollIntoView({block:'nearest',behavior:still()?'auto':'smooth'});
 };
 // A selected salary's full path opens under the Sankey that carries its income.
 const restPanel=()=>show(root&&rootFlow===flow?{kind:'root',id:root}:null);
 const toggleBank=inst=>{
  const opening=!expanded.includes(inst);expanded=opening?[...expanded,inst]:expanded.filter(id=>id!==inst);focus=null;remember(expanded);draw();
  const payer=inst.startsWith('payer:'),members=new Set(option.series[0].data.map(n=>n.name).filter(id=>payer?id.startsWith('salary:')&&payerOf(data.flow.roots.find(r=>'salary:'+r.id===id)??{})===inst:id==='unspecified:'+inst||data.accounts.some(a=>a.id===id&&institution(a)===inst)));
  if(opening){const around=new Set([...members,...[...option.series[0].links,...option.waveLayout.returnLinks].filter(e=>members.has(e.source)||members.has(e.target)).flatMap(e=>[e.source,e.target])]),target=fit(around,1.3);if(target)viewTo(target.zoom,target.center);if(payer)restPanel();else show({kind:'bank',id:inst});}
  else{viewTo(1,home());if(shown?.kind==='bank'&&shown.id===inst||shown?.kind==='links'||shown?.kind==='account')restPanel();}
 };
 // A ribbon resolves into its accounts in place: both ends expand, its members stay lit and the view zooms to them.
 const openLinks=edge=>{
  const names=option.waveLayout.names,heading=`${names[edge.source]??''} → ${names[edge.target]??''}`;
  expanded=[...expanded,...[edge.source,edge.target].flatMap(id=>id.startsWith('bank:')?[id.slice(5)]:id.startsWith('payer:')?[id]:[]).filter(id=>!expanded.includes(id))];focus={ids:edge.memberIds};remember(expanded);draw();
  const ends=new Set([...option.series[0].links,...option.waveLayout.returnLinks].filter(e=>e.focused).flatMap(e=>[e.source,e.target])),target=ends.size?fit(ends,1.3):null;if(target)viewTo(target.zoom,target.center);
  show({kind:'links',ids:edge.memberIds,title:heading,unfiltered:!!audit},{reveal:true});
 };
 const openAccount=id=>{focus={ids:waveGraphSelection(data,{kind:'account',id,unfiltered:!!audit},audit?'':root).map(l=>l.id)};draw();show({kind:'account',id,unfiltered:!!audit},{reveal:true});};
 // A salary choice bubbles from this Sankey, so the page can keep it steady while every Sankey redraws.
 const select=id=>section.dispatchEvent(new window.CustomEvent('wave-root-select',{detail:id,bubbles:true}));
 const closeDetail=()=>{
  if(shown?.kind==='root'){select('');return;}
  const redraw=focus||audit,reset=!!audit;focus=null;audit=null;if(redraw){draw({reset});viewTo(1,home());}restPanel();
 };
 // W4: hovering lights only the same source's allocated shares, never graph adjacency.
 const heat=rootId=>{
  if(hot===rootId||!option)return;const links=option.series[0].links,indices=r=>links.flatMap((e,i)=>e.rootId===r?[i]:[]),node=r=>option.series[0].data.flatMap((n,i)=>n.rootId===r?[i]:[]);
  if(hot){chart.dispatchAction({type:'downplay',seriesId:SERIES,dataType:'edge',dataIndex:indices(hot)});chart.dispatchAction({type:'downplay',seriesId:SERIES,dataType:'node',dataIndex:node(hot)});}
  hot=rootId;if(hot){chart.dispatchAction({type:'highlight',seriesId:SERIES,dataType:'edge',dataIndex:indices(hot)});chart.dispatchAction({type:'highlight',seriesId:SERIES,dataType:'node',dataIndex:node(hot)});}
  overlay?.querySelectorAll('[data-wave-return]').forEach(p=>p.classList.toggle('is-hot',!!hot&&returns[+p.dataset.waveReturn]?.edge.rootId===hot));
 };
 chart.on('mouseover',p=>{if(p.dataType==='edge'||p.data?.rootId)heat(p.data.rootId);});
 chart.on('mouseout',()=>heat(null));
 chart.on('rendered',follow);
 chart.on('click',p=>{
  const d=p.data;if(!d)return;api.touched=Date.now();
  if(p.dataType==='edge'){openLinks(d);return;}
  const id=d.identity??'';
  if(d.rootId){select(d.rootId===root?'':d.rootId);return;}
  if(id.startsWith('payer:')){toggleBank(id);return;}
  if(id.startsWith('unspecified:')){show({kind:'bank',id:id.slice(12)},{reveal:true});return;}
  if(id.startsWith('bank:')){toggleBank(id.slice(5));return;}
  if(data.accounts.some(a=>a.id===id)){openAccount(id);return;}
  if(d.memberIds?.length){focus={ids:d.memberIds};const heading=option.waveLayout.names[id];draw();show({kind:'links',ids:d.memberIds,title:heading,unfiltered:!!audit},{reveal:true});}
 });
 // Plain wheel scrolls the page; pinch or Ctrl/⌘ + wheel zooms the graph.
 const wheel=e=>{if(!e.ctrlKey&&!e.metaKey)e.stopPropagation();};
 const overlayWheel=e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();const r=stage.getBoundingClientRect();chart.dispatchAction({type:'sankeyRoam',seriesId:SERIES,zoom:e.deltaY<0?1.1:1/1.1,originX:e.clientX-r.left,originY:e.clientY-r.top});};
 const overlayHover=e=>{const p=e.target.closest?.('[data-wave-return]');heat(p?returns[+p.dataset.waveReturn]?.edge.rootId??null:null);};
 const overlayLeave=e=>{if(!e.relatedTarget?.closest?.('[data-wave-return]'))heat(null);};
 stage.addEventListener('wheel',wheel,{capture:true});overlay?.addEventListener('wheel',overlayWheel,{passive:false});overlay?.addEventListener('mouseover',overlayHover);overlay?.addEventListener('mouseout',overlayLeave);
 const resize=new window.ResizeObserver(()=>{if(Math.round(canvas.clientWidth)!==width)draw({reset:true});});resize.observe(canvas);
 const api={flow,section,touched:0,
  click(b){api.touched=Date.now();
   if(b.dataset.waveRoute){
    const ls=data.flow.links.filter(l=>l.routeId===b.dataset.waveRoute),ids=ls.map(l=>l.id);if(!ids.length)return;
    const places=ls.flatMap(l=>[l.from,l.to]).flatMap(id=>data.accounts.filter(a=>a.id===id).map(institution));
    expanded=[...new Set([...expanded,...places])];focus={ids};remember(expanded);draw();
    show({kind:'links',ids,unfiltered:true,title:'Складові переказу'},{reveal:true});return;
   }
   if(b.dataset.waveZoom){if(b.dataset.waveZoom==='reset')viewTo(1,home());else zoomBy(b.dataset.waveZoom==='in'?1.4:1/1.4);return;}
   if(b.dataset.waveCrumb){if(b.dataset.waveCrumb==='audit'){audit=null;focus=null;draw({reset:true});restPanel();}else toggleBank(b.dataset.waveCrumb);return;}
   if(b.hasAttribute('data-wave-close')){closeDetail();return;}
   if(b.dataset.waveKey){toggleBank(b.dataset.waveKey);panel?.querySelector('h4')?.focus({preventScroll:true});return;}
   if(b.dataset.waveReturn){const r=returns[+b.dataset.waveReturn];if(r)openLinks(r.edge);}
  },
  audit(next){api.touched=Date.now();audit=next;focus=null;draw({reset:true});show(next);section.scrollIntoView({block:'start',behavior:still()?'auto':'smooth'});},
  // Escape closes this graph's panel first, then collapses its latest block; true when it acted.
  escape(){if(focus||audit||shown){closeDetail();return true;}if(expanded.length){toggleBank(expanded.at(-1));return true;}return false;},
  redraw(reset=false){draw({reset});if(shown)show(shown);},
  dispose(){stage.removeEventListener('wheel',wheel,{capture:true});overlay?.removeEventListener('wheel',overlayWheel);overlay?.removeEventListener('mouseover',overlayHover);overlay?.removeEventListener('mouseout',overlayLeave);resize.disconnect();chart.dispose();},
 };
 draw({reset:true});restPanel();
 return api;
}
export function mountWaveSankey(data,options={}){
 data=displayData(data);
 disposeRoutes();
 const sections=[...document.querySelectorAll('.wv-flow[data-wave-flow]')];
 if(!sections.length||!data?.flow||!globalThis.echarts)return;
 const root=options.root??'',period=`${data.range?.from}:${data.range?.to}`,flowOf=waveFlowOf(data);
 if(memory.key!==period)memory={key:period,expanded:{}};
 // Owner decision, 2026-09-27: only the current period (from the WAV-21 cutoff) is shown; history stays in the data and FIFO.
 const scope=data.graphScope?'current':'';
 const income=root?data.flow.links.find(l=>l.from===`source:${root}`)??data.flow.links.find(l=>l.allocations.some(a=>a.rootId===root)):null;
 let privacy=document.body.classList.contains('amounts-hidden');
 const flows=sections.map(section=>{const flow=section.dataset.waveFlow,shown=flow==='cash'?{...data,flow:{...data.flow,links:waveCashLinks(data)}}:data;return mountFlow(section,shown,{root,flow,scope:()=>scope,hidden:()=>privacy,expanded:memory.expanded[flow]??[],remember:expanded=>{memory.expanded[flow]=expanded;},rootFlow:flow==='cash'&&root?'cash':income?flowOf.get(income.id):''});});
 const click=e=>{
  const b=e.target.closest?.('[data-wave-zoom],[data-wave-crumb],[data-wave-close],[data-wave-key],[data-wave-return],[data-wave-route],[data-wave-audit-open],[data-wave-audit-entry],[data-wave-audit-root],[data-wave-expand]');if(!b)return;
  if(b.hasAttribute('data-wave-audit-open')){const a=document.querySelector('#wave-mapping-audit');if(a){a.open=true;a.querySelector('summary')?.focus();}return;}
  if(b.dataset.waveAuditEntry||b.dataset.waveAuditRoot){const next=waveAuditSelection(data,{entryId:b.dataset.waveAuditEntry,rootId:b.dataset.waveAuditRoot});if(!next)return;const first=waveGraphSelection(data,next,'')[0];(flows.find(f=>f.flow===flowOf.get(first?.id))??flows.at(-1)).audit(next);return;}
  if(b.dataset.waveExpand){b.dispatchEvent(new window.CustomEvent('wave-root-select',{detail:b.dataset.waveExpand,bubbles:true}));return;}
  flows.find(f=>f.section.contains(b))?.click(b);
 };
 const privacyWatch=new window.MutationObserver(()=>{const next=document.body.classList.contains('amounts-hidden');if(next===privacy)return;privacy=next;for(const f of flows)f.redraw(true);});privacyWatch.observe(document.body,{attributes:true,attributeFilter:['class']});
 document.addEventListener('click',click);for(const f of flows)graphs.add(f);bindEscape();
 active=()=>{document.removeEventListener('click',click);privacyWatch.disconnect();for(const f of flows){graphs.delete(f);f.dispose();}};
}
export function renderFlowDetail(data,id){
 data=displayData(data);
 const f=data.flow,root=f.roots.find(r=>r.id===id),aggregate=f.routes.find(r=>r.id===id);if(!root&&!aggregate)return null;
 const links=root?f.links.filter(l=>l.allocations.some(a=>a.rootId===id)):f.links.filter(l=>aggregate.linkIds.includes(l.id));
 const entries=new Map(data.entries.map(e=>[e.id,e]));
 const routeIds=[...new Set(links.map(l=>l.routeId))];
 return `<div class="wave-detail"><p>${root?esc(rootName(root)):esc(accountName(data,aggregate.from)+' → '+accountName(data,aggregate.to))}</p>${root?`<p>Походження: ${root.provenance==='owner_confirmed'?'підтверджено тобою':root.kind==='opening'?'залишок за випискою':root.kind==='unknown'?'ще не встановлено':'банківський запис'}. FIFO — правило розподілу.</p>${root.missing?`<p class="wave-warning">${esc(root.missing)}</p>`:''}`:''}${routeIds.map(routeId=>{const ls=links.filter(l=>l.routeId===routeId),credited=ls.filter(l=>l.creditIds.length),principal=credited.length?credited:ls,es=[...new Set(ls.flatMap(l=>l.entryIds))].map(id=>entries.get(id)).filter(Boolean);return `<button type="button" class="wave-flow-row" data-wave-route="${esc(routeId)}"><span>${esc([...new Set(ls.filter(l=>!l.from.startsWith('junction:')).map(l=>accountName(data,l.from)))].join(' + '))} → ${esc([...new Set(ls.filter(l=>!l.to.startsWith('junction:')).map(l=>accountName(data,l.to)))].join(' + '))}<small>${es.map(e=>day(e.date)).filter((v,i,a)=>a.indexOf(v)===i).join(' → ')}${ls.every(l=>!l.inPeriod)?' · контекст поза періодом':''}${ls.some(l=>l.status==='owner_estimate')?' · ≈ оціночний шлях':''}${ls.some(l=>l.advance)?' · отримано до компенсації':''}</small></span><b data-private>${money(principal.reduce((n,l)=>n+BigInt(root?l.allocations.find(a=>a.rootId===root.id)?.eurMinor??0:l.eurMinor??0),0n).toString())}</b></button>`;}).join('')}${!root?`<h5>Джерела цього потоку</h5>${aggregate.allocations.map(a=>{const r=f.roots.find(r=>r.id===a.rootId);return r?`<button class="wave-flow-row" data-wave-expand="${esc(r.id)}"><span>${esc(rootName(r))}</span><b data-private>${money(a.eurMinor)}</b></button>`:'';}).join('')}`:''}</div>`;
}

/* WAV-27 (owner, 2026-09-28): the fourth Sankey shows where money is spent — every spending source → our categories, from the budget's period rows. */
const spendNames={privatbank:'Приват',monobank:'Mono',erste:'Erste',wise:'Wise',revolut:'Revolut',zen:'ZEN',cash:'Готівка',manual:'Ручна оплата'};
const spendColors={privatbank:'#23a47d',monobank:'#627bcc',revolut:'#2782cf',wise:'#4aaab5',erste:'#e69a3b',zen:'#de697d',cash:'#b79038',manual:'#98a6a9'};
// All cash currencies form one «Готівка»; collection payments without a bank row keep their «Ручна оплата» label.
const spendSourceOf=value=>{const v=String(value??''),k=v.toLowerCase();return k==='cash'||v.startsWith('Готівка')?'cash':v==='Ручна оплата'?'manual':Object.hasOwn(spendNames,k)?k:v;};
const spendCount=n=>`${n} ${{one:'операція',few:'операції',many:'операцій',other:'операції'}[new Intl.PluralRules('uk-UA').select(n)]}`;
const euroCents=v=>{const n=BigInt(v),a=n<0n?-n:n;return (n<0n?'−':'')+'€'+(a/100n).toLocaleString('uk-UA')+','+(a%100n).toString().padStart(2,'0');};
/**
 * Payments per paying source and category, so each source equals what it paid (owner, 2026-09-28). A refund, recovery or
 * reimbursement never reduces the bank it reached, even when it repays a purchase from another bank: with the unallocated
 * refunds it forms «Повернення», and paid − refunds equals the budget total. Each category keeps its own refunds for its details.
 */
export function spendingFlow(rows,{refunds=0,category=c=>c,color=()=>null,key=''}={}){
 const pairs=new Map(),byId=new Map(),returned=new Map();let refundMinor=BigInt(refunds??0);
 for(const r of rows??[]){
  const minor=BigInt(r.eur);byId.set(r.id,r);
  if(minor<0n){refundMinor-=minor;const back=returned.get(r.group)??{minor:0n,rowIds:[]};back.minor-=minor;back.rowIds.push(r.id);returned.set(r.group,back);continue;}
  if(minor===0n)continue;
  const source=spendSourceOf(r.provider),id=JSON.stringify([source,r.group]),pair=pairs.get(id)??{key:id,source,category:r.group,minor:0n,rowIds:[]};
  pair.minor+=minor;pair.rowIds.push(r.id);pairs.set(id,pair);
 }
 const links=[...pairs.values()];
 const sums=pick=>{const m=new Map();for(const l of links)m.set(pick(l),(m.get(pick(l))??0n)+l.minor);return [...m];};
 const order=(a,b)=>a.minor===b.minor?a.label.localeCompare(b.label,'uk'):a.minor>b.minor?-1:1;
 const categories=sums(l=>l.category).map(([id,minor])=>({id,label:String(category(id)??id),color:color(id)??null,minor,refundMinor:returned.get(id)?.minor??0n,refundIds:returned.get(id)?.rowIds??[]})).sort(order);
 // Each source faces the categories it pays: the payment-weighted mean position of its categories, so the payer of the top category (rent) sits at the top.
 const position=new Map(categories.map((c,i)=>[c.id,BigInt(i)])),weight=new Map();
 for(const l of links)weight.set(l.source,(weight.get(l.source)??0n)+l.minor*position.get(l.category));
 const sources=sums(l=>l.source).map(([id,minor])=>({id,label:spendNames[id]??provider(id),color:spendColors[id]??tone(id),minor}))
  .sort((a,b)=>{const x=weight.get(a.id)*b.minor,y=weight.get(b.id)*a.minor;return x===y?order(a,b):x<y?-1:1;});
 const drawnMinor=links.reduce((n,l)=>n+l.minor,0n);
 return {key,sources,categories,links,rows:byId,drawnMinor,refundMinor,netMinor:drawnMinor-refundMinor};
}
/** Two columns in amount order, sources left and categories right. The canvas fits the width and stays horizontal on phones. */
export function spendingSankeyOption(model,{hidden=false,viewportWidth=950,focus=null}={}){
 const width=Math.max(300,Math.round(Number(viewportWidth)||950)),narrow=width<640,lit=focus?new Set(focus):null;
 const count=Math.max(1,model.sources.length,model.categories.length),gap=narrow?28:16;
 // The last label is centred on the smallest bar at the bottom edge, so the frame leaves room for two lines there.
 const side={left:Math.round(clamp(width*.15,78,170)),right:Math.round(clamp(width*(narrow?.46:.32),136,330)),top:12,bottom:narrow?20:14};
 const height=side.top+side.bottom+(count-1)*gap+Math.max(150,count*(narrow?12:16));
 const sourceMap=new Map(model.sources.map(s=>[s.id,s])),categoryMap=new Map(model.categories.map(c=>[c.id,c])),linkMap=new Map(model.links.map(l=>[l.key,l]));
 const clean=text=>String(text).replace(/[{}|]/g,''),rich={n:{fontSize:narrow?11.5:13,fontWeight:600,color:'#183942',lineHeight:narrow?14:17},v:{fontSize:narrow?11:12,color:'#56696a',lineHeight:narrow?13:16}};
 // Name and EUR share one line when both fit, so neighbouring small bars keep separate labels; otherwise the EUR goes beneath and a long name truncates.
 const fits=(text,amount,box)=>([...text].length*13+[...amount].length*12)*.6+8<=box;
 // A source name that does not fit wraps at the space nearest its middle (Ручна / оплата), like the route Sankeys' labels.
 const lines=(text,box)=>{if([...text].length*(narrow?11.5:13)*.62<=box||!text.includes(' '))return [text];const words=text.split(' ');let best=null;for(let i=1;i<words.length;i++){const a=words.slice(0,i).join(' '),b=words.slice(i).join(' '),w=Math.max([...a].length,[...b].length);if(!best||w<best.w)best={a,b,w};}return [best.a,best.b];};
 const label=(item,left)=>{
  const text=clean(item.label),amount=hidden?'':euro0(item.minor),box=(left?side.left:side.right)-14,oneLine=!narrow&&fits(text,amount,box),name=(left&&!oneLine?lines(text,box):[text]).map(t=>`{n|${t}}`).join('\n');
  const formatter=!amount?name:oneLine?`${name}  {v|${amount}}`:`${name}\n{v|${amount}}`;
  return {show:true,position:left?'left':'right',distance:8,formatter,width:box,overflow:'truncate',...(left?{align:'right'}:{}),rich};
 };
 // ECharts takes a node `id` as its identity, so the source or category key travels as `ref`.
 const nodes=[...model.sources.map(s=>({name:'s:'+s.id,kind:'source',ref:s.id,label:label(s,true),itemStyle:{color:s.color,borderWidth:0,borderRadius:3}})),...model.categories.map(c=>({name:'c:'+c.id,kind:'category',ref:c.id,label:label(c,false),itemStyle:{color:c.color??'#3f5a67',borderWidth:0,borderRadius:3}}))];
 // Hidden amounts give every ribbon the same width, so geometry keeps no monetary size.
 // UIN-04: with category colours a ribbon runs from its source's colour to its category's.
 const links=model.links.map(l=>({source:'s:'+l.source,target:'c:'+l.category,value:hidden?1:Number(l.minor)/100,key:l.key,lineStyle:{color:categoryMap.get(l.category)?.color?'gradient':sourceMap.get(l.source).color,opacity:lit?lit.has(l.key)?.82:.1:.46}}));
 const tooltip=p=>{
  const d=p.data??{};
  if(p.dataType==='edge'){const l=linkMap.get(d.key);return l?clean(`${sourceMap.get(l.source).label} → ${categoryMap.get(l.category).label}${hidden?'':'\n'+money(l.minor.toString())}\n${spendCount(l.rowIds.length)}\nНатисни — операції`):'';}
  const item=d.kind==='source'?sourceMap.get(d.ref):categoryMap.get(d.ref);if(!item)return '';
  const members=model.links.filter(l=>d.kind==='source'?l.source===d.ref:l.category===d.ref);
  return clean(`${item.label}${hidden?'':'\n'+money(item.minor.toString())}\n${spendCount(members.reduce((n,l)=>n+l.rowIds.length,0))}${!hidden&&item.refundMinor>0n?`\nПовернення ${money((-item.refundMinor).toString())}`:''}\nНатисни — операції`);
 };
 return {animation:true,animationDurationUpdate:450,animationEasingUpdate:'cubicInOut',spendLayout:{width,height,narrow},tooltip:{trigger:'item',renderMode:'richText',confine:true,formatter:tooltip},series:[{id:'spending',type:'sankey',orient:'horizontal',...side,nodeWidth:narrow?12:14,nodeGap:gap,nodeAlign:'justify',layoutIterations:0,draggable:false,roam:false,labelLayout:{moveOverlap:'shiftY'},emphasis:{focus:'adjacency'},blur:{lineStyle:{opacity:.07},itemStyle:{opacity:.4},label:{opacity:.5}},data:nodes,links,lineStyle:{curveness:.5}}]};
}
/** The spending Sankey's section of the Waves card; visually hidden buttons give keyboard access to every source and category. */
export function renderSpendingFlow(model){
 const figure=(label,value,cls='')=>`<div${cls?` class="${cls}"`:''}><dt>${label}</dt><dd data-private>${value}</dd></div>`;
 const empty=!model.links.length,refunds=model.refundMinor>0n,figures=empty&&!refunds?'':`<dl class="wv-figures">${refunds?figure('Сплачено',euro0(model.drawnMinor))+figure('Повернення',euro0(-model.refundMinor),'wv-refunds'):''}${figure('Витрати',euro0(model.netMinor))}</dl>`;
 const keys=[...model.sources.map(s=>['source',s]),...model.categories.map(c=>['category',c])].map(([kind,item])=>`<button type="button" data-spend-select="${kind}" data-spend-id="${esc(item.id)}">Операції: ${esc(item.label)}</button>`).join('');
 return `<section class="wv-flow wv-spending${empty?' is-empty':''}" data-spending-flow aria-labelledby="wave-title-spending"><div class="wv-flow-head"><h3 id="wave-title-spending" class="wv-flow-title">Витрати за категоріями</h3>${figures}</div><div class="wv-canvas"><div class="wv-keys" role="group" aria-label="Джерела й категорії витрат">${keys}</div><div class="wv-stage"><div class="wave-sankey spending-sankey" role="img" aria-label="Витрати за категоріями: з яких банків і готівки на які категорії. Клік відкриває операції."></div></div><p class="wave-chart-empty"${empty?'':' hidden'}>За цей період витрат немає.</p></div><section class="wv-detail" data-spend-part="detail" aria-live="polite" hidden></section></section>`;
}
const spendSelection=(model,selection)=>selection?model.links.filter(l=>selection.kind==='link'?l.key===selection.id:selection.kind==='source'?l.source===selection.id:selection.kind==='category'&&l.category===selection.id):[];
/** Details of a ribbon, source or category: count and total, then its operations newest first; each opens the standard operation detail. */
export function renderSpendingDetail(model,selection,{limit=50}={}){
 const links=spendSelection(model,selection);if(!links.length)return null;
 const sources=new Map(model.sources.map(s=>[s.id,s])),categories=new Map(model.categories.map(c=>[c.id,c]));
 // A category also lists its refunds, so it reconciles with its budget line; a source and a ribbon list payments only.
 const refunds=selection.kind==='category'?categories.get(selection.id)?.refundIds??[]:[],returned=selection.kind==='category'?categories.get(selection.id)?.refundMinor??0n:0n;
 const rows=[...links.flatMap(l=>l.rowIds),...refunds].map(id=>model.rows.get(id)).filter(Boolean).sort((a,b)=>b.date.localeCompare(a.date)||String(b.id).localeCompare(String(a.id)));
 const total=links.reduce((n,l)=>n+l.minor,0n),first=links[0];
 const title=selection.kind==='link'?`${sources.get(first.source).label} → ${categories.get(first.category).label}`:(selection.kind==='source'?sources:categories).get(selection.id).label;
 const sourceLabel=value=>{const id=spendSourceOf(value);return spendNames[id]??provider(id);};
 const tag=r=>selection.kind==='source'?categories.get(r.group)?.label??'':selection.kind==='category'?sourceLabel(r.provider):'';
 const line=r=>`<button type="button" class="wv-spend-op" data-row="${esc(r.id)}"><time>${day(r.date)}</time><span>${esc(r.description||'Без опису')}${tag(r)?`<em>${esc(tag(r))}</em>`:''}</span><b data-private${r.eur<0?' class="green"':''}>${euroCents(r.eur)}</b></button>`;
 return {title,html:`<p class="wv-spend-total">${spendCount(rows.length)} · <b data-private>${euroCents(total)}</b>${returned>0n?` · повернення <b data-private class="green">${euroCents(-returned)}</b>`:''}</p><div class="wv-spend-ops">${rows.slice(0,limit).map(line).join('')}</div>${rows.length>limit?`<button type="button" class="chip wv-spend-more" data-spend-more>Ще · ${rows.length-limit}</button>`:''}`};
}
let spendMemory={key:'',selection:null,limit:50,drawn:false};
/** Draws the spending Sankey; a click lights its ribbons and opens the details. The selection survives the card's redraws for the same period and revision. */
export function mountSpendingSankey(model){
 spending?.();spending=null;
 const section=document.querySelector('[data-spending-flow]');
 if(!section||!model?.links.length||!globalThis.echarts)return;
 if(spendMemory.key!==model.key)spendMemory={key:model.key,selection:null,limit:50,drawn:false};
 if(!spendSelection(model,spendMemory.selection).length)spendMemory.selection=null;
 const el=section.querySelector('.spending-sankey'),canvas=el.closest('.wv-canvas'),panel=section.querySelector('[data-spend-part="detail"]'),chart=globalThis.echarts.init(el,null,{renderer:'svg'});
 let hidden=document.body.classList.contains('amounts-hidden'),width=0;
 const draw=()=>{
  width=Math.round(canvas.clientWidth||950);
  const option=spendingSankeyOption(model,{hidden,viewportWidth:width,focus:spendMemory.selection?spendSelection(model,spendMemory.selection).map(l=>l.key):null});
  // Only the first drawing for a period animates; the card's later redraws keep the graph still.
  if(still()||spendMemory.drawn)option.animation=false;spendMemory.drawn=true;
  el.style.height=option.spendLayout.height+'px';chart.resize();chart.setOption(option,true);
 };
 const show=({reveal=false}={})=>{
  const detail=renderSpendingDetail(model,spendMemory.selection,{limit:spendMemory.limit});
  if(!detail){panel.hidden=true;panel.innerHTML='';return;}
  panel.innerHTML=`<div class="wv-detail-head"><h4 tabindex="-1">${esc(detail.title)}</h4><button type="button" class="wv-close" data-spend-close aria-label="Закрити деталі">✕</button></div>${detail.html}`;panel.hidden=false;
  if(reveal&&panel.getBoundingClientRect().top>window.innerHeight-96)panel.scrollIntoView({block:'nearest',behavior:still()?'auto':'smooth'});
 };
 // Choosing the same ribbon, source or category again closes its details.
 const select=(next,options)=>{const current=spendMemory.selection;spendMemory.selection=next&&!(current?.kind===next.kind&&current?.id===next.id)?next:null;spendMemory.limit=50;draw();show(options);};
 const api={section,touched:0,escape(){if(!spendMemory.selection)return false;select(null);return true;}};
 chart.on('click',p=>{api.touched=Date.now();const d=p.data;if(!d)return;if(p.dataType==='edge')select({kind:'link',id:d.key},{reveal:true});else if(d.kind)select({kind:d.kind,id:d.ref},{reveal:true});});
 const click=e=>{
  const b=e.target.closest?.('[data-spend-close],[data-spend-more],[data-spend-select]');if(!b)return;api.touched=Date.now();
  if(b.hasAttribute('data-spend-close')){select(null);return;}
  if(b.hasAttribute('data-spend-more')){const shown=spendMemory.limit;spendMemory.limit+=50;show();panel.querySelectorAll('.wv-spend-op')[shown]?.focus();return;}
  select({kind:b.dataset.spendSelect,id:b.dataset.spendId},{reveal:true});if(spendMemory.selection)panel.querySelector('h4')?.focus({preventScroll:true});
 };
 section.addEventListener('click',click);
 const resize=new window.ResizeObserver(()=>{if(Math.round(canvas.clientWidth)!==width)draw();});resize.observe(canvas);
 const privacy=new window.MutationObserver(()=>{const next=document.body.classList.contains('amounts-hidden');if(next!==hidden){hidden=next;draw();}});privacy.observe(document.body,{attributes:true,attributeFilter:['class']});
 graphs.add(api);bindEscape();
 draw();show();
 spending=()=>{graphs.delete(api);section.removeEventListener('click',click);resize.disconnect();privacy.disconnect();chart.dispose();};
}
