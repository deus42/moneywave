import {esc,echartsLocale} from './format.js';
/* Capital history charts drawn by Apache ECharts (vendor script served locally as window.echarts).
   Presentation only: amounts stay exact minor-unit strings from the protected server. The charts plot EUR,
   while record labels, tooltips and announcements print from the source strings. */
// Bank accounts and physical cash form one cash component. IBKR and crypto stay first: the investment chart reuses them.
export const capitalComponents=[
 {field:'brokerMinor',label:'IBKR',tone:'ibkr'},
 {field:'cryptoMinor',label:'Крипто',tone:'crypto',count:'cryptoValuedCount'},
 {field:'bankMinor',label:'Гроші',tone:'banks',count:'bankValuedCount'},
];
export const capitalNetWorth={field:'knownMinor',label:'Капітал',tone:'net-worth',count:'valuedCount'};
export const capitalInvestmentTotal={field:'knownMinor',label:'Усього',tone:'net-worth',count:'valuedCount'};
/** Капітал change over the selected period (UIP-12): the exact BigInt difference between the last and the first valued point.
    It includes deposits, withdrawals and revaluation, so it is never shown as a return. Null with fewer than two valued points. */
export function capitalPeriodDelta(points){
 const valued=(points??[]).filter(p=>p.valuedCount>0&&p.knownMinor!=null);
 if(valued.length<2)return null;
 return {diffMinor:(BigInt(valued.at(-1).knownMinor)-BigInt(valued[0].knownMinor)).toString(),from:valued[0].asOf};
}
export const capitalInvestments=[...capitalComponents,capitalInvestmentTotal];
// Investments only: the same external flows (for cash, the same stored euros) in the S&P 500 (CSPX), one dashed twin per
// evidenced source scope in its component's colour (IPF-11). One chip shows or hides all; a twin also follows its component's chip.
export const capitalBenchmarks=[{field:'brokerSpxMinor',label:'IBKR у S&P 500',tone:'ibkr',of:'brokerMinor'},{field:'nearSpxMinor',label:'NEAR у S&P 500',tone:'crypto',of:'cryptoMinor'},{field:'bankSpxMinor',label:'Гроші в S&P 500',tone:'banks',of:'bankMinor'}];
export const capitalBenchmarkToggle='spx';
/** Visible rows with each shown twin right after its component, where the twin has a value on that date. */
export function withTwins(series,point,hidden){
 return series.flatMap(s=>{const twin=capitalBenchmarks.find(t=>t.of===s.field);return twin&&!hidden.has(capitalBenchmarkToggle)&&point[twin.field]!=null?[s,twin]:[s];});
}
export const capitalChartLayout={components:{left:8,right:54,top:24,bottom:30},'net-worth':{left:8,right:54,top:34,bottom:30},investments:{left:8,right:54,top:24,bottom:30}};

const font='-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
const ink='#193d40',muted='#56696a',axisMuted='#7d8e8f';
const fallbackColors={ibkr:'#f59e0b',crypto:'#7c5cff',banks:'#10b981',cash:'#4e86b5','net-worth':'#10b981'};
// Legend visibility lasts for the page session, across period changes and re-renders.
const hiddenFields=new Set();
// Investments: the S&P 500 twins start hidden (owner, 2026-10-07); the chip shows them for the session.
const hiddenInvestments=new Set(['knownMinor',capitalBenchmarkToggle]);
const investmentMode='components';

const dayTime=asOf=>Date.parse(`${asOf.slice(0,10)}T00:00:00Z`);
const eur=minor=>minor===null?null:Number(minor)/100;
const byMinorDesc=(a,b)=>BigInt(b.minor)>BigInt(a.minor)?1:BigInt(b.minor)<BigInt(a.minor)?-1:0;

/** Exact minor-unit string, or null when the component is unknown on that date. */
export function capitalValue(point,series){
 const value=point[series.field];
 return value==null||(series.count&&point[series.count]===0)?null:String(value);
}

/** Record high per series by exact integer comparison; ties keep the earliest date. */
export function capitalPeaks(points,series){
 return series.flatMap(s=>{
  let peak=null;
  points.forEach((point,index)=>{
   const minor=capitalValue(point,s);if(minor===null)return;
   if(!peak||BigInt(minor)>BigInt(peak.minor)||(BigInt(minor)===BigInt(peak.minor)&&point.asOf<peak.asOf))peak={field:s.field,label:s.label,tone:s.tone,index,minor,asOf:point.asOf};
  });
  return peak?[peak]:[];
 });
}

/** Compact amount: €0, €850, €12,5k, €1,2M. */
/** Days missing from a daily history: a step over four days right after a daily step, and over three times the next step.
    Month-end history, its switch to daily points and sparse samples stay solid (design pass, 2026-10-23). */
export function capitalGaps(times){
 const day=864e5,steps=times.slice(1).map((t,i)=>t-times[i]),gaps=new Set();
 // A step over 4 days after daily points, or after another gap, is a gap, unless month-end history resumes after it.
 steps.forEach((step,i)=>{const prev=steps[i-1],next=steps[i+1];if(step>4*day&&prev!==undefined&&(prev<=2*day||gaps.has(i))&&(next===undefined||next<25*day||step>3*next))gaps.add(i+1);});
 return gaps;
}
export function compactEuro(value){
 const abs=Math.abs(value),[scaled,unit]=abs>=1e6?[abs/1e6,'M']:abs>=1e3?[abs/1e3,'k']:[abs,''];
 return `${value<0?'−':''}€${scaled.toLocaleString('uk-UA',{maximumFractionDigits:2})}${unit}`;
}

function pointMeta(point,date){
 return [point.missingCount>0?`без оцінки: ${point.missingCount}`:'',point.cryptoUnpricedCount>0?'крипто частково без ціни':'',
  point.brokerCarriedForward&&point.brokerObservedAt?`IBKR на ${date(point.brokerObservedAt)}`:''].filter(Boolean);
}
function pointDate(point,date){return date(point.asOf)+(point.cryptoQuoteAt?` · ${point.cryptoQuoteAt.slice(11,16)} UTC · пік NEAR`:'');}

/** Tooltip body: exact visible values and an optional, independently sourced full total. */
export function capitalTooltip(point,series,{money,date,masked=false,total=false,totalSeries=capitalNetWorth,context=true,records=new Set(),record='Рекорд'}){
 const amount=minor=>minor===null?'—':masked?'****':money(minor,2);
 const row=(s,isTotal=false)=>`<div class="capital-tip-row${isTotal?' capital-tip-total':''}"><span>${isTotal?'':`<i class="capital-line-${s.tone}${s.of?' capital-twin':''}"></i>`}${esc(s.label)}${records.has(s.field)?`<em class="capital-tip-record">${record}</em>`:''}</span><strong>${esc(amount(capitalValue(point,s)))}</strong></div>`;
 const meta=context?pointMeta(point,date):[];
 return `<div class="capital-tip-date">${esc(pointDate(point,date))}</div>${series.map(s=>row(s)).join('')}${total?row(totalSeries,true):''}${meta.length?`<div class="capital-tip-meta">${esc(meta.join(' · '))}</div>`:''}`;
}

/** Same content as plain text for the keyboard live region. */
export function capitalAnnouncement(point,series,{money,date,masked=false,total=false,totalSeries=capitalNetWorth,context=true}){
 const amount=minor=>minor===null?'немає оцінки':masked?'****':money(minor,2);
 const rows=[...series.filter(s=>!total||s!==totalSeries),...(total?[totalSeries]:[])].map(s=>`${s.label} ${amount(capitalValue(point,s))}`);
 return [pointDate(point,date),...rows,...(context?pointMeta(point,date):[])].join('; ');
}

function recordText(peak,{record,money,date,masked,detailed}){
 const amount=masked?'****':money(peak.minor,0);
 return detailed?{tag:`${record} · ${date(peak.asOf)}`,amount}:{tag:record,amount};
}
function alpha(color,opacity){
 const hex=/^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(color.trim())?.[1];if(!hex)return null;
 const full=hex.length===3?[...hex].map(c=>c+c).join(''):hex,n=Number.parseInt(full,16);
 return `rgba(${n>>16},${(n>>8)&255},${n&255},${opacity})`;
}

/** ECharts option for one chart. Pure: no DOM access, so it is unit-tested directly. */
// The soft chart style the owner chose (2026-10-24, option A «М'яко»): thick lines, soft fills, a quiet right-hand scale,
// a dashed pointer and a white floating tooltip.
const tipStyle={backgroundColor:'#fff',borderWidth:0,padding:[12,14],
 // ECharts writes these through CSSOM, which the page CSP allows.
 extraCssText:'border-radius:12px;box-shadow:0 12px 32px -12px rgba(16,24,22,.35);',
 axisPointer:{type:'line',snap:true,animation:false,lineStyle:{color:'#14201f',opacity:.28,width:1,type:[4,4]}}};
// A quiet scale on the right (owner, 2026-10-24: «шкали немає, я б зробив акуратно»): a few compact amounts and faint guides.
const scaleAxis=masked=>({type:'value',position:'right',splitNumber:3,axisLine:{show:false},axisTick:{show:false},
 axisLabel:{fontFamily:font,color:'#9aa6a4',fontSize:11,margin:10,formatter:value=>masked?'****':compactEuro(value)},splitLine:{lineStyle:{color:'#eef2f0'}}});
const softArea=(color,top,bottom=0)=>({color:{type:'linear',x:0,y:0,x2:0,y2:1,colorStops:[{offset:0,color:alpha(color,top)??color},{offset:1,color:alpha(color,bottom)??color}]}});
// Bands from the bottom: IBKR (a thin carried-forward base), cash, then crypto, whose swings shape the top edge, the whole capital.
export const capitalStack=['brokerMinor','bankMinor','cryptoMinor'].map(field=>capitalComponents.find(s=>s.field===field));

/** Overview and Investments history as stacked bands (owner, 2026-10-24: «Огляд — одним графіком … з комбінованих полос,
    в інвестиціях більш подробно, але щоб однаково»). The top edge is the whole capital; an unknown part adds nothing, as in
    its known total. Investments add band toggles, every part in the tooltip and one dashed «S&P 500» line: the shown parts
    with each evidenced source scope replaced by its S&P 500 twin. */
export function capitalStackOption({points,kind,colors=fallbackColors,hidden=kind==='investments'?hiddenInvestments:hiddenFields,money,date,masked=false,animation=false,onPoint=()=>{}}){
 const investments=kind==='investments',times=points.map(p=>dayTime(p.asOf)),text={fontFamily:font};
 const parts=capitalStack.filter(s=>!investments||!hidden.has(s.field)),color=s=>colors[s.tone]||fallbackColors[s.tone];
 const value=(p,s)=>eur(capitalValue(p,s))??0;
 const twins=investments?capitalBenchmarks.filter(t=>points.some(p=>p[t.field]!=null)):[],showTwins=twins.length>0&&!hidden.has(capitalBenchmarkToggle);
 const spx=showTwins?points.map((p,i)=>{let any=false,sum=0;for(const s of parts){const twin=twins.find(t=>t.of===s.field),own=twin&&p[twin.field]!=null?Number(p[twin.field])/100:null;if(own!==null)any=true;sum+=own??value(p,s);}return [times[i],any?sum:null,i];}):[];
 const last=points.length-1;let below=0;
 const series=parts.map((s,n)=>{
  const c=color(s),top=last<0?0:below+value(points[last],s);below=top;
  return {id:s.field,name:s.label,type:'line',stack:'capital',z:2+n,showSymbol:false,symbol:'circle',symbolSize:10,connectNulls:true,smooth:false,
   data:points.map((p,i)=>[times[i],value(p,s),i]),lineStyle:{color:c,width:2.5,cap:'round',join:'round'},itemStyle:{color:c,borderColor:'#fff',borderWidth:2.5},
   areaStyle:softArea(c,.42,.2),emphasis:{focus:'none',scale:false},
   markPoint:last<0?undefined:{silent:true,symbol:'circle',symbolSize:11,itemStyle:{color:c,borderColor:'#fff',borderWidth:3},label:{show:false},data:[{coord:[times[last],top]}]}};
 });
 const rows=[...parts].reverse();
 return {animation,useUTC:true,textStyle:{...text,fontSize:12,color:muted},grid:{...capitalChartLayout[kind]},
  tooltip:{trigger:'axis',confine:true,showDelay:0,hideDelay:60,transitionDuration:0,className:'capital-chart-tip',textStyle:{...text,fontSize:12,color:ink},...tipStyle,
   formatter:params=>{
    const list=Array.isArray(params)?params:[params],hit=list.find(p=>Array.isArray(p.value)&&p.value.length>2),index=hit?hit.value[2]:list[0]?.dataIndex;
    if(index===undefined||index<0||!points[index])return '';
    onPoint(index);
    return capitalTooltip(points[index],showTwins?withTwins(rows,points[index],hidden):rows,{money,date,masked,total:true,totalSeries:investments?capitalInvestmentTotal:capitalNetWorth,context:!investments});
   }},
  xAxis:{type:'time',min:times[0],max:times.at(-1),axisLine:{show:false},axisTick:{show:false},splitLine:{show:false},axisLabel:{...text,color:axisMuted,fontSize:12,margin:14,hideOverlap:true}},
  yAxis:{...scaleAxis(masked),min:0,boundaryGap:[0,'10%']},
  series:[...series,...(showTwins?[{id:'spx',name:'S&P 500',type:'line',z:20,data:spx,showSymbol:false,connectNulls:true,smooth:false,silent:true,
   lineStyle:{color:'#3b4a47',width:1.75,type:[6,5],opacity:.8,cap:'round'},emphasis:{disabled:true}}]:[])]};
}

export function capitalChartOption({points,kind,mode=investmentMode,colors=fallbackColors,allTime=true,hidden=kind==='investments'?hiddenInvestments:hiddenFields,money,date,masked=false,animation=true,onPoint=()=>{}}){
 if(isComposition(kind,mode))return capitalStackOption({points,kind,colors,hidden,money,date,masked,animation,onPoint});
 const components=isComposition(kind,mode),series=kindSeries(kind,mode),totalSeries=kind==='investments'?capitalInvestmentTotal:capitalNetWorth;
 const shown=s=>!components||!hidden.has(s.field);
 const twins=kind==='investments'?capitalBenchmarks.filter(t=>points.some(p=>p[t.field]!=null)):[],twinShown=t=>!hidden.has(capitalBenchmarkToggle)&&!hidden.has(t.of);
 const times=points.map(p=>dayTime(p.asOf)),record=allTime?'Рекорд':'Макс',gaps=capitalGaps(times);
 // The Investments history marks no records (owner, 2026-10-07: «прибери рекорди»); the overview keeps them.
 const peaks=new Map(kind==='investments'?[]:capitalPeaks(points,series).map(p=>[p.field,p])),totalPeak=kind==='components'?capitalPeaks(points,[capitalNetWorth]):[];
 const text={fontFamily:font};
 // UIP-03: the headline above the chart states the latest value, so the chart adds no value tag or level line for it.
 const grid={...capitalChartLayout[kind]};
 return {
  animation,animationDuration:650,animationDurationUpdate:320,animationEasing:'cubicOut',animationEasingUpdate:'cubicOut',
  useUTC:true,
  textStyle:{...text,fontSize:12,color:muted},
  grid,
  legend:{show:false,data:[...series,...twins].map(s=>s.label),selected:Object.fromEntries([...series.map(s=>[s.label,shown(s)]),...twins.map(t=>[t.label,twinShown(t)])])},
  tooltip:{trigger:'axis',confine:true,showDelay:0,hideDelay:60,transitionDuration:0,className:'capital-chart-tip',textStyle:{...text,fontSize:12,color:ink},...tipStyle,
   formatter:params=>{
    // A line carries each point's own index: a break inserted at a gap shifts its data index.
    const list=(Array.isArray(params)?params:[params]).filter(p=>!String(p.seriesId).endsWith('-gap')),hit=list.find(p=>Array.isArray(p.value)&&p.value.length>2),index=hit?hit.value[2]:list[0]?.dataIndex;
    if(index===undefined||index<0||!points[index])return '';
    onPoint(index);
    const rows=series.filter(s=>(!components||s!==totalSeries)&&shown(s)&&list.some(p=>p.seriesId===s.field));
    return capitalTooltip(points[index],twins.length?withTwins(rows,points[index],hidden):rows,{money,date,masked,total:components,totalSeries,context:kind!=='investments',record,records:new Set([...peaks.values(),...totalPeak].filter(p=>p.index===index).map(p=>p.field))});
   }},
  xAxis:{type:'time',min:times[0],max:times.at(-1),axisLine:{show:false},axisTick:{show:false},splitLine:{show:false},
   axisLabel:{...text,color:axisMuted,fontSize:12,margin:14,hideOverlap:true}},
  // A quiet right-hand scale (option A with a scale, 2026-10-24).
  yAxis:{...scaleAxis(masked),boundaryGap:[0,components?'8%':'16%']},
  series:[...series.map((s,n)=>{
   const color=colors[s.tone]||fallbackColors[s.tone];
   const values=points.map((p,i)=>[times[i],eur(capitalValue(p,s))]),lastIndex=values.findLastIndex(v=>v[1]!==null),last=values[lastIndex];
   // UIP-03: a record is marked only where it is not the latest point, which the headline or legend already states.
   const peak=peaks.get(s.field)?.index===lastIndex?undefined:peaks.get(s.field);
   const label=peak&&recordText(peak,{record,money,date,masked,detailed:!components});
   const end=last?[{coord:last,symbolSize:11,itemStyle:{color,borderColor:'#fff',borderWidth:3},label:{show:false}}]:[];
   return {
    id:s.field,name:s.label,type:'line',z:10-n,
    // Missing days break the line; a dashed segment of the same colour joins the two known points.
    data:gaps.size?values.flatMap((v,i)=>gaps.has(i)?[[(times[i-1]+times[i])/2,null,-1],[...v,i]]:[[...v,i]]):values,
    showSymbol:false,symbol:'circle',symbolSize:components?9:10,connectNulls:false,smooth:false,
    lineStyle:{color,width:components?2.5:2.75,cap:'round',join:'round'},
    itemStyle:{color,borderColor:'#fff',borderWidth:2},
    emphasis:{focus:'none',scale:false},
    // Each line carries a soft area that fades out before the axis; component fills stay light enough to read the lines
    // through each other (owner, 2026-10-23: «красивіше графіки»).
    areaStyle:softArea(color,components?.18:.25),
    markPoint:peak||end.length?{
     silent:true,symbol:'circle',symbolSize:11,
     itemStyle:{color:'#fff',borderColor:color,borderWidth:2.5},
     label:{show:true,position:'top',distance:8,padding:components?[4,8]:[5,9],borderRadius:6,backgroundColor:'#fff',borderColor:'#d3d9d6',borderWidth:1,
      formatter:label?components?`{tag|${label.tag}} {value|${label.amount}}`:`{tag|${label.tag}}\n{value|${label.amount}}`:'',
      rich:{tag:{...text,fontSize:10.5,fontWeight:700,color,lineHeight:components?16:15},value:{...text,fontSize:components?12.5:15,fontWeight:650,color:ink,lineHeight:components?16:20}}},
     data:[...(peak?[{coord:[times[peak.index],eur(peak.minor)]}]:[]),...end],
    }:undefined,
   };
  }),...series.flatMap((s,n)=>{
   // The dashed joins share the line's name, so the legend hides them together; they take no tooltip.
   const color=colors[s.tone]||fallbackColors[s.tone],v=i=>eur(capitalValue(points[i],s));
   const data=[...gaps].filter(i=>v(i-1)!==null&&v(i)!==null).flatMap(i=>[[times[i-1],v(i-1)],[times[i],v(i)],[times[i]+1,null]]);
   return data.length?[{id:`${s.field}-gap`,name:s.label,type:'line',z:9-n,data,showSymbol:false,connectNulls:false,smooth:false,silent:true,tooltip:{show:false},legendHoverLink:false,
    lineStyle:{color,width:components?1.5:1.75,type:[4,4],opacity:.8,cap:'round'},emphasis:{disabled:true}}]:[];
  }),...twins.map(t=>{
   // Monthly broker twins join across daily capital dates; a twin ends where its alternative ends.
   const color=colors[t.tone]||fallbackColors[t.tone];
   return {id:t.field,name:t.label,type:'line',z:3,data:points.map((p,i)=>[times[i],eur(p[t.field]??null)]),showSymbol:false,symbol:'circle',symbolSize:7,connectNulls:true,smooth:false,
    lineStyle:{color,width:1.5,type:[5,4],opacity:.9,cap:'round'},itemStyle:{color,borderColor:'#fff',borderWidth:2},emphasis:{focus:'none',scale:false}};
  })],
 };
}

const recordGap=11.5; // marker radius plus label distance, as configured in the markPoint label
const inflate=(r,d)=>({left:r.left-d,top:r.top-d,right:r.right+d,bottom:r.bottom+d});
const intersects=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
function segmentHits(x1,y1,x2,y2,r){
 let t0=0,t1=1;const dx=x2-x1,dy=y2-y1;
 for(const [p,q] of [[-dx,x1-r.left],[dx,r.right-x1],[-dy,y1-r.top],[dy,r.bottom-y1]]){
  if(p===0){if(q<0)return false;continue;}
  const t=q/p;
  if(p<0){if(t>t1)return false;if(t>t0)t0=t;}else{if(t<t0)return false;if(t<t1)t1=t;}
 }
 return true;
}
function lineCrossings(paths,rect){
 let hits=0;
 for(const path of paths)for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i];
  if(!a||!b||(a[0]<rect.left&&b[0]<rect.left)||(a[0]>rect.right&&b[0]>rect.right))continue;
  if(segmentHits(a[0],a[1],b[0],b[1],rect))hits++;
 }
 return hits;
}

/** Chooses a spot beside each record point (marks sorted by value, highest first): inside the plot, clear of other labels
    and points, crossing as few lines as possible. Offsets are relative to ECharts' default "top" label position. */
export function placeRecordLabels(marks,bounds,paths=[]){
 const taken=marks.map(m=>({left:m.x-7,top:m.y-7,right:m.x+7,bottom:m.y+7}));
 return marks.map((mark,index)=>{
  const {x,y,width:w,height:h}=mark,above=y-recordGap-h,below=y+recordGap,middle=y-h/2;
  const spots=[[x-w/2,above,true],[x-8,above,true],[x+8-w,above,true],[x+recordGap,middle,false],[x-recordGap-w,middle,false],[x-w/2,below,true],[x-8,below,true],[x+8-w,below,true]];
  let best=null;
  for(const [rawLeft,rawTop,slides] of spots){
   const left=slides?Math.min(Math.max(rawLeft,bounds.left),bounds.right-w):rawLeft;
   const top=slides?rawTop:Math.min(Math.max(rawTop,bounds.top),bounds.bottom-h);
   const rect={left,top,right:left+w,bottom:top+h};
   if(rect.left<bounds.left-.5||rect.right>bounds.right+.5||rect.top<bounds.top-.5||rect.bottom>bounds.bottom+.5)continue;
   if(taken.some(r=>intersects(inflate(r,3),rect)))continue;
   const cost=lineCrossings(paths,inflate(rect,1));
   if(!best||cost<best.cost)best={rect,cost};
   if(cost===0)break;
  }
  // The highest record always keeps its label; others show one only where it stays clear of every line.
  const show=index===0||best?.cost===0;
  best??={rect:{left:Math.min(Math.max(x-w/2,bounds.left),bounds.right-w),top:Math.max(above,bounds.top),right:0,bottom:0}};
  best.rect.right=best.rect.left+w;best.rect.bottom=best.rect.top+h;
  if(show)taken.push(best.rect);
  return {id:mark.id,show,offset:[Math.round(best.rect.left-(x-w/2)),Math.round(best.rect.top-above)]};
 });
}

/** The overview history chart: one stacked chart without toggles or records (owner, 2026-10-24); the coloured part sums
    in the headline name its bands. */
export function capitalOverviewCard(){
 return `<figure class="capital-card capital-card-overview"><div class="capital-plot"><div class="capital-chart" data-capital-chart="components" data-capital-overview tabindex="0" role="img" aria-label="Капітал: смуги Гроші, IBKR і Крипто. Стрілки вліво й вправо перемикають дати"></div></div><p class="capital-live" aria-live="polite"></p></figure>`;
}

export function investmentHistoryHtml({hidden=hiddenInvestments,benchmark=false}={}){
 const allHidden=capitalComponents.every(s=>hidden.has(s.field));
 const legend=capitalComponents.map(s=>`<button type="button" class="capital-legend-item capital-line-${s.tone}" data-capital-toggle="${s.field}" aria-pressed="${!hidden.has(s.field)}"><i aria-hidden="true"></i>${esc(s.label)}</button>`).join('')
  +(benchmark?`<button type="button" class="capital-legend-item capital-legend-twin" data-capital-toggle="${capitalBenchmarkToggle}" aria-pressed="${!hidden.has(capitalBenchmarkToggle)}" title="Ті самі гроші в S&amp;P 500 (CSPX): пунктир — усі показані смуги, де кожне джерело вкладено в S&amp;P 500"><i aria-hidden="true"></i>S&amp;P 500</button>`:'');
 return `<figure class="capital-card capital-card-investments${allHidden?' is-empty':''}"><figcaption class="capital-card-head"><h3>Історія капіталу</h3></figcaption><div class="capital-legend invest-chart-legend" role="group" aria-label="Лінії інвестиційного графіка">${legend}</div><div class="capital-plot"><div class="capital-chart" data-capital-chart="investments" tabindex="0" role="img" aria-label="${investmentChartLabel()}"></div><p class="capital-empty"${allHidden?'':' hidden'}>Обери актив</p></div><p class="capital-live" aria-live="polite"></p></figure>`;
}

/* Browser runtime: one ECharts instance per chart element, disposed with its element. */
const instances=new Map();
let resizeObserver=null,measure=null,maskedState=null,listening=false;
const masked=()=>document.body.classList.contains('amounts-hidden');
const isComposition=(kind)=>kind==='components'||kind==='investments';
const kindSeries=(kind)=>isComposition(kind)?capitalComponents:[capitalNetWorth];
const hiddenSeries=entry=>entry.kind==='investments'?hiddenInvestments:hiddenFields;
const visibleSeries=entry=>kindSeries(entry.kind,entry.mode).filter(s=>!isComposition(entry.kind,entry.mode)||!hiddenSeries(entry).has(s.field));
const investmentChartLabel=()=>`Інвестиційний капітал: стрілки вліво й вправо перемикають дати`;

function toneColors(host){
 const probe=document.createElement('i'),colors={};host.append(probe);
 for(const tone of Object.keys(fallbackColors)){probe.className=`capital-line-${tone}`;colors[tone]=window.getComputedStyle(probe).getPropertyValue('--capital-color').trim()||fallbackColors[tone];}
 probe.remove();return colors;
}
function textWidth(text,size,weight){
 measure??=document.createElement('canvas').getContext('2d');
 if(!measure)return text.length*size*.62;
 measure.font=`${weight} ${size}px ${font}`;return measure.measureText(text).width;
}
function recordSize(peak,entry){
 const detailed=!isComposition(entry.kind,entry.mode),{tag,amount}=recordText(peak,{record:entry.allTime?'Рекорд':'Макс',money:entry.money,date:entry.date,masked:entry.masked,detailed});
 if(detailed)return {width:Math.max(textWidth(tag,10.5,700),textWidth(amount,15,650))+20,height:47};
 return {width:textWidth(tag,10.5,700)+textWidth(' ',12.5,400)+textWidth(amount,12.5,650)+18,height:26};
}
function placeRecords(entry){
 if(isComposition(entry.kind,entry.mode))return;
 const {chart}=entry,width=chart?.getWidth(),height=chart?.getHeight(),margin=entry.grid??capitalChartLayout[entry.kind];
 if(!width||!height)return;
 const marks=capitalPeaks(entry.points,visibleSeries(entry)).sort(byMinorDesc).map(peak=>{
  const [x,y]=chart.convertToPixel({seriesId:peak.field},[dayTime(peak.asOf),eur(peak.minor)])??[];
  return {id:peak.field,x,y,...recordSize(peak,entry)};
 }).filter(m=>Number.isFinite(m.x)&&Number.isFinite(m.y));
 if(!marks.length)return;
 // Axes are linear, so two reference conversions map every point to pixels.
 const times=entry.points.map(p=>dayTime(p.asOf)),[x0,y0]=chart.convertToPixel({gridIndex:0},[times[0],0]),[x1,y1]=chart.convertToPixel({gridIndex:0},[times.at(-1),1]);
 const px=t=>x0+(t-times[0])*(x1-x0)/((times.at(-1)-times[0])||1),py=v=>y0+v*(y1-y0);
 const paths=visibleSeries(entry).map(s=>entry.points.map((p,i)=>{const v=eur(capitalValue(p,s));return v===null?null:[px(times[i]),py(v)];}));
 const places=placeRecordLabels(marks,{left:2,top:2,right:width-margin.right-2,bottom:height-margin.bottom-2},paths),key=JSON.stringify(places);
 if(key===entry.places)return;
 entry.places=key;
 chart.setOption({series:places.map(p=>({id:p.id,markPoint:{label:{show:p.show,position:'top',offset:p.offset}}}))});
}
function syncEmpty(entry){
 const empty=isComposition(entry.kind,entry.mode)&&visibleSeries(entry).length===0,card=entry.el.closest('.capital-card');
 card?.classList.toggle('is-empty',empty);
 const note=card?.querySelector('.capital-empty');if(note)note.hidden=!empty;
}
function draw(entry,animation){
 entry.masked=masked();
 entry.places=null;entry.focus=null;
 const option=capitalChartOption({points:entry.points,kind:entry.kind,mode:entry.mode,colors:entry.colors,allTime:entry.allTime,money:entry.money,date:entry.date,masked:entry.masked,animation,onPoint:index=>{entry.index=index;}});
 entry.grid=option.grid;entry.twins=capitalBenchmarks.filter(t=>option.series.some(s=>s.id===t.field));entry.gaps=option.series.filter(s=>String(s.id).endsWith('-gap')).map(s=>s.id);
 entry.chart.setOption(option,{notMerge:true});
 const live=entry.el.closest('.capital-card')?.querySelector('.capital-live');if(live)live.textContent='';
 placeRecords(entry);syncEmpty(entry);
}
function showPoint(entry,index){
 const point=entry.points[index];if(!entry.chart||!point||!visibleSeries(entry).length)return;
 entry.index=index;
 const margin=entry.grid??capitalChartLayout[entry.kind],x=entry.chart.convertToPixel({xAxisIndex:0},dayTime(point.asOf));
 entry.chart.dispatchAction({type:'showTip',x,y:margin.top+(entry.chart.getHeight()-margin.top-margin.bottom)/2});
 const live=entry.el.closest('.capital-card')?.querySelector('.capital-live');
 if(live)live.textContent=capitalAnnouncement(point,entry.kind==='investments'?withTwins(visibleSeries(entry),point,hiddenSeries(entry)):visibleSeries(entry),{money:entry.money,date:entry.date,masked:entry.masked,total:isComposition(entry.kind,entry.mode),totalSeries:entry.kind==='investments'?capitalInvestmentTotal:capitalNetWorth,context:entry.kind!=='investments'});
}
function keyStep(entry,event){
 const last=entry.points.length-1,steps={ArrowLeft:-1,ArrowRight:1};
 if(!entry.chart)return;
 if(event.key==='Escape'){entry.chart.dispatchAction({type:'hideTip'});return;}
 const current=entry.index??last;
 const index=Object.hasOwn(steps,event.key)?Math.min(last,Math.max(0,current+steps[event.key])):event.key==='Home'?0:event.key==='End'?last:null;
 if(index===null)return;
 event.preventDefault();showPoint(entry,index);
}
// Hovering or focusing a legend entry dims the other lines; chart hover keeps every line at full strength.
function focusSeries(entry,field){
 if(!entry.chart||entry.focus===field)return;
 entry.focus=field;
 entry.chart.setOption({series:[...kindSeries(entry.kind,entry.mode).filter(s=>entry.chart.getOption().series.some(x=>x.id===s.field)).map(s=>{const opacity=!field||s.field===field?1:.16;return {id:s.field,lineStyle:{opacity},areaStyle:{opacity:!field||s.field===field?1:.35},markPoint:{itemStyle:{opacity},label:{opacity}}};}),
  ...(entry.twins??[]).map(t=>({id:t.field,lineStyle:{opacity:!field||field===t.of||field===capitalBenchmarkToggle?.9:.16}})),
  ...(entry.gaps??[]).map(id=>({id,lineStyle:{opacity:!field||id===`${field}-gap`?.8:.16}}))]});
}
function emphasize(button,on){
 const field=button?.dataset.capitalToggle;if(!field)return;
 const card=button.closest('.capital-card');
 for(const entry of instances.values())if(entry.el.closest('.capital-card')===card&&isComposition(entry.kind,entry.mode))focusSeries(entry,on&&!hiddenSeries(entry).has(field)?field:null);
}
function toggleSeries(button,event){
 const field=button.dataset.capitalToggle,series=capitalComponents.find(s=>s.field===field),card=button.closest('.capital-card');if((!series&&field!==capitalBenchmarkToggle)||!card)return;
 const hidden=card.classList.contains('capital-card-investments')?hiddenInvestments:hiddenFields;
 if(hidden.has(field))hidden.delete(field);else hidden.add(field);
 // A band toggle redraws, so the stack, its end dots and the S&P 500 line follow the shown bands.
 for(const entry of instances.values())if(entry.el.closest('.capital-card')===card&&entry.chart&&isComposition(entry.kind,entry.mode)){
  entry.chart.dispatchAction({type:'hideTip'});draw(entry,false);
 }
 card.querySelectorAll('[data-capital-toggle]').forEach(b=>b.setAttribute('aria-pressed',String(!hidden.has(b.dataset.capitalToggle))));
 // Touch hover sticks after a tap, so only a mouse pointer or keyboard focus keeps the other bands dimmed.
 emphasize(button,(event.pointerType==='mouse'&&button.matches(':hover'))||button.matches(':focus-visible'));
}
function relayout(){for(const entry of instances.values())if(entry.chart){entry.chart.resize();placeRecords(entry);}}
function start(entry){
 entry.chart=window.echarts.init(entry.el,null,{renderer:'canvas',locale:echartsLocale});
 draw(entry,entry.animation);
}
function listen(){
 if(listening)return;listening=true;
 // Charts start once their element has a size (the overview can render behind an open detail panel).
 resizeObserver=new window.ResizeObserver(records=>{for(const record of records){
  const entry=instances.get(record.target),{width,height}=record.contentRect;if(!entry||!width||!height)continue;
  if(!entry.chart)start(entry);
  else if(entry.chart.getWidth()!==Math.round(width)||entry.chart.getHeight()!==Math.round(height)){entry.chart.resize();placeRecords(entry);}
 }});
 // The privacy control toggles a class on <body>; redraw axis labels, records and tooltips without animation.
 new window.MutationObserver(()=>{if(masked()===maskedState)return;maskedState=masked();for(const entry of instances.values())if(entry.chart)draw(entry,false);}).observe(document.body,{attributes:true,attributeFilter:['class']});
 maskedState=masked();
 document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-capital-toggle]');if(button)toggleSeries(button,event);
 });
 document.addEventListener('pointerover',event=>{if(event.pointerType==='mouse')emphasize(event.target.closest?.('[data-capital-toggle]'),true);});
 document.addEventListener('pointerout',event=>{const button=event.target.closest?.('[data-capital-toggle]');if(button&&!button.contains(event.relatedTarget))emphasize(button,false);});
 document.addEventListener('focusin',event=>{const button=event.target.closest?.('[data-capital-toggle]');if(button?.matches(':focus-visible'))emphasize(button,true);});
 document.addEventListener('focusout',event=>emphasize(event.target.closest?.('[data-capital-toggle]'),false));
 window.addEventListener('beforeprint',relayout);window.addEventListener('afterprint',relayout);
}

/** Mounts every chart placeholder under root and disposes charts whose elements left the page.
    allTime: the points start at the first available observation, so a maximum is an all-time high. */
export function mountCapitalCharts(root,{points,allTime,money,date}){
 for(const [el,entry] of instances)if(!el.isConnected){resizeObserver?.unobserve(el);entry.chart?.dispose();instances.delete(el);}
 const targets=[...root.querySelectorAll('[data-capital-chart]')].filter(el=>!instances.has(el));
 if(!targets.length)return;
 if(!window.echarts){for(const el of targets)el.closest('.capital-plot')?.classList.add('is-unavailable');return;}
 listen();
 // UIP-02: no chart draw-in.
 const animation=false,colors=toneColors(targets[0].parentElement);
 for(const el of targets){
  const entry={el,kind:el.dataset.capitalChart,mode:investmentMode,points,allTime,money,date,colors,animation,index:null,masked:false,places:null,focus:null,chart:null};
  instances.set(el,entry);
  if(el.clientWidth&&el.clientHeight)start(entry);
  resizeObserver.observe(el);
  el.addEventListener('keydown',event=>keyStep(entry,event));
  // Keyboard focus shows the current point; pointer focus keeps the point under the cursor.
  el.addEventListener('focus',()=>{if(el.matches(':focus-visible'))showPoint(entry,entry.index??entry.points.length-1);});
  el.addEventListener('blur',()=>entry.chart?.dispatchAction({type:'hideTip'}));
 }
}
