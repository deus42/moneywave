const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=date=>Date.parse(date.slice(0,10)+'T00:00:00Z');
const units=q=>q==null?'—':`${Number(q).toLocaleString('uk-UA',{maximumFractionDigits:2})} NEAR`;
const rate=p=>p==null?'—':`€${Number(p).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:4})} / NEAR`;
const colors={value:'#6d5bd0',cost:'#81938f',gain:'#087d68',loss:'#be635d',rewards:'#9b76ca'};
const locale={time:{month:['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'],monthAbbr:['Січ','Лют','Бер','Кві','Тра','Чер','Лип','Сер','Вер','Жов','Лис','Гру'],dayOfWeek:['Неділя','Понеділок','Вівторок','Середа','Четвер','Пʼятниця','Субота'],dayOfWeekAbbr:['нд','пн','вт','ср','чт','пт','сб']}};
export function nearPerformanceHtml(data,{money,date}){
 if(!data?.latest)return '';
 const p=data.latest,amount=v=>v==null?'—':money(v,2),signed=v=>v==null?'—':`${BigInt(v)>0n?'+':''}${amount(v)}`;
 return `<section class="near-performance" aria-labelledby="near-performance-title"><div class="section-head"><h2 id="near-performance-title">NEAR · результат</h2><span class="invest-caption">Оцінка · на ${esc(date(p.date))}</span></div>
 <div class="near-metrics"><div><span>Куплено · за курсом дня</span><strong data-private>${esc(amount(p.purchaseCostMinor))}</strong><small data-private>${esc(units(p.purchasedQuantity))}</small></div><div><span>Вартість NEAR</span><strong data-private>${esc(amount(p.valueMinor))}</strong><small data-private>${esc(units(p.quantity))}</small></div><div><span>Прибуток / збиток</span><strong class="${p.profitMinor!=null&&BigInt(p.profitMinor)<0n?'near-loss':'near-gain'}" data-private>${esc(signed(p.profitMinor))}</strong><small>Після всіх рухів</small></div><div><span>Break-even</span><strong class="near-rate" data-private>${esc(p.recovered?'Капітал повернуто':rate(p.breakEvenEur))}</strong><small data-private>Курс: ${esc(rate(p.priceEur))}</small></div></div>
 <div class="near-legend"><span><i class="near-dot-value"></i>Вартість NEAR</span><span><i class="near-dot-cost"></i>Вкладено, нетто</span><span>● Покупки</span><span>◇ Break-even</span></div>
 <div class="near-chart" data-near-chart="value" tabindex="0" role="group" aria-label="Вартість NEAR і вкладення; стрілки перемикають дати"></div>
 <div class="near-subhead"><h3>Профіт</h3><strong data-private class="${p.profitMinor!=null&&BigInt(p.profitMinor)<0n?'near-loss':'near-gain'}">${esc(signed(p.profitMinor))}</strong></div>
 <div class="near-chart near-chart-small" data-near-chart="profit" tabindex="0" role="group" aria-label="Оцінений прибуток NEAR; стрілки перемикають дати"></div>
 <div class="near-subhead"><h3>Ріст від стейкінгу</h3><div><strong data-private>${esc(units(p.rewardQuantity))}</strong><small data-private>${esc(amount(p.rewardValueMinor))} · за курсами нарахувань</small></div></div>
 <div class="near-chart near-chart-small" data-near-chart="rewards" tabindex="0" role="group" aria-label="Накопичені винагороди NEAR; стрілки перемикають дати"></div>
 <p class="near-chart-empty" hidden>У цьому періоді немає завершених днів історії NEAR.</p><p class="near-live sr-only" aria-live="polite"></p>
 <details class="invest-source-detail near-method"><summary>Покупки й розрахунок <span aria-hidden="true">+</span></summary><div class="invest-source-body"><p>Покупки та всі вихідні рухи оцінено за середньозваженою ціною дня (UTC). Це ринкова оцінка, а не підтверджені ціни виконання. Вкладено, нетто = усі входи − усі виходи NEAR; профіт = вартість NEAR − вкладено, нетто. Стейкінг уже входить у вартість, повторно не додається.</p><p>Тільки NEAR у гаманці, стейкінгу та wrapped NEAR. Інші токени й LP не входять. Виведення, обміни й контрактні рухи враховані за ринковою вартістю. Ромби позначають дні рівності або інтервали перетину; точний час усередині дня невідомий.</p>
 <dl class="invest-source-metrics"><div><dt>Усі входи · оцінка</dt><dd data-private>${esc(amount(p.inflowMinor))}</dd></div><div><dt>Усі виходи · оцінка</dt><dd data-private>${esc(amount(p.outflowMinor))}</dd></div><div><dt>Вкладено, нетто</dt><dd data-private>${esc(amount(p.netCostMinor))}</dd></div></dl>
 ${!data.coverage.nativeReconciled?`<p>Залишок леджера має незвірену різницю${data.coverage.nativeResidual!==null?` <span data-private>${esc(units(data.coverage.nativeResidual))}</span>`:''}; результат орієнтовний.</p>`:''}${!p.stakingComplete?'<p>На цю дату є прогалина в історії стейкінгу.</p>':''}${data.coverage.missingFlows?'<p>Бракує денних цін рухів; повний профіт і break-even недоступні.</p>':''}${data.coverage.unclassifiedInflows?'<p>Є входи без підтвердження покупки; вони враховані в рухах, але не в сумі покупок.</p>':''}
 <div class="table-wrap"><table class="data near-purchases"><thead><tr><th>Зарахування</th><th>Кількість</th><th>Курс дня, EUR</th><th>Купівля · оцінка</th></tr></thead><tbody>${data.purchases.map(p=>`<tr><td>${esc(date(p.at))}<small>${esc(p.at.slice(11,16))} UTC</small></td><td data-private>${esc(units(p.quantity))}</td><td data-private>${esc(rate(p.priceEur))}</td><td data-private>${esc(amount(p.costMinor))}</td></tr>`).join('')}</tbody></table></div></div></details></section>`;
}

export function nearPointText(p,{money,date,masked=false}){
 const amount=v=>v==null?'—':masked?'****':money(v,2);
 return `${date(p.date)}; Вартість NEAR ${amount(p.valueMinor)}; Вкладено, нетто ${amount(p.netCostMinor)}; Профіт ${amount(p.profitMinor)}; Стейкінг ${masked?'****':units(p.rewardQuantity)}; Break-even ${masked?'****':rate(p.breakEvenEur)}`;
}
/** Values and identities are computed on the server. Only chart coordinates use floating point. */
export function nearChartOption(data,kind,{money,date,masked=false,narrow=false,onPoint=()=>{}}){
 const points=data.points,times=points.map(p=>time(p.date)),native=kind==='rewards';
 const amount=v=>v==null?'—':masked?'****':money(v,2),q=v=>masked?'****':units(v);
 const row=(label,value)=>`<div class="capital-tip-row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
 const line=(id,name,values,color,extra={})=>({id,name,type:'line',data:values,showSymbol:false,smooth:false,connectNulls:false,lineStyle:{width:2,color},itemStyle:{color},emphasis:{disabled:true},...extra});
 const values=field=>points.map((p,i)=>[times[i],p[field]==null?null:Number(p[field])/(native?1:100)]);
 const series=[];
 if(kind==='value'){
  // Positive and negative differences are polygons between the two actual curves.
  // Split at each sign change so the colour never bleeds over a crossing.
  const bands=[];
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i];if([a.valueMinor,a.netCostMinor,b.valueMinor,b.netCostMinor].some(v=>v==null)||times[i]-times[i-1]!==86400000)continue;
   const av=Number(a.valueMinor)/100,ac=Number(a.netCostMinor)/100,bv=Number(b.valueMinor)/100,bc=Number(b.netCostMinor)/100,da=av-ac,db=bv-bc;
   if(da*db<0){const fraction=da/(da-db),x=times[i-1]+fraction*(times[i]-times[i-1]),y=ac+fraction*(bc-ac);bands.push({points:[[times[i-1],ac],[times[i-1],av],[x,y]],gain:da>0},{points:[[x,y],[times[i],bv],[times[i],bc]],gain:db>0});}
   else bands.push({points:[[times[i-1],ac],[times[i-1],av],[times[i],bv],[times[i],bc]],gain:da+db>=0});
  }
  series.push({id:'difference-area',type:'custom',silent:true,data:bands.map((_,i)=>i),renderItem:(_params,api)=>{const b=bands[api.value(0)];return {type:'polygon',shape:{points:b.points.map(p=>api.coord(p))},style:{fill:b.gain?colors.gain:colors.loss,opacity:.13}};},z:1});
  series.push(line('value','Вартість NEAR',values('valueMinor'),colors.value,{z:4}),line('cost','Вкладено, нетто',values('netCostMinor'),colors.cost,{lineStyle:{width:1.5,color:colors.cost,type:'dashed'},z:3}));
  const byDay=new Map(points.map(p=>[p.date,p])),offsets=new Map();
  series.push({id:'purchases',name:'Покупки',type:'scatter',symbolSize:8,z:6,itemStyle:{color:colors.value,borderColor:'#fff',borderWidth:1.5},
   data:data.purchases.filter(p=>byDay.has(p.at.slice(0,10))).map(p=>{const day=p.at.slice(0,10),index=offsets.get(day)??0;offsets.set(day,index+1);return {value:[time(day),byDay.get(day).valueMinor==null?null:Number(byDay.get(day).valueMinor)/100],purchase:p,symbolOffset:[index*9,0]};}),
   tooltip:{trigger:'item',formatter:params=>{const p=params.data.purchase;return `<div class="capital-tip-date">Купівля · ${esc(date(p.at))} · ${esc(p.at.slice(11,16))} UTC</div>${row('NEAR',q(p.quantity))}${row('Курс дня',masked?'****':rate(p.priceEur))}${row('Оцінка покупки',amount(p.costMinor))}`;}}});
  series.push({id:'break-even',name:'Break-even',type:'scatter',symbol:'diamond',symbolSize:8,z:5,itemStyle:{color:'#fff',borderColor:colors.gain,borderWidth:1.5},data:data.crossings.filter(c=>byDay.has(c.to)&&byDay.has(c.from)).map(c=>({value:[time(c.to),Number(c.valueMinor)/100],crossing:c})),tooltip:{trigger:'item',formatter:p=>{const c=p.data.crossing;return `<div class="capital-tip-date">Break-even · ${esc(date(c.from))}${c.kind==='interval'?` — ${esc(date(c.to))}`:''}</div>${row('Вкладено, нетто',amount(c.valueMinor))}${c.kind==='interval'?'<div class="capital-tip-meta">Перетин між денними оцінками</div>':''}`;}}});
 }else if(kind==='profit'){
  series.push(line('profit','Профіт',values('profitMinor'),colors.gain,{lineStyle:{width:2},areaStyle:{opacity:.18},markLine:{silent:true,symbol:'none',label:{show:false},lineStyle:{color:colors.cost,width:1},data:[{yAxis:0}]}}));
 }else series.push(line('rewards','Стейкінг',values('rewardQuantity'),colors.rewards,{areaStyle:{color:colors.rewards,opacity:.15}}));
 const latest=points.at(-1);
 if(latest&&kind!=='value')series[0].endLabel={show:!narrow,formatter:()=>native?q(latest.rewardQuantity):amount(latest.profitMinor),color:native?colors.rewards:latest.profitMinor!=null&&BigInt(latest.profitMinor)<0n?colors.loss:colors.gain,fontSize:11};
 return {animation:false,useUTC:true,grid:{left:8,right:narrow?8:118,top:16,bottom:26,containLabel:true},textStyle:{fontFamily:'-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',color:'#56696a'},
  tooltip:{trigger:'axis',confine:true,transitionDuration:0,className:'capital-chart-tip',backgroundColor:'#fff',borderColor:'#dbe5df',padding:[10,12],textStyle:{color:'#193d40',fontSize:12},formatter:params=>{
   const entries=Array.isArray(params)?params:[params],entry=entries.find(p=>['value','cost','profit','rewards'].includes(p.seriesId)),index=entry?.dataIndex;if(index==null||!points[index])return '';
   onPoint(index);const p=points[index];return `<div class="capital-tip-date">${esc(date(p.date))}</div>${kind==='rewards'?row('Накопичено',q(p.rewardQuantity))+row('За курсами нарахувань',amount(p.rewardValueMinor)):row('Вартість NEAR',amount(p.valueMinor))+row('Вкладено, нетто',amount(p.netCostMinor))+row('Профіт',amount(p.profitMinor))+row('Break-even',masked?'****':rate(p.breakEvenEur))}`;
  }},xAxis:{type:'time',min:times[0],max:times.at(-1),axisLine:{lineStyle:{color:'#dce5df'}},axisTick:{show:false},splitLine:{show:false},axisLabel:{hideOverlap:true,fontSize:11}},
  yAxis:{type:'value',scale:true,splitNumber:kind==='value'?4:2,axisLabel:{fontSize:10,formatter:v=>masked?'****':native?Number(v).toLocaleString('uk-UA',{maximumFractionDigits:0}):Math.abs(v)>=1000?`€${(v/1000).toLocaleString('uk-UA',{maximumFractionDigits:1})}k`:`€${v.toLocaleString('uk-UA',{maximumFractionDigits:0})}`},splitLine:{lineStyle:{color:'#e3ebe6',type:'dashed'}}},
  ...(kind==='profit'?{visualMap:{show:false,type:'piecewise',seriesIndex:0,dimension:1,pieces:[{min:Math.min(-1,...points.map(p=>Number(p.profitMinor??0)/100)),lt:0,color:colors.loss},{gte:0,max:Math.max(1,...points.map(p=>Number(p.profitMinor??0)/100)),color:colors.gain}]}}:{}),series};
}

let active=null;
export function mountNearPerformance(root,data,{range,money,date}){
 if(active){active.resize.disconnect();active.privacy.disconnect();for(const chart of active.charts)chart.dispose();active=null;}
 const hosts=[...root.querySelectorAll('[data-near-chart]')];if(!hosts.length||!data)return;
 const selected={...data,points:data.points.filter(p=>p.date>=range.from&&p.date<=range.to)};
 if(!selected.points.length){hosts.forEach(h=>h.hidden=true);root.querySelector('.near-chart-empty').hidden=false;return;}
 if(!window.echarts){root.querySelector('.near-chart-empty').hidden=false;root.querySelector('.near-chart-empty').textContent='Графік недоступний.';return;}
 const charts=[],entries=[],live=root.querySelector('.near-live');
 const masked=()=>document.body.classList.contains('amounts-hidden');
 const draw=entry=>entry.chart.setOption(nearChartOption(selected,entry.kind,{money,date,masked:masked(),narrow:entry.host.clientWidth<520,onPoint:i=>entry.index=i}),{notMerge:true});
 for(const host of hosts){
  const chart=window.echarts.init(host,null,{renderer:'canvas',locale}),entry={host,chart,kind:host.dataset.nearChart,index:selected.points.length-1};charts.push(chart);entries.push(entry);draw(entry);
  const show=()=>{chart.dispatchAction({type:'showTip',seriesIndex:entry.kind==='value'?1:0,dataIndex:entry.index});live.textContent=nearPointText(selected.points[entry.index],{money,date,masked:masked()});};
  host.addEventListener('keydown',event=>{const step={ArrowLeft:-1,ArrowRight:1}[event.key];if(step!==undefined){entry.index=Math.max(0,Math.min(selected.points.length-1,entry.index+step));}else if(event.key==='Home')entry.index=0;else if(event.key==='End')entry.index=selected.points.length-1;else if(event.key==='Escape'){chart.dispatchAction({type:'hideTip'});return;}else return;event.preventDefault();show();});
  host.addEventListener('focus',()=>{if(host.matches(':focus-visible'))show();});host.addEventListener('blur',()=>chart.dispatchAction({type:'hideTip'}));
 }
 const resize=new window.ResizeObserver(()=>{for(const entry of entries){entry.chart.resize();draw(entry);}});hosts.forEach(host=>resize.observe(host));
 let hidden=masked();const privacy=new window.MutationObserver(()=>{if(hidden===masked())return;hidden=masked();live.textContent='';entries.forEach(draw);});privacy.observe(document.body,{attributes:true,attributeFilter:['class']});active={charts,resize,privacy};
}
