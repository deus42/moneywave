import {merchantName} from './merchant-name.js';
import {maskFinancialText} from './privacy.js';
import {esc,providerNames} from './format.js';

const banks=['wise','revolut','erste','zen'];
const abs=v=>v<0n?-v:v;
const money=(v,currency,signed=false)=>{const n=BigInt(v),a=abs(n);return `${n<0n?'−':signed&&n>0n?'+':''}${(a/100n).toLocaleString('uk-UA')},${(a%100n).toString().padStart(2,'0')} ${currency}`;};
const day=v=>v?String(v).slice(0,10).split('-').reverse().join('.'):'Дата невідома';
const sourceNames={statement:'виписка',manual_document:'документ'};
const accountName=(a,accounts)=>`${providerNames[a.provider]??a.name} · ${a.currency}${accounts.filter(x=>x.provider===a.provider&&x.currency===a.currency).length>1?' · '+a.name:''}`;

/** A read-only account view: only explicitly identified canonical entries, never estimated or inferred legs. */
export function bankWaveModel(data,provider){
 const allAccounts=new Map(data.accounts.map(a=>[a.id,a])),accounts=data.accounts.filter(a=>a.provider===provider&&a.scope!=='OWNER_CONFIRMED_ROUTE');
 const own=new Set(accounts.map(a=>a.id)),ids=new Set(data.accountEntryIds??[]),byGroup=new Map();
 for(const e of data.entries)if(e.groupId&&['confirmed','reconciled'].includes(e.groupStatus)){const group=byGroup.get(e.groupId)??[];group.push(e);byGroup.set(e.groupId,group);}
 const peer=e=>{
  if(e.kind==='explicit_fee'||e.legKind==='explicit_fee')return {key:'fees',label:'Комісії'};
  if(e.cashSignal)return {key:'cash',label:'Готівка'};
  if(e.purpose==='refund'||e.creditKind==='refund')return {key:'refund:'+String(e.origin??''),label:e.origin??'Повернення'};
  const others=(byGroup.get(e.groupId)??[]).filter(p=>p.id!==e.id&&p.direction!==e.direction&&p.kind!=='explicit_fee'&&p.legKind!=='explicit_fee');
  const peers=[...new Set(others.map(p=>p.accountId))].map(id=>allAccounts.get(id)).filter(Boolean);
  if(peers.length)return {key:'accounts:'+peers.map(a=>a.id).sort().join(','),label:[...new Set(peers.map(a=>providerNames[a.provider]??a.name))].join(' + ')};
  if(e.origin)return {key:'origin:'+e.origin,label:e.origin};
  if(e.counterpartyProvider)return {key:'provider:'+e.counterpartyProvider,label:providerNames[e.counterpartyProvider]??e.counterpartyProvider};
  if(e.counterpartyAccountId&&allAccounts.has(e.counterpartyAccountId)){const a=allAccounts.get(e.counterpartyAccountId);return {key:'accounts:'+a.id,label:providerNames[a.provider]??a.name};}
  if(e.counterpartyName)return {key:'named:'+e.counterpartyName,label:e.counterpartyName};
  if(e.purpose==='compensation')return {key:'compensation',label:'Компенсації'};
  if(e.purpose==='account_adjustment')return {key:'adjustment',label:'Відсотки й коригування'};
  if(e.purpose==='personal_settlement'){
   if(/^Exchanged to\b/iu.test(e.description))return {key:'exchange',label:'Обмін валют'};
   const source=/^from\s+(.{1,120})$/iu.exec(e.description.trim());
   return source?{key:'settlement:'+source[1],label:source[1]}:{key:'settlement',label:'Особисті розрахунки'};
  }
  if(!e.transferLike&&e.direction==='debit')return {key:'spending',label:'Витрати'};
  return {key:e.direction==='credit'?'unknown-in':'unknown-out',label:e.direction==='credit'?'Невідоме джерело':'Отримувача не зіставлено'};
 };
 const seen=new Set(),entries=data.entries.filter(e=>ids.has(e.id)&&own.has(e.accountId)&&!e.pending&&e.date&&e.date>=data.range.from&&e.date<=data.range.to&&!seen.has(e.id)&&seen.add(e.id))
  .map(e=>({...e,peer:peer(e)})).sort((a,b)=>b.date.localeCompare(a.date)||(b.sourceOrder??0)-(a.sourceOrder??0)||a.id.localeCompare(b.id));
 const summaries=accounts.map(a=>{
  const rows=entries.filter(e=>e.accountId===a.id),incoming=rows.filter(e=>e.direction==='credit').reduce((s,e)=>s+BigInt(e.amountMinor),0n),outgoing=rows.filter(e=>e.direction==='debit').reduce((s,e)=>s-BigInt(e.amountMinor),0n);
  return {account:a,label:accountName(a,accounts),incoming,outgoing,net:incoming-outgoing,balance:data.balances?.positions.find(p=>p.id===a.id)??null};
 });
 const groups=new Map();
 for(const e of entries){
  const direction=e.direction==='credit'?'in':'out',key=JSON.stringify([direction,e.accountId,e.peer.key]),group=groups.get(key)??{key,direction,accountId:e.accountId,label:e.peer.label,entryIds:[],eurMinor:0n,unpriced:0};
  group.entryIds.push(e.id);const eur=e.currency==='EUR'?e.amountMinor:e.reportMinor;
  if(eur===null||eur===undefined)group.unpriced++;else group.eurMinor+=abs(BigInt(eur));groups.set(key,group);
 }
 return {provider,label:providerNames[provider],entries,summaries,groups:[...groups.values()],unpriced:[...groups.values()].reduce((n,g)=>n+g.unpriced,0)};
}

export function bankWaveOption(model,{hidden=false,width=950,focus=null}={}){
 const groups=model.groups.filter(g=>hidden||g.eurMinor>0n),nodes=new Map(),links=[],compact=width<640;
 for(const g of groups){
  const center='account:'+g.accountId,outer=g.direction+':'+g.label,summary=model.summaries.find(s=>s.account.id===g.accountId);
  nodes.set(center,{name:center,labelText:hidden?maskFinancialText(summary.label):summary.label,depth:1,selection:{kind:'account',id:g.accountId}});
  nodes.set(outer,{name:outer,labelText:hidden?maskFinancialText(g.label):g.label,depth:g.direction==='in'?0:2,selection:{kind:'side',id:outer}});
  links.push({source:g.direction==='in'?outer:center,target:g.direction==='in'?center:outer,key:g.key,value:hidden?1:Number(g.eurMinor)/100,...(hidden?{}:{minor:g.eurMinor.toString()}),selection:{kind:'group',id:g.key},lineStyle:{color:g.direction==='in'?'#23a47d':'#627bcc',opacity:focus&&!bankWaveEntries(model,focus).some(e=>g.entryIds.includes(e.id))?.1:.48}});
 }
 const count=Math.max([...nodes.values()].filter(n=>n.depth===0).length,[...nodes.values()].filter(n=>n.depth===2).length,model.summaries.length,1),height=Math.max(compact?360:270,count*(compact?44:46)+50);
 const clean=s=>s.replace(/[{}|]/gu,''),label=n=>({show:true,position:compact?(n.depth===1?'top':n.depth===0?'right':'left'):n.depth===0?'left':'right',distance:compact?4:8,width:compact?76:n.depth===1?140:Math.max(95,Math.min(180,width*.19)),overflow:'truncate',fontSize:compact?10:12,color:'#183942',...(compact?{backgroundColor:'rgba(255,255,255,.9)',padding:[2,3],borderRadius:3}:{}),formatter:clean(n.labelText)});
 return {bankLayout:{height},animation:false,tooltip:{trigger:'item',renderMode:'richText',confine:true,formatter:p=>p.dataType==='edge'?`${nodes.get(p.data.source)?.labelText} → ${nodes.get(p.data.target)?.labelText}${hidden?'':'\n'+money(p.data.minor,'EUR')}`:p.data?.labelText??''},series:[{type:'sankey',left:compact?12:Math.min(190,width*.22),right:compact?12:Math.min(190,width*.22),top:24,bottom:24,nodeWidth:12,nodeGap:compact?22:18,nodeAlign:'left',draggable:false,layoutIterations:32,emphasis:{focus:'adjacency'},data:[...nodes.values()].map(n=>({...n,label:label(n),itemStyle:{color:n.depth===1?'#3f5a67':n.depth===0?'#23a47d':'#627bcc'}})),links,lineStyle:{curveness:.5}}]};
}

export function bankWaveEntries(model,selection){
 if(!selection)return [];
 if(selection.kind==='account')return model.entries.filter(e=>e.accountId===selection.id);
 if(selection.kind==='direction')return model.entries.filter(e=>e.accountId===selection.accountId&&e.direction===selection.id);
 const groups=model.groups.filter(g=>selection.kind==='group'?g.key===selection.id:g.direction+':'+g.label===selection.id),ids=new Set(groups.flatMap(g=>g.entryIds));
 return model.entries.filter(e=>ids.has(e.id));
}

export function renderBankDetail(model,selection,limit=50){
 const rows=bankWaveEntries(model,selection),totals=new Map();
 for(const e of rows)totals.set(e.currency,(totals.get(e.currency)??0n)+BigInt(e.amountMinor));
 // Flat rows: the description and its source line stay visible under each operation (UIP-08, no accordions).
 const line=e=>`<div class="wave-operation-path" data-bank-entry="${esc(e.id)}" tabindex="-1"><div class="wv-op-head"><time>${day(e.date)}</time><span class="wv-op-route"><span data-private>${esc(merchantName(e.description)||e.peer.label)}</span><em>${esc(e.peer.label)}</em></span><b data-private class="${e.direction==='credit'?'green':''}">${esc(money(e.amountMinor,e.currency,true))}</b></div><div class="wv-op-evidence"><p data-private>${esc(e.description)}${e.missing?` · ${esc(e.missing)}`:''}${e.sourceConflict?' · Суперечливі дані джерела':''}</p><small>${e.sources.map(s=>`${esc(s.parser)} · рядок ${s.row}`).join(' · ')}</small></div></div>`;
 const summary=selection?.kind==='account'?model.summaries.find(s=>s.account.id===selection.id):null,b=summary?.balance;
 const observed=b?.observedAt?(b.precision==='month'?b.observedAt.slice(0,7).split('-').reverse().join('.'):day(b.observedAt)):'дата невідома';
 const balance=summary?`<p class="wv-spend-total" data-bank-balance>Залишок · <b data-private>${b?.nativeMinor!==null&&b?.nativeMinor!==undefined?esc(money(b.nativeMinor,b.currency)):'Не підтверджено'}</b> · ${observed}${b?.source?' · '+esc(sourceNames[b.source]??b.source):''}</p>`:'';
 const unpriced=rows.filter(e=>e.currency!=='EUR'&&(e.reportMinor===null||e.reportMinor===undefined)).length;
 return `${balance}${unpriced?`<p class="quiet">Без EUR-оцінки: ${unpriced}</p>`:''}<p class="wv-spend-total">Операції · ${rows.length}${totals.size?' · Зміна '+[...totals].map(([c,n])=>`<b data-private>${esc(money(n,c,true))}</b>`).join(' · '):''}</p><div class="wave-operation-paths">${rows.slice(0,limit).map(line).join('')||'<p>За цей період операцій немає.</p>'}</div>${rows.length>limit?`<button type="button" class="chip" data-bank-more>Ще · ${rows.length-limit}</button>`:''}`;
}

/** Renders the bank diagrams; with `bank` only that one (UIP-09). */
export function renderBankWaves(data,bank=''){
 return banks.filter(provider=>!bank||provider===bank).map(provider=>{
  const m=bankWaveModel(data,provider);
  const accountKeys=m.summaries.filter(s=>m.entries.some(e=>e.accountId===s.account.id)).map(s=>`<button type="button" data-bank-account="${esc(s.account.id)}">${esc(s.label)}</button><button type="button" data-bank-account="${esc(s.account.id)}" data-bank-direction="credit">${esc(s.label)} · Надходження</button><button type="button" data-bank-account="${esc(s.account.id)}" data-bank-direction="debit">${esc(s.label)} · Списання</button>`).join('');
  return `<section class="wv-flow wv-bank" data-bank-wave="${provider}" aria-label="${m.label}"><div class="wv-canvas"><div class="wv-bank-chart" role="img" aria-label="${m.label}: усі надходження та списання"></div></div>${m.entries.length?'':`<p class="wave-chart-empty">${m.summaries.length?'За цей період операцій немає.':'Рахунків немає.'}</p>`}<div class="wv-bank-keys" aria-label="Операції за напрямком">${accountKeys}${m.groups.map((g,i)=>`<button type="button" data-bank-group="${i}">${g.direction==='in'?'З':'До'}: ${esc(g.label)}</button>`).join('')}</div><section class="wv-detail" data-bank-detail aria-live="polite" hidden></section></section>`;
 }).join('');
}

let cleanup=null;
export function disposeBankWaves(){cleanup?.();cleanup=null;}
export function mountBankWaves(data,{bank=''}={}){
 disposeBankWaves();const disposers=[];
 for(const section of document.querySelectorAll('[data-bank-wave]')){
  if(bank&&section.dataset.bankWave!==bank)continue;
  const model=bankWaveModel(data,section.dataset.bankWave),el=section.querySelector('.wv-bank-chart'),panel=section.querySelector('[data-bank-detail]');
  const chart=globalThis.echarts&&model.entries.length?globalThis.echarts.init(el,null,{renderer:'svg'}):null;
  let selection=null,limit=50,hidden=document.body.classList.contains('amounts-hidden'),width=0;
  const draw=()=>{if(!chart)return;width=section.clientWidth||950;const option=bankWaveOption(model,{hidden,width,focus:selection});el.style.height=option.bankLayout.height+'px';chart.resize();chart.setOption(option,true);};
  const show=()=>{panel.hidden=!selection;panel.innerHTML=selection?`<div class="wv-detail-head"><h4 tabindex="-1">${esc(model.label)} · ${selection.kind==='direction'?(selection.id==='credit'?'Надходження':'Списання'):'Операції'}</h4><button type="button" class="wv-close" data-bank-close aria-label="Закрити деталі">✕</button></div>${renderBankDetail(model,selection,limit)}`:'';};
  const select=next=>{selection=next&&JSON.stringify(next)!==JSON.stringify(selection)?next:null;limit=50;draw();show();if(selection&&panel.getBoundingClientRect().top>window.innerHeight-96)panel.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};
  chart?.on('click',p=>{if(p.data?.selection)select(p.data.selection);});
  const click=e=>{const b=e.target.closest?.('[data-bank-account],[data-bank-group],[data-bank-more],[data-bank-close]');if(!b)return;if(b.hasAttribute('data-bank-close'))select(null);else if(b.hasAttribute('data-bank-more')){const previous=limit;limit+=50;show();panel.querySelectorAll('[data-bank-entry]')[previous]?.focus();}else{select(b.dataset.bankDirection?{kind:'direction',accountId:b.dataset.bankAccount,id:b.dataset.bankDirection}:b.dataset.bankAccount?{kind:'account',id:b.dataset.bankAccount}:{kind:'group',id:model.groups[Number(b.dataset.bankGroup)].key});panel.querySelector('h4')?.focus({preventScroll:true});}};
  const escape=e=>{if(e.key==='Escape'&&selection&&section.closest('#overview-waves')?.dataset.show===model.provider){select(null);section.querySelector('[data-bank-account]')?.focus({preventScroll:true});}};
  section.addEventListener('click',click);document.addEventListener('keydown',escape);
  const resize=new window.ResizeObserver(()=>{if(section.clientWidth&&section.clientWidth!==width)draw();});resize.observe(section);
  const privacy=new window.MutationObserver(()=>{const next=document.body.classList.contains('amounts-hidden');if(next!==hidden){hidden=next;draw();}});privacy.observe(document.body,{attributes:true,attributeFilter:['class']});
  draw();disposers.push(()=>{section.removeEventListener('click',click);document.removeEventListener('keydown',escape);resize.disconnect();privacy.disconnect();chart?.dispose();});
 }
 cleanup=()=>disposers.forEach(dispose=>dispose());
}
