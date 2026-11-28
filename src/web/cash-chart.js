import {esc,monthAbbr,fullMonths} from './format.js';
/* Cash balance history (CSH-05) drawn by Apache ECharts (vendor script served locally as window.echarts):
   one currency's month-end balances, and below them each month's flow — recorded movements, recorded spending and
   the neutral remainder «без запису» (CSH-04). Presentation only: amounts stay exact minor-unit strings from the server. */
const font='-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
const ink='#193d40',muted='#56696a',axisMuted='#7d8e8f',gridColor='#e3ebe6',axisColor='#dce5df',green='#087d68';
const signs={EUR:'€',USD:'$',UAH:'₴'};
const fullMonth=period=>`${fullMonths[Number(period.slice(5))-1]} ${period.slice(0,4)}`;

/** Native cash amount with the currency sign after the number: exact cents, or whole units with `digits:0`. */
export function cashAmount(minor,currency,{digits=2,signed=false}={}){
 const value=BigInt(minor),absolute=value<0n?-value:value;
 const text=digits===2?`${new Intl.NumberFormat('uk-UA').format(absolute/100n)},${String(absolute%100n).padStart(2,'0')}`:new Intl.NumberFormat('uk-UA',{maximumFractionDigits:0}).format(Number(absolute)/100);
 return `${value<0n?'−':signed&&value>0n?'+':''}${text} ${signs[currency]??currency}`;
}

/** Monthly run-rate of the regular cash expenses active on `today` (UIP-12): started on or before it and not ended before its
    month. Regular cash expenses are EUR only (CSH-02); an active one in another currency has no exact EUR sum, so the total is
    then unknown (null), as it is without any active one. */
export function cashRunRate(recurring,today){
 const month=String(today).slice(0,7),active=(recurring??[]).filter(r=>r.startDate<=today&&(!r.endMonth||r.endMonth>=month));
 if(!active.length||active.some(r=>r.currency!=='EUR'))return null;
 return active.reduce((sum,r)=>sum+BigInt(r.amountMinor),0n).toString();
}

/** Flow parts in drawing order: up from zero, then down from zero. */
export const cashFlowParts=[
 {key:'in',label:'З рахунків',color:'#3d8fb8'},{key:'unrecordedIn',label:'Без запису',color:'#9fd3c0'},
 {key:'out',label:'На рахунки',color:'#7b8fb3'},{key:'recorded',label:'Витрати',color:'#d9694c'},{key:'unrecordedOut',label:'Без запису',color:'#f0bba8'},
];
const big=value=>BigInt(value??0);
/** Signed minor amounts per part: positive parts go up, negative parts go down. */
export function flowParts(flow){
 if(!flow)return null;
 const unrecorded=big(flow.unrecorded);
 return {in:big(flow.in),unrecordedIn:unrecorded>0n?unrecorded:0n,out:big(flow.out),recorded:-big(flow.recorded),unrecordedOut:unrecorded<0n?unrecorded:0n};
}

/** One currency's observed months, oldest first. Accounts sharing the currency add up; a conflicting month is left out.
    A month's flow exists only when every account observed in it has one. */
export function cashPoints(observations,currency){
 const months=new Map();
 for(const o of observations){
  if(o.currency!==currency)continue;
  const month=months.get(o.period)??{period:o.period,minor:0n,conflicting:false,owner:false,entries:[],flow:{change:0n,in:0n,out:0n,recorded:0n,unrecorded:0n},complete:true};
  if(o.conflicting||o.amountMinor===null)month.conflicting=true;
  else{
   month.minor+=BigInt(o.amountMinor);
   if(o.origin==='owner'){month.owner=true;if(o.entryId)month.entries.push(o.entryId);}
   if(o.changeMinor==null)month.complete=false;
   else for(const [key,field] of [['change','changeMinor'],['in','inMinor'],['out','outMinor'],['recorded','recordedMinor'],['unrecorded','unrecordedMinor']])month.flow[key]+=BigInt(o[field]);
  }
  months.set(o.period,month);
 }
 return [...months.values()].filter(m=>!m.conflicting).sort((a,b)=>a.period.localeCompare(b.period))
  .map(m=>({period:m.period,minor:m.minor.toString(),origin:m.owner?'owner':'workbook',entryId:m.entries.length===1?m.entries[0]:null,
   flow:m.complete?Object.fromEntries(Object.entries(m.flow).map(([k,v])=>[k,v.toString()])):null}));
}
/** Legend entries for the parts any point shows; both remainders share «Без запису». */
export function presentParts(points){
 const shown=new Set();
 for(const p of points){const parts=flowParts(p.flow);if(parts)for(const part of cashFlowParts)if(parts[part.key]!==0n)shown.add(part.key);}
 const legend=[];
 for(const part of cashFlowParts){if(!shown.has(part.key))continue;const same=legend.find(l=>l.label===part.label);if(same)same.keys.push(part.key);else legend.push({label:part.label,keys:[part.key]});}
 return legend;
}

function lines(point,currency,masked){
 const amount=(minor,signed)=>masked?'****':cashAmount(minor,currency,{signed});
 const parts=flowParts(point.flow),rows=[['Залишок',amount(point.minor,false),point.origin==='owner'?'внесено вручну':'з таблиці']];
 if(parts){
  rows.push(['Зміна',amount(point.flow.change,true),'']);
  for(const part of cashFlowParts)if(parts[part.key]!==0n)rows.push([part.label,amount(parts[part.key].toString(),true),'',part.key]);
 }
 return rows;
}
/** Tooltip body: the exact balance with its source, then the change and each non-zero part. */
export function cashTooltip(point,currency,masked=false){
 return `<div class="capital-tip-date">${esc(fullMonth(point.period))}</div>`+lines(point,currency,masked).map(([label,value,note,key])=>
  `<div class="capital-tip-row${key?' cash-tip-part':''}"><span>${key?`<i class="cash-tip-dot is-${key}"></i>`:''}${esc(label)}${note?` <small>${esc(note)}</small>`:''}</span><strong>${esc(value)}</strong></div>`).join('');
}
/** Same content as plain text for the keyboard live region. */
export function cashAnnouncement(point,currency,masked=false){
 return `${fullMonth(point.period)}: `+lines(point,currency,masked).map(([label,value,note])=>`${label.toLocaleLowerCase('uk')} ${value}${note?` (${note})`:''}`).join('; ');
}

/** ECharts option for the chart. Pure: no DOM access, so it is unit-tested directly. */
export function cashChartOption({points,currency,masked=false,width=900,animation=true,onPoint=()=>{}}){
 const values=points.map(p=>Number(p.minor)/100),last=points.length-1,text={fontFamily:font},narrow=width<520;
 // The latest value is tagged right of the plot; phones trade plot width for it, as no other line states that amount.
 const tag=last<0?'':masked?'****':cashAmount(points[last].minor,currency,{digits:0});
 const left=narrow?46:54,right=tag?Math.round(tag.length*7.3+(narrow?28:36)):16;
 const flows=points.map(p=>flowParts(p.flow)),hasFlow=flows.some(Boolean);
 const compact=value=>{const abs=Math.abs(value),[scaled,unit]=abs>=1e6?[abs/1e6,'M']:abs>=1e3?[abs/1e3,'k']:[abs,''];return `${value<0?'−':''}${signs[currency]??''}${scaled.toLocaleString('uk-UA',{maximumFractionDigits:1})}${unit}`;};
 const months={...text,color:axisMuted,fontSize:11.5,margin:12,hideOverlap:true,formatter:period=>period.slice(5)==='01'?`{year|${period.slice(0,4)}}`:monthAbbr[Number(period.slice(5))-1],rich:{year:{...text,fontSize:11.5,fontWeight:700,color:muted}}};
 const category=(gridIndex,labels)=>({type:'category',gridIndex,boundaryGap:true,data:points.map(p=>p.period),axisLine:{lineStyle:{color:axisColor}},axisTick:{show:false},axisLabel:labels?months:{show:false}});
 return {
  animation,animationDuration:500,animationEasing:'cubicOut',
  textStyle:{...text,fontSize:12,color:muted},
  // The balance line on top; the flow bars of the same months below it, sharing the pointer.
  grid:hasFlow?[{left,right,top:30,bottom:'38%'},{left,right,top:'69%',bottom:30}]:[{left,right,top:38,bottom:30}],
  axisPointer:{link:[{xAxisIndex:'all'}]},
  tooltip:{trigger:'axis',confine:true,showDelay:0,hideDelay:60,transitionDuration:0,className:'capital-chart-tip',
   backgroundColor:'#fff',borderColor:'#dbe5df',borderWidth:1,padding:[11,14],textStyle:{...text,fontSize:12,color:ink},
   // ECharts writes these through CSSOM, which the page CSP allows.
   extraCssText:'border-color:#dbe5df;border-radius:12px;box-shadow:0 14px 34px -12px rgba(22,57,52,.28),0 2px 6px rgba(22,57,52,.06);',
   axisPointer:{type:'line',snap:true,animation:false,lineStyle:{color:'rgba(25,61,64,.3)',width:1,type:'solid'}},
   formatter:params=>{const index=(Array.isArray(params)?params[0]:params)?.dataIndex;if(index===undefined||!points[index])return '';onPoint(index);return cashTooltip(points[index],currency,masked);}},
  xAxis:hasFlow?[category(0,false),category(1,true)]:[category(0,true)],
  yAxis:[{type:'value',gridIndex:0,splitNumber:3,boundaryGap:[0,'18%'],axisLine:{show:false},axisTick:{show:false},splitLine:{lineStyle:{color:gridColor,type:[3,5]}},
   axisLabel:{...text,margin:10,color:axisMuted,fontSize:11,formatter:value=>masked?'****':compact(value)}},
   // The bars carry no scale of their own beside the balance axis; exact parts are in the tooltip.
   ...(hasFlow?[{type:'value',gridIndex:1,splitNumber:2,axisLine:{show:false},axisTick:{show:false},splitLine:{show:false},axisLabel:{show:false}}]:[])],
  series:[{
   id:'cash',type:'line',xAxisIndex:0,yAxisIndex:0,data:values,showSymbol:true,symbol:'circle',symbolSize:7,smooth:false,
   lineStyle:{color:green,width:2,cap:'round',join:'round'},itemStyle:{color:green,borderColor:'#fff',borderWidth:2},emphasis:{focus:'none',scale:1.4},
   areaStyle:{color:{type:'linear',x:0,y:0,x2:0,y2:1,colorStops:[{offset:0,color:'rgba(8,125,104,.22)'},{offset:1,color:'rgba(8,125,104,0)'}]}},
   markPoint:{silent:true,symbol:'circle',data:last<0?[]:[{coord:[last,values[last]],symbolSize:22,itemStyle:{color:'rgba(8,125,104,.16)',borderWidth:0},label:{show:false}},
    {coord:[last,values[last]],symbolSize:11,itemStyle:{color:green,borderColor:'#fff',borderWidth:2.5},
     label:tag?{show:true,position:'right',distance:narrow?8:12,formatter:tag,backgroundColor:green,borderRadius:8,padding:[5,9],...text,fontSize:12,fontWeight:650,color:'#fff'}:{show:false}}]},
  },
  // One stack: positive parts rise from zero and negative parts fall from it (same-sign stacking).
  ...(hasFlow?cashFlowParts.map(part=>({id:part.key,name:part.label,type:'bar',xAxisIndex:1,yAxisIndex:1,stack:'flow',barMaxWidth:18,
   itemStyle:{color:part.color,borderRadius:2},emphasis:{disabled:true},
   data:flows.map(f=>f&&f[part.key]!==0n?Number(f[part.key])/100:null)})):[])],
 };
}

/* Browser runtime: one ECharts instance per chart element, disposed with its element. */
const instances=new Map();
let resizeObserver=null,maskedState=null,listening=false;
const masked=()=>document.body.classList.contains('amounts-hidden');
const live=entry=>entry.el.closest('.cash-trend')?.querySelector('.capital-live');
function draw(entry,animation){
 entry.masked=masked();
 entry.chart.setOption(cashChartOption({points:entry.points,currency:entry.currency,masked:entry.masked,width:entry.el.clientWidth,animation,onPoint:index=>{entry.index=index;}}),{notMerge:true});
 const region=live(entry);if(region)region.textContent='';
}
/** The month under a pointer anywhere in the plot columns, or null outside them. */
function monthAt(entry,x,y){
 const grids=entry.chart.getOption().grid.map((_,i)=>i);
 if(!grids.some(gridIndex=>entry.chart.containPixel({gridIndex},[x,y])))return null;
 const index=entry.chart.convertFromPixel({xAxisIndex:0},[x,y]);
 const value=Array.isArray(index)?index[0]:index;
 return Number.isInteger(value)&&entry.points[value]?value:null;
}
function showPoint(entry,index){
 const point=entry.points[index];if(!entry.chart||!point)return;
 entry.index=index;
 entry.chart.dispatchAction({type:'showTip',seriesIndex:0,dataIndex:index});
 const region=live(entry);if(region)region.textContent=cashAnnouncement(point,entry.currency,entry.masked);
}
function keyStep(entry,event){
 const last=entry.points.length-1,steps={ArrowLeft:-1,ArrowRight:1};
 if(!entry.chart)return;
 if(event.key==='Escape'){entry.chart.dispatchAction({type:'hideTip'});return;}
 if(event.key==='Enter'&&entry.index!==null){event.preventDefault();entry.onSelect(entry.points[entry.index]);return;}
 const current=entry.index??last;
 const index=Object.hasOwn(steps,event.key)?Math.min(last,Math.max(0,current+steps[event.key])):event.key==='Home'?0:event.key==='End'?last:null;
 if(index===null)return;
 event.preventDefault();showPoint(entry,index);
}
function start(entry){
 entry.chart=window.echarts.init(entry.el,null,{renderer:'canvas'});draw(entry,entry.animation);
 // A click anywhere in a month's column opens that month (CSH-05).
 entry.chart.getZr().on('click',event=>{const index=monthAt(entry,event.offsetX,event.offsetY);if(index!==null)entry.onSelect(entry.points[index]);});
}
function listen(){
 if(listening)return;listening=true;
 // A chart starts once its element has a size; a width change redraws it because the labels depend on the width.
 resizeObserver=new window.ResizeObserver(records=>{for(const record of records){
  const entry=instances.get(record.target),{width,height}=record.contentRect;if(!entry||!width||!height)continue;
  if(!entry.chart)start(entry);
  else if(entry.chart.getWidth()!==Math.round(width)||entry.chart.getHeight()!==Math.round(height)){entry.chart.resize();draw(entry,false);}
 }});
 // The privacy control toggles a class on <body>; redraw the scale, labels and tooltips without animation.
 new window.MutationObserver(()=>{if(masked()===maskedState)return;maskedState=masked();for(const entry of instances.values())if(entry.chart)draw(entry,false);}).observe(document.body,{attributes:true,attributeFilter:['class']});
 maskedState=masked();
}

/** Mounts the chart placeholders under root and disposes charts whose elements left the page.
    `onSelect(point)` runs for a clicked month or Enter on the announced month. */
export function mountCashChart(root,{points,currency,onSelect=()=>{}}){
 for(const [el,entry] of instances)if(!el.isConnected){resizeObserver?.unobserve(el);entry.chart?.dispose();instances.delete(el);}
 const targets=[...root.querySelectorAll('[data-cash-chart]')].filter(el=>!instances.has(el));
 if(!targets.length)return;
 if(!window.echarts){for(const el of targets)el.closest('.cash-trend')?.classList.add('is-unavailable');return;}
 listen();
 // UIP-02: no chart draw-in.
 const animation=false;
 for(const el of targets){
  const entry={el,points,currency,onSelect,animation,index:null,masked:false,chart:null};
  instances.set(el,entry);
  if(el.clientWidth&&el.clientHeight)start(entry);
  resizeObserver.observe(el);
  el.addEventListener('keydown',event=>keyStep(entry,event));
  // Keyboard focus shows the latest month; pointer focus keeps the month under the cursor.
  el.addEventListener('focus',()=>{if(el.matches(':focus-visible'))showPoint(entry,entry.index??entry.points.length-1);});
  el.addEventListener('blur',()=>entry.chart?.dispatchAction({type:'hideTip'}));
 }
}
