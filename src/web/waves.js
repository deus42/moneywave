import {renderFlowWaves,renderFlowDetail} from './wave-sankey.js';
const waveEscape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const waveProvider=v=>({privatbank:'ПриватБанк',monobank:'monobank',erste:'Erste',wise:'Wise',revolut:'Revolut',cash:'Готівка',zen:'ZEN'})[v]??v;
const waveDate=v=>v?v.split('-').reverse().join('.'):'Без дати';
const waveMoney=(value,currency)=>{
 if(value===null||value===undefined)return '—';
 const minor=BigInt(value),amount=minor<0n?-minor:minor,digits=currency==='NEAR'?24:new Intl.NumberFormat('uk-UA',{style:'currency',currency}).resolvedOptions().maximumFractionDigits,scale=10n**BigInt(digits);
 return `${minor<0n?'−':''}${new Intl.NumberFormat('uk-UA').format(amount/scale)}${digits?','+(amount%scale).toString().padStart(digits,'0'):''} ${currency}`;
};
const waveAbs=v=>(BigInt(v)<0n?-BigInt(v):BigInt(v)).toString();
const waveReasons={split_native_amount:'Сума кількох списань точно дорівнює зарахуванню',original_operation_amount:'Збіг у валюті оригінальної операції',destination_provider:'Банк отримувача вказаний у списанні',same_native_amount:'Однакова сума й валюта',near_native_amount:'Близькі суми в одній валюті',near_eur_value:'Близькі оцінки в EUR за збереженими курсами',near_dates:'Близькі дати',shared_description:'Спільні слова в описах',recorded_cash_withdrawal:'Зняття готівки відоме; подальший шлях припускається'};
const waveEvidence={provider_fx_description:'Обмін за описом банку',cash_withdrawal:'Зняття готівки за випискою',cash_deposit:'Внесення готівки за випискою',exact_amount:'Зіставлення в обліку',manual:'Підтверджено вручну',source_account_exact:'Реквізити й точна сума',source_fee_exact:'Реквізити й сума після явної комісії',owner_exchange:'Обмін підтверджено тобою',owner_cash_fx_estimate:'Купівля готівки підтверджена; сума EUR оцінена за офіційним курсом',owner_loan_return:'Позика й повернення підтверджені тобою'};
const waveCosts={explicit_statement_fee:'Комісія',same_currency_transfer_gap:'Різниця переказу',fx_spread_estimate:'FX · оцінка',manual_cost:'Витрати',unexplained_gap:'Непояснена різниця'};
const waveGroups=data=>[...(data?.waves??[]),...(data?.contextWaves??[])];
const waveBoundary=(route,direction)=>`boundary:${direction}:${route.id}`;
function waveContext(data){
 const context={entries:new Map(data.entries.map(e=>[e.id,e])),accounts:new Map(data.accounts.map(a=>[a.id,a]))};
 for(const route of data.routes){
  const rows=waveRows(route,context).filter(e=>e.legKind!=='explicit_fee'),credit=rows.find(e=>e.direction==='credit');
  if(!rows.some(e=>e.direction==='debit')){
   const kind=waveCreditKind(credit),known=kind==='income'||kind==='refund';
   context.accounts.set(waveBoundary(route,'in'),{id:waveBoundary(route,'in'),provider:known?(kind==='income'?'Дохід':'Повернення'):route.fx?'Обмін':'Невідомо',name:route.fx?'Рахунок продажу невідомий':known?'Зовнішнє зарахування':'Джерело не встановлено',currency:route.fx?.soldCurrency??credit?.currency??'',type:known?'origin':'boundary',port:known?kind:route.fx?'fx':'source'});
  }
  if(!rows.some(e=>e.direction==='credit'))context.accounts.set(waveBoundary(route,'out'),{id:waveBoundary(route,'out'),provider:'Невідомо',name:'Отримувач не встановлений',currency:rows[0]?.currency??'',type:'boundary',port:'recipient'});
 }
 return context;
}
function waveAccountName(account){return account?`${waveProvider(account.provider)} · ${account.name} · ${account.currency}`:'Невідомий рахунок';}
function waveRows(route,context){return route.entryIds.map(id=>context.entries.get(id)).filter(Boolean);}
function waveSideName(rows,context){
 const ids=[...new Set(rows.map(e=>e.accountId))],names=[...new Set(ids.map(id=>waveProvider(context.accounts.get(id)?.provider)??'Рахунок'))];
 return names.join(' + ')+(ids.length>names.length?` · ${ids.length} ${{one:'рахунок',few:'рахунки',many:'рахунків',other:'рахунку'}[new Intl.PluralRules('uk-UA').select(ids.length)]}`:'');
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
 if(data?.flow?.roots.some(r=>r.id===id))return 'Шлях джерела';
 if(data?.flow?.routes.some(r=>r.id===id))return 'Маршрут';
 const wave=waveGroups(data).find(w=>w.id===id),context=data?waveContext(data):null,fold=data?waveFold(data,id,context):null;
 if(fold)return `${waveRouteName(fold.link.route,context)} · ${waveTransferCount(fold.link.routes.length)}`;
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
 return `<button type="button" class="wave-route wave-row wave-bundle is-${uncertain?'hypothesis':'confirmed'}" data-wave="${waveEscape(wave.id)}" aria-label="Хвиля: ${waveEscape(waveGroupName(wave,data,context))}, ${waveTransferCount(wave.routeIds.length)}">${waveMarkStack(wave.routeIds.flatMap(id=>{const route=data.routes.find(r=>r.id===id),side=route?waveMapSides(route,context):null;return side?[...side.from,...side.to]:[];}),context)}<span class="wave-row-main"><strong>${waveEscape(waveGroupName(wave,data,context))}</strong><small>${waveInterval(wave)}${uncertain?' · <span class="wave-status">Є можливі зв’язки</span>':unknown?' · <span class="wave-status">Є невідомі ланки</span>':''}</small></span><span class="wave-row-amount"><b>${waveTransferCount(wave.routeIds.length)}</b></span></button>`;
}
function waveMapSides(route,context){
 const rows=waveRows(route,context).filter(e=>e.legKind!=='explicit_fee');
 const from=[...new Set(rows.filter(e=>e.direction==='debit').map(e=>e.accountId))],to=[...new Set(rows.filter(e=>e.direction==='credit').map(e=>e.accountId))];
 return {rows,from:from.length?from:route.sourceCandidates?.length===1?[route.sourceCandidates[0].accountId]:[waveBoundary(route,'in')],to:to.length?to:[waveBoundary(route,'out')]};
}
// WAV-11 diagram laws (docs/specs/waves-diagram-laws.md). Every diagram dimension lives in this system;
// layout reads topology, dates and labels only — never money amounts.
const waveDiagramSystem={
 fold:3,maxWidth:940,legend:300,
 wide:{node:{width:200,min:200,pad:11,mark:32,markGap:10,title:18,line:15,font:11.5,maxLines:4},chip:{width:148,height:44,conversion:58},port:{height:36,inset:52,font:11.5},
  gap:{node:32,chip:12,dummy:8,clear:32,margin:16,spacer:32,lane:18,lift:14,port:12},grid:8,width:940},
 narrow:{node:{width:164,min:160,pad:10,mark:26,markGap:8,title:17,line:14,font:11,maxLines:5},chip:{width:148,height:44,conversion:58},port:{height:36,inset:40,font:11},
  gap:{node:16,chip:8,dummy:6,clear:28,margin:4,spacer:24,lane:14,lift:12,port:10},grid:4,width:354},
};
const wavePorts={income:{label:'Дохід',icon:'+'},refund:{label:'Повернення',icon:'↺'},fx:{label:'Продаж',icon:'⇄'},source:{label:'Невідоме джерело',plural:'Невідомі джерела',icon:'?'},recipient:{label:'Невідомий отримувач',plural:'Невідомі отримувачі',icon:'?'}};
const waveMarks={privatbank:'П',monobank:'m',revolut:'R',wise:'W',erste:'E',zen:'Z'};
const waveCashIcon='<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M 3 7 V 5 L 17 3 V 6 M 21 11 H 16 V 15 H 21"/></svg>';
const waveTone=v=>/^[a-z0-9-]+$/.test(v??'')?v:'other';
// Calibrated against system UI fonts at 11–13px; errs wide so wrapped labels are never clipped.
function waveTextWidth(text,size){let width=2;for(const c of text)width+=size*(/[\s.,:;·'’()\-–—]/u.test(c)?.34:/[0-9]/u.test(c)?.64:/\p{Lu}/u.test(c)?.75:/[a-z]/u.test(c)?.56:.62);return width;}
/** Conservative wrapped line count; names only, so money never affects geometry. */
function waveTextLines(text,width,size){
 let lines=1,used=0;const space=size*.34;
 for(const word of String(text).split(/\s+/u).filter(Boolean)){
  const w=waveTextWidth(word,size);
  if(used&&used+space+w<=width){used+=space+w;continue;}
  if(used)lines++;
  const parts=Math.max(1,Math.ceil(w/width));lines+=parts-1;used=w-(parts-1)*width;
 }
 return lines;
}
const waveMean=values=>values.reduce((s,v)=>s+v,0)/values.length;
/** Order-preserving least-squares fit (pool adjacent violators). */
function wavePav(targets){
 const blocks=[];
 for(const t of targets){blocks.push({sum:t,n:1});while(blocks.length>1&&blocks.at(-2).sum/blocks.at(-2).n>blocks.at(-1).sum/blocks.at(-1).n){const b=blocks.pop();blocks.at(-1).sum+=b.sum;blocks.at(-1).n+=b.n;}}
 return blocks.flatMap(b=>Array(b.n).fill(b.sum/b.n));
}
function wavePortLabel(a){const kind=wavePorts[a.port];return a.port==='fx'?`${kind.label} ${a.currency}`:a.plural&&kind.plural?kind.plural:kind.label;}
function waveNodeAccount(id,model,context){return model.ports.get(id)??context.accounts.get(id)??{id,provider:'',name:'Невідомий рахунок',currency:'',type:'unknown'};}
/** Layout-free semantic model: one link per route, identical parallel paths folded into ×N. */
function waveDiagramModel(wave,routes,context){
 const groups=new Map(),ports=new Map(),links=[];
 const portKey=id=>{const a=context.accounts.get(id);return a?.port?`${a.port}:${a.currency}`:id;};
 for(const route of routes){
  const side=waveMapSides(route,context),dates=side.rows.map(e=>e.date).filter(Boolean).sort();
  const possible=route.sourceCandidates?.length===1&&!side.rows.some(e=>e.direction==='debit');
  const link={id:route.id,route,routes:[route],from:side.from,to:side.to,rows:side.rows,possible,conversion:Boolean(waveRouteSource(route,context)),date:dates[0]??'',last:dates.at(-1)??''};
  const key=JSON.stringify([side.from.map(portKey),side.to.map(portKey),route.status,possible,link.conversion,side.rows.length>2]);
  groups.set(key,[...(groups.get(key)??[]),link]);
 }
 for(const list of groups.values()){
  list.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  if(list.length<waveDiagramSystem.fold){links.push(...list);continue;}
  const head=list[0],shared=(id,direction)=>{
   const a=context.accounts.get(id);if(!a?.port)return id;
   const port=`fold:${direction}:${head.id}:${id}`;ports.set(port,{...a,id:port,plural:true});return port;
  };
  links.push({...head,id:`fold:${wave.id}|${head.id}`,routes:list.map(l=>l.route),from:head.from.map(id=>shared(id,'in')),to:head.to.map(id=>shared(id,'out')),last:list.map(l=>l.last).sort().at(-1)});
 }
 const model={links,ports,nodes:[]},seen=new Set();
 for(const link of links)for(const id of [...link.from,...link.to])if(!seen.has(id)){seen.add(id);model.nodes.push(waveNodeAccount(id,model,context));}
 for(const link of links){
  const status=link.route.status,origin=[...link.from,...link.to].some(id=>['income','refund'].includes(waveNodeAccount(id,model,context).port));
  link.tone=status==='hypothesis'?'hypothesis':status==='confirmed'?'confirmed':origin?'external':'unknown';
  link.edgeTone=(id,side)=>{const a=waveNodeAccount(id,model,context);return side==='from'&&link.possible?'hypothesis':link.tone==='hypothesis'?'hypothesis':['income','refund'].includes(a.port)?'external':a.port?'unknown':link.tone;};
 }
 return model;
}
function waveDiagramAvailable(vertical,width){
 const doc=globalThis.document,workspace=doc?.querySelector?.('.workspace');
 let measured=width;
 if(measured===undefined&&workspace){const style=globalThis.getComputedStyle?.(workspace);measured=workspace.clientWidth-parseFloat(style?.paddingLeft??0)-parseFloat(style?.paddingRight??0);}
 return Math.max(240,Math.min(waveDiagramSystem.maxWidth,measured>0?measured:waveDiagramSystem[vertical?'narrow':'wide'].width));
}
/** Layered DOWN layout: account rows, transfer chips in the band below their departure row. */
function waveDiagramLayout(model,context,{vertical=false,width}={}){
 const S=waveDiagramSystem[vertical?'narrow':'wide'],G=S.gap,available=waveDiagramAvailable(vertical,width),snap=v=>Math.floor(v/S.grid)*S.grid;
 const ids=model.nodes.map(a=>a.id),first=new Map(ids.map(id=>[id,'\uffff']));
 for(const l of model.links)for(const id of [...l.from,...l.to])if(l.date&&l.date<first.get(id))first.set(id,l.date);
 const order=[...ids].sort((a,b)=>first.get(a).localeCompare(first.get(b))||a.localeCompare(b));
 const next=new Map(order.map(id=>[id,[]]));
 for(const l of model.links)for(const u of l.from)next.get(u).push(...l.to);
 // Law W1: a depth-first pass declares the edges that close a cycle; only those may run upward.
 const state=new Map(),back=new Set(),edge=(u,v)=>`${u}\n${v}`;
 const visit=u=>{state.set(u,1);for(const v of next.get(u)){if(state.get(v)===1)back.add(edge(u,v));else if(!state.has(v))visit(v);}state.set(u,2);};
 for(const id of order)if(!state.has(id))visit(id);
 const lanes=model.links.reduce((n,l)=>n+l.to.filter(v=>l.from.some(u=>back.has(edge(u,v)))).length,0);
 let nodeWidth=S.node.width;
 if(vertical){const pair=Math.floor((available-2*G.margin-G.node-lanes*G.lane)/2);nodeWidth=pair>=132?Math.min(172,Math.floor(pair/S.grid)*S.grid):Math.min(224,Math.floor((available-2*G.margin-lanes*G.lane-6*G.dummy)/S.grid)*S.grid);}
 const portLabel=Math.ceil(Math.max(0,...model.nodes.filter(a=>a.port).map(a=>S.port.inset+waveTextWidth(wavePortLabel(a),S.port.font)))/S.grid)*S.grid;
 let portWidth=Math.min(nodeWidth,portLabel),textWidth=nodeWidth-2*S.node.pad-S.node.mark-S.node.markGap;
 // Law W2: one width per class; account height follows its wrapped name and is equalised per row.
 const nodeHeightOf=a=>Math.ceil((2*S.node.pad+2+S.node.title+Math.min(S.node.maxLines,waveTextLines(`${a.name} · ${a.currency}`,textWidth,S.node.font))*S.node.line)/S.grid)*S.grid;
 const rank=new Map(order.map(id=>[id,0])),forward=[];
 for(const l of model.links)for(const u of l.from)for(const v of l.to)if(!back.has(edge(u,v)))forward.push([u,v]);
 for(let pass=0;pass<=order.length;pass++){let moved=false;for(const [u,v] of forward)if(rank.get(v)<rank.get(u)+1){rank.set(v,rank.get(u)+1);moved=true;}if(!moved)break;}
 for(const id of order){
  if(forward.some(([,v])=>v===id))continue;
  const targets=forward.filter(([u])=>u===id).map(([,v])=>rank.get(v));
  if(targets.length)rank.set(id,Math.max(rank.get(id),Math.min(...targets)-1));
 }
 const account=id=>waveNodeAccount(id,model,context);
 const nodeItem=id=>({kind:'node',id,account:account(id),width:account(id).port?portWidth:nodeWidth,height:account(id).port?S.port.height:nodeHeightOf(account(id)),up:[],down:[]});
 const chipItem=link=>({kind:'chip',id:link.id,link,width:S.chip.width,height:link.conversion?S.chip.conversion:S.chip.height,up:[],down:[]});
 const capacity=Math.max(1,Math.floor((available-2*G.margin+G.node)/(nodeWidth+G.node))),chipCapacity=Math.max(1,Math.floor((available-2*G.margin+G.chip)/(S.chip.width+G.chip)));
 const gap=(layer,a,b)=>a.kind==='dummy'||b.kind==='dummy'?G.dummy:layer.kind==='row'?G.node:G.chip;
 const low=G.margin,high=available-G.margin-lanes*G.lane,maxRank=Math.max(0,...rank.values());
 const departure=l=>Math.max(...l.from.map(id=>rank.get(id)));
 const minimal=layer=>layer.items.reduce((sum,item,i)=>sum+item.width+(i?gap(layer,layer.items[i-1],item):0),0);
 const build=(rowCapacity,bandCapacity)=>{
  const layers=[],nodes=new Map(),chips=new Map(),chains=[],returns=[];
  for(let r=0;r<=maxRank;r++){
   const members=order.filter(id=>rank.get(id)===r),rows=rowCapacity.get(r)??capacity;
   for(let i=0;i<members.length;i+=rows){
    if(i)layers.push({kind:'band',items:[]});
    const layer={kind:'row',rank:r,items:members.slice(i,i+rows).map(nodeItem)};layers.push(layer);
    for(const item of layer.items)nodes.set(item.id,{item,layer:layers.length-1});
   }
   const band=model.links.filter(l=>departure(l)===r).map(chipItem),per=bandCapacity.get(r)??chipCapacity;
   band.sort((a,b)=>waveMean(a.link.from.map(id=>order.indexOf(id)))-waveMean(b.link.from.map(id=>order.indexOf(id)))||a.link.date.localeCompare(b.link.date)||a.id.localeCompare(b.id));
   for(let i=0;i<band.length;i+=per){layers.push({kind:'band',rank:r,items:band.slice(i,i+per)});for(const item of band.slice(i,i+per))chips.set(item.id,{item,layer:layers.length-1});}
   if(!band.length&&r<maxRank)layers.push({kind:'band',items:[]});
  }
  // Chains pass intermediate layers through narrow dummy slots, so no edge crosses a box.
  const chain=(from,to,tone,arrow)=>{
   const items=[from.item];
   for(let i=from.layer+1;i<to.layer;i++){const d={kind:'dummy',id:`${from.item.id}>${to.item.id}>${i}`,width:G.dummy,height:0,up:[],down:[]};layers[i].items.push(d);items.push(d);}
   items.push(to.item);
   for(let i=1;i<items.length;i++){items[i-1].down.push(items[i]);items[i].up.push(items[i-1]);}
   chains.push({items,tone,arrow});
  };
  for(const link of model.links){
   const chip=chips.get(link.id);
   for(const id of link.from)chain(nodes.get(id),chip,link.edgeTone(id,'from'),false);
   for(const id of link.to){const target=nodes.get(id);if(target.layer>chip.layer)chain(chip,target,link.edgeTone(id,'to'),true);else{chip.item.back=true;returns.push({chip,target,tone:link.edgeTone(id,'to')});}}
  }
  return {layers,nodes,chips,chains,returns};
 };
 // Law W7: a row or band over the measured width, pass-through slots included, wraps into one more sub-layer.
 const rowCapacity=new Map(),bandCapacity=new Map();
 let built=build(rowCapacity,bandCapacity);
 for(let pass=0;pass<16;pass++){
  const tight=built.layers.find(l=>l.rank!==undefined&&minimal(l)>high-low&&(l.items.filter(i=>i.kind!=='dummy').length>1||l.kind==='row'&&nodeWidth>S.node.min));
  if(!tight)break;
  const boxes=tight.items.filter(i=>i.kind!=='dummy').length;
  if(boxes>1)(tight.kind==='row'?rowCapacity:bandCapacity).set(tight.rank,boxes-1);
  else{nodeWidth=Math.max(S.node.min,Math.floor((nodeWidth-(minimal(tight)-(high-low)))/S.grid)*S.grid);portWidth=Math.min(nodeWidth,portLabel);textWidth=nodeWidth-2*S.node.pad-S.node.mark-S.node.markGap;}
  built=build(rowCapacity,bandCapacity);
 }
 const {layers,nodes,chips,chains,returns}=built;
 const position=()=>{for(const layer of layers)layer.items.forEach((item,i)=>{item.pos=i;});};
 const reorder=(layer,side)=>{
  const bary=item=>item[side].length?waveMean(item[side].map(n=>n.pos)):item.pos;
  layer.items=layer.items.map(item=>({item,b:bary(item)})).sort((a,b)=>(a.item.back?1:0)-(b.item.back?1:0)||a.b-b.b||a.item.pos-b.item.pos).map(x=>x.item);
  layer.items.forEach((item,i)=>{item.pos=i;});
 };
 position();
 for(let sweep=0;sweep<4;sweep++){for(let i=1;i<layers.length;i++)reorder(layers[i],'up');for(let i=layers.length-2;i>=0;i--)reorder(layers[i],'down');}
 const center=item=>item.x+item.width/2;
 // Clamp a layer into [low, high] keeping order and gaps; feasible whenever its minimal width fits.
 const bound=layer=>{
  const items=layer.items;
  for(let i=items.length-1;i>=0;i--)items[i].x=Math.min(items[i].x,i===items.length-1?high-items[i].width:items[i+1].x-gap(layer,items[i],items[i+1])-items[i].width);
  for(let i=0;i<items.length;i++)items[i].x=Math.max(items[i].x,i?items[i-1].x+items[i-1].width+gap(layer,items[i-1],items[i]):low);
 };
 // Each layer is fitted to its neighbours inside the available width (lanes reserved on the right).
 const settle=(layer,desired)=>{
  let offset=0;const offsets=layer.items.map((item,i)=>{if(i)offset+=layer.items[i-1].width+gap(layer,layer.items[i-1],item);return offset;});
  const fitted=wavePav(layer.items.map((item,i)=>Math.min(high-item.width/2,Math.max(low+item.width/2,desired(item)))-item.width/2-offsets[i]));
  layer.items.forEach((item,i)=>{item.x=fitted[i]+offsets[i];});
  bound(layer);
 };
 for(const layer of layers)settle(layer,()=>0);
 const neighbours=(item,sides)=>sides.flatMap(side=>item[side]);
 for(let iteration=0;iteration<12;iteration++){
  const sides=iteration<8?[iteration%2?'down':'up']:['up','down'];
  const sequence=sides[0]==='down'&&sides.length===1?[...layers].reverse():layers;
  for(const layer of sequence)settle(layer,item=>{const n=neighbours(item,sides);return n.length?waveMean(n.map(center)):center(item);});
 }
 const all=layers.flatMap(l=>l.items),shift=G.margin-Math.min(...all.map(i=>i.x));
 for(const layer of layers){for(const item of layer.items)item.x=snap(item.x+shift);bound(layer);}
 const right=Math.max(...all.map(i=>i.x+i.width));
 let y=G.margin+(returns.some(r=>r.target.layer===0)?G.lift+returns.length*4:0);
 for(const layer of layers){
  layer.top=y;
  if(layer.kind==='row'){
   const accounts=layer.items.filter(i=>i.kind==='node'&&!i.account.port),rowHeight=Math.max(0,...accounts.map(i=>i.height));
   for(const item of accounts)item.height=rowHeight;
   layer.height=Math.max(...layer.items.filter(i=>i.kind==='node').map(i=>i.height));for(const item of layer.items)if(item.kind==='node')item.y=y+(layer.height-item.height)/2;
  }
  else{const h=Math.max(0,...layer.items.filter(i=>i.kind==='chip').map(i=>i.height));layer.height=h?2*G.clear+h:G.spacer;for(const item of layer.items)if(item.kind==='chip')item.y=y+G.clear+(h-item.height)/2;}
  const inset=layer.kind==='band'?(layer.items.some(i=>i.kind==='chip')?G.clear:layer.height/2):0;
  for(const item of layer.items)if(item.kind==='dummy'){item.y=y+inset;item.height=layer.height-2*inset;}
  y+=layer.height;
 }
 // Ports spread each box's attachments along its side in the order of their far ends.
 const ports=new Map();
 const spread=(item,side)=>{
  const far=item[side].map(n=>center(n)),sorted=[...far.keys()].sort((a,b)=>far[a]-far[b]||a-b),k=far.length;
  const step=k>1?Math.min(G.port,(item.width-16)/(k-1)):0;
  sorted.forEach((index,rankIndex)=>ports.set(`${side}:${item.id}:${index}`,center(item)+(rankIndex-(k-1)/2)*step));
 };
 for(const item of all)if(item.kind!=='dummy'){spread(item,'down');spread(item,'up');}
 const exit=(a,b)=>a.kind==='dummy'?{x:center(a),y:a.y+a.height}:{x:ports.get(`down:${a.id}:${a.down.indexOf(b)}`),y:a.y+a.height};
 const entry=(a,b)=>b.kind==='dummy'?{x:center(b),y:b.y}:{x:ports.get(`up:${b.id}:${b.up.indexOf(a)}`),y:b.y};
 const curve=(p,q)=>{const k=(q.y-p.y)*.55;return `C ${p.x} ${p.y+k},${q.x} ${q.y-k},${q.x} ${q.y}`;};
 const edges=chains.map(({items,tone,arrow})=>{
  let d='';
  for(let i=1;i<items.length;i++){const p=exit(items[i-1],items[i]),q=entry(items[i-1],items[i]);d+=`${i===1?`M ${p.x} ${p.y} `:''}${curve(p,q)} `;if(items[i].kind==='dummy')d+=`V ${items[i].y+items[i].height} `;}
  return {d:d.trim(),tone,arrow,link:items.find(i=>i.kind==='chip')?.link};
 });
 returns.forEach(({chip,target,tone},lane)=>{
  const c=chip.item,t=target.item,x=right+G.lane*(lane+1),radius=8,sx=c.x+c.width,sy=c.y+c.height/2,row=layers[target.layer];
  const side=row.items.filter(i=>i.kind==='node').at(-1)===t,path=`M ${sx} ${sy} H ${x-radius} Q ${x} ${sy} ${x} ${sy-radius}`;
  if(side){const ty=t.y+t.height/2+(lane%2?-1:1)*Math.ceil(lane/2)*6;edges.push({d:`${path} V ${ty+radius} Q ${x} ${ty} ${x-radius} ${ty} H ${t.x+t.width}`,tone,arrow:true,back:true,link:c.link});return;}
  const top=row.top-G.lift-lane*4,tx=center(t);
  edges.push({d:`${path} V ${top+radius} Q ${x} ${top} ${x-radius} ${top} H ${tx+radius} Q ${tx} ${top} ${tx} ${top+radius} V ${t.y}`,tone,arrow:true,back:true,link:c.link});
 });
 return {nodes:[...nodes.values()].map(n=>n.item),chips:[...chips.values()].map(c=>c.item),edges,layers,width:right+G.lane*returns.length+G.margin,height:y+G.margin,vertical,available};
}
function waveMarkHtml(a){
 if(a?.port)return `<span class="wave-mark is-port is-${a.port}">${wavePorts[a.port].icon}</span>`;
 const provider=waveProvider(a?.provider)||'Рахунок';
 return `<span class="wave-mark is-${a?.type==='cash'?'cash':waveTone(a?.provider)}">${a?.type==='cash'?waveCashIcon:waveEscape(waveMarks[a?.provider]??provider.slice(0,1).toUpperCase())}</span>`;
}
/** List rows reuse the diagram's account marks in first-seen order (law W3: type before detail). */
function waveMarkStack(ids,context,limit=3){
 const marks=new Map();
 for(const id of ids){const a=context.accounts.get(id),key=a?.port?`port:${a.port}`:a?.type==='cash'?'cash':`provider:${a?.provider}`;if(!marks.has(key))marks.set(key,a);}
 const unique=[...marks.values()],shown=unique.slice(0,unique.length>limit?limit-1:limit);
 return `<span class="wave-marks" aria-hidden="true">${shown.map(waveMarkHtml).join('')}${unique.length>shown.length?`<span class="wave-mark is-more">+${unique.length-shown.length}</span>`:''}</span>`;
}
function waveNodeHtml(a){
 if(a.port){
  const kind=wavePorts[a.port],label=wavePortLabel(a);
  return `<div xmlns="http://www.w3.org/1999/xhtml" class="wave-port is-${a.port}" title="${waveEscape(`${a.name}${a.currency?` · ${a.currency}`:''}`)}"><span class="wave-port-icon" aria-hidden="true">${kind.icon}</span><span>${waveEscape(label)}</span></div>`;
 }
 const provider=waveProvider(a.provider)||'Рахунок';
 return `<div xmlns="http://www.w3.org/1999/xhtml" class="wave-node" title="${waveEscape(`${provider} · ${a.name} · ${a.currency}${a.scope==='SOLE_PROPRIETOR'?' · ФОП':''}`)}"><span aria-hidden="true">${waveMarkHtml(a)}</span><span class="wave-node-text"><strong>${waveEscape(provider)}</strong><small>${waveEscape(a.name)} · ${waveEscape(a.currency)}</small></span></div>`;
}
function waveChipHtml(link,context,short){
 const route=link.route,name=waveRouteName(route,context),folded=link.routes.length>1,day=v=>short&&v?waveDate(v).slice(0,5):waveDate(v);
 const flag=route.status==='hypothesis'?'можливо':link.rows.length>2&&!folded?`${link.rows.length} записи`:'';
 let face;
 if(folded){
  const amounts=link.routes.map(r=>{const rows=waveRows(r,context),credit=rows.filter(e=>e.direction==='credit');const e=(credit.length?credit:rows)[0];return e?`${waveAbs(e.amountMinor)} ${e.currency}`:'';});
  const same=amounts.every(a=>a===amounts[0]),e=waveRows(route,context).find(e=>e.direction==='credit')??waveRows(route,context)[0];
  face=same&&e?`<b data-private>${link.routes.length} × ${waveEscape(waveMoney(waveAbs(e.amountMinor),e.currency))}</b>`:`<b>${waveTransferCount(link.routes.length)}</b>`;
 } else face=waveRouteAmounts(route,context,true);
 const caption=`${link.date===link.last?day(link.last):`${day(link.date)} — ${day(link.last)}`}${flag?` · <span class="wave-chip-flag">${flag}</span>`:''}`;
 return `<button xmlns="http://www.w3.org/1999/xhtml" type="button" class="wave-route wave-chip is-${link.tone}${folded?' is-fold':''}" data-wave="${waveEscape(link.id)}"><span class="wave-graph-route-name">${waveEscape(name)}${folded?` · ${waveTransferCount(link.routes.length)}`:''}${route.status==='hypothesis'?' · Можливий зв’язок':link.possible?' · Можливе джерело':''}</span>${face}<small>${caption}</small></button>`;
}
const waveLegendEdge=tone=>`<svg viewBox="0 0 28 12" aria-hidden="true"><path class="wave-edge is-${tone}" d="M 1 6 H 23"/><path class="wave-arrow is-${tone}" d="M 19 2.5 L 24 6 L 19 9.5"/></svg>`;
/** Law W8: the legend lists exactly the primitives projected in this view. */
function waveDiagramLegend(layout){
 const tones=new Set(layout.edges.map(e=>e.tone)),kinds=new Set(layout.nodes.map(n=>n.account.port?`port-${n.account.port}`:n.account.type==='cash'?'cash':'account'));
 const chips=layout.chips.map(c=>c.link),items=[];
 const add=(present,swatch,label)=>{if(present)items.push(`<li>${swatch}<span>${label}</span></li>`);};
 add(tones.has('confirmed'),waveLegendEdge('confirmed'),'Підтверджений переказ');
 add(tones.has('hypothesis'),waveLegendEdge('hypothesis'),'Можливий зв’язок');
 add(tones.has('external'),waveLegendEdge('external'),'Зовнішнє надходження');
 add(tones.has('unknown'),waveLegendEdge('unknown'),'Невідома сторона');
 add(layout.edges.some(e=>e.back),'<span class="wave-legend-glyph" aria-hidden="true">↰</span>','Повернення на попередній рахунок');
 add(kinds.has('account'),'<span class="wave-legend-node" aria-hidden="true"></span>','Рахунок');
 add(kinds.has('cash'),`<span class="wave-mark is-cash wave-legend-mark" aria-hidden="true">${waveCashIcon}</span>`,'Готівка');
 add(kinds.has('port-income')||kinds.has('port-refund'),'<span class="wave-legend-port is-income" aria-hidden="true">+</span>','Дохід або повернення ззовні');
 add(kinds.has('port-fx'),'<span class="wave-legend-port" aria-hidden="true">⇄</span>','Продаж валюти, рахунок невідомий');
 add(kinds.has('port-source')||kinds.has('port-recipient'),'<span class="wave-legend-port" aria-hidden="true">?</span>','Сторону не встановлено');
 add(chips.some(l=>l.routes.length>1),'<span class="wave-legend-chip is-fold" aria-hidden="true">×N</span>','Кілька переказів одним шляхом');
 add(chips.some(l=>l.conversion&&l.routes.length===1),'<span class="wave-legend-chip" aria-hidden="true">з</span>','Сума списання в іншій валюті');
 return `<ul class="wave-legend" aria-label="Позначення">${items.join('')}</ul>`;
}
function waveConnectedGraph(wave,routes,context,options={}){
 const short=Boolean(wave.from&&wave.to&&wave.from.slice(0,4)===wave.to.slice(0,4)),model=waveDiagramModel(wave,routes,context),layout=waveDiagramLayout(model,context,options),box=item=>`x="${item.x}" y="${item.y}" width="${item.width}" height="${item.height}"`;
 const markers=['confirmed','hypothesis','external','unknown'].map(tone=>`<marker id="wave-arrow-${tone}" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="9" markerHeight="9" orient="auto" markerUnits="userSpaceOnUse"><path class="wave-arrow is-${tone}" d="M 1.5 1.5 L 8.5 5 L 1.5 8.5"/></marker>`).join('');
 const links=layout.chips.map(chip=>`<g class="wave-link is-${chip.link.tone}">${layout.edges.filter(e=>e.link===chip.link).map(e=>`<path class="wave-edge is-${e.tone}${e.back?' is-return':''}" d="${e.d}"${e.arrow?` marker-end="url(#wave-arrow-${e.tone})"`:''}/>`).join('')}<foreignObject class="wave-chip-box" ${box(chip)}>${waveChipHtml(chip.link,context,short)}</foreignObject></g>`).join('');
 const nodes=layout.nodes.map(n=>`<foreignObject class="wave-graph-account${n.account.port?' is-port':''}" ${box(n)}>${waveNodeHtml(n.account)}</foreignObject>`).join('');
 const side=!layout.vertical&&layout.width+waveDiagramSystem.legend<=layout.available;
 return `<div class="wave-diagram${side?' has-side-legend':''}"><div id="wave-graph-scroll" class="wave-graph-scroll" role="region" tabindex="0" aria-label="Схема руху між рахунками. Стрілки клавіатури прокручують схему."><svg class="wave-graph is-down${layout.vertical?' is-vertical':''}" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}"><defs>${markers}</defs>${links}${nodes}</svg></div>${waveDiagramLegend(layout)}</div>`;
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
function waveGroupDetail(wave,data,context,{vertical=false,width}={}){
 const routes=wave.routeIds.map(id=>data.routes.find(r=>r.id===id)),unknownRoutes=routes.filter(r=>waveUnknown(r,context)),gaps=routes.flatMap(r=>r.costs.filter(c=>c.method==='unexplained_gap').map(c=>({...c,route:r})));
 const unknown=unknownRoutes.length||gaps.length?`<details class="wave-sources wave-unknown-detail" open><summary>Невідомо · ${unknownRoutes.length+gaps.length}</summary>${unknownRoutes.map(r=>`<button type="button" class="wave-unknown-link" data-wave="${waveEscape(r.id)}">${waveEscape(waveRouteName(r,context))}<small>${waveUnknown(r,context)}${r.via==='third_party'?' · через посередника':r.via==='cash'?' · через готівку':''}</small></button>`).join('')}${gaps.map(c=>`<p>${waveEscape(waveRouteName(c.route,context))}: непояснена різниця <span data-private>${waveEscape(waveMoney(c.minor,c.currency))}</span>.</p>`).join('')}</details>`:'';
 return `<div class="wave-detail wave-group-detail"><p class="quiet">${waveTransferCount(wave.routeIds.length)} · ${waveInterval(wave)}</p>${waveConnectedGraph(wave,routes,context,{vertical,width})}${unknown}${waveRelated(wave,data,context)}<details class="wave-sources"><summary>Про цю хвилю</summary><p>Входи й виходи поєднано через спільний рахунок. Яке саме зарахування покрило наступне списання — невідомо.</p><p>Між сусідніми рухами — до 14 днів; уся хвиля може тривати довше. Невідомі джерела й отримувачі позначені окремо.</p>${(wave.connections??[]).map(c=>`<p>${waveEscape(waveAccountName(context.accounts.get(c.accountId)))} · ${c.days} дн. · ${c.kind==='repeated_path'?'повторний переказ':c.kind==='possible_fx_source'?'можливий вихідний рахунок обміну':'зарахування → наступне списання'}</p>`).join('')}</details></div>`;
}
/** The debited side when it differs from the single credited amount (FX or a transfer gap). */
function waveRouteSource(route,context){
 const rows=waveRows(route,context),debits=rows.filter(e=>e.direction==='debit'&&e.legKind!=='explicit_fee'),credits=rows.filter(e=>e.direction==='credit'),primary=credits.length?credits:debits.length?debits:rows;
 if(primary.length!==1)return null;
 const e=primary[0],debit=debits.length===1?debits[0]:null;
 return debit&&credits.length===1&&(debit.currency!==e.currency||waveAbs(debit.amountMinor)!==waveAbs(e.amountMinor))?{minor:debit.amountMinor,currency:debit.currency}:!debit&&route.fx?{minor:route.fx.soldMinor,currency:route.fx.soldCurrency}:null;
}
function waveRouteAmounts(route,context,unsigned=false){
 const rows=waveRows(route,context),debits=rows.filter(e=>e.direction==='debit'&&e.legKind!=='explicit_fee'),credits=rows.filter(e=>e.direction==='credit'),primary=credits.length?credits:debits.length?debits:rows;
 if(primary.length!==1)return `<b>${primary.length} записи</b>`;
 const e=primary[0],source=waveRouteSource(route,context);
 return `<b data-private>${waveEscape(waveMoney(unsigned?waveAbs(e.amountMinor):e.amountMinor,e.currency))}</b>${source?`<small data-private>з ${waveEscape(waveMoney(waveAbs(source.minor),source.currency))}</small>`:''}`;
}
function waveRouteCard(route,context){
 const rows=waveRows(route,context),dates=rows.map(e=>e.date).filter(Boolean).sort(),status=waveStatus(route);
 const side=waveMapSides(route,context);
 return `<button type="button" class="wave-route wave-row is-${route.status}" data-wave="${waveEscape(route.id)}">${waveMarkStack([...side.from,...side.to],context)}<span class="wave-row-main"><strong>${waveEscape(waveRouteName(route,context))}</strong><small>${waveDate(dates.at(-1))}${status?` · <span class="wave-status">${status}</span>`:''}${route.status==='hypothesis'&&route.via?` · ${route.via==='cash'?'через готівку':'через посередника'}`:''}</small></span><span class="wave-row-amount">${waveRouteAmounts(route,context)}</span></button>`;
}
function waveCashCard(c){
 const month=new Intl.DateTimeFormat('uk-UA',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(c.to+'T12:00:00Z'));
 return `<button type="button" class="wave-cash-row wave-row" data-wave-cash="${waveEscape(c.id)}"><span class="wave-marks" aria-hidden="true"><span class="wave-mark is-cash">${waveCashIcon}</span></span><span class="wave-row-main"><strong>${waveEscape(month)}</strong><small>${waveEscape(c.name)}${c.approximate?' · приблизно':''}${c.conflict?' · конфлікт джерел':c.spansMonths?' · кілька місяців':!c.from?' · перший залишок':''}</small></span><span class="wave-row-amount"><b data-private>${c.changeMinor!==null&&BigInt(c.changeMinor)>0n?'+':''}${waveEscape(waveMoney(c.changeMinor,c.currency))}</b><small>${c.approximate?'орієнтовна зміна':'зміна'}</small></span></button>`;
}
export function renderWaves(data,{account='',status='all',query='',limit=60,unknownLimit=30,mode='waves',root=''}={}){
 if(!data)return '<p class="empty">Завантаження…</p>';
 if(data.flow&&status==='all')return renderFlowWaves(data,{mode,root,account,query});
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
  return `<button type="button" class="wave-incoming wave-row" data-wave="${waveEscape(route.id)}">${waveMarkStack([e.accountId],context)}<span class="wave-row-main"><strong>${waveEscape(e.description||waveProvider(a?.provider)||'Зарахування')}</strong><small>${waveEscape(waveProvider(a?.provider))} · ${waveDate(e.date)}</small></span><span class="wave-row-amount"><b data-private>${waveEscape(waveMoney(e.amountMinor,e.currency))}</b></span></button>`;
 }).join(''):knownWaves?knownWaves.slice(0,limit).map(w=>waveGroupCard(w,data,context)).join(''):routes.slice(0,limit).map(r=>waveRouteCard(r,context)).join('');
 const unknown=unknownWaves.length?`<section class="wave-unknown"><h2>Невідомо <span>${unknownWaves.length}</span></h2><div class="wave-list">${unknownWaves.slice(0,unknownLimit).map(w=>waveGroupCard(w,data,context)).join('')}</div>${unknownWaves.length>unknownLimit?'<button class="link load-more" data-action="moreUnknownWaves">Показати ще невідомі</button>':''}</section>`:'';
 return `<div class="head"><h1 tabindex="-1">Хвилі</h1></div><div class="wave-toolbar"><select id="wave-status" class="select" aria-label="Показати хвилі">${[['all','Усі хвилі'],['incoming','Зарахування'],['cash','Готівка по місяцях'],['hypothesis','Можливі зв’язки'],['confirmed','Підтверджені'],['unlinked','Невідомо'],['pending','Непроведені']].map(([v,label])=>`<option value="${v}" ${status===v?'selected':''}>${label}</option>`).join('')}</select><details id="wave-filters" class="wave-filters"><summary aria-label="Фільтри хвиль">Фільтри${account||query?' <span class="wave-filter-dot" aria-label="Є активні фільтри"></span>':''}</summary><div class="wave-filter-panel"><input id="wave-search" class="search" type="search" aria-label="Пошук хвиль" placeholder="Пошук…" value="${waveEscape(query)}"><select id="wave-account" class="select" aria-label="Рахунок"><option value="">Усі рахунки</option>${data.accounts.map(a=>`<option value="${waveEscape(a.id)}" ${a.id===account?'selected':''}>${waveEscape(waveAccountName(a))}</option>`).join('')}</select>${account||query?'<button class="link" data-action="clearWaveFilters">Скинути фільтри</button>':''}</div></details></div><div class="wave-list">${body||(unknown?'':'<p class="empty-inline">Нічого не знайдено.</p>')}</div>${count>limit?'<button class="link load-more" data-action="moreWaves">Показати ще</button>':''}${unknown}${status==='hypothesis'&&data.counts.omittedCandidates?'<p class="quiet">Пошук варіантів обмежений; деталі — у джерелах.</p>':''}`;
}
function waveEntryEvidence(e,context){
 const a=context.accounts.get(e.accountId);
 return `<article class="wave-evidence"><div><h3>${e.pending?'Непроведене спостереження':e.direction==='credit'?'Зараховано':'Списано'} · ${waveEscape(waveProvider(a?.provider))}</h3><b data-private>${waveEscape(waveMoney(e.amountMinor,e.currency))}</b></div><small>${waveEscape(a?.name)} · ${waveDate(e.date)}${e.inPeriod?'':' · поза вибраним періодом'}</small>${e.description?`<p class="wave-source-description">${waveEscape(e.description)}</p>`:''}${e.missing?`<p class="wave-warning">${waveEscape(e.missing)}</p>`:''}${e.ownerMoney?`<p>Підтверджено тобою: <span data-private>${waveEscape(waveMoney(e.ownerMoney.sentMinor,e.ownerMoney.currency))} → ${waveEscape(waveMoney(e.ownerMoney.receivedMinor,e.ownerMoney.currency))}</span></p>`:''}</article>`;
}
function waveEntrySource(e,context){
 const a=context.accounts.get(e.accountId);
 return `<div class="wave-source"><strong>${waveEscape(waveAccountName(a))} · ${waveDate(e.date)}</strong>${e.currency!=='EUR'?`<p>Оцінка EUR: <span data-private>${waveEscape(waveMoney(e.reportMinor,'EUR'))}</span></p>`:''}${e.sourceMoney?`<p>Сума за джерелом: <span data-private>${waveEscape(waveMoney(e.sourceMoney.minor,e.sourceMoney.currency))}</span></p>`:''}${e.sourceConflict?'<p class="wave-warning">Конфлікт суми чи валюти. Припущення вимкнено.</p>':''}<p>${e.sources.length?e.sources.map(s=>`${waveEscape(s.parser)} · рядок ${s.row}${s.reference?' · '+waveEscape(s.reference):''}${s.id?'<small class="subline display-block">Запис: '+waveEscape(s.id)+'</small>':''}${s.sha256?'<small class="subline display-block">SHA-256: '+waveEscape(s.sha256)+'</small>':''}`).join('; '):a?.type==='cash'?'Обліковий запис готівки, без окремої виписки':'Джерело не прив’язано'}</p></div>`;
}
function waveFundingEvidence(route,data,context){
 if(!route.sourceCandidates?.length)return '';
 return `<div class="wave-funding"><h3>Можливе джерело обміну</h3><p class="quiet">Дохід у валюті продажу, той самий банк і ФОП. Вихідного списання немає; конкретне надходження не розподіляємо.</p>${route.sourceCandidates.map(c=>{
  const homes=waveGroups(data).filter(w=>w.entryIds.some(id=>c.entryIds.includes(id)));
  return `<p>${waveEscape(waveAccountName(context.accounts.get(c.accountId)))} · надходження за ${c.days} дн. до продажу</p>${homes.map(w=>`<button class="link" type="button" data-wave="${waveEscape(w.id)}">Показати хвилю надходження</button>`).join('')}`;
 }).join('')}${route.sourceCandidates.length>1?'<p class="wave-warning">Кілька можливих рахунків. Жоден не обраний.</p>':''}</div>`;
}
/** A folded ×N diagram link resolves to its member routes; ids stay stable for Back/Forward. */
function waveFold(data,id,context){
 if(!String(id).startsWith('fold:'))return null;
 for(const wave of waveGroups(data)){
  if(!id.startsWith(`fold:${wave.id}|`))continue;
  const routes=wave.routeIds.map(r=>data.routes.find(x=>x.id===r)).filter(Boolean),link=waveDiagramModel(wave,routes,context).links.find(l=>l.id===id);
  if(link)return {wave,link};
 }
 return null;
}
export function renderWaveDetail(data,id,options={}){
 if(data?.flow){const detail=renderFlowDetail(data,id);if(detail)return detail;}
 const wave=waveGroups(data).find(w=>w.id===id);if(wave?.routeIds.length>1)return waveGroupDetail(wave,data,waveContext(data),options);
 const fold=data?waveFold(data,id,waveContext(data)):null;
 if(fold){const context=waveContext(data);return `<div class="wave-detail"><button type="button" class="link wave-home" data-wave="${waveEscape(fold.wave.id)}">Уся хвиля · ${waveTransferCount(fold.wave.routeIds.length)}</button><p class="quiet">${waveInterval({from:fold.link.date,to:fold.link.last})}</p><div class="wave-list">${fold.link.routes.map(r=>waveRouteCard(r,context)).join('')}</div></div>`;}
 const route=data?.routes.find(r=>r.id===id);if(!route)return '<p class="empty">Рух недоступний у цьому періоді.</p>';
 const context=waveContext(data),home=data.flow?null:waveGroups(data).find(w=>w.routeIds.includes(route.id)),rows=waveRows(route,context),pending=rows.some(e=>e.pending),alternatives=data.routes.filter(r=>r.status==='hypothesis'&&r.id!==id&&r.entryIds.some(e=>route.entryIds.includes(e)));
 const explanation=route.status==='hypothesis'?`<ul>${route.reasons.map(r=>`<li>${waveReasons[r]??waveEscape(r)}</li>`).join('')}</ul><p>Різниця дат: ${route.days} дн. Різниця сум${route.estimated?' за оцінкою EUR':''}: <span data-private>${waveEscape(waveMoney(route.differenceMinor,route.comparisonCurrency))}</span>.</p><p>Припущення, не підтвердження. Облік не змінюється.</p>`:route.evidence?`<p>${waveEscape(waveEvidence[route.evidence]??route.evidence)}</p>`:'';
 return `<div class="wave-detail">${home&&home.routeIds.length>1?`<button type="button" class="link wave-home" data-wave="${waveEscape(home.id)}">Уся хвиля · ${waveTransferCount(home.routeIds.length)}</button>`:''}${waveUnknown(route,context)&&route.status!=='hypothesis'?`<p class="wave-warning">${waveUnknown(route,context)}</p>`:''}${route.status==='hypothesis'?`<p class="wave-warning">Можливий зв’язок${route.via?` ${route.via==='cash'?'через готівку':'через посередника'}`:''}</p>`:''}${rows.some(e=>e.sourceConflict)?'<p class="wave-warning">Є конфлікт даних джерела.</p>':''}${pending?'<p class="quiet">Без підтвердженої дати. Не входить до проведених зарахувань.</p>':''}${rows.map(e=>waveEntryEvidence(e,context)).join('')}${route.costs.map(c=>`<p class="wave-cost">${waveEscape(waveCosts[c.method]??c.method)}${c.date?' · '+waveDate(c.date):''}: <span data-private>${waveEscape(waveMoney(c.minor,c.currency))}</span></p>`).join('')}<details class="wave-sources"><summary>Джерела й розрахунок</summary>${explanation}${rows.length>2&&!route.reasons.includes('split_native_amount')?'<p>Кілька записів одного руху; розподіл між окремими сторонами невідомий.</p>':''}${route.fx?`<p>Обмін за джерелом: <span data-private>${waveEscape(waveMoney(route.fx.soldMinor,route.fx.soldCurrency))} → ${waveEscape(waveMoney(route.fx.receivedMinor,route.fx.receivedCurrency))}</span></p>`:''}${route.fxBenchmark?`<p>FX-оцінка: ${waveEscape(route.fxBenchmark.source)} · курс опубліковано ${waveDate(route.fxBenchmark.publicationDate)}, оцінка на ${waveDate(route.fxBenchmark.onDate)}. Від’ємна різниця означає вигоду відносно офіційного курсу.</p>`:''}${rows.map(e=>waveEntrySource(e,context)).join('')}</details>${alternatives.length?`<h3>Можливі зв’язки</h3>${alternatives.slice(0,8).map(r=>waveRouteCard(r,context)).join('')}${alternatives.length>8?'<p class="quiet">Інші варіанти — у фільтрі «Можливі зв’язки».</p>':''}`:''}${waveFundingEvidence(route,data,context)}${home?waveRelated(home,data,context):''}</div>`;
}
export function renderCashWaveDetail(data,id){
 const c=[...(data?.cash??[]),...(data?.contextCash??[])].find(c=>c.id===id);if(!c)return '<p class="empty">Спостереження недоступне.</p>';
 const context=waveContext(data),line=(name,minor)=>`<div class="line"><span>${name}</span><b data-private>${waveEscape(waveMoney(minor,c.currency))}</b></div>`;
 const sourceIds=[...new Set([...c.entryIds,...c.suggestions.flatMap(s=>s.entryIds)])],related=waveGroups(data).filter(w=>w.entryIds.some(id=>sourceIds.includes(id)));
 return `<div class="wave-detail"><p class="quiet">${waveEscape(c.name)} · ${c.from?waveDate(c.from)+' — ':''}${waveDate(c.to)}</p>${c.spansMonths?'<p class="wave-warning">Зміна за весь інтервал: є пропущені місяці.</p>':''}${c.approximate?'<p class="wave-warning">Залишки Savings округлені. Різниця орієнтовна; точні збіги не визначаються.</p>':''}${c.conflict?'<p class="wave-warning">Конфлікт джерел. Розрахунок недоступний.</p>':''}${!c.from?'<p class="quiet">Попередній залишок невідомий.</p>':''}${line('Було',c.startMinor)}${line('Стало',c.endMinor)}${line(c.approximate?'Орієнтовна зміна':'Зміна',c.changeMinor)}${line(c.approximate?'Орієнтовна різниця':'Не пояснено',c.residualMinor)}${c.suggestions.length?`<h3>${c.residualMinor!==null&&BigInt(c.residualMinor)<0n?'Можливі зарахування':'Можливі джерела'}</h3>${c.suggestions.map((s,i)=>`<section class="wave-cash-suggestion">${c.suggestions.length>1?`<h4>Варіант ${i+1}</h4>`:''}${s.estimated?'<p class="wave-warning">За оцінкою EUR</p>':''}${s.entryIds.map(id=>waveEntryEvidence(context.entries.get(id),context)).join('')}${s.entryIds.length>1?line('Разом',s.amountMinor):''}${BigInt(s.differenceMinor)!==0n?line('Ще не пояснено',s.differenceMinor):''}</section>`).join('')}`:c.residualMinor!==null&&BigInt(c.residualMinor)!==0n?(c.approximate?'<p class="quiet">Округлені залишки не визначають точне джерело.</p>':'<p class="quiet">Джерело не встановлено.</p>'):''}<details class="wave-sources"><summary>Джерела й розрахунок</summary>${line('Записані рухи готівки',c.recordedMinor)}${line('Внесені витрати',c.expensesMinor)}<p>Зміна − записані рухи + внесені витрати = непояснена чиста зміна.</p><p>Місячний залишок не доводить надходження; день передачі готівки невідомий.</p>${c.observations.map(o=>`<p>${waveEscape(o.period)} · ${o.sources.map(s=>`${waveEscape(s.sheet)}!${waveEscape(s.address)}`).join(', ')||'Місячне спостереження'} · <span data-private>${waveEscape(waveMoney(o.amountMinor,o.currency))}</span></p>`).join('')}${sourceIds.map(id=>waveEntrySource(context.entries.get(id),context)).join('')}${c.entryIds.length?`<h4>Відомі рухи</h4>${c.entryIds.map(id=>waveEntryEvidence(context.entries.get(id),context)).join('')}`:''}${c.candidatesTruncated?'<p>Перевірено поєднання до трьох із 24 кандидатів.</p>':''}</details>${related.length?`<h3>Пов’язані хвилі</h3>${related.map(w=>waveGroupCard(w,data,context)).join('')}`:''}</div>`;
}
