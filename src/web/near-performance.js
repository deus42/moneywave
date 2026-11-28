import {esc,echartsLocale,infoTip} from './format.js';
const time=date=>Date.parse(date.slice(0,10)+'T00:00:00Z');
const units=(q,digits=2)=>q==null?'—':`${Number(q).toLocaleString('uk-UA',{maximumFractionDigits:digits})} NEAR`;
const formatRate=(p,currency='EUR')=>p==null?'—':`${currency==='USDT'?'':'€'}${Number(p).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:4})}${currency==='USDT'?' USDT':''} / NEAR`;
const quoteMoney=v=>v==null?'—':`${(Number(v)/100).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})} USDT`;
// The series palette of theme.css (UIP-02, 2026-10-24): crypto, neutral, brand, negative and warning.
const colors={value:'#7c5cff',purchase:'#8a5600',cost:'#8d9a97',gain:'#0b7a5f',loss:'#b4381f'};
// UIP-02 soft style, as on the capital chart: no grid or axis amounts, a floating white tooltip.
const font='-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',axisMuted='#7d8e8f';
// Scale numbers carry no unit: the axis names it. 4 000, 12,5k, 1,2M; small values keep decimals.
const axisNumber=v=>{const a=Math.abs(v),[n,suffix,digits]=a>=1e6?[a/1e6,'M',1]:a>=1e4?[a/1e3,'k',1]:[a,'',a<10?2:0];return `${v<0?'−':''}${n.toLocaleString('uk-UA',{maximumFractionDigits:digits})}${suffix}`;};
export function nearPerformanceHtml(data,{money,date}){
 data=data?.usdt??data;if(!data?.latest)return '';
 if(data.currency==='USDT')money=quoteMoney;
 const p=data.latest,amount=v=>v==null?'—':money(v,2);
 // Only the essentials are visible: four whole figures, one chart and its key. The method and secondary figures sit in the ⓘ
 // beside the date (UIP-08, no accordions); coverage warnings stay visible; each purchase stays in the chart's day readout.
 const usdt=data.currency==='USDT',number=v=>(Math.abs(Number(v))/100).toLocaleString('uk-UA',{maximumFractionDigits:0});
 const whole=v=>v==null?'—':`${BigInt(v)<0n?'−':''}${usdt?`${number(v)} USDT`:`€${number(v)}`}`,signedWhole=v=>v==null?'—':`${BigInt(v)>0n?'+':''}${whole(v)}`;
 const price=v=>v==null?'—':`${usdt?'':'€'}${Number(v).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})}${usdt?' USDT':''}`;
 const metric=(label,value,tone='')=>`<div><span>${label}</span><strong${tone?` class="${tone}"`:''} data-private>${esc(value)}</strong></div>`;
 const method=['Оцінка за середньою ціною дня (UTC). Вкладено = усі входи − усі виходи; результат = вартість − вкладено. Тільки NEAR у гаманці, стейкінгу та wrapped NEAR.',
  `Куплено · оцінка: ${amount(p.purchaseCostMinor)}.`,`Усі входи · оцінка: ${amount(p.inflowMinor)}.`,`Усі виходи · оцінка: ${amount(p.outflowMinor)}.`,`У позиції: ${units(p.quantity)}.`,
  ...(p.rewardQuantity!=null?[`Ріст від стейкінгу: +${units(p.rewardQuantity)} · ${whole(p.rewardValueMinor)}.`]:[])].join(' ');
 const notes=[!data.coverage.nativeReconciled?`Залишок леджера має незвірену різницю${data.coverage.nativeResidual!==null?` <span data-private>${esc(units(data.coverage.nativeResidual))}</span>`:''}; результат орієнтовний.`:'',!p.stakingComplete?'На цю дату є прогалина в історії стейкінгу.':'',data.coverage.missingFlows?'Бракує денних цін рухів; повний профіт і break-even недоступні.':'',data.coverage.unclassifiedInflows?'Є входи без підтвердження покупки; вони враховані в рухах, але не в сумі покупок.':''].filter(Boolean);
 return `<section class="invest-card near-performance" aria-labelledby="near-performance-title"><div class="invest-card-head"><div class="invest-card-title"><h2 id="near-performance-title">NEAR · результат</h2><span class="mw-title-line">Оцінка · ${esc(date(p.date))}${infoTip(method)}</span></div></div>
 <div class="near-metrics">${metric('Вкладено',whole(p.netCostMinor))}${metric('Вартість',whole(p.valueMinor))}${metric('Результат',signedWhole(p.profitMinor),p.profitMinor!=null&&BigInt(p.profitMinor)<0n?'near-loss':'near-gain')}${metric('Break-even',p.recovered?'Капітал повернуто':price(p.breakEvenQuote??p.breakEvenEur))}</div>
 <div class="near-legend near-chart-legend"><span><i class="near-dot-value"></i>Вартість</span><span><i class="near-dot-cost"></i>Вкладено</span><span><i class="near-key-purchase"></i>Покупки</span></div>
 <div class="near-chart" data-near-chart tabindex="0" role="group" aria-label="NEAR: вартість, вкладено і покупки; стрілки перемикають дати"></div>
 <p class="near-chart-empty" hidden>У цьому періоді немає завершених днів історії NEAR.</p><p class="near-live sr-only" aria-live="polite"></p>
 ${notes.length?`<div class="near-notes">${notes.map(n=>`<p>${n}</p>`).join('')}</div>`:''}</section>`;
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
/** One money chart with only the essentials: NEAR value against net invested, the gain/loss fill between them (the result)
    and a dot on the value line for each purchase. Details are in the tooltips. Values and identities are computed on the
    server; only chart coordinates use floating point. */
export function nearChartOption(data,{money,date,masked=false,narrow=false,onPoint=()=>{}}){
 if(data.currency==='USDT')money=quoteMoney;const rate=p=>formatRate(p,data.currency);
 const points=data.points,times=points.map(p=>time(p.date));
 const amount=v=>v==null?'—':masked?'****':money(v,2),q=v=>masked?'****':units(v,8);
 const row=(label,value)=>`<div class="capital-tip-row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
 const line=(id,name,values,color,extra={})=>({id,name,type:'line',data:values,showSymbol:false,smooth:false,connectNulls:false,lineStyle:{width:2.75,color,cap:'round',join:'round'},itemStyle:{color},emphasis:{disabled:true},...extra});
 const text={fontFamily:font};
 const values=field=>points.map((p,i)=>[times[i],p[field]==null?null:Number(p[field])/100]);
 const byDay=new Map(points.map(p=>[p.date,p]));
 const valueLine=values('valueMinor'),lastValue=valueLine.findLastIndex(v=>v[1]!==null);
 // The latest value is a plain dot with a white ring; the headline states its amount.
 const series=[line('value','Вартість',valueLine,colors.value,{z:4,markPoint:lastValue<0?undefined:{silent:true,symbol:'circle',symbolSize:11,itemStyle:{color:colors.value,borderColor:'#fff',borderWidth:3},label:{show:false},data:[{coord:valueLine[lastValue]}]}}),
  line('cost','Вкладено',values('netCostMinor'),colors.cost,{lineStyle:{width:1.5,color:colors.cost,opacity:.85,cap:'round'},z:3})];
 // The result is the gap between value and net invested: polygons between the two actual curves, split at each
 // sign change so the colour never bleeds over a crossing. Each band is anchored at its own first vertex, so the
 // fill never stretches the money scale towards zero.
 const bands=[];
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i];if([a.valueMinor,a.netCostMinor,b.valueMinor,b.netCostMinor].some(v=>v==null)||times[i]-times[i-1]!==86400000)continue;
  const av=Number(a.valueMinor)/100,ac=Number(a.netCostMinor)/100,bv=Number(b.valueMinor)/100,bc=Number(b.netCostMinor)/100,da=av-ac,db=bv-bc;
  if(da*db<0){const fraction=da/(da-db),x=times[i-1]+fraction*(times[i]-times[i-1]),y=ac+fraction*(bc-ac);bands.push({points:[[times[i-1],ac],[times[i-1],av],[x,y]],gain:da>0},{points:[[x,y],[times[i],bv],[times[i],bc]],gain:db>0});}
  else bands.push({points:[[times[i-1],ac],[times[i-1],av],[times[i],bv],[times[i],bc]],gain:da+db>=0});
 }
 // The fill stays out of the date readout: its crossing vertices fall inside a day and would capture the pointer.
 series.push({id:'difference-area',type:'custom',silent:true,tooltip:{show:false},encode:{x:0,y:1},data:bands.map((b,i)=>[...b.points[0],i]),renderItem:(_params,api)=>{const b=bands[api.value(2)];return {type:'polygon',shape:{points:b.points.map(p=>api.coord(p))},style:{fill:b.gain?colors.gain:colors.loss,opacity:b.gain?.11:.055}};},z:1});
 // One dot per receipt on that day's value; same-day receipts side by side.
 const offsets=new Map();
 series.push({id:'purchases',name:'Покупки',type:'scatter',symbolSize:8,z:6,itemStyle:{color:colors.purchase,opacity:1,borderColor:'#fff',borderWidth:1.5},emphasis:{scale:1.6},
  data:visiblePurchases(data).map(p=>{const day=p.at.slice(0,10),index=offsets.get(day)??0,value=byDay.get(day).valueMinor;offsets.set(day,index+1);return {value:[time(day),value==null?null:Number(value)/100],purchase:p,symbolOffset:[index*8,0]};}),
  tooltip:{trigger:'item',formatter:params=>{const p=params.data.purchase;return `<div class="capital-tip-date">Купівля · ${esc(date(p.at))} · ${esc(p.at.slice(11,16))} UTC</div>${row('Куплено',masked?'****':`+${q(p.quantity)}`)}${row('Оцінка',amount(p.costMinor))}`;}}});
 const lines=new Set(['value','cost']);
 // The soft chart style (owner, 2026-10-24, option A): no grid or axis amounts; the figures above and the tooltip state them.
 return {animation:false,useUTC:true,grid:{left:8,right:narrow?44:54,top:30,bottom:30},textStyle:{...text,fontSize:12,color:'#56696a'},
  // One readout per date: price, value and result, then that day's purchases.
  tooltip:{trigger:'axis',triggerOn:'mousemove|click',confine:true,showDelay:0,hideDelay:60,transitionDuration:0,className:'capital-chart-tip',backgroundColor:'#fff',borderWidth:0,padding:[12,14],textStyle:{...text,fontSize:12,color:'#193d40'},
   extraCssText:'border-radius:12px;box-shadow:0 12px 32px -12px rgba(16,24,22,.35);',
   axisPointer:{type:'line',snap:true,animation:false,lineStyle:{color:'#14201f',opacity:.28,width:1,type:[4,4]}},formatter:params=>{
   const entries=Array.isArray(params)?params:[params],entry=entries.find(p=>lines.has(p.seriesId)),index=entry?.dataIndex;if(index==null||!points[index])return '';
   onPoint(index);const p=points[index];
   return `<div class="capital-tip-date">${esc(date(p.date))}</div>${row('Ціна NEAR',masked?'****':rate(p.priceQuote??p.priceEur))}${row('Вартість',amount(p.valueMinor))}${row('Результат',amount(p.profitMinor))}${data.purchases.filter(b=>b.at.slice(0,10)===p.date).map(b=>row(`Купівля · ${b.at.slice(11,16)} UTC`,masked?'****':`+${q(b.quantity)}`)).join('')}`;
  }},
  xAxis:{type:'time',min:times[0],max:times.at(-1),axisLine:{show:false},axisTick:{show:false},splitLine:{show:false},axisLabel:{...text,color:axisMuted,fontSize:12,margin:14,hideOverlap:true}},
  // A quiet right-hand scale (owner, 2026-10-24), named by its unit.
  yAxis:{type:'value',scale:true,position:'right',splitNumber:3,name:data.currency==='USDT'?'USDT':'EUR',nameGap:12,nameTextStyle:{...text,fontSize:11,color:'#9aa6a4',align:'left'},axisLine:{show:false},axisTick:{show:false},
   axisLabel:{...text,color:'#9aa6a4',fontSize:11,margin:10,formatter:v=>masked?'****':axisNumber(v)},splitLine:{lineStyle:{color:'#eef2f0'}}},series};
}

let active=null;
export function mountNearPerformance(root,data,{range,money,date}){
 if(active){active.resize.disconnect();active.privacy.disconnect();active.chart.dispose();active=null;}
 data=data?.usdt??data;
 const host=root.querySelector('[data-near-chart]');if(!host||!data)return;
 const selected={...data,points:data.points.filter(p=>p.date>=range.from&&p.date<=range.to)},empty=root.querySelector('.near-chart-empty');
 if(!selected.points.length){host.hidden=true;empty.hidden=false;return;}
 if(!window.echarts){host.hidden=true;empty.hidden=false;empty.textContent='Графік недоступний.';return;}
 const chart=window.echarts.init(host,null,{renderer:'canvas',locale:echartsLocale}),live=root.querySelector('.near-live');
 let index=selected.points.length-1,option=null;
 const masked=()=>document.body.classList.contains('amounts-hidden');
 const draw=()=>{option=nearChartOption(selected,{money,date,masked:masked(),narrow:host.clientWidth<520,onPoint:i=>index=i});chart.setOption(option,{notMerge:true});};
 draw();
 const show=()=>{
  // A day without a quote is still read through its net invested.
  chart.dispatchAction({type:'showTip',seriesIndex:option.series.findIndex(s=>s.id===(selected.points[index].valueMinor!=null?'value':'cost')),dataIndex:index});
  live.textContent=nearPointText(selected.points[index],{money,date,masked:masked(),purchases:selected.purchases,currency:selected.currency});
 };
 host.addEventListener('keydown',event=>{const step={ArrowLeft:-1,ArrowRight:1}[event.key];if(step!==undefined){index=Math.max(0,Math.min(selected.points.length-1,index+step));}else if(event.key==='Home')index=0;else if(event.key==='End')index=selected.points.length-1;else if(event.key==='Escape'){chart.dispatchAction({type:'hideTip'});return;}else return;event.preventDefault();show();});
 host.addEventListener('focus',()=>{if(host.matches(':focus-visible'))show();});host.addEventListener('blur',()=>chart.dispatchAction({type:'hideTip'}));
 const resize=new window.ResizeObserver(()=>{chart.resize();draw();});resize.observe(host);
 let hidden=masked();const privacy=new window.MutationObserver(()=>{if(hidden===masked())return;hidden=masked();live.textContent='';draw();});privacy.observe(document.body,{attributes:true,attributeFilter:['class']});active={chart,resize,privacy};
}
