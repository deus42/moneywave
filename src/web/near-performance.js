const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=date=>Date.parse(date.slice(0,10)+'T00:00:00Z');
const units=(q,digits=2)=>q==null?'—':`${Number(q).toLocaleString('uk-UA',{maximumFractionDigits:digits})} NEAR`;
// Label quantities: two decimals, more for receipts below one NEAR so none reads as +0.
const compact=q=>Number(q).toLocaleString('uk-UA',{maximumFractionDigits:Math.abs(Number(q))<1?4:2});
const formatRate=(p,currency='EUR')=>p==null?'—':`${currency==='USDT'?'':'€'}${Number(p).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:4})}${currency==='USDT'?' USDT':''} / NEAR`;
const quoteMoney=v=>v==null?'—':`${(Number(v)/100).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})} USDT`;
// Axis numbers carry no unit: the axis names it. 4 000, 12,5k, 1,2M; small staking values keep decimals.
const axisNumber=v=>{const a=Math.abs(v),[n,suffix,digits]=a>=1e6?[a/1e6,'M',1]:a>=1e4?[a/1e3,'k',1]:[a,'',a<10?2:0];return `${v<0?'−':''}${n.toLocaleString('uk-UA',{maximumFractionDigits:digits})}${suffix}`;};
const colors={value:'#6d5bd0',quantity:'#287f91',purchase:'#b45309',cost:'#81938f',gain:'#087d68',loss:'#be635d',parity:'#466aa8'};
const locale={time:{month:['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'],monthAbbr:['Січ','Лют','Бер','Кві','Тра','Чер','Лип','Сер','Вер','Жов','Лис','Гру'],dayOfWeek:['Неділя','Понеділок','Вівторок','Середа','Четвер','Пʼятниця','Субота'],dayOfWeekAbbr:['нд','пн','вт','ср','чт','пт','сб']}};
export function nearPerformanceHtml(data,{money,date,benchmark=null,quote=null}){
 data=data?.usdt??data;if(!data?.latest)return '';
 if(data.currency==='USDT')money=quoteMoney;const rate=p=>formatRate(p,data.currency);
 const p=data.latest,amount=v=>v==null?'—':money(v,2);
 // Headline figures: the currency is named once in the subtitle; whole units, prices with two decimals.
 const usdt=data.currency==='USDT',number=v=>(Math.abs(Number(v))/100).toLocaleString('uk-UA',{maximumFractionDigits:0});
 const whole=v=>v==null?'—':`${BigInt(v)<0n?'−':''}${usdt?`${number(v)} USDT`:`€${number(v)}`}`,signedWhole=v=>v==null?'—':`${BigInt(v)>0n?'+':''}${whole(v)}`;
 const price=v=>v==null?'—':`${usdt?'':'€'}${Number(v).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})}${usdt?' USDT':''}`,held=q=>q==null?'—':`${Number(q).toLocaleString('uk-UA',{maximumFractionDigits:0})} NEAR`;
 // The same-flow S&P 500 alternative is compared in USDT only; its line lives on the capital chart.
 const parity=data.currency==='USDT'?benchmark?.points?.find(b=>b.date===p.date):null,parityMarks=data.currency==='USDT'&&!!benchmark?.crossings;
 // «зараз» is the owner-refreshed quote of today; without one the last close is named by its date.
 const current=quote?(usdt?quote.nearUsdt:quote.eurPerNear):null;
 const now=current?`<small data-private title="Binance · ${esc(date(quote.capturedAt))} ${esc(quote.capturedAt.slice(11,16))} UTC">зараз ${esc(price(current))}</small>`:`<small data-private>${esc(date(p.date))}: ${esc(price(p.priceQuote??p.priceEur))}</small>`;
 return `<section class="invest-card near-performance" aria-labelledby="near-performance-title"><div class="invest-card-head"><div class="invest-card-title"><h2 id="near-performance-title">NEAR · результат</h2><span>Оцінка · ${esc(date(p.date))}</span></div></div>
 <div class="near-metrics${parity?.parityQuote?' near-metrics-5':''}"><div title="Усі входи NEAR мінус усі виходи, за середньою ціною дня"><span>Вкладено</span><strong data-private>${esc(whole(p.netCostMinor))}</strong><small data-private>куплено ${esc(whole(p.purchaseCostMinor))}</small></div><div><span>Вартість</span><strong data-private>${esc(whole(p.valueMinor))}</strong><small data-private>${esc(held(p.quantity))}</small></div><div><span>Результат</span><strong class="${p.profitMinor!=null&&BigInt(p.profitMinor)<0n?'near-loss':'near-gain'}" data-private>${esc(signedWhole(p.profitMinor))}</strong></div><div><span>Break-even</span><strong data-private>${esc(p.recovered?'Капітал повернуто':price(p.breakEvenQuote??p.breakEvenEur))}</strong>${now}</div>${parity?.parityQuote?`<div><span>= S&P 500</span><strong data-private>${esc(price(parity.parityQuote))}</strong></div>`:''}</div>
 <div class="near-legend near-chart-legend"><div class="near-legend-group"><b class="near-unit">${usdt?'USDT':'EUR'}</b><span><i class="near-dot-value"></i>Вартість NEAR</span><span><i class="near-dot-cost"></i>Вкладено, нетто</span><span><i class="near-key-profit"></i>Профіт</span><span><i class="near-key-even"></i>Break-even</span>${parityMarks?'<span><i class="near-key-parity"></i>= S&P 500</span>':''}</div><div class="near-legend-group"><b class="near-unit near-unit-native">NEAR</b><span><i class="near-dot-quantity"></i>У позиції</span><span><i class="near-key-purchase"></i>Покупки · +NEAR</span><span><i class="near-key-rewards"></i>Стейкінг</span></div></div>
 <div class="near-chart" data-near-chart tabindex="0" role="group" aria-label="NEAR: вартість, вкладення, профіт, кількість, покупки і стейкінг на одному графіку; стрілки перемикають дати"></div>
 <p class="near-quantity-note">У позиції — гаманець, стейкінг і wrapped NEAR.${p.rewardQuantity!=null?` Ріст від стейкінгу: <span data-private>+${esc(units(p.rewardQuantity))}</span>, <span data-private>${esc(whole(p.rewardValueMinor))}</span> за курсами нарахувань.`:''}</p>
 <p class="near-chart-empty" hidden>У цьому періоді немає завершених днів історії NEAR.</p><p class="near-live sr-only" aria-live="polite"></p>
 <details class="invest-source-detail near-method"><summary>Покупки й розрахунок <span aria-hidden="true">+</span></summary><div class="invest-source-body"><p>Покупки та всі вихідні рухи оцінено за середньозваженою ціною дня (UTC). Це ринкова оцінка, а не підтверджені ціни виконання. Вкладено, нетто = усі входи − усі виходи NEAR; профіт = вартість NEAR − вкладено, нетто. Стейкінг уже входить у вартість, повторно не додається.</p><p>Тільки NEAR у гаманці, стейкінгу та wrapped NEAR. Інші токени й LP не входять. Виведення, обміни й контрактні рухи враховані за ринковою вартістю. Ромби позначають дні рівності або інтервали перетину; точний час усередині дня невідомий.</p>
 ${parityMarks?'<p>= S&P 500: ціна NEAR у USDT, за якої NEAR коштував би стільки ж, скільки CSPX (накопичувальний) з тими самими оціненими входами й виходами від початку, дробовими паями та реінвестованими дивідендами. У вихідні операція чекає торгового дня; без комісій і особистих податків; інші криптоактиви не входять. Ромби позначають дні рівності; лінія S&P 500 — на графіку капіталу.</p>':''}
 <dl class="invest-source-metrics"><div><dt>Усі входи · оцінка</dt><dd data-private>${esc(amount(p.inflowMinor))}</dd></div><div><dt>Усі виходи · оцінка</dt><dd data-private>${esc(amount(p.outflowMinor))}</dd></div><div><dt>Вкладено, нетто</dt><dd data-private>${esc(amount(p.netCostMinor))}</dd></div></dl>
 ${!data.coverage.nativeReconciled?`<p>Залишок леджера має незвірену різницю${data.coverage.nativeResidual!==null?` <span data-private>${esc(units(data.coverage.nativeResidual))}</span>`:''}; результат орієнтовний.</p>`:''}${!p.stakingComplete?'<p>На цю дату є прогалина в історії стейкінгу.</p>':''}${data.coverage.missingFlows?'<p>Бракує денних цін рухів; повний профіт і break-even недоступні.</p>':''}${data.coverage.unclassifiedInflows?'<p>Є входи без підтвердження покупки; вони враховані в рухах, але не в сумі покупок.</p>':''}
 <div class="table-wrap"><table class="data near-purchases"><thead><tr><th>Зарахування</th><th>Кількість</th><th>Курс дня, ${esc(data.currency??'EUR')}</th><th>Купівля · оцінка</th></tr></thead><tbody>${data.purchases.map(p=>`<tr><td>${esc(date(p.at))}<small>${esc(p.at.slice(11,16))} UTC</small></td><td data-private>${esc(units(p.quantity,8))}</td><td data-private>${esc(rate(p.priceQuote??p.priceEur))}</td><td data-private>${esc(amount(p.costMinor))}</td></tr>`).join('')}</tbody></table></div></div></details></section>`;
}

/** Places every label without overlap and inside the plot: the free spot closest to its marker, preferring
    steps above it, then sideways shifts, then spots below. Items are anchors {x,y,w,h} in pixels; returns top-left corners. */
export function placePurchaseLabels(items,bounds,{gap=9,step=3,shift=12,reach=240}={}){
 const placed=[],out=new Array(items.length);
 const free=r=>placed.every(p=>r.left>=p.left+p.w+step||p.left>=r.left+r.w+step||r.top>=p.top+p.h+step/2||p.top>=r.top+r.h+step/2);
 for(const i of items.map((_,i)=>i).sort((a,b)=>items[a].x-items[b].x||a-b)){
  const it=items[i],home=it.x-it.w/2,candidates=[];
  for(let dx=0;dx<=reach;dx+=shift)for(const sign of dx?[1,-1]:[1]){
   const left=Math.min(Math.max(home+sign*dx,bounds.left),bounds.right-it.w);
   for(let k=0;;k++){const top=it.y-gap-it.h-k*(it.h+step);if(top<bounds.top)break;candidates.push({left,top,cost:k*(it.h+step)+dx*1.4});}
   for(let k=0;;k++){const top=it.y+gap+k*(it.h+step);if(top+it.h>bounds.bottom)break;candidates.push({left,top,cost:28+k*(it.h+step)+dx*1.4});}
  }
  candidates.sort((a,b)=>a.cost-b.cost);
  const spot=candidates.find(c=>free({left:c.left,top:c.top,w:it.w,h:it.h}))??{left:Math.min(Math.max(home,bounds.left),bounds.right-it.w),top:Math.max(bounds.top,it.y-gap-it.h)};
  placed.push({left:spot.left,top:spot.top,w:it.w,h:it.h});out[i]={x:spot.left,y:spot.top};
 }
 return out;
}
let measure=null;
const labelFont='600 10px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
function labelWidth(text){
 measure??=globalThis.document?.createElement('canvas').getContext('2d')??false;
 if(!measure)return text.length*6.2+8;
 measure.font=labelFont;return Math.ceil(measure.measureText(text).width)+8;
}
function visiblePurchases(data){
 const days=new Set(data.points.map(p=>p.date));
 return data.purchases.filter(p=>days.has(p.at.slice(0,10)));
}
export function nearPointText(p,{money,date,masked=false,purchases=[],currency='EUR'}){
 if(currency==='USDT')money=quoteMoney;const rate=p=>formatRate(p,currency);
 const amount=v=>v==null?'—':masked?'****':money(v,2);
 const q=v=>masked?'****':units(v,8),price=v=>masked?'****':rate(v);
 return `${date(p.date)}; У позиції ${q(p.quantity)}; Куплено, накопичено ${q(p.purchasedQuantity)}; Вартість NEAR ${amount(p.valueMinor)}; Вкладено, нетто ${amount(p.netCostMinor)}; Профіт ${amount(p.profitMinor)}; Стейкінг ${q(p.rewardQuantity)}; Break-even ${price(p.breakEvenQuote??p.breakEvenEur)}${purchases.filter(b=>b.at.slice(0,10)===p.date).map(b=>`; Купівля ${b.at.slice(11,16)} UTC: ${q(b.quantity)}; Курс дня ${price(b.priceQuote??b.priceEur)}; Оцінка покупки ${amount(b.costMinor)}`).join('')}`;
}
/** One chart. Money on the left axis: NEAR value against net invested, the gain/loss fill between them (the profit),
    break-even and `= S&P 500` marks. Token units on the right axis, in one colour: NEAR held with a marker per purchase,
    and staking growth as a dotted line. Values and identities are computed on the server; only chart coordinates use floating point. */
export function nearChartOption(data,{money,date,masked=false,narrow=false,selectedPurchase=null,zoom={start:0,end:100},onPoint=()=>{}}){
 if(data.currency==='USDT')money=quoteMoney;const rate=p=>formatRate(p,data.currency);
 const points=data.points,times=points.map(p=>time(p.date)),native={yAxisIndex:1};
 const amount=v=>v==null?'—':masked?'****':money(v,2),q=v=>masked?'****':units(v,8);
 const row=(label,value)=>`<div class="capital-tip-row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
 const purchaseDetails=p=>`<div class="capital-tip-date">Купівля · ${esc(date(p.at))} · ${esc(p.at.slice(11,16))} UTC</div>${row('Куплено NEAR',masked?'****':`+${q(p.quantity)}`)}${row('Курс дня',masked?'****':rate(p.priceQuote??p.priceEur))}${row('Оцінка покупки',amount(p.costMinor))}`;
 const line=(id,name,values,color,extra={})=>({id,name,type:'line',data:values,showSymbol:false,smooth:false,connectNulls:false,lineStyle:{width:2,color},itemStyle:{color},emphasis:{disabled:true},...extra});
 const values=(field,tokens=false)=>points.map((p,i)=>[times[i],p[field]==null?null:Number(p[field])/(tokens?1:100)]);
 const byDay=new Map(points.map(p=>[p.date,p])),purchases=visiblePurchases(data),selected=purchases.find(p=>p.id===selectedPurchase);
 // The value line comes first: the zoom slider draws its outline.
 const series=[line('value','Вартість NEAR',values('valueMinor'),colors.value,{z:4}),line('cost','Вкладено, нетто',values('netCostMinor'),colors.cost,{lineStyle:{width:1.5,color:colors.cost,type:'dashed'},z:3})];
 // The profit is the gap between value and net invested: polygons between the two actual curves, split at each
 // sign change so the colour never bleeds over a crossing. Each band is anchored at its own first vertex, so the
 // fill never stretches the money scale towards zero.
 const bands=[];
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i];if([a.valueMinor,a.netCostMinor,b.valueMinor,b.netCostMinor].some(v=>v==null)||times[i]-times[i-1]!==86400000)continue;
  const av=Number(a.valueMinor)/100,ac=Number(a.netCostMinor)/100,bv=Number(b.valueMinor)/100,bc=Number(b.netCostMinor)/100,da=av-ac,db=bv-bc;
  if(da*db<0){const fraction=da/(da-db),x=times[i-1]+fraction*(times[i]-times[i-1]),y=ac+fraction*(bc-ac);bands.push({points:[[times[i-1],ac],[times[i-1],av],[x,y]],gain:da>0},{points:[[x,y],[times[i],bv],[times[i],bc]],gain:db>0});}
  else bands.push({points:[[times[i-1],ac],[times[i-1],av],[times[i],bv],[times[i],bc]],gain:da+db>=0});
 }
 series.push({id:'difference-area',type:'custom',silent:true,encode:{x:0,y:1},data:bands.map((b,i)=>[...b.points[0],i]),renderItem:(_params,api)=>{const b=bands[api.value(2)];return {type:'polygon',shape:{points:b.points.map(p=>api.coord(p))},style:{fill:b.gain?colors.gain:colors.loss,opacity:.13}};},z:1});
 // Crossing marks carry the NEAR/USDT price of the event: net cost or the S&P 500 alternative per held NEAR that day.
 const mark=(id,name,color,list,price)=>({id,name,type:'scatter',symbol:'diamond',symbolSize:9,z:5,itemStyle:{color:'#fff',borderColor:color,borderWidth:1.6},
  data:list.filter(c=>byDay.has(c.to)&&byDay.has(c.from)).map(c=>({value:[time(c.to),byDay.get(c.to).valueMinor==null?null:Number(byDay.get(c.to).valueMinor)/100],crossing:c})),
  tooltip:{trigger:'item',formatter:p=>{const c=p.data.crossing;return `<div class="capital-tip-date">${esc(name)} · ${esc(date(c.from))}${c.kind==='interval'?` — ${esc(date(c.to))}`:''}</div>${row('Ціна NEAR',masked?'****':rate(price(c)))}`;}}});
 series.push(mark('break-even','Break-even',colors.gain,data.crossings,c=>byDay.get(c.to).breakEvenQuote??byDay.get(c.to).breakEvenEur));
 if(data.parity)series.push(mark('parity','= S&P 500',colors.parity,data.parity,c=>c.priceQuote));
 // Token units: held NEAR steps up at each purchase; one marker per receipt, same-day receipts side by side.
 const offsets=new Map();
 const markers={id:'purchases',name:'Покупки',type:'scatter',...native,symbolSize:12,z:6,itemStyle:{color:colors.purchase,opacity:1,borderColor:'#fff',borderWidth:2},
  emphasis:{scale:1.5,itemStyle:{borderColor:colors.purchase,borderWidth:3}},
  label:{show:false,formatter:p=>masked?'****':'+'+compact(p.data.purchase.quantity)},
  data:purchases.map(p=>{const day=p.at.slice(0,10),index=offsets.get(day)??0;offsets.set(day,index+1);const held=byDay.get(day);return {value:[time(day),held.quantity==null?null:Number(held.quantity)],purchase:p,symbolOffset:[index*13,0]};}),
  tooltip:{trigger:'item',formatter:params=>{const p=params.data.purchase;return purchaseDetails(p)+row('У позиції · кінець дня',q(byDay.get(p.at.slice(0,10)).quantity));}}};
 series.push(line('rewards','Стейкінг',values('rewardQuantity',true),colors.quantity,{...native,lineStyle:{width:1.6,color:colors.quantity,type:[2,3]},z:2}),
  line('quantity','У позиції',values('quantity',true),colors.quantity,{...native,step:'end',lineStyle:{width:1.6,color:colors.quantity},z:3}),markers);
 // Every receipt keeps its own label: laid out once per render from the markers' pixel positions.
 const labels=markers.data.map(m=>({value:m.value,shift:m.symbolOffset[0],text:markers.label.formatter({data:m})}));
 series.push({id:'purchase-labels',type:'custom',...native,silent:true,z:7,clip:false,encode:{x:0,y:1},data:labels.map((l,i)=>[l.value[0],l.value[1],i]),renderItem:(params,api)=>{
  const c=params.context,grid=params.coordSys;
  if(!c.layout){
   const bounds={left:grid.x,right:grid.x+grid.width,top:grid.y,bottom:grid.y+grid.height};
   const anchors=labels.map(l=>{const [x,y]=l.value[1]==null?[NaN,NaN]:api.coord(l.value);return {x:x+l.shift,y,w:labelWidth(l.text),h:17};});
   const shown=anchors.map((a,i)=>i).filter(i=>Number.isFinite(anchors[i].x)&&anchors[i].x>=bounds.left-1&&anchors[i].x<=bounds.right+1);
   const spots=placePurchaseLabels(shown.map(i=>anchors[i]),bounds);
   c.layout=new Map(shown.map((i,n)=>[i,{...anchors[i],...{left:spots[n].x,top:spots[n].y}}]));
  }
  const a=c.layout.get(api.value(2));if(!a)return null;
  const above=a.top+a.h<=a.y,tipX=Math.min(Math.max(a.x,a.left+4),a.left+a.w-4),tipY=above?a.top+a.h:a.top,near=Math.abs(tipY-a.y)<=12&&Math.abs(tipX-a.x)<2;
  return {type:'group',children:[
   // Leaders stay beneath every label of the series.
   ...(near?[]:[{type:'line',z2:0,shape:{x1:a.x,y1:a.y+(above?-5:5),x2:tipX,y2:tipY},style:{stroke:'#dcb48f',lineWidth:1}}]),
   {type:'rect',z2:10,shape:{x:a.left,y:a.top,width:a.w,height:a.h,r:3},style:{fill:'#fffaf3',stroke:'#f0dcc5',lineWidth:1}},
   {type:'text',z2:11,style:{text:labels[api.value(2)].text,x:a.left+a.w/2,y:a.top+a.h/2+.5,fill:colors.purchase,font:labelFont,align:'center',verticalAlign:'middle'}}]};
 }});
 if(selected){
  const point=markers.data.find(p=>p.purchase.id===selectedPurchase);
  // The selected pin sits at the actual date/holding, even when same-day dots are offset; its day runs down the chart.
  markers.markLine={silent:true,symbol:'none',lineStyle:{color:colors.purchase,width:1.5,type:'dashed'},label:{show:true,formatter:()=>date(selected.at),position:'insideEndTop',fontSize:10,color:colors.purchase},data:[{xAxis:time(selected.at)}]};
  series.push({id:'selected-purchase',type:'scatter',...native,data:[{...point,symbolOffset:[0,0]}],symbol:'pin',symbolSize:38,z:10,itemStyle:{color:colors.purchase,opacity:1,borderColor:'#fff',borderWidth:2},label:{show:true,formatter:()=> '+',color:'#fff',fontSize:12,fontWeight:700},tooltip:{...markers.tooltip,position:(pos,_params,_dom,rect,size)=>{
   const anchor=rect??{x:pos[0],y:pos[1],width:0},[width,height]=size.contentSize,[viewWidth,viewHeight]=size.viewSize;
   const right=anchor.x+anchor.width+14,x=right+width<=viewWidth?right:anchor.x-width-14;
   return [Math.max(0,x),Math.max(0,Math.min(anchor.y,viewHeight-height))];
  }}});
 }
 const lines=new Set(['value','cost','quantity','rewards']),side=narrow?38:50,axisLabel=color=>({fontSize:10,color,formatter:v=>masked?'****':axisNumber(v)});
 return {animation:false,useUTC:true,grid:{left:side,right:side,top:30,bottom:64},textStyle:{fontFamily:'-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',color:'#56696a'},
  dataZoom:[{id:'near-zoom',type:'slider',xAxisIndex:0,filterMode:'none',start:zoom.start,end:zoom.end,left:side,right:side,bottom:6,height:20,showDetail:false,brushSelect:false,borderColor:'#dce5df',fillerColor:'rgba(109,91,208,.1)',dataBackground:{lineStyle:{color:colors.value,opacity:.6},areaStyle:{color:colors.value,opacity:.07}}}],
  // One readout per date: money first, then token units and that day's purchases.
  tooltip:{trigger:'axis',triggerOn:'mousemove|click',confine:true,transitionDuration:0,className:'capital-chart-tip',backgroundColor:'#fff',borderColor:'#dbe5df',padding:[10,12],textStyle:{color:'#193d40',fontSize:12},axisPointer:{type:'line',lineStyle:{color:'#a9bab6',width:1}},formatter:params=>{
   const entries=Array.isArray(params)?params:[params],entry=entries.find(p=>lines.has(p.seriesId)),index=entry?.dataIndex;if(index==null||!points[index])return '';
   onPoint(index);const p=points[index];
   return `<div class="capital-tip-date">${esc(date(p.date))}</div>${row('Ціна NEAR',masked?'****':rate(p.priceQuote??p.priceEur))}${row('Вартість NEAR',amount(p.valueMinor))}${row('Профіт',amount(p.profitMinor))}${row('У позиції',q(p.quantity))}${p.rewardQuantity!=null?row('Стейкінг',q(p.rewardQuantity)):''}${data.purchases.filter(b=>b.at.slice(0,10)===p.date).map(purchaseDetails).join('')}`;
  }},
  xAxis:{type:'time',min:times[0],max:times.at(-1),axisLine:{lineStyle:{color:'#dce5df'}},axisTick:{show:false},splitLine:{show:false},axisLabel:{hideOverlap:true,fontSize:11}},
  // Money on the left with its own range; token units on the right from zero, ticks aligned to the money grid.
  yAxis:[{type:'value',scale:true,splitNumber:4,name:data.currency==='USDT'?'USDT':'EUR',nameGap:12,nameTextStyle:{fontSize:10,color:'#6c7f80',align:'right'},axisLabel:axisLabel('#6c7f80'),splitLine:{lineStyle:{color:'#e3ebe6',type:'dashed'}}},
   {type:'value',min:0,alignTicks:true,name:'NEAR',nameGap:12,nameTextStyle:{fontSize:10,color:colors.quantity,align:'left'},axisLabel:axisLabel(colors.quantity),splitLine:{show:false}}],series};
}

let active=null;
export function mountNearPerformance(root,data,{range,money,date,benchmark=null}){
 if(active){active.resize.disconnect();active.privacy.disconnect();active.chart.dispose();active=null;}
 data=data?.usdt??data;
 if(data&&benchmark?.crossings&&data.currency==='USDT')data={...data,parity:benchmark.crossings};
 const host=root.querySelector('[data-near-chart]');if(!host||!data)return;
 const selected={...data,points:data.points.filter(p=>p.date>=range.from&&p.date<=range.to)},empty=root.querySelector('.near-chart-empty');
 if(!selected.points.length){host.hidden=true;empty.hidden=false;return;}
 if(!window.echarts){host.hidden=true;empty.hidden=false;empty.textContent='Графік недоступний.';return;}
 const chart=window.echarts.init(host,null,{renderer:'canvas',locale}),live=root.querySelector('.near-live');
 let selectedPurchase=null,index=selected.points.length-1,zoom={start:0,end:100},option=null;
 const masked=()=>document.body.classList.contains('amounts-hidden');
 const draw=()=>{option=nearChartOption(selected,{money,date,masked:masked(),narrow:host.clientWidth<520,selectedPurchase,zoom,onPoint:i=>index=i});chart.setOption(option,{notMerge:true});};
 const seriesIndex=id=>option.series.findIndex(s=>s.id===id);
 draw();
 chart.on('click',params=>{
  if(!['purchases','selected-purchase'].includes(params.seriesId)||!params.data?.purchase)return;
  const id=params.data.purchase.id;if(!visiblePurchases(selected).some(p=>p.id===id))return;
  selectedPurchase=id;draw();const pin=seriesIndex('selected-purchase');if(pin>=0)chart.dispatchAction({type:'showTip',seriesIndex:pin,dataIndex:0});
 });
 chart.on('datazoom',()=>{const current=chart.getOption().dataZoom?.[0];if(current)zoom={start:current.start,end:current.end};});
 const show=()=>{
  const first=time(selected.points[0].date),last=time(selected.points.at(-1).date),percent=last===first?0:(time(selected.points[index].date)-first)/(last-first)*100;
  if(percent<zoom.start||percent>zoom.end){zoom={start:0,end:100};chart.dispatchAction({type:'dataZoom',start:0,end:100});}
  // A day without a quote is still read through its token units.
  chart.dispatchAction({type:'showTip',seriesIndex:seriesIndex(selected.points[index].valueMinor!=null?'value':'quantity'),dataIndex:index});
  live.textContent=nearPointText(selected.points[index],{money,date,masked:masked(),purchases:selected.purchases,currency:selected.currency});
 };
 host.addEventListener('keydown',event=>{const step={ArrowLeft:-1,ArrowRight:1}[event.key];if(step!==undefined){index=Math.max(0,Math.min(selected.points.length-1,index+step));}else if(event.key==='Home')index=0;else if(event.key==='End')index=selected.points.length-1;else if(event.key==='Escape'){chart.dispatchAction({type:'hideTip'});return;}else return;event.preventDefault();show();});
 host.addEventListener('focus',()=>{if(host.matches(':focus-visible'))show();});host.addEventListener('blur',()=>chart.dispatchAction({type:'hideTip'}));
 const resize=new window.ResizeObserver(()=>{chart.resize();draw();});resize.observe(host);
 let hidden=masked();const privacy=new window.MutationObserver(()=>{if(hidden===masked())return;hidden=masked();live.textContent='';draw();});privacy.observe(document.body,{attributes:true,attributeFilter:['class']});active={chart,resize,privacy};
}
