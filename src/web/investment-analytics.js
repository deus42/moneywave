import {esc,echartsLocale} from './format.js';
const utc=d=>Date.parse(d.slice(0,10)+'T00:00:00Z');
// UIP-02 chart rules (reference: capital-chart.js): palette, muted axes, dashed hairline grid, white tooltip.
const cashColor='#10b981',benchmarkColor='#8d9a97',lossColor='#b4381f',goalColor='#8a5600';
const font='-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',ink='#193d40',muted='#56696a',axisMuted='#7d8e8f';
// Ukrainian names for automatic time labels, as in the capital and NEAR charts.
/** Dashboard shares (2026-10-07): each positive server subtotal over the sum of the positive ones, in whole percent
    («<1%» for a non-zero share that rounds to zero). Display ratios only; null where a subtotal is missing or not positive. */
export function shares(values){
 const positive=values.map(v=>v!=null&&BigInt(v)>0n?BigInt(v):0n),sum=positive.reduce((a,b)=>a+b,0n);
 return positive.map(v=>{if(sum===0n||v===0n)return null;const p=(v*200n+sum)/(2n*sum);return p===0n?'<1%':`${p}%`;});
}
/** Change of one series over the selected range: the exact BigInt difference of its last and first valued points.
    Null with fewer than two valued points. No percentage: from a near-zero start it reads as noise (owner, 2026-10-07). */
export function periodChange(values){
 const valued=values.filter(v=>v!=null);
 if(valued.length<2)return null;
 const diff=BigInt(valued.at(-1))-BigInt(valued[0]);
 return {diffMinor:diff.toString()};
}
const ibkrColor='#f59e0b';
/** IBKR returns by year as vertical bars: gains in the IBKR colour, losses in the negative colour, one label each.
    Hidden amounts hide the bars and print **** on labels and the axis. */
export function ibkrYearsOption(years,{masked=false}={}){
 const pct=v=>`${v>0?'+':v<0?'−':''}${Math.abs(v).toLocaleString('uk-UA',{maximumFractionDigits:1})}%`,text={fontFamily:font};
 return {animation:false,textStyle:{...text,fontSize:12,color:muted},grid:{left:8,right:8,top:26,bottom:8,containLabel:true},tooltip:{show:false},
  xAxis:{type:'category',data:years.map(y=>String(y.year)),axisLine:{lineStyle:{color:'#e6ebe9'}},axisTick:{show:false},axisLabel:{...text,color:axisMuted,fontSize:12,margin:10}},
  yAxis:{type:'value',...hiddenAxis},
  series:[{id:'years',type:'bar',barMaxWidth:44,silent:true,data:years.map(y=>({value:y.twr,itemStyle:{color:y.twr<0?lossColor:ibkrColor,opacity:masked?0:1,borderRadius:y.twr<0?[0,0,6,6]:[6,6,0,0]},label:{position:y.twr<0?'bottom':'top'}})),
   label:{show:true,distance:6,...text,color:'#4a5855',fontSize:11.5,fontWeight:600,formatter:p=>masked?'****':pct(p.value)}}]};
}
/** Fills the capital headline's period change, draws the IBKR years and wires the allocation jumps to their cards (UIP-09);
    returns redraw hooks for privacy and resize. */
function mountDashboard(root,data,history,{range,money,date}){
 const inRange=history.filter(p=>p.asOf>=range.from&&p.asOf<=range.to);
 const series=id=>id==='knownMinor'?inRange.filter(p=>p.valuedCount>0&&p.knownMinor!=null).map(p=>[p.asOf,p.knownMinor]):[];
 for(const el of root.querySelectorAll('[data-invest-change]')){
  const s=series(el.dataset.investChange),c=periodChange(s.map(v=>v[1]));
  if(!c){el.hidden=true;continue;}
  const up=BigInt(c.diffMinor)>=0n,cls=up?'near-gain':'near-loss';
  el.innerHTML=`<span class="${cls}" data-private>${up&&c.diffMinor!=='0'?'+':''}${esc(money(c.diffMinor,0))}</span> <span class="invest-change-from">з ${esc(date(s[0][0]))}</span>`;
  el.title='Зміна вартості за вибраний період, разом із внесками й виведеннями';el.hidden=false;
 }
 const charts=[],redraw=[];
 const years=data.broker?.annualReturns??[],yearsHost=root.querySelector('[data-ibkr-years]');
 if(yearsHost&&years.length){const chart=window.echarts.init(yearsHost,null,{renderer:'canvas'});charts.push(chart);const draw=()=>chart.setOption(ibkrYearsOption(years,{masked:document.body.classList.contains('amounts-hidden')}),{notMerge:true});draw();redraw.push(draw);}
 for(const button of root.querySelectorAll('[data-invest-jump]'))button.addEventListener('click',()=>{
  const heading=document.getElementById(button.dataset.investJump);
  if(!heading)return;
  heading.tabIndex=-1;heading.focus({preventScroll:true});
  heading.scrollIntoView({behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
 });
 return {charts,redraw};
}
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
 const figures=cash?.points.length?`<div class="near-metrics cash-metrics"><div title="${esc(notes)}"><span>Інфляція</span><strong class="near-loss" data-private>${esc(loss==null?'—':`≈ −${whole(loss)}`)}</strong></div>${alt?.latest?`<div><span>S&P 500 замість EUR</span><strong data-private>${esc(signed(alt.latest.gainMinor))}</strong></div>`:''}${plan}</div>`:`<p class="near-quantity-note">${data.cashError?'Не вдалося завантажити порівняння. <button type="button" class="link" data-action="retryInvestmentCash">Повторити</button>':data.cashPending?'Завантаження інфляції та порівняння…':'Інфляція й порівняння недоступні: бракує довідника або історії залишків.'}</p>`;
 const legend=`<div class="near-legend"><span><i class="near-key-cash"></i>Гроші</span>${alt?.latest?'<span><i class="near-key-benchmark"></i>S&P 500</span>':''}${cash?.points.length?'<span><i class="near-key-real"></i>Після інфляції</span>':''}${projection?'<span><i class="near-key-projection"></i>Прогноз</span>':''}${goal?'<span><i class="near-key-goal"></i>Ціль</span>':''}</div>`;
 return `<section class="investment-cash" aria-labelledby="investment-cash-title"><div class="near-subhead"><h2 id="investment-cash-title">Гроші · рахунки та готівка</h2><strong data-private>${esc(capital.bankNetMinor==null?'—':money(capital.bankNetMinor,2))}</strong></div>${figures}${legend}<div class="investment-analysis-chart investment-cash-chart" data-investment-analysis="cash" tabindex="0" role="group" aria-label="Гроші, S&P 500, інфляція, прогноз і ціль; стрілки перемикають дати"></div><p class="investment-analysis-live sr-only" aria-live="polite"></p></section>`;
}
/** Keyboard announcement for one cash date: the same rows as the tooltip. */
export function cashAnnouncement(p,{money,date}){
 return [date(p.asOf),`кеш ${p.bankValuedCount?money(p.bankMinor,2):'немає оцінки'}`,...(p.spxMinor!=null?[`S&P 500 ${money(p.spxMinor,2)}`]:[]),...(p.realMinor!=null?[`після інфляції ${money(p.realMinor,2)}`]:[])].join('; ');
}
// The soft chart style (owner, 2026-10-24, option A «М'яко»): no grid or axis amounts, a floating white tooltip.
const tipStyle={backgroundColor:'#fff',borderWidth:0,padding:[12,14],extraCssText:'border-radius:12px;box-shadow:0 12px 32px -12px rgba(16,24,22,.35);',
 axisPointer:{type:'line',snap:true,animation:false,lineStyle:{color:'#14201f',opacity:.28,width:1,type:[4,4]}}};
const hiddenAxis={axisLine:{show:false},axisTick:{show:false},axisLabel:{show:false},splitLine:{show:false}};
// Compact amount for the quiet right-hand scale: €0, €850, €12,5k, €1,2M.
const compactEuro=value=>{const abs=Math.abs(value),[scaled,unit]=abs>=1e6?[abs/1e6,'M']:abs>=1e3?[abs/1e3,'k']:[abs,''];return `${value<0?'−':''}€${scaled.toLocaleString('uk-UA',{maximumFractionDigits:abs>=1e3?1:0})}${unit}`;};
// Two to four (mostly three or four) equal steps of 1, 2, 2.5 or 5 × 10ⁿ from zero, ending just above the highest drawn level, like the other charts' scales.
export function scaleSteps(top){
 const peak=top*1.03||1,base=10**Math.floor(Math.log10(peak/4)),f=peak/4/base,step=(f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*base;
 return {step,max:Math.ceil(peak/step)*step};
}
const scaleAxis=masked=>({position:'right',splitNumber:3,axisLine:{show:false},axisTick:{show:false},axisLabel:{fontFamily:font,color:'#9aa6a4',fontSize:11,margin:10,formatter:v=>masked?'****':compactEuro(v)},splitLine:{lineStyle:{color:'#eef2f0'}}});
export function cashChartOption(points,goals,{money,date,masked=false,projection=null}){
 const amount=v=>v==null?'—':masked?'****':money(v,0),eur=v=>v==null?null:Number(v)/100,times=points.map(p=>utc(p.asOf)),last=times.at(-1)??0;
 const deadline=goals.length?utc(endOfMonth(goals.map(g=>g.targetMonth).sort().at(-1))):null,ahead=projection?.points.length?[[utc(projection.anchor.date),eur(projection.anchor.minor)],...projection.points.map(p=>[utc(p.date),eur(p.minor)])]:[];
 const row=(label,value,cls='')=>`<div class="capital-tip-row"><span>${cls?`<i class="${cls}"></i>`:''}${esc(label)}</span><strong>${esc(value)}</strong></div>`;
 const line=(id,name,key,color,style={})=>({id,name,type:'line',showSymbol:false,connectNulls:false,data:points.map((p,i)=>[times[i],p.bankValuedCount?eur(p[key]):null]),lineStyle:{color,width:1.75,cap:'round',join:'round',...style},itemStyle:{color},emphasis:{disabled:true}});
 const text={fontFamily:font},lastCash=points.findLastIndex(p=>p.bankValuedCount);
 const reached=(projection?.goals??[]).map(g=>({g,goal:goals.find(x=>x.id===g.id),at:projection.points.find(p=>p.date===g.reachDate)})).filter(r=>r.goal&&r.at);
 const drawn=[...points.flatMap(p=>p.bankValuedCount?[p.bankMinor,p.spxMinor,p.realMinor].map(eur):[]),...ahead.map(a=>a[1]),...goals.map(g=>Number(g.targetMinor)/100)];
 const scale=scaleSteps(Math.max(0,...drawn.filter(Number.isFinite)));
 // containLabel already holds the axis labels, so bottom:4 puts the x-axis on the NEAR chart's line beside it (UIP-02).
 return {animation:false,useUTC:true,textStyle:{...text,fontSize:12,color:muted},grid:{left:8,right:16,top:30,bottom:4,containLabel:true},
  tooltip:{trigger:'axis',confine:true,showDelay:0,hideDelay:60,transitionDuration:0,className:'capital-chart-tip',textStyle:{...text,fontSize:12,color:ink},...tipStyle,formatter:params=>{
   const list=Array.isArray(params)?params:[params],x=list[0]?.axisValue;
   if(x>last&&ahead.length){const p=[...ahead].reverse().find(a=>a[0]<=x)??ahead[0];return `<div class="capital-tip-date">Прогноз · ${esc(month(new Date(p[0]).toISOString().slice(0,10)))}</div>${row('Гроші',masked?'****':money(String(Math.round(p[1]*100)),0),'near-key-projection')}`;}
   const i=(list.find(s=>s.seriesId==='cash')??list[0])?.dataIndex,p=points[i];if(!p)return '';
   return `<div class="capital-tip-date">${esc(date(p.asOf))}</div>${row('Гроші',amount(p.bankValuedCount?p.bankMinor:null),'near-key-cash')}${p.spxMinor!=null?row('S&P 500',amount(p.spxMinor),'near-key-benchmark'):''}${p.realMinor!=null?row('Після інфляції',amount(p.realMinor),'near-key-real'):''}`;
  }},
  xAxis:{type:'time',max:deadline&&deadline>last?deadline:undefined,axisLine:{show:false},axisTick:{show:false},splitLine:{show:false},axisLabel:{...text,color:axisMuted,fontSize:12,margin:14,hideOverlap:true}},
  // The top keeps every goal level in view and ends on the scale's own nice step, so its guides stay evenly spaced.
  yAxis:{type:'value',min:0,max:scale.max,interval:scale.step,...scaleAxis(masked)},
  series:[
   {...line('cash','Гроші','bankMinor',cashColor,{width:2.75}),areaStyle:{color:{type:'linear',x:0,y:0,x2:0,y2:1,colorStops:[{offset:0,color:'rgba(16,185,129,.25)'},{offset:1,color:'rgba(16,185,129,0)'}]}},
    // The latest balance is a plain dot with a white ring; the headline states its value.
    markPoint:lastCash<0?undefined:{silent:true,symbol:'circle',symbolSize:11,itemStyle:{color:cashColor,borderColor:'#fff',borderWidth:3},label:{show:false},data:[{coord:[times[lastCash],eur(points[lastCash].bankMinor)]}]},
    markLine:goals.length||deadline?{silent:true,symbol:'none',data:[...goals.map(g=>({yAxis:Number(g.targetMinor)/100,lineStyle:{type:[4,4],color:goalColor,width:1,opacity:.85},label:{show:true,position:'insideStartTop',...text,color:goalColor,fontSize:11,fontWeight:500,formatter:()=>`${g.title} · ${amount(g.targetMinor)}`}})),
     ...(deadline?[{xAxis:deadline,lineStyle:{type:[3,4],color:'#c6d0cd'},label:{show:true,position:'end',align:'right',distance:6,...text,color:axisMuted,fontSize:11,formatter:()=>`Дедлайн · ${month(new Date(deadline).toISOString().slice(0,10))}`}}]:[])]}:undefined},
   // Comparison lines stay thin, solid and quiet, so the balance and its forecast lead (owner, 2026-10-23: «красивіше графіки»).
   line('spx','S&P 500','spxMinor',benchmarkColor,{width:1.5,opacity:.75}),
   line('real','Після інфляції','realMinor',lossColor,{width:1.25,opacity:.6}),
   ...(ahead.length?[{id:'projection',name:'Прогноз',type:'line',showSymbol:false,data:ahead,lineStyle:{color:cashColor,width:2.25,type:[6,5],cap:'round'},itemStyle:{color:cashColor},emphasis:{disabled:true},
    // The forecast runs over a faintly tinted future, so history and projection read apart at a glance.
    markArea:{silent:true,itemStyle:{color:'rgba(25,61,64,.028)'},data:[[{xAxis:ahead[0][0]},{xAxis:Math.max(ahead.at(-1)[0],deadline??0)}]]},
    markPoint:reached.length?{silent:true,symbol:'circle',symbolSize:9,itemStyle:{color:'#fff',borderColor:goalColor,borderWidth:2},label:{show:true,position:'top',distance:8,padding:[3,6],borderRadius:6,backgroundColor:'rgba(255,255,255,.92)',...text,color:goalColor,fontSize:11.5,fontWeight:650,formatter:p=>`≈ ${p.name}`},data:reached.map(r=>({coord:[utc(r.at.date),eur(r.at.minor)],name:month(r.at.date)}))}:undefined}]:[]),
  ]};
}
let active;
export function mountInvestmentAnalytics(root,data,history,{range,money,date}){
 if(active){active.resize.disconnect();active.privacy.disconnect();active.charts.forEach(c=>c.dispose());active=null;}
 if(!data||!window.echarts)return;
 const entries=[],masked=()=>document.body.classList.contains('amounts-hidden'),dashboard=mountDashboard(root,data,history,{range,money,date}),charts=[...dashboard.charts];
 const points=withCashAlternatives(cashChartPoints(history,range),data.comparisons?.cash?.alternatives);
 const draw=e=>{
  const option=cashChartOption(points,data.journal?.goals??[],{money,date,masked:masked(),projection:data.comparisons?.cash?.projection});
  if(e.zoom)option.dataZoom=e.zoom;e.chart.setOption(option,{notMerge:true});
 };
 for(const host of root.querySelectorAll('[data-investment-analysis]')){
  const e={host,kind:host.dataset.investmentAnalysis,chart:window.echarts.init(host,null,{renderer:'canvas',locale:echartsLocale}),index:0,zoom:null};entries.push(e);charts.push(e.chart);draw(e);
  e.chart.on('datazoom',()=>{e.zoom=e.chart.getOption().dataZoom;});
  host.addEventListener('keydown',event=>{if(event.key==='Escape'){e.chart.dispatchAction({type:'hideTip'});return;}const count=points.length;if(!count)return;const step={ArrowLeft:-1,ArrowRight:1}[event.key];if(step!==undefined)e.index=Math.max(0,Math.min(count-1,e.index+step));else if(event.key==='Home')e.index=0;else if(event.key==='End')e.index=count-1;else return;event.preventDefault();e.chart.dispatchAction({type:'showTip',seriesIndex:0,dataIndex:e.index});const live=root.querySelector('.investment-analysis-live');if(live)live.textContent=masked()?'Суми приховано':cashAnnouncement(points[e.index],{money,date});});
 }
 const resize=new window.ResizeObserver(()=>{entries.forEach(e=>{e.chart.resize();draw(e);});dashboard.charts.forEach(c=>c.resize());});entries.forEach(e=>resize.observe(e.host));dashboard.charts.forEach(c=>resize.observe(c.getDom()));let hidden=masked();const privacy=new window.MutationObserver(()=>{if(hidden===masked())return;hidden=masked();entries.forEach(draw);dashboard.redraw.forEach(r=>r());const live=root.querySelector('.investment-analysis-live');if(live)live.textContent='';});privacy.observe(document.body,{attributes:true,attributeFilter:['class']});active={resize,privacy,charts};
}
