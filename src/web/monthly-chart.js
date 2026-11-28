import {esc,monthAbbr,fullMonths,echartsLocale} from './format.js';
/* «За місяцями» chart (UIP-12, MW-063), drawn by Apache ECharts (vendor script served locally as window.echarts): each
   month's income and its spending with taxes and fees as grouped bars, and the share of income left unspent as a quiet line
   on a right percentage axis. Presentation only: the amounts are the month rows of the report, summed exactly in BigInt. */
const font='-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
const ink='#193d40',muted='#56696a',axisMuted='#7d8e8f',gridColor='#e3ebe6',axisColor='#dce5df';
const incomeColor='#10b981',outflowColor='#d9694c',rateColor='#3f5a67';
const big=value=>typeof value==='bigint'?value:BigInt(value??0);
const fullMonth=month=>`${fullMonths[Number(month.slice(5))-1]} ${month.slice(0,4)}`;

/** Unspent share in tenths of a percent, rounded half away from zero; null without a positive income. */
function rateTenths(remainder,income){
 if(income===null||income<=0n||remainder===null)return null;
 const abs=remainder<0n?-remainder:remainder,tenths=(abs*2000n/income+1n)/2n;
 return remainder<0n?-tenths:tenths;
}

/** One entry per month, oldest first: income (null for a month of manual payments only), spending with taxes and fees, the
    unspent remainder and its share of income. The share exists only with a positive income, so it is never a division by
    zero or an invented 0 %. `spending(month)` is the month's budget spending, as in the table. */
export function monthlySeries(months,spending){
 return [...(months??[])].sort((a,b)=>a.month.localeCompare(b.month)).map(m=>{
  const manual=Boolean(m.manualOnly),spent=big(spending(m)),costs=big(m.tax)+big(m.bank)+big(m.fx??0);
  const income=manual?null:big(m.income),remainder=manual?null:income-spent-costs,outflow=spent+(manual?0n:costs);
  const tenths=rateTenths(remainder,income);
  return {month:m.month,incomeMinor:income===null?null:income.toString(),outflowMinor:outflow.toString(),remainderMinor:remainder===null?null:remainder.toString(),rateTenths:tenths?.toString()??null};
 });
}

/** A share as «23,4%» with a true minus sign. */
export function rateText(tenths){
 if(tenths==null)return '—';
 const value=BigInt(tenths),abs=value<0n?-value:value,fraction=abs%10n;
 return `${value<0n?'−':''}${(abs/10n).toLocaleString('uk-UA')}${fraction?','+fraction:''}%`;
}

function lines(point,money,masked){
 const amount=minor=>minor===null?'—':masked?'****':money(minor);
 return [['Дохід',amount(point.incomeMinor),'income'],['Витрати й податки',amount(point.outflowMinor),'outflow'],
  ['Не витрачено',point.remainderMinor===null?'—':`${amount(point.remainderMinor)}${point.rateTenths===null?'':` · ${masked?'****':rateText(point.rateTenths)}`}`,'rate']];
}
/** Tooltip body: the month, then each figure. */
export function monthlyTooltip(point,{money,masked=false}){
 return `<div class="capital-tip-date">${esc(fullMonth(point.month))}</div>`+lines(point,money,masked).map(([label,value,key])=>`<div class="capital-tip-row"><span><i class="monthly-tip-dot is-${key}"></i>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
}
/** The same figures as plain text for the keyboard live region. */
export function monthlyAnnouncement(point,{money,masked=false}){
 return `${fullMonth(point.month)}: `+lines(point,money,masked).map(([label,value])=>`${label.toLocaleLowerCase('uk')} ${value}`).join('; ');
}

/** ECharts option. Pure: no DOM access. Hidden amounts hide the bars and the line and print **** on both axes. */
export function monthlyChartOption(series,{money,masked=false,animation=false,width=900,onPoint=()=>{}}={}){
 const text={fontFamily:font},narrow=width<520,euros=minor=>minor===null?null:Number(minor)/100;
 const compact=value=>{const abs=Math.abs(value),[scaled,unit]=abs>=1e6?[abs/1e6,'M']:abs>=1e3?[abs/1e3,'k']:[abs,''];return `${value<0?'−':''}€${scaled.toLocaleString('uk-UA',{maximumFractionDigits:1})}${unit}`;};
 const months={...text,color:axisMuted,fontSize:11.5,margin:12,hideOverlap:true,formatter:month=>month.slice(5)==='01'?`{year|${month.slice(0,4)}}`:monthAbbr[Number(month.slice(5))-1],rich:{year:{...text,fontSize:11.5,fontWeight:700,color:muted}}};
 const bar=(id,name,color,field)=>({id,name,type:'bar',yAxisIndex:0,barMaxWidth:narrow?10:16,barGap:'18%',
  itemStyle:{color,opacity:masked?0:.78,borderRadius:[3,3,0,0]},emphasis:{itemStyle:{opacity:masked?0:1}},data:series.map(p=>euros(p[field]))});
 return {
  animation,animationDuration:400,animationEasing:'cubicOut',
  textStyle:{...text,fontSize:12,color:muted},
  legend:{top:0,left:0,itemWidth:10,itemHeight:10,itemGap:16,icon:'roundRect',textStyle:{...text,fontSize:12,color:muted},selectedMode:false},
  grid:{left:narrow?44:54,right:narrow?40:48,top:36,bottom:30},
  tooltip:{trigger:'axis',confine:true,showDelay:0,hideDelay:60,transitionDuration:0,className:'capital-chart-tip',
   backgroundColor:'#fff',borderColor:'#dbe5df',borderWidth:1,padding:[11,14],textStyle:{...text,fontSize:12,color:ink},
   // ECharts writes these through CSSOM, which the page CSP allows.
   extraCssText:'border-color:#dbe5df;border-radius:12px;box-shadow:0 14px 34px -12px rgba(22,57,52,.28),0 2px 6px rgba(22,57,52,.06);',
   axisPointer:{type:'shadow',shadowStyle:{color:'rgba(25,61,64,.05)'}},
   formatter:params=>{const index=(Array.isArray(params)?params[0]:params)?.dataIndex;if(index===undefined||!series[index])return '';onPoint(index);return monthlyTooltip(series[index],{money,masked});}},
  xAxis:{type:'category',boundaryGap:true,data:series.map(p=>p.month),axisLine:{lineStyle:{color:axisColor}},axisTick:{show:false},axisLabel:months},
  yAxis:[
   {type:'value',splitNumber:3,axisLine:{show:false},axisTick:{show:false},splitLine:{lineStyle:{color:gridColor,type:[3,5]}},axisLabel:{...text,margin:10,color:axisMuted,fontSize:11,formatter:value=>masked?'****':compact(value)}},
   {type:'value',splitNumber:3,axisLine:{show:false},axisTick:{show:false},splitLine:{show:false},axisLabel:{...text,margin:8,color:axisMuted,fontSize:11,formatter:value=>masked?'****':`${value<0?'−':''}${Math.abs(value)}%`}},
  ],
  series:[bar('income','Дохід',incomeColor,'incomeMinor'),bar('outflow','Витрати й податки',outflowColor,'outflowMinor'),
   {id:'rate',name:'Не витрачено, % доходу',type:'line',yAxisIndex:1,data:series.map(p=>p.rateTenths===null?null:Number(p.rateTenths)/10),connectNulls:false,showSymbol:true,symbol:'circle',symbolSize:6,smooth:false,
    lineStyle:{color:rateColor,width:1.5,type:[4,3],opacity:masked?0:1},itemStyle:{color:rateColor,borderColor:'#fff',borderWidth:1.5,opacity:masked?0:1},emphasis:{disabled:true}}],
 };
}

/* Browser runtime: at most one chart, in the open «За місяцями» page. */
let current=null;
const isMasked=()=>document.body.classList.contains('amounts-hidden');
function draw(entry,animation=false){
 entry.masked=isMasked();
 entry.chart.setOption(monthlyChartOption(entry.series,{money:entry.money,masked:entry.masked,animation,width:entry.el.clientWidth,onPoint:index=>{entry.index=index;}}),{notMerge:true});
 if(entry.live)entry.live.textContent='';
}
function showPoint(entry,index){
 const point=entry.series[index];if(!entry.chart||!point)return;
 entry.index=index;entry.chart.dispatchAction({type:'showTip',seriesIndex:0,dataIndex:index});
 if(entry.live)entry.live.textContent=monthlyAnnouncement(point,{money:entry.money,masked:entry.masked});
}
function keyStep(entry,event){
 const last=entry.series.length-1;if(!entry.chart)return;
 if(event.key==='Escape'){entry.chart.dispatchAction({type:'hideTip'});return;}
 const at=entry.index??last,steps={ArrowLeft:-1,ArrowRight:1};
 const index=Object.hasOwn(steps,event.key)?Math.min(last,Math.max(0,at+steps[event.key])):event.key==='Home'?0:event.key==='End'?last:null;
 if(index===null)return;
 event.preventDefault();showPoint(entry,index);
}

/** Disposes the chart, its observers and listeners; safe to call when nothing is mounted. */
export function disposeMonthlyChart(){
 if(!current)return;
 const entry=current;current=null;
 entry.events.abort();entry.resize?.disconnect();entry.privacy?.disconnect();entry.chart?.dispose();
}

/** Mounts the chart into `[data-monthly-chart]` under root. Without ECharts the figure is hidden. */
export function mountMonthlyChart(root,series,{money}){
 disposeMonthlyChart();
 const el=root?.querySelector('[data-monthly-chart]');if(!el||series.length<2)return;
 const figure=el.closest('.monthly-chart');
 if(!window.echarts){if(figure)figure.hidden=true;return;}
 const entry={el,series,money,index:null,masked:false,chart:null,live:figure?.querySelector('.capital-live')??null,events:new window.AbortController()};
 current=entry;
 const start=()=>{if(entry.chart||!el.clientWidth||!el.clientHeight)return;entry.chart=window.echarts.init(el,null,{renderer:'canvas',locale:echartsLocale});draw(entry);};
 // The chart starts once its element has a size; a width change redraws it because the bar widths depend on it.
 entry.resize=new window.ResizeObserver(()=>{if(current!==entry)return;if(!entry.chart){start();return;}if(entry.chart.getWidth()!==el.clientWidth||entry.chart.getHeight()!==el.clientHeight){entry.chart.resize();draw(entry);}});
 entry.resize.observe(el);
 // The privacy control toggles a class on <body>; redraw the axes, bars and tooltip without animation.
 entry.privacy=new window.MutationObserver(()=>{if(entry.chart&&isMasked()!==entry.masked)draw(entry);});
 entry.privacy.observe(document.body,{attributes:true,attributeFilter:['class']});
 const signal=entry.events.signal;
 el.addEventListener('keydown',event=>keyStep(entry,event),{signal});
 // Keyboard focus shows the latest month; pointer focus keeps the month under the cursor.
 el.addEventListener('focus',()=>{if(el.matches(':focus-visible'))showPoint(entry,entry.index??series.length-1);},{signal});
 el.addEventListener('blur',()=>entry.chart?.dispatchAction({type:'hideTip'}),{signal});
 start();
}
