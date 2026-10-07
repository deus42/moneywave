const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const utc=d=>Date.parse(d.slice(0,10)+'T00:00:00Z');
const cashColor='#087d68',benchmarkColor='#466aa8',lossColor='#be635d';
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
 // Three short figures; coverage notes live in the inflation figure's hover title.
 const notes=cash?[`до ${month(cash.through)}`,...(cash.partial?['часткова історія']:[]),...(cash.staleRates?['є застарілі курси']:[])].join(' · '):'',deadline=goal?month(goal.targetMonth):'';
 const plan=need?.requiredMonthlyMinor==='0'?'<div><span>Ціль</span><strong>досягнута</strong></div>':need?.monthlyMinor?`<div><span>Ціль при ${esc(whole(need.monthlyMinor))}/міс</span><strong>${need.reachDate?`≈ ${esc(month(need.reachDate))}`:`після ${esc(deadline)}`}</strong></div>`:need?`<div><span>Відкладати на місяць</span><strong data-private>${esc(whole(need.requiredMonthlyMinor))}</strong><small>до ${esc(deadline)}</small></div>`:'';
 const figures=cash?.points.length?`<div class="near-metrics cash-metrics"><div title="${esc(notes)}"><span>Інфляція</span><strong class="near-loss" data-private>${esc(loss==null?'—':`≈ −${whole(loss)}`)}</strong></div>${alt?.latest?`<div><span>S&P 500 замість EUR</span><strong data-private>${esc(signed(alt.latest.gainMinor))}</strong></div>`:''}${plan}</div>`:`<p class="near-quantity-note">${data.cashPending?'Завантаження інфляції та порівняння…':'Інфляція й порівняння недоступні: бракує довідника або історії залишків.'}</p>`;
 const legend=`<div class="near-legend"><span><i class="near-key-cash"></i>Гроші</span>${alt?.latest?'<span><i class="near-key-benchmark"></i>S&P 500</span>':''}${cash?.points.length?'<span><i class="near-key-real"></i>Після інфляції</span>':''}${projection?'<span><i class="near-key-projection"></i>Прогноз</span>':''}${goal?'<span><i class="near-key-goal"></i>Ціль</span>':''}</div>`;
 return `<section class="investment-cash" aria-labelledby="investment-cash-title"><div class="near-subhead"><h2 id="investment-cash-title">Гроші · рахунки та готівка</h2><strong data-private>${esc(capital.bankNetMinor==null?'—':money(capital.bankNetMinor,2))}</strong></div>${figures}${legend}<div class="investment-analysis-chart investment-cash-chart" data-investment-analysis="cash" tabindex="0" role="group" aria-label="Гроші, S&P 500, інфляція, прогноз і ціль; стрілки перемикають дати"></div><p class="investment-analysis-live sr-only" aria-live="polite"></p></section>`;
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
   if(x>last&&ahead.length){const p=[...ahead].reverse().find(a=>a[0]<=x)??ahead[0];return `<div class="capital-tip-date">Прогноз · ${esc(month(new Date(p[0]).toISOString().slice(0,10)))}</div>${row('Гроші',masked?'****':money(String(Math.round(p[1]*100)),0),'near-key-projection')}`;}
   const i=(list.find(s=>s.seriesId==='cash')??list[0])?.dataIndex,p=points[i];if(!p)return '';
   return `<div class="capital-tip-date">${esc(date(p.asOf))}</div>${row('Гроші',amount(p.bankValuedCount?p.bankMinor:null),'near-key-cash')}${p.spxMinor!=null?row('S&P 500',amount(p.spxMinor),'near-key-benchmark'):''}${p.realMinor!=null?row('Після інфляції',amount(p.realMinor),'near-key-real'):''}`;
  }},
  xAxis:{type:'time',max:deadline&&deadline>last?deadline:undefined,axisLabel:{hideOverlap:true}},
  // The top keeps every goal level in view and ends on a nice step, so no label crowds the one below it.
  yAxis:{type:'value',max:v=>{const top=Math.max(0,v.max,...goals.map(g=>Number(g.targetMinor)/100))*1.03||1,base=10**Math.floor(Math.log10(top/5)),f=top/5/base,step=(f<=1?1:f<=2?2:f<=5?5:10)*base;return Math.ceil(top/step)*step;},axisLabel:{formatter:v=>masked?'****':money(String(Math.round(v*100)),0)},splitLine:{lineStyle:{type:'dashed',color:'#e3ebe6'}}},
  series:[
   {...line('cash','Гроші','bankMinor',cashColor,{width:2}),areaStyle:{color:cashColor,opacity:.06},
    markLine:goals.length||deadline?{silent:true,symbol:'none',data:[...goals.map(g=>({yAxis:Number(g.targetMinor)/100,lineStyle:{type:'dashed',color:'#a67938'},label:{show:true,position:'insideStartTop',color:'#86632f',fontSize:11,formatter:()=>`🎯 ${g.title} · ${amount(g.targetMinor)}`}})),
     ...(deadline?[{xAxis:deadline,lineStyle:{type:'dashed',color:'#9aa9a6'},label:{show:true,position:'insideEndTop',color:'#56696a',fontSize:11,formatter:()=>`Дедлайн · ${month(new Date(deadline).toISOString().slice(0,10))}`}}]:[])]}:undefined},
   line('spx','S&P 500','spxMinor',benchmarkColor,{type:[6,4]}),
   line('real','Після інфляції','realMinor',lossColor,{type:[2,3]}),
   ...(ahead.length?[{id:'projection',name:'Прогноз',type:'line',showSymbol:false,data:ahead,lineStyle:{color:cashColor,width:1.8,type:[1,4],cap:'round'},itemStyle:{color:cashColor},emphasis:{disabled:true},
    markPoint:reached.length?{symbol:'circle',symbolSize:9,itemStyle:{color:'#fff',borderColor:'#a67938',borderWidth:2},label:{show:true,position:'top',distance:6,color:'#86632f',fontSize:11,fontWeight:600,formatter:p=>`≈ ${p.name}`},data:reached.map(r=>({coord:[utc(r.at.date),eur(r.at.minor)],name:month(r.at.date)}))}:undefined}]:[]),
  ]};
}
let active;
export function mountInvestmentAnalytics(root,data,history,{range,money,date}){
 if(active){active.resize.disconnect();active.privacy.disconnect();active.charts.forEach(c=>c.dispose());active=null;}
 if(!data||!window.echarts)return;
 const entries=[],charts=[],masked=()=>document.body.classList.contains('amounts-hidden');
 const points=withCashAlternatives(cashChartPoints(history,range),data.comparisons?.cash?.alternatives);
 const draw=e=>{
  const option=cashChartOption(points,data.journal?.goals??[],{money,date,masked:masked(),projection:data.comparisons?.cash?.projection});
  if(e.zoom)option.dataZoom=e.zoom;e.chart.setOption(option,{notMerge:true});
 };
 for(const host of root.querySelectorAll('[data-investment-analysis]')){
  const e={host,kind:host.dataset.investmentAnalysis,chart:window.echarts.init(host,null,{renderer:'canvas',locale}),index:0,zoom:null};entries.push(e);charts.push(e.chart);draw(e);
  e.chart.on('datazoom',()=>{e.zoom=e.chart.getOption().dataZoom;});
  host.addEventListener('keydown',event=>{if(event.key==='Escape'){e.chart.dispatchAction({type:'hideTip'});return;}const count=points.length;if(!count)return;const step={ArrowLeft:-1,ArrowRight:1}[event.key];if(step!==undefined)e.index=Math.max(0,Math.min(count-1,e.index+step));else if(event.key==='Home')e.index=0;else if(event.key==='End')e.index=count-1;else return;event.preventDefault();e.chart.dispatchAction({type:'showTip',seriesIndex:0,dataIndex:e.index});const live=root.querySelector('.investment-analysis-live');if(live)live.textContent=masked()?'Суми приховано':cashAnnouncement(points[e.index],{money,date});});
 }
 const resize=new window.ResizeObserver(()=>entries.forEach(e=>{e.chart.resize();draw(e);}));entries.forEach(e=>resize.observe(e.host));let hidden=masked();const privacy=new window.MutationObserver(()=>{if(hidden===masked())return;hidden=masked();entries.forEach(draw);const live=root.querySelector('.investment-analysis-live');if(live)live.textContent='';});privacy.observe(document.body,{attributes:true,attributeFilter:['class']});active={resize,privacy,charts};
}
