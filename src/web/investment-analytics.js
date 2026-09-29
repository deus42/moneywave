const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const utc=d=>Date.parse(d.slice(0,10)+'T00:00:00Z');
const cashColor='#087d68',benchmarkColor='#466aa8',lossColor='#be635d';
const usd=v=>v==null?'—':`$${Number(v).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
// Ukrainian names for automatic time labels, as in the capital and NEAR charts.
const locale={time:{month:['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'],monthAbbr:['Січ','Лют','Бер','Кві','Тра','Чер','Лип','Сер','Вер','Жов','Лис','Гру'],dayOfWeek:['Неділя','Понеділок','Вівторок','Середа','Четвер','Пʼятниця','Субота'],dayOfWeekAbbr:['нд','пн','вт','ср','чт','пт','сб']}};
/** Period balances from the first valued cash balance, so the cash chart shares its range with the inflation estimate. */
export function cashChartPoints(history,range){
 const period=history.filter(p=>p.asOf>=range.from&&p.asOf<=range.to),first=period.findIndex(p=>p.bankValuedCount>0);
 return first>0?period.slice(first):period;
}
/** The capital history's cash points joined with the server's same-date S&P 500 and inflation-adjusted cash. */
export function withCashAlternatives(points,alternatives){
 const byDate=new Map((alternatives?.points??[]).map(p=>[p.date,p]));
 return byDate.size?points.map(p=>({...p,spxMinor:byDate.get(p.asOf)?.spxMinor??null,realMinor:byDate.get(p.asOf)?.realMinor??null})):points;
}
const month=d=>d?`${d.slice(5,7)}.${d.slice(0,4)}`:'—';
const endOfMonth=m=>new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7)),0)).toISOString().slice(0,10);
/** Cash card (IPF-10/11): balance, inflation, the same euros in the S&P 500 and the projection to the goal deadline on one chart. */
export function cashAnalysisHtml(data,capital,{money}){
 const cash=data.comparisons?.cash,alt=cash?.alternatives,projection=cash?.projection,goal=(data.journal?.goals??[]).at(0),loss=cash?.points.at(-1)?.lossMinor??null;
 const whole=v=>v==null?'—':money(v,0),signed=v=>v==null?'—':`${BigInt(v)>0n?'+':BigInt(v)<0n?'−':''}${money(String(BigInt(v)<0n?-BigInt(v):BigInt(v)),0)}`;
 const need=projection?.goals.find(g=>g.id===goal?.id);
 const figures=cash?.points.length?`<div class="near-metrics cash-metrics"><div><span>Інфляція</span><strong class="near-loss" data-private>${esc(loss==null?'—':`≈ −${whole(loss)}`)}</strong><small>до ${esc(month(cash.through))}${cash.partial?' · часткова історія':''}${cash.staleRates?' · є застарілі курси':''}</small></div>${alt?.latest?`<div><span>S&P 500 замість EUR</span><strong data-private>${esc(signed(alt.latest.gainMinor))}</strong><small>ті самі залишки в CSPX</small></div>`:''}${need?`<div><span>Відкладати на місяць</span><strong data-private>${esc(whole(need.requiredMonthlyMinor))}</strong><small>${need.requiredMonthlyMinor==='0'?'ціль досягнута':`100% цілі до ${esc(month(goal.targetMonth))}${need.reachDate?` · за трендом ≈ ${esc(month(need.reachDate))}`:''}`}</small></div>`:''}</div>`:`<p class="near-quantity-note">${data.cashPending?'Завантаження інфляції та порівняння…':'Інфляція й порівняння недоступні: бракує довідника або історії залишків.'}</p>`;
 const legend=`<div class="near-legend"><span><i class="near-key-cash"></i>Кеш</span>${alt?.latest?'<span><i class="near-key-benchmark"></i>S&P 500</span>':''}${cash?.points.length?'<span><i class="near-key-real"></i>Після інфляції</span>':''}${projection?'<span><i class="near-key-projection"></i>Прогноз</span>':''}${goal?'<span><i class="near-key-goal"></i>Ціль</span>':''}</div>`;
 return `<section class="investment-cash" aria-labelledby="investment-cash-title"><div class="near-subhead"><h2 id="investment-cash-title">Кеш · рахунки та готівка</h2><strong data-private>${esc(capital.bankNetMinor==null?'—':money(capital.bankNetMinor,2))}</strong></div>${figures}${legend}<div class="investment-analysis-chart investment-cash-chart" data-investment-analysis="cash" tabindex="0" role="group" aria-label="Кеш, S&P 500, інфляція, прогноз і ціль; стрілки перемикають дати"></div><p class="investment-analysis-live sr-only" aria-live="polite"></p></section>`;
}
export function brokerHistoryHtml(trades,comparison){
 return `${comparison?'<div class="near-panel"><div class="near-subhead"><h3>IBKR і S&P 500</h3></div><div class="near-legend"><span><i class="near-key-ibkr"></i>IBKR</span><span><i class="near-key-benchmark"></i>S&P 500 · CSPX</span><span><i class="near-key-deposit"></i>Внески</span><span><i class="near-key-withdrawal"></i>Виведення</span></div><div class="investment-analysis-chart" data-investment-analysis="broker" tabindex="0" role="group" aria-label="IBKR та альтернатива S&P 500; стрілки перемикають дати"></div><p class="near-quantity-note">Від першого внеску до кінця брокерського звіту · USD. CSPX: ті самі внески й виведення, дробові паї, дивіденди реінвестовано. Комісії й особисті податки альтернативи не враховано.</p>'+ (comparison.issue==='withdrawal_exceeds_alternative'?'<p class="near-quantity-note">Лінія CSPX закінчується там, де альтернативного портфеля вже не вистачило б на фактичне виведення.</p>':'')+'</div>':''}${trades?'<div class="near-panel"><div class="near-subhead"><h3>Купівлі та продажі за позиціями</h3></div><div class="near-legend"><span><i class="near-key-bought"></i>Куплено</span><span><i class="near-key-sold"></i>Продано</span></div><div class="investment-analysis-chart investment-trades-chart" data-investment-analysis="trades" tabindex="0" role="group" aria-label="Оборот за всіма позиціями IBKR; стрілки перемикають позиції"></div><p class="near-quantity-note">Trade Summary · суми за весь звітний період. Дат окремих угод у цьому PDF немає; для хронології потрібен Activity Statement / Flex Trades.</p>'+(trades.rounding?.length?`<p class="near-quantity-note">Різниця сум рядків із підсумками PDF через округлення: <span data-private>${trades.rounding.map(r=>`${esc(r.assetClass==='all'?'Усього':r.assetClass)}: купівлі ${usd(Number(r.boughtMinor)/100)}, продажі ${usd(Number(r.soldMinor)/100)}`).join('; ')}</span>.</p>`:'')+'</div>':''}`;
}
/** Keyboard announcement for one cash date: the same rows as the tooltip. */
export function cashAnnouncement(p,{money,date}){
 return [date(p.asOf),`кеш ${p.bankValuedCount?money(p.bankMinor,2):'немає оцінки'}`,...(p.spxMinor!=null?[`S&P 500 ${money(p.spxMinor,2)}`]:[]),...(p.realMinor!=null?[`після інфляції ${money(p.realMinor,2)}`]:[])].join('; ');
}
export function cashChartOption(points,goals,{money,date,masked=false,projection=null}){
 const amount=v=>v==null?'—':masked?'****':money(v,0),eur=v=>v==null?null:Number(v)/100,times=points.map(p=>utc(p.asOf)),last=times.at(-1)??0;
 const deadline=goals.length?utc(endOfMonth(goals.map(g=>g.targetMonth).sort().at(-1))):null,ahead=projection?.points.length?[[utc(projection.anchor.date),eur(projection.anchor.minor)],...projection.points.map(p=>[utc(p.date),eur(p.minor)])]:[];
 const row=(label,value,cls='')=>`<div class="capital-tip-row"><span>${cls?`<i class="${cls}"></i>`:''}${esc(label)}</span><strong>${esc(value)}</strong></div>`;
 const line=(id,name,key,color,style={})=>({id,name,type:'line',showSymbol:false,connectNulls:false,data:points.map((p,i)=>[times[i],p.bankValuedCount?eur(p[key]):null]),lineStyle:{color,width:1.6,...style},itemStyle:{color},emphasis:{disabled:true}});
 const reached=(projection?.goals??[]).map(g=>({g,goal:goals.find(x=>x.id===g.id),at:projection.points.find(p=>p.date===g.reachDate)})).filter(r=>r.goal&&r.at);
 return {animation:false,useUTC:true,grid:{left:8,right:16,top:30,bottom:30,containLabel:true},
  tooltip:{trigger:'axis',confine:true,className:'capital-chart-tip',backgroundColor:'#fff',borderColor:'#dbe5df',padding:[10,12],textStyle:{color:'#193d40',fontSize:12},formatter:params=>{
   const list=Array.isArray(params)?params:[params],x=list[0]?.axisValue;
   if(x>last&&ahead.length){const p=[...ahead].reverse().find(a=>a[0]<=x)??ahead[0];return `<div class="capital-tip-date">Прогноз · ${esc(month(new Date(p[0]).toISOString().slice(0,10)))}</div>${row('Кеш',masked?'****':money(String(Math.round(p[1]*100)),0),'near-key-projection')}`;}
   const i=(list.find(s=>s.seriesId==='cash')??list[0])?.dataIndex,p=points[i];if(!p)return '';
   return `<div class="capital-tip-date">${esc(date(p.asOf))}</div>${row('Кеш',amount(p.bankValuedCount?p.bankMinor:null),'near-key-cash')}${p.spxMinor!=null?row('S&P 500',amount(p.spxMinor),'near-key-benchmark'):''}${p.realMinor!=null?row('Після інфляції',amount(p.realMinor),'near-key-real'):''}`;
  }},
  xAxis:{type:'time',max:deadline&&deadline>last?deadline:undefined,axisLabel:{hideOverlap:true}},
  // The top keeps every goal level in view and ends on a round value.
  yAxis:{type:'value',max:v=>{const top=Math.max(0,v.max,...goals.map(g=>Number(g.targetMinor)/100))*1.05||1,half=10**Math.floor(Math.log10(top))/2;return Math.ceil(top/half)*half;},axisLabel:{formatter:v=>masked?'****':money(String(Math.round(v*100)),0)},splitLine:{lineStyle:{type:'dashed',color:'#e3ebe6'}}},
  series:[
   {...line('cash','Кеш','bankMinor',cashColor,{width:2}),areaStyle:{color:cashColor,opacity:.06},
    markLine:goals.length||deadline?{silent:true,symbol:'none',data:[...goals.map(g=>({yAxis:Number(g.targetMinor)/100,lineStyle:{type:'dashed',color:'#a67938'},label:{show:true,position:'insideStartTop',color:'#86632f',fontSize:11,formatter:()=>`🎯 ${g.title} · ${amount(g.targetMinor)}`}})),
     ...(deadline?[{xAxis:deadline,lineStyle:{type:'dashed',color:'#9aa9a6'},label:{show:true,position:'insideEndTop',color:'#56696a',fontSize:11,formatter:()=>`Дедлайн · ${month(new Date(deadline).toISOString().slice(0,10))}`}}]:[])]}:undefined},
   line('spx','S&P 500','spxMinor',benchmarkColor,{type:[6,4]}),
   line('real','Після інфляції','realMinor',lossColor,{type:[2,3]}),
   ...(ahead.length?[{id:'projection',name:'Прогноз',type:'line',showSymbol:false,data:ahead,lineStyle:{color:cashColor,width:1.8,type:[1,4],cap:'round'},itemStyle:{color:cashColor},emphasis:{disabled:true},
    markPoint:reached.length?{symbol:'circle',symbolSize:9,itemStyle:{color:'#fff',borderColor:'#a67938',borderWidth:2},label:{show:true,position:'top',distance:6,color:'#86632f',fontSize:11,fontWeight:600,formatter:p=>`≈ ${p.name}`},data:reached.map(r=>({coord:[utc(r.at.date),eur(r.at.minor)],name:month(r.at.date)}))}:undefined}]:[]),
  ]};
}
export function brokerChartOption(data,{date,masked=false}){
 const amount=v=>masked?'****':usd(v==null?null:Number(v)/100),points=data.points;
 const line=(id,name,key,color,dashed=false)=>({id,name,type:'line',showSymbol:false,connectNulls:false,data:points.map(p=>[utc(p.date),p[key]==null?null:Number(p[key])/100]),lineStyle:{color,width:2,type:dashed?'dashed':'solid'},itemStyle:{color}});
 return {animation:false,useUTC:true,grid:{left:8,right:12,top:20,bottom:32,containLabel:true},tooltip:{trigger:'axis',confine:true,formatter:params=>{const p=points[params.find(s=>s.seriesId==='actual')?.dataIndex];return p?`${esc(date(p.date))}<br>IBKR: ${esc(amount(p.actualMinor))}<br>S&P 500 · CSPX: ${esc(amount(p.usdMinor))}`:'';}},xAxis:{type:'time',min:data.from?utc(data.from):undefined,axisLabel:{hideOverlap:true}},yAxis:{type:'value',axisLabel:{formatter:v=>masked?'****':usd(v)},splitLine:{lineStyle:{type:'dashed',color:'#e3ebe6'}}},series:[line('actual','IBKR','actualMinor','#e87822'),line('alternative','S&P 500 · CSPX','usdMinor',benchmarkColor,true),{id:'contributions',type:'scatter',symbolSize:9,itemStyle:{color:'#a67938'},data:data.flows.map(f=>({value:[utc(f.date),0],flow:f,symbol:Number(f.amountMinor)>=0?'triangle':'diamond'})),tooltip:{trigger:'item',formatter:p=>`${esc(date(p.data.flow.date))}<br>${Number(p.data.flow.amountMinor)>=0?'Внесок':'Виведення'}: ${esc(amount(p.data.flow.amountMinor))}<br>CSPX: ${esc(p.data.flow.executionDate?date(p.data.flow.executionDate):'не виконано')}`}}]};
}
export function tradeChartOption(rows,{masked=false}){
 const amount=v=>masked?'****':usd(v),qty=v=>masked?'****':Number(v).toLocaleString('uk-UA',{maximumFractionDigits:8});
 return {animation:false,grid:{left:8,right:35,top:16,bottom:30,containLabel:true},tooltip:{trigger:'axis',axisPointer:{type:'shadow'},confine:true,formatter:params=>{const p=rows[params[0]?.dataIndex];return p?`<strong>${esc(p.symbol)} · ${esc(p.assetClass)}</strong><br>${esc(p.name)}<br>Куплено: ${esc(qty(p.boughtQuantity))} · ${esc(amount(p.boughtProceeds))}<br>Середня ціна: ${esc(amount(p.boughtPrice))}<br>Продано: ${esc(qty(p.soldQuantity))} · ${esc(amount(p.soldProceeds))}<br>Середня ціна: ${esc(amount(p.soldPrice))}`:'';}},dataZoom:[{type:'slider',yAxisIndex:0,filterMode:'empty',right:0,width:12,startValue:0,endValue:Math.min(11,rows.length-1),showDetail:false,brushSelect:false,borderColor:'#dce5df',backgroundColor:'#f4f8f5',fillerColor:'rgba(120,152,154,.18)',handleStyle:{color:'#fff',borderColor:'#9fb4ad'},moveHandleSize:0,dataBackground:{lineStyle:{opacity:0},areaStyle:{opacity:0}}}],xAxis:{type:'value',axisLabel:{formatter:v=>masked?'****':usd(Math.abs(v))}},yAxis:{type:'category',inverse:true,data:rows.map(p=>`${p.symbol} · ${p.assetClass}`),axisLabel:{fontSize:10,width:130,overflow:'truncate'}},series:[{id:'bought',name:'Куплено',type:'bar',stack:'turnover',itemStyle:{color:'#78989a'},data:rows.map(p=>-Math.abs(Number(p.boughtProceeds)))},{id:'sold',name:'Продано',type:'bar',stack:'turnover',itemStyle:{color:'#e87822'},data:rows.map(p=>Math.abs(Number(p.soldProceeds)))}]};
}
let active;
export function mountInvestmentAnalytics(root,data,history,{range,money,date}){
 if(active){active.resize.disconnect();active.privacy.disconnect();active.charts.forEach(c=>c.dispose());active=null;}
 if(!data||!window.echarts)return;
 const entries=[],charts=[],masked=()=>document.body.classList.contains('amounts-hidden');
 const points=withCashAlternatives(cashChartPoints(history,range),data.comparisons?.cash?.alternatives),broker=data.comparisons?.broker;
 const selectedBroker=broker?{...broker,points:broker.points.filter(p=>p.date>=range.from&&p.date<=range.to),flows:broker.flows.filter(p=>p.date>=range.from&&p.date<=range.to),from:broker.from<range.from?range.from:broker.from}:null;
 const draw=e=>{
  let option;const options={money,date,masked:masked()};
  if(e.kind==='cash')option=cashChartOption(points,data.journal?.goals??[],{...options,projection:data.comparisons?.cash?.projection});
  else if(e.kind==='broker')option=brokerChartOption(selectedBroker,options);
  else option=tradeChartOption(data.brokerTrades.rows,options);
  if(e.zoom)option.dataZoom=e.zoom;e.chart.setOption(option,{notMerge:true});
 };
 for(const host of root.querySelectorAll('[data-investment-analysis]')){
  const e={host,kind:host.dataset.investmentAnalysis,chart:window.echarts.init(host,null,{renderer:'canvas',locale}),index:0,zoom:null};entries.push(e);charts.push(e.chart);draw(e);
  e.chart.on('datazoom',()=>{e.zoom=e.chart.getOption().dataZoom;});
  host.addEventListener('keydown',event=>{if(event.key==='Escape'){e.chart.dispatchAction({type:'hideTip'});return;}const count=e.kind==='cash'?points.length:e.kind==='broker'?selectedBroker.points.length:data.brokerTrades.rows.length;if(!count)return;const step={ArrowLeft:-1,ArrowRight:1}[event.key];if(step!==undefined)e.index=Math.max(0,Math.min(count-1,e.index+step));else if(event.key==='Home')e.index=0;else if(event.key==='End')e.index=count-1;else return;event.preventDefault();if(e.kind==='trades')e.chart.dispatchAction({type:'dataZoom',startValue:Math.max(0,e.index-5),endValue:Math.min(count-1,e.index+6)});e.chart.dispatchAction({type:'showTip',seriesIndex:0,dataIndex:e.index});const live=root.querySelector('.investment-analysis-live');if(live)live.textContent=masked()?'Суми приховано':e.kind==='cash'?cashAnnouncement(points[e.index],{money,date}):e.kind==='broker'?`${date(selectedBroker.points[e.index].date)}; IBKR ${usd(Number(selectedBroker.points[e.index].actualMinor)/100)}; CSPX ${usd(selectedBroker.points[e.index].usdMinor==null?null:Number(selectedBroker.points[e.index].usdMinor)/100)}`:`${data.brokerTrades.rows[e.index].symbol}; куплено ${usd(data.brokerTrades.rows[e.index].boughtProceeds)}; продано ${usd(data.brokerTrades.rows[e.index].soldProceeds)}`;});
 }
 const resize=new window.ResizeObserver(()=>entries.forEach(e=>{e.chart.resize();draw(e);}));entries.forEach(e=>resize.observe(e.host));let hidden=masked();const privacy=new window.MutationObserver(()=>{if(hidden===masked())return;hidden=masked();entries.forEach(draw);const live=root.querySelector('.investment-analysis-live');if(live)live.textContent='';});privacy.observe(document.body,{attributes:true,attributeFilter:['class']});active={resize,privacy,charts};
}
