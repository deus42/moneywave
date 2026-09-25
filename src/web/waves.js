const waveEscape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const waveProvider=v=>({privatbank:'ПриватБанк',monobank:'monobank',erste:'Erste',wise:'Wise',revolut:'Revolut',cash:'Готівка',zen:'ZEN'})[v]??v;
const waveDate=v=>v?v.split('-').reverse().join('.'):'Без дати';
const waveMoney=(value,currency)=>{
 if(value===null||value===undefined)return '—';
 const minor=BigInt(value),amount=minor<0n?-minor:minor,digits=new Intl.NumberFormat('uk-UA',{style:'currency',currency}).resolvedOptions().maximumFractionDigits,scale=10n**BigInt(digits);
 return `${minor<0n?'−':''}${new Intl.NumberFormat('uk-UA').format(amount/scale)}${digits?','+(amount%scale).toString().padStart(digits,'0'):''} ${currency}`;
};
const waveAbs=v=>(BigInt(v)<0n?-BigInt(v):BigInt(v)).toString();
const waveReasons={split_native_amount:'Сума кількох списань точно дорівнює зарахуванню',original_operation_amount:'Збіг у валюті оригінальної операції',destination_provider:'Банк отримувача вказаний у списанні',same_native_amount:'Однакова сума й валюта',near_native_amount:'Близькі суми в одній валюті',near_eur_value:'Близькі оцінки в EUR за збереженими курсами',near_dates:'Близькі дати',shared_description:'Спільні слова в описах',recorded_cash_withdrawal:'Зняття готівки відоме; подальший шлях припускається'};
const waveEvidence={provider_fx_description:'Обмін за описом банку',cash_withdrawal:'Зняття готівки за випискою',cash_deposit:'Внесення готівки за випискою',exact_amount:'Зіставлення в обліку',manual:'Підтверджено вручну'};
const waveCosts={explicit_statement_fee:'Комісія',same_currency_transfer_gap:'Різниця переказу',fx_spread_estimate:'FX · оцінка',manual_cost:'Витрати',unexplained_gap:'Непояснена різниця'};
const waveGroups=data=>[...(data?.waves??[]),...(data?.contextWaves??[])];
const waveBoundary=(route,direction)=>`boundary:${direction}:${route.id}`;
function waveContext(data){
 const context={entries:new Map(data.entries.map(e=>[e.id,e])),accounts:new Map(data.accounts.map(a=>[a.id,a]))};
 for(const route of data.routes){
  const rows=waveRows(route,context).filter(e=>e.legKind!=='explicit_fee'),credit=rows.find(e=>e.direction==='credit');
  if(!rows.some(e=>e.direction==='debit')){
   const kind=waveCreditKind(credit),known=kind==='income'||kind==='refund';
   context.accounts.set(waveBoundary(route,'in'),{id:waveBoundary(route,'in'),provider:known?(kind==='income'?'Дохід':'Повернення'):route.fx?'Обмін':'Невідомо',name:route.fx?'Рахунок продажу невідомий':known?'Зовнішнє зарахування':'Джерело не встановлено',currency:route.fx?.soldCurrency??credit?.currency??'',type:known?'origin':'boundary'});
  }
  if(!rows.some(e=>e.direction==='credit'))context.accounts.set(waveBoundary(route,'out'),{id:waveBoundary(route,'out'),provider:'Невідомо',name:'Отримувач не встановлений',currency:rows[0]?.currency??'',type:'boundary'});
 }
 return context;
}
function waveAccountName(account){return account?`${waveProvider(account.provider)} · ${account.name} · ${account.currency}`:'Невідомий рахунок';}
function waveRows(route,context){return route.entryIds.map(id=>context.entries.get(id)).filter(Boolean);}
function waveSideName(rows,context){
 const ids=[...new Set(rows.map(e=>e.accountId))],names=[...new Set(ids.map(id=>waveProvider(context.accounts.get(id)?.provider)??'Рахунок'))];
 return names.join(' + ')+(ids.length>names.length?` · ${ids.length} рахунки`:'');
}
const waveCreditKind=e=>e?.creditKind===undefined&&e?.kind==='business_income'?'income':e?.creditKind;
function waveRouteName(route,context){
 const rows=waveRows(route,context),debits=rows.filter(e=>e.direction==='debit'&&e.legKind!=='explicit_fee'),credits=rows.filter(e=>e.direction==='credit'),single=rows[0];
 if(single?.pending)return waveSideName(rows,context);
 const from=debits.length?waveSideName(debits,context):route.fx?`Обмін ${route.fx.soldCurrency}`:single?.cashSignal==='deposit'?'Готівка':waveCreditKind(single)==='income'?'Дохід':waveCreditKind(single)==='refund'?'Повернення':'Невідомо';
 const to=credits.length?waveSideName(credits,context):single?.cashSignal==='withdrawal'?'Готівка':'Невідомо';
 return `${from} → ${to}`;
}
function waveStatus(route){return route.entryIds.some(id=>id.startsWith('pending:'))?'Непроведено':route.status==='hypothesis'?'Можливий зв’язок':'';}
export function waveDetailTitle(data,id){
 const wave=waveGroups(data).find(w=>w.id===id),context=data?waveContext(data):null;
 if(wave?.routeIds.length>1)return `Хвиля · ${waveGroupName(wave,data,context)}`;
 const route=data?.routes.find(r=>r.id===id);return route?waveRouteName(route,context):'Хвиля';
}
const waveTransferCount=n=>`${n} ${{one:'переказ',few:'перекази',many:'переказів',other:'переказу'}[new Intl.PluralRules('uk-UA').select(n)]}`;
const waveInterval=wave=>wave.from===wave.to?waveDate(wave.to):`${waveDate(wave.from)} — ${waveDate(wave.to)}`;
function waveGroupName(wave,data,context){
 const routes=wave.routeIds.map(id=>data.routes.find(r=>r.id===id)),names=[...new Set(routes.map(r=>waveRouteName(r,context)))];
 if(names.length===1)return names[0];
 const rows=routes.flatMap(r=>waveRows(r,context));return waveSideName(rows,context);
}
function waveGroupCard(wave,data,context){
 if(wave.routeIds.length===1)return waveRouteCard(data.routes.find(r=>r.id===wave.routeIds[0]),context);
 const uncertain=wave.routeIds.some(id=>data.routes.find(r=>r.id===id)?.status==='hypothesis'),unknown=wave.routeIds.some(id=>waveUnknown(data.routes.find(r=>r.id===id),context));
 return `<button type="button" class="wave-route wave-row wave-bundle is-${uncertain?'hypothesis':'confirmed'}" data-wave="${waveEscape(wave.id)}" aria-label="Хвиля: ${waveEscape(waveGroupName(wave,data,context))}, ${waveTransferCount(wave.routeIds.length)}"><svg class="wave-bundle-mark" viewBox="0 0 48 36" aria-hidden="true">${wave.routeIds.slice(0,3).map((id,i)=>`<path class="${data.routes.find(r=>r.id===id)?.status==='hypothesis'?'is-possible':''}" d="M 3 ${7+i*9} C 23 ${7+i*9},25 ${15+i*7},45 ${15+i*7}"/>`).join('')}</svg><span class="wave-row-main"><strong>${waveEscape(waveGroupName(wave,data,context))}</strong><small>${waveInterval(wave)}${uncertain?' · <span class="wave-status">Є можливі зв’язки</span>':unknown?' · <span class="wave-status">Є невідомі ланки</span>':''}</small></span><span class="wave-row-amount"><b>${waveTransferCount(wave.routeIds.length)}</b></span></button>`;
}
function waveMapSides(route,context){
 const rows=waveRows(route,context).filter(e=>e.legKind!=='explicit_fee');
 const from=[...new Set(rows.filter(e=>e.direction==='debit').map(e=>e.accountId))],to=[...new Set(rows.filter(e=>e.direction==='credit').map(e=>e.accountId))];
 return {rows,from:from.length?from:route.sourceCandidates?.length===1?[route.sourceCandidates[0].accountId]:[waveBoundary(route,'in')],to:to.length?to:[waveBoundary(route,'out')]};
}
function waveMapAccount(id,context){
 const a=context.accounts.get(id),provider=waveProvider(a?.provider)??'Рахунок',mark=({privatbank:'П',monobank:'m',revolut:'R',wise:'W',erste:'E',zen:'Z',cash:'₴'})[a?.provider]??'·';
 if(a?.type==='boundary'||a?.type==='origin')return `<span class="wave-map-account wave-map-boundary is-${a.type}"><strong>${waveEscape(provider)}</strong><small>${waveEscape(a.name)} · ${waveEscape(a.currency)}</small></span>`;
 return `<span class="wave-map-account"><span class="wave-map-badge${a?.type==='cash'?' is-cash':''}" aria-hidden="true">${a?.type==='cash'?'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M 3 7 V 5 L 17 3 V 6 M 21 11 H 16 V 15 H 21"/></svg>':mark}</span><strong>${waveEscape(provider)}</strong><small>${waveEscape(a?.name??'Невідомий рахунок')} · ${waveEscape(a?.currency??'')}</small></span>`;
}
// A single node per account joins all its arrivals and departures. Geometry never uses amounts.
function waveGraphLayout(routes,context,vertical){
 const sides=routes.map(r=>waveMapSides(r,context)),ranks=new Map();
 for(const side of sides){
  for(const id of side.from)if(!ranks.has(id))ranks.set(id,Math.max(0,...side.to.filter(id=>ranks.has(id)).map(id=>ranks.get(id)-1)));
  const next=Math.max(0,...side.from.map(id=>ranks.get(id)))+1;
  for(const id of side.to)if(!ranks.has(id))ranks.set(id,next);
 }
 const nodeAxis=vertical?118:148,nodeCross=vertical?220:118,routeAxis=vertical?116:160,routeCross=vertical?200:116;
 const gap=routeAxis+64,step=nodeAxis+gap,crossStep=Math.max(nodeCross,routeCross)+38,margin=20,tracks=new Map();
 const links=routes.map((route,i)=>{
  const side=sides[i],fromRank=Math.max(...side.from.map(id=>ranks.get(id))),toRank=Math.min(...side.to.map(id=>ranks.get(id))),back=toRank<=fromRank;
  const track=tracks.get(fromRank)??0;if(!back)tracks.set(fromRank,track+1);
  return {route,side,back,u:margin+fromRank*step+nodeAxis+32,v:margin+track*crossStep,axis:routeAxis,cross:routeCross};
 });
 const nodes=[...ranks].map(([id,rank])=>{
  const touching=links.filter(l=>!l.back&&(l.side.from.includes(id)||l.side.to.includes(id)));
  const center=touching.length?touching.reduce((s,l)=>s+l.v+routeCross/2,0)/touching.length:margin+nodeCross/2;
  return {id,rank,u:margin+rank*step,v:Math.max(margin,center-nodeCross/2),axis:nodeAxis,cross:nodeCross};
 });
 for(const rank of new Set(nodes.map(n=>n.rank))){let end=margin;for(const n of nodes.filter(n=>n.rank===rank).sort((a,b)=>a.v-b.v)){n.v=Math.max(n.v,end);end=n.v+nodeCross+38;}}
 const extent=Math.max(margin,...nodes.map(n=>n.v+n.cross),...links.filter(l=>!l.back).map(l=>l.v+l.cross));
 let backIndex=0;
 for(const link of links.filter(l=>l.back)){
  const low=Math.min(...link.side.to.map(id=>ranks.get(id))),high=Math.max(...link.side.from.map(id=>ranks.get(id)));
  link.u=margin+(low+high)*step/2;link.v=extent+50+backIndex++*(routeCross+30);
 }
 if(vertical){
  // Narrow screens keep the complete connected graph readable in one scroll axis.
  let cursor=margin;
  for(const rank of [...new Set(nodes.map(n=>n.rank))].sort((a,b)=>a-b)){
   for(const node of nodes.filter(n=>n.rank===rank)){node.u=cursor;node.v=30;cursor+=node.axis+20;}
   for(const link of links.filter(l=>Math.max(...l.side.from.map(id=>ranks.get(id)))===rank)){link.u=cursor;link.v=40;cursor+=link.axis+20;}
   cursor+=16;
  }
 }
 const axis=Math.max(...nodes.map(n=>n.u+n.axis),...links.map(l=>l.u+l.axis))+margin,cross=Math.max(...nodes.map(n=>n.v+n.cross),...links.map(l=>l.v+l.cross))+(vertical?30:margin);
 const point=(u,v)=>vertical?{x:v,y:u}:{x:u,y:v};
 const box=item=>({...point(item.u,item.v),width:vertical?item.cross:item.axis,height:vertical?item.axis:item.cross});
 return {nodes,links,point,box,width:vertical?cross:axis,height:vertical?axis:cross,vertical};
}
function waveGraphPath(from,to,point){
 const center=(from.u+to.u)/2;
 const a=point(from.u,from.v),b=point(to.u,to.v),c=point(center,from.v),d=point(center,to.v);
 return `M ${a.x} ${a.y} C ${c.x} ${c.y},${d.x} ${d.y},${b.x} ${b.y}`;
}
function waveConnectedGraph(routes,context,vertical){
 const layout=waveGraphLayout(routes,context,vertical),nodes=new Map(layout.nodes.map(n=>[n.id,n]));
 const paths=layout.links.map((link,index)=>{
  const edge=(id,out)=>{
   const node=nodes.get(id),status=out&&link.route.sourceCandidates?.length===1?'hypothesis':context.accounts.get(id)?.type==='boundary'?'unlinked':link.route.status;
   if(vertical||link.back){
    const a=layout.box(out?node:link),b=layout.box(out?link:node),lane=4+(vertical?20:12)*(index+1)/(layout.links.length+1),rail=out?(vertical?lane:layout.width-lane):(vertical?layout.width-lane:lane),right=out?!vertical:vertical;
    const x=a.x+(right?a.width:0),y=a.y+a.height/2,tx=b.x+(right?b.width:0),ty=b.y+b.height/2;
    return `<path class="wave-graph-edge is-${status}" d="M ${x} ${y} H ${rail} V ${ty} H ${tx}" marker-end="url(#wave-arrow-${status})"/>`;
   }
   const from={u:node.u+(out?node.axis:0),v:node.v+node.cross/2};
   const to={u:link.u+(out?0:link.axis),v:link.v+link.cross/2};
   return `<path class="wave-graph-edge is-${status}" d="${waveGraphPath(out?from:to,out?to:from,layout.point)}" marker-end="url(#wave-arrow-${status})"/>`;
  };
  return link.side.from.map(id=>edge(id,true)).join('')+link.side.to.map(id=>edge(id,false)).join('');
 }).join('');
 const foreign=(item,body,cls)=>{const b=layout.box(item);return `<foreignObject class="${cls}" x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}">${body}</foreignObject>`;};
 const accounts=layout.nodes.map(n=>foreign(n,waveMapAccount(n.id,context),'wave-graph-account')).join('');
 const transfers=layout.links.map(({route,side,...position})=>{
  const dates=side.rows.map(e=>e.date).filter(Boolean).sort(),status=route.sourceCandidates?.length===1?'Можливе джерело':waveStatus(route);
  return foreign(position,`<button xmlns="http://www.w3.org/1999/xhtml" type="button" class="wave-route wave-graph-route is-${route.status}" data-wave="${waveEscape(route.id)}"><span class="wave-graph-route-name">${waveEscape(waveRouteName(route,context))}</span><span class="wave-graph-amount">${waveRouteAmounts(route,context)}</span><small>${waveInterval({from:dates[0],to:dates.at(-1)})}</small>${status?`<span class="wave-status">${status}</span>`:''}${side.rows.length>2?'<small>Кілька записів</small>':''}</button>`,'wave-graph-transfer');
 }).join('');
 return `<div id="wave-graph-scroll" class="wave-graph-scroll" role="region" tabindex="0" aria-label="Схема руху між рахунками. Стрілки клавіатури прокручують схему."><svg class="wave-graph${vertical?' is-vertical':''}" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}"><defs>${['confirmed','hypothesis','unlinked'].map(status=>`<marker id="wave-arrow-${status}" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse"><path class="wave-graph-arrow is-${status}" d="M 1 1 L 8 4.5 L 1 8"/></marker>`).join('')}</defs><g aria-hidden="true">${paths}</g>${accounts}${transfers}</svg></div>`;
}
function waveUnknown(route,context){
 const rows=waveRows(route,context),oneSided=!rows.some(e=>e.direction==='debit'&&e.legKind!=='explicit_fee')||!rows.some(e=>e.direction==='credit');
 return route.status==='hypothesis'?'Зв’язок не підтверджений':oneSided&&route.fx?(route.sourceCandidates?.length===1?'Вихідний рахунок припускається; списання у виписці відсутнє':'Рахунок, з якого продано валюту, невідомий'):oneSided&&!rows.some(e=>['income','refund'].includes(waveCreditKind(e)))?(rows[0]?.direction==='credit'?'Джерело зарахування невідоме':'Подальший отримувач невідомий'):null;
}
function waveRelated(wave,data,context){
 const groups=waveGroups(data),cash=[...data.cash,...(data.contextCash??[])].filter(c=>[...c.entryIds,...c.suggestions.flatMap(s=>s.entryIds)].some(id=>wave.entryIds.includes(id)));
 const continuations=(wave.continuations??[]).filter(c=>groups.some(w=>w.id===c.waveId));
 return `${continuations.length?`<div class="wave-continuations"><h3>Продовження по рахунках</h3>${continuations.map(c=>{const target=groups.find(w=>w.id===c.waveId);return `<button type="button" class="wave-row wave-continuation" data-wave="${waveEscape(c.waveId)}"><span class="wave-row-main"><strong>${c.direction==='after'?'Далі':'Перед цим'} · ${waveEscape(waveAccountName(context.accounts.get(c.accountId)))}</strong><small>${waveInterval(target)} · ${c.days} дн. між рухами${c.possible?' · можливе джерело обміну':''}</small></span><span aria-hidden="true">${c.direction==='after'?'→':'←'}</span></button>`;}).join('')}<p class="quiet">Рухи того самого рахунку. Розподіл конкретного зарахування не встановлено.</p></div>`:''}${cash.length?`<div class="wave-cash-related"><h3>Готівка · місячні свідчення</h3>${cash.map(waveCashCard).join('')}</div>`:''}`;
}
function waveGroupDetail(wave,data,context,{vertical=false}={}){
 const routes=wave.routeIds.map(id=>data.routes.find(r=>r.id===id)),unknownRoutes=routes.filter(r=>waveUnknown(r,context)),gaps=routes.flatMap(r=>r.costs.filter(c=>c.method==='unexplained_gap').map(c=>({...c,route:r})));
 const unknown=unknownRoutes.length||gaps.length?`<details class="wave-sources wave-unknown-detail" open><summary>Невідомо · ${unknownRoutes.length+gaps.length}</summary>${unknownRoutes.map(r=>`<button type="button" class="wave-unknown-link" data-wave="${waveEscape(r.id)}">${waveEscape(waveRouteName(r,context))}<small>${waveUnknown(r,context)}${r.via==='third_party'?' · через посередника':r.via==='cash'?' · через готівку':''}</small></button>`).join('')}${gaps.map(c=>`<p>${waveEscape(waveRouteName(c.route,context))}: непояснена різниця <span data-private>${waveEscape(waveMoney(c.minor,c.currency))}</span>.</p>`).join('')}</details>`:'';
 return `<div class="wave-detail wave-group-detail"><p class="quiet">${waveTransferCount(wave.routeIds.length)} · ${waveInterval(wave)}</p>${waveConnectedGraph(routes,context,vertical)}${unknown}${waveRelated(wave,data,context)}<details class="wave-sources"><summary>Про цю хвилю</summary><p>Входи й виходи поєднано через спільний рахунок. Яке саме зарахування покрило наступне списання — невідомо.</p><p>Між сусідніми рухами — до 14 днів; уся хвиля може тривати довше. Невідомі джерела й отримувачі позначені окремо.</p>${(wave.connections??[]).map(c=>`<p>${waveEscape(waveAccountName(context.accounts.get(c.accountId)))} · ${c.days} дн. · ${c.kind==='repeated_path'?'повторний переказ':c.kind==='possible_fx_source'?'можливий вихідний рахунок обміну':'зарахування → наступне списання'}</p>`).join('')}</details></div>`;
}
function waveRouteAmounts(route,context){
 const rows=waveRows(route,context),debits=rows.filter(e=>e.direction==='debit'&&e.legKind!=='explicit_fee'),credits=rows.filter(e=>e.direction==='credit'),primary=credits.length?credits:debits.length?debits:rows;
 if(primary.length!==1)return `<b>${primary.length} записи</b>`;
 const e=primary[0],debit=debits.length===1?debits[0]:null;
 const source=debit&&credits.length===1&&(debit.currency!==e.currency||waveAbs(debit.amountMinor)!==waveAbs(e.amountMinor))?{minor:debit.amountMinor,currency:debit.currency}:!debit&&route.fx?{minor:route.fx.soldMinor,currency:route.fx.soldCurrency}:null;
 return `<b data-private>${waveEscape(waveMoney(e.amountMinor,e.currency))}</b>${source?`<small data-private>${waveEscape(waveMoney(waveAbs(source.minor),source.currency))} →</small>`:''}`;
}
function waveRouteCard(route,context){
 const rows=waveRows(route,context),dates=rows.map(e=>e.date).filter(Boolean).sort(),status=waveStatus(route);
 return `<button type="button" class="wave-route wave-row is-${route.status}" data-wave="${waveEscape(route.id)}"><span class="wave-row-main"><strong>${waveEscape(waveRouteName(route,context))}</strong><small>${waveDate(dates.at(-1))}${status?` · <span class="wave-status">${status}</span>`:''}${route.status==='hypothesis'&&route.via?` · ${route.via==='cash'?'через готівку':'через посередника'}`:''}</small></span><span class="wave-row-amount">${waveRouteAmounts(route,context)}</span></button>`;
}
function waveCashCard(c){
 const month=new Intl.DateTimeFormat('uk-UA',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(c.to+'T12:00:00Z'));
 return `<button type="button" class="wave-cash-row wave-row" data-wave-cash="${waveEscape(c.id)}"><span class="wave-row-main"><strong>${waveEscape(month)}</strong><small>${waveEscape(c.name)}${c.conflict?' · конфлікт джерел':c.spansMonths?' · кілька місяців':!c.from?' · перший залишок':''}</small></span><span class="wave-row-amount"><b data-private>${c.changeMinor!==null&&BigInt(c.changeMinor)>0n?'+':''}${waveEscape(waveMoney(c.changeMinor,c.currency))}</b><small>зміна</small></span></button>`;
}
export function renderWaves(data,{account='',status='all',query='',limit=60,unknownLimit=30}={}){
 if(!data)return '<p class="empty">Завантаження…</p>';
 const context=waveContext(data),needle=query.toLocaleLowerCase('uk-UA');
 const matchesEntry=e=>(!account||e.accountId===account)&&`${e.description} ${waveAccountName(context.accounts.get(e.accountId))} ${e.date??''}`.toLocaleLowerCase('uk-UA').includes(needle);
 const suggested=data.routes.filter(r=>r.status==='hypothesis'&&r.suggested),covered=new Set(suggested.flatMap(r=>r.entryIds));
 const isPending=r=>r.entryIds.some(id=>context.entries.get(id)?.pending);
 const ordinaryCredit=r=>r.entryIds.length===1&&['income','refund'].includes(waveCreditKind(context.entries.get(r.entryIds[0])));
 const primaryIds=new Set((data.waves??[]).flatMap(w=>w.routeIds));
 const routes=data.routes.filter(r=>(!data.waves||primaryIds.has(r.id)||r.entryIds.some(id=>context.entries.get(id)?.inPeriod))&&r.entryIds.some(id=>matchesEntry(context.entries.get(id)))&&(
  status==='all'?!isPending(r)&&(r.status==='confirmed'||r.suggested||r.status==='unlinked'&&!r.entryIds.some(id=>covered.has(id))):
  status==='unlinked'?r.status==='unlinked'&&!isPending(r)&&!ordinaryCredit(r)&&!r.entryIds.some(id=>covered.has(id)):
  status==='pending'?isPending(r):r.status===status));
 const waves=(status==='all'||status==='confirmed')&&data.waves?data.waves.filter(w=>w.entryIds.some(id=>matchesEntry(context.entries.get(id)))&&(status!=='confirmed'||w.routeIds.every(id=>data.routes.find(r=>r.id===id)?.status==='confirmed'))):null;
 const incoming=data.entries.filter(e=>e.inPeriod&&e.direction==='credit'&&!e.pending&&matchesEntry(e)).sort((a,b)=>(b.date??'').localeCompare(a.date??'')||a.id.localeCompare(b.id));
 const cash=data.cash.filter(c=>(!account||c.accountId===account)&&`${c.name} ${c.from??''} ${c.to}`.toLocaleLowerCase('uk-UA').includes(needle));
 const unknownRoute=r=>r.status==='unlinked'&&!r.fx&&!ordinaryCredit(r)&&!isPending(r)&&!r.entryIds.some(id=>covered.has(id));
 const unknownWaves=status==='all'&&waves?waves.filter(w=>w.routeIds.every(id=>unknownRoute(data.routes.find(r=>r.id===id)))):[];
 const unknownIds=new Set(unknownWaves.map(w=>w.id)),knownWaves=waves?.filter(w=>!unknownIds.has(w.id));
 const count=status==='cash'?cash.length:status==='incoming'?incoming.length:knownWaves?knownWaves.length:routes.length;
 const body=status==='cash'?cash.slice(0,limit).map(waveCashCard).join(''):status==='incoming'?incoming.slice(0,limit).map(e=>{
  const route=data.waves?.find(w=>w.entryIds.includes(e.id))??suggested.find(r=>r.entryIds.includes(e.id))??data.routes.find(r=>r.status!=='hypothesis'&&r.entryIds.includes(e.id)),a=context.accounts.get(e.accountId);
  return `<button type="button" class="wave-incoming wave-row" data-wave="${waveEscape(route.id)}"><span class="wave-row-main"><strong>${waveEscape(e.description||waveProvider(a?.provider)||'Зарахування')}</strong><small>${waveEscape(waveProvider(a?.provider))} · ${waveDate(e.date)}</small></span><span class="wave-row-amount"><b data-private>${waveEscape(waveMoney(e.amountMinor,e.currency))}</b></span></button>`;
 }).join(''):knownWaves?knownWaves.slice(0,limit).map(w=>waveGroupCard(w,data,context)).join(''):routes.slice(0,limit).map(r=>waveRouteCard(r,context)).join('');
 const unknown=unknownWaves.length?`<section class="wave-unknown"><h2>Невідомо <span>${unknownWaves.length}</span></h2><div class="wave-list">${unknownWaves.slice(0,unknownLimit).map(w=>waveGroupCard(w,data,context)).join('')}</div>${unknownWaves.length>unknownLimit?'<button class="link load-more" data-action="moreUnknownWaves">Показати ще невідомі</button>':''}</section>`:'';
 return `<div class="head"><h1 tabindex="-1">Хвилі</h1></div><div class="wave-toolbar"><select id="wave-status" class="select" aria-label="Показати хвилі">${[['all','Усі хвилі'],['incoming','Зарахування'],['cash','Готівка по місяцях'],['hypothesis','Можливі зв’язки'],['confirmed','Підтверджені'],['unlinked','Невідомо'],['pending','Непроведені']].map(([v,label])=>`<option value="${v}" ${status===v?'selected':''}>${label}</option>`).join('')}</select><details id="wave-filters" class="wave-filters"><summary aria-label="Фільтри хвиль">Фільтри${account||query?' <span class="wave-filter-dot" aria-label="Є активні фільтри"></span>':''}</summary><div class="wave-filter-panel"><input id="wave-search" class="search" type="search" aria-label="Пошук хвиль" placeholder="Пошук…" value="${waveEscape(query)}"><select id="wave-account" class="select" aria-label="Рахунок"><option value="">Усі рахунки</option>${data.accounts.map(a=>`<option value="${waveEscape(a.id)}" ${a.id===account?'selected':''}>${waveEscape(waveAccountName(a))}</option>`).join('')}</select>${account||query?'<button class="link" data-action="clearWaveFilters">Скинути фільтри</button>':''}</div></details></div><div class="wave-list">${body||(unknown?'':'<p class="empty-inline">Нічого не знайдено.</p>')}</div>${count>limit?'<button class="link load-more" data-action="moreWaves">Показати ще</button>':''}${unknown}${status==='hypothesis'&&data.counts.omittedCandidates?'<p class="quiet">Пошук варіантів обмежений; деталі — у джерелах.</p>':''}`;
}
function waveEntryEvidence(e,context){
 const a=context.accounts.get(e.accountId);
 return `<article class="wave-evidence"><div><h3>${e.pending?'Непроведене спостереження':e.direction==='credit'?'Зараховано':'Списано'} · ${waveEscape(waveProvider(a?.provider))}</h3><b data-private>${waveEscape(waveMoney(e.amountMinor,e.currency))}</b></div><small>${waveEscape(a?.name)} · ${waveDate(e.date)}${e.inPeriod?'':' · поза вибраним періодом'}</small>${e.description?`<p class="wave-source-description">${waveEscape(e.description)}</p>`:''}</article>`;
}
function waveEntrySource(e,context){
 const a=context.accounts.get(e.accountId);
 return `<div class="wave-source"><strong>${waveEscape(waveAccountName(a))} · ${waveDate(e.date)}</strong>${e.currency!=='EUR'?`<p>Оцінка EUR: <span data-private>${waveEscape(waveMoney(e.reportMinor,'EUR'))}</span></p>`:''}${e.sourceMoney?`<p>Сума за джерелом: <span data-private>${waveEscape(waveMoney(e.sourceMoney.minor,e.sourceMoney.currency))}</span></p>`:''}${e.sourceConflict?'<p class="wave-warning">Конфлікт суми чи валюти. Припущення вимкнено.</p>':''}<p>${e.sources.length?e.sources.map(s=>`${waveEscape(s.parser)} · рядок ${s.row}`).join('; '):a?.type==='cash'?'Обліковий запис готівки, без окремої виписки':'Джерело не прив’язано'}</p></div>`;
}
function waveFundingEvidence(route,data,context){
 if(!route.sourceCandidates?.length)return '';
 return `<div class="wave-funding"><h3>Можливе джерело обміну</h3><p class="quiet">Дохід у валюті продажу, той самий банк і ФОП. Вихідного списання немає; конкретне надходження не розподіляємо.</p>${route.sourceCandidates.map(c=>{
  const homes=waveGroups(data).filter(w=>w.entryIds.some(id=>c.entryIds.includes(id)));
  return `<p>${waveEscape(waveAccountName(context.accounts.get(c.accountId)))} · надходження за ${c.days} дн. до продажу</p>${homes.map(w=>`<button class="link" type="button" data-wave="${waveEscape(w.id)}">Показати хвилю надходження</button>`).join('')}`;
 }).join('')}${route.sourceCandidates.length>1?'<p class="wave-warning">Кілька можливих рахунків. Жоден не обраний.</p>':''}</div>`;
}
export function renderWaveDetail(data,id,options={}){
 const wave=waveGroups(data).find(w=>w.id===id);if(wave?.routeIds.length>1)return waveGroupDetail(wave,data,waveContext(data),options);
 const route=data?.routes.find(r=>r.id===id);if(!route)return '<p class="empty">Рух недоступний у цьому періоді.</p>';
 const context=waveContext(data),home=waveGroups(data).find(w=>w.routeIds.includes(route.id)),rows=waveRows(route,context),pending=rows.some(e=>e.pending),alternatives=data.routes.filter(r=>r.status==='hypothesis'&&r.id!==id&&r.entryIds.some(e=>route.entryIds.includes(e)));
 const explanation=route.status==='hypothesis'?`<ul>${route.reasons.map(r=>`<li>${waveReasons[r]??waveEscape(r)}</li>`).join('')}</ul><p>Різниця дат: ${route.days} дн. Різниця сум${route.estimated?' за оцінкою EUR':''}: <span data-private>${waveEscape(waveMoney(route.differenceMinor,route.comparisonCurrency))}</span>.</p><p>Припущення, не підтвердження. Облік не змінюється.</p>`:route.evidence?`<p>${waveEscape(waveEvidence[route.evidence]??route.evidence)}</p>`:'';
 return `<div class="wave-detail">${home&&home.routeIds.length>1?`<button type="button" class="link wave-home" data-wave="${waveEscape(home.id)}">Уся хвиля · ${waveTransferCount(home.routeIds.length)}</button>`:''}${waveUnknown(route,context)&&route.status!=='hypothesis'?`<p class="wave-warning">${waveUnknown(route,context)}</p>`:''}${route.status==='hypothesis'?`<p class="wave-warning">Можливий зв’язок${route.via?` ${route.via==='cash'?'через готівку':'через посередника'}`:''}</p>`:''}${rows.some(e=>e.sourceConflict)?'<p class="wave-warning">Є конфлікт даних джерела.</p>':''}${pending?'<p class="quiet">Без підтвердженої дати. Не входить до проведених зарахувань.</p>':''}${rows.map(e=>waveEntryEvidence(e,context)).join('')}${route.costs.map(c=>`<p class="wave-cost">${waveEscape(waveCosts[c.method]??c.method)}: <span data-private>${waveEscape(waveMoney(c.minor,c.currency))}</span></p>`).join('')}<details class="wave-sources"><summary>Джерела й розрахунок</summary>${explanation}${rows.length>2&&!route.reasons.includes('split_native_amount')?'<p>Кілька записів одного руху; розподіл між окремими сторонами невідомий.</p>':''}${route.fx?`<p>Обмін за джерелом: <span data-private>${waveEscape(waveMoney(route.fx.soldMinor,route.fx.soldCurrency))} → ${waveEscape(waveMoney(route.fx.receivedMinor,route.fx.receivedCurrency))}</span></p>`:''}${rows.map(e=>waveEntrySource(e,context)).join('')}</details>${alternatives.length?`<h3>Можливі зв’язки</h3>${alternatives.slice(0,8).map(r=>waveRouteCard(r,context)).join('')}${alternatives.length>8?'<p class="quiet">Інші варіанти — у фільтрі «Можливі зв’язки».</p>':''}`:''}${waveFundingEvidence(route,data,context)}${home?waveRelated(home,data,context):''}</div>`;
}
export function renderCashWaveDetail(data,id){
 const c=[...(data?.cash??[]),...(data?.contextCash??[])].find(c=>c.id===id);if(!c)return '<p class="empty">Спостереження недоступне.</p>';
 const context=waveContext(data),line=(name,minor)=>`<div class="line"><span>${name}</span><b data-private>${waveEscape(waveMoney(minor,c.currency))}</b></div>`;
 const sourceIds=[...new Set([...c.entryIds,...c.suggestions.flatMap(s=>s.entryIds)])],related=waveGroups(data).filter(w=>w.entryIds.some(id=>sourceIds.includes(id)));
 return `<div class="wave-detail"><p class="quiet">${waveEscape(c.name)} · ${c.from?waveDate(c.from)+' — ':''}${waveDate(c.to)}</p>${c.spansMonths?'<p class="wave-warning">Зміна за весь інтервал: є пропущені місяці.</p>':''}${c.conflict?'<p class="wave-warning">Конфлікт джерел. Розрахунок недоступний.</p>':''}${!c.from?'<p class="quiet">Попередній залишок невідомий.</p>':''}${line('Було',c.startMinor)}${line('Стало',c.endMinor)}${line('Зміна',c.changeMinor)}${line('Не пояснено',c.residualMinor)}${c.suggestions.length?`<h3>${c.residualMinor!==null&&BigInt(c.residualMinor)<0n?'Можливі зарахування':'Можливі джерела'}</h3>${c.suggestions.map((s,i)=>`<section class="wave-cash-suggestion">${c.suggestions.length>1?`<h4>Варіант ${i+1}</h4>`:''}${s.estimated?'<p class="wave-warning">За оцінкою EUR</p>':''}${s.entryIds.map(id=>waveEntryEvidence(context.entries.get(id),context)).join('')}${s.entryIds.length>1?line('Разом',s.amountMinor):''}${BigInt(s.differenceMinor)!==0n?line('Ще не пояснено',s.differenceMinor):''}</section>`).join('')}`:c.residualMinor!==null&&BigInt(c.residualMinor)!==0n?'<p class="quiet">Джерело не встановлено.</p>':''}<details class="wave-sources"><summary>Джерела й розрахунок</summary>${line('Записані рухи готівки',c.recordedMinor)}${line('Внесені витрати',c.expensesMinor)}<p>Зміна − записані рухи + внесені витрати = непояснена чиста зміна.</p><p>Місячний залишок не доводить надходження; день передачі готівки невідомий.</p>${c.observations.map(o=>`<p>${waveEscape(o.period)} · ${o.sources.map(s=>`${waveEscape(s.sheet)}!${waveEscape(s.address)}`).join(', ')||'Місячне спостереження'} · <span data-private>${waveEscape(waveMoney(o.amountMinor,o.currency))}</span></p>`).join('')}${sourceIds.map(id=>waveEntrySource(context.entries.get(id),context)).join('')}${c.entryIds.length?`<h4>Відомі рухи</h4>${c.entryIds.map(id=>waveEntryEvidence(context.entries.get(id),context)).join('')}`:''}${c.candidatesTruncated?'<p>Перевірено поєднання до трьох із 24 кандидатів.</p>':''}</details>${related.length?`<h3>Пов’язані хвилі</h3>${related.map(w=>waveGroupCard(w,data,context)).join('')}`:''}</div>`;
}
