import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {webScript} from './support/web-script';

const source=webScript('investments.js');
const analytics=runInNewContext(webScript('investment-analytics.js')+'\n({shares,periodChange,ibkrYearsOption})',{}) as {shares:(values:Array<string|null>)=>Array<string|null>;periodChange:(values:Array<string|null>)=>{diffMinor:string}|null;ibkrYearsOption:(years:Array<{year:number;twr:number}>,options?:object)=>{series:Array<{data:Array<{value:number;itemStyle:{color:string;opacity:number}}>;label:{formatter:(p:{value:number})=>string}}>;yAxis:{axisLabel:{formatter:(v:number)=>string}}}};
const page=runInNewContext(source+'\n({renderInvestments,investmentPoints,withBenchmarks})',{investmentHistoryHtml:()=>'<figure data-investment-chart></figure>',nearPerformanceHtml:()=>'',cashAnalysisHtml:()=>'<div data-cash-chart></div>',brokerHistoryHtml:()=>'',shares:analytics.shares}) as {
 renderInvestments:(data:object|null,capital:object,options:object)=>string;
 investmentPoints:(history:object[],range:{from:string;to:string},asOf:string)=>object[];
 withBenchmarks:(points:object[],comparisons:object|null)=>Array<{brokerSpxMinor?:string|null;nearSpxMinor?:string|null}>;
};
const money=(value:string)=>`€${(Number(value)/100).toFixed(2)}`,date=(v:string)=>v.slice(0,10);
const options={money,date,hasHistory:true};

describe('investment presentation',()=>{
 it('offers history recovery inside the portfolio instead of leaving a blank chart',()=>{
  const capital={asOf:'2090-03-04',positions:[],crypto:[]};
  const failed=page.renderInvestments({broker:null,near:null},capital,{...options,hasHistory:false,historyState:'failed'});
  expect(failed).toContain('data-action="retryCapitalHistory"');expect(failed).not.toContain('Завантаження історії');
  expect(page.renderInvestments({},capital,{...options,hasHistory:false,historyState:'loading'})).toContain('Завантаження історії');
 });
 it('removes standalone reserve cards while retaining a cash-chart surface',()=>{
  const journal={recordedAt:'2090-03-04',strategy:{trigger:'SYN',core:'SYN',coreNote:'SYN',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYN'},convictions:[],cases:[],insights:[],goals:[{id:'synthetic-goal',title:'SYNTHETIC target',targetMonth:'2091-11',currency:'EUR',targetMinor:1234567,note:'SYNTHETIC'}]};
  const html=page.renderInvestments({journal},{asOf:'2090-03-04',positions:[],crypto:[]},options);
  expect(html).toContain('data-cash-chart');expect(html).not.toContain('invest-goal');
 });
 it('selects invested dates through the cutoff while preserving server amounts',()=>{
  const points=[{asOf:'2090-01-31',brokerMinor:'100',cryptoValuedCount:0},{asOf:'2090-02-01',brokerMinor:null,cryptoValuedCount:0},{asOf:'2090-02-28',brokerMinor:null,cryptoValuedCount:1,investmentMinor:'999999'},{asOf:'2090-03-04',brokerMinor:'150',cryptoValuedCount:1}];
  expect(page.investmentPoints(points,{from:'2090-02-01',to:'2090-03-31'},'2090-03-04')).toEqual(points.slice(2));
  expect(page.investmentPoints(points,{from:'0001-01-01',to:'2090-03-04'},'2090-03-04')).toEqual([points[0],points[2],points[3]]);
 });
 it('shows only existing holdings and keeps the private journal off the page',()=>{
  const journal={style:'<img src=x>',recordedAt:'2090-03-04',approach:'SYNTHETIC',strategy:{trigger:'SYNTHETIC plan',core:'FUTURE_SYN',coreNote:'Not purchased',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYNTHETIC'},convictions:[{symbol:'UNOWNED_SYN',role:'<script>test</script>',thesis:'SYNTHETIC'}],cases:[],insights:[]};
  const html=page.renderInvestments({journal,broker:null,near:null},{asOf:'2090-03-04',positions:[],crypto:[],investmentMinor:'0'},options);
  expect(html).toContain('На цю дату немає інвестиційних позицій');for(const text of ['Намір','FUTURE_SYN','Мій план','Мій підхід','SYNTHETIC plan'])expect(html).not.toContain(text);expect(html).not.toContain('UNOWNED_SYN');expect(html).not.toContain('Моя карта крипто');expect(html).not.toContain('<img');expect(html).not.toContain('invest-holding-name');
  expect(page.renderInvestments(null,{},options)).toContain('Завантаження');
 });
 it('removes the rejected staking-intent block',()=>{
  const journal={style:'SYNTHETIC',recordedAt:'2090-03-04',approach:'SYNTHETIC',strategy:{trigger:'SYN',core:'SYN',coreNote:'SYN',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYN'},convictions:[],cases:[],insights:[],incomePlan:{annualPercent:'6',note:'SYNTHETIC'}};
  const html=page.renderInvestments({journal,near:{stakingBase:{quantity:'2400',observedFrom:'2090-03-01',observedThrough:'2090-03-02'}}},{asOf:'2090-03-04',positions:[],crypto:[]},options);
  expect(html).not.toContain('6<small>% річних');expect(html).not.toContain('Винагороди продавати щомісяця');expect(html).not.toContain('Основні NEAR залишати');expect(html).not.toContain('<input');expect(html).not.toContain('Припущення');expect(html).not.toContain('invest-coverage');
 });
 it('shows no IBKR report before its source period ends, even with an earlier comparison',()=>{
  const html=page.renderInvestments({journal:null,broker:null,comparisons:{broker:{points:[{date:'2090-01-31'}],lead:{date:'2090-01-31',differenceMinor:'100'}}}},{asOf:'2090-01-31',positions:[],crypto:[]},options);
  expect(html).not.toContain('IBKR · мої результати');expect(html).not.toContain('прибуток після комісій');expect(html).not.toContain('invest-broker');
 });
 it('preserves captured native quantity descriptions instead of formatting them as NaN',()=>{
  const html=page.renderInvestments({journal:null,near:null,broker:null},{asOf:'2090-03-04',positions:[],investmentMinor:'20000',knownNetMinor:'20000',crypto:[{chain:'near',eurMinor:'20000',observedAt:'2090-03-04',parts:[{label:'SYNTHETIC wallet',quantity:'120 NEAR + 1 storage',asset:'NEAR'},{label:'SYNTHETIC stake',quantity:'80.25',asset:'NEAR'}]}]},options);
  expect(html).toContain('120 NEAR + 1 storage');expect(html).toContain('80,25 NEAR');expect(html).not.toContain('NaN');expect(html).not.toContain('storage NEAR');
 });
});

describe('investment page cards (IPF-06)',()=>{
 const uk=(v:string,digits=2)=>`${Number(v)<0?'−':''}€${(Math.abs(Number(v))/100).toLocaleString('uk-UA',{minimumFractionDigits:digits,maximumFractionDigits:digits})}`;
 const capital={asOf:'2090-03-04',knownNetMinor:'1234567',brokerMinor:'100000',cryptoMinor:'200000',bankNetMinor:'300000',
  positions:[{type:'brokerage',name:'SYNTHETIC broker',currency:'USD',reportMinor:'100000',nativeMinor:'110000',observedAt:'2090-03-04',source:'broker'},{type:'bank',name:'SYNTHETIC bank',reportMinor:'300000'}],
  crypto:[{chain:'near',eurMinor:'200000',observedAt:'2090-03-04',parts:[{label:'SYNTHETIC wallet',quantity:'12',asset:'NEAR'}]}]};
 const journal={recordedAt:'2090-03-04',approach:'SYNTHETIC approach',strategy:{trigger:'SYN',core:'SYN core',coreNote:'SYN',horizonMinYears:7,horizonMaxYears:12,satellite:'SYN',satelliteNote:'SYN'},convictions:[],cases:[],insights:[{kind:'strength',title:'SYN',body:'SYN'}]};
 const broker={start:'2089-08-01',end:'2090-01-31',currency:'USD',profitMinor:'123456',depositsMinor:'500000',withdrawalsMinor:'200000',costsMinor:'1000',twr:45.5,drawdown:10,
  annualReturns:[{year:2089,twr:12.5},{year:2090,twr:-3}],
  attribution:{realized:84950,unrealized:0,instruments:[{symbol:'SYN_A',name:'A',assetClass:'Stocks',realized:50000,unrealized:0,open:false},{symbol:'SYN_B',name:'B',assetClass:'Options',realized:-5050,unrealized:0,open:false},{symbol:'SYN_C',name:'C',assetClass:'ETFs',realized:30000,unrealized:0,open:false},{symbol:'SYN_D',name:'D',assetClass:'Stocks',realized:10000,unrealized:0,open:false},{symbol:'SYN_E',name:'E',assetClass:'Stocks',realized:0,unrealized:0,open:false}]}};
 const lead={date:'2089-12-31',actualMinor:'600000',alternativeMinor:'597500',differenceMinor:'2500'};
 it('keeps every subject in a titled card; the plan and notes are no longer shown',()=>{
  const html=page.renderInvestments({journal,broker,comparisons:{broker:{points:[{date:'2090-01-31'}],lead}}},capital,{...options,money:uk});
  for(const title of ['Інвестиційний капітал','IBKR · мої результати'])expect(html).toMatch(new RegExp(`<h2 id="[a-z-]+">${title}</h2>`,'u'));
  expect(html.match(/<section class="invest-card /gu)).toHaveLength(2);expect(html).toContain('на 2090-03-04');
  for(const text of ['Мій план','Розбір підходу','Мій підхід','invest-strategy','SYNTHETIC approach'])expect(html).not.toContain(text);
  expect(html.indexOf('invest-holdings')).toBeLessThan(html.indexOf('data-investment-chart'));
 });
 it('reports IBKR results from the exact source figures: profit, return, flows, the lead over S&P 500, years and best positions',()=>{
  const html=page.renderInvestments({journal:null,broker,comparisons:{broker:{points:[],lead}}},{asOf:'2090-03-04',positions:[],crypto:[]},{...options,money:uk});
  const card=html.slice(html.indexOf('invest-broker')),n=(v:number)=>v.toLocaleString('uk-UA');
  expect(card).toContain('<span>08.2089 — 01.2090 · USD</span>');
  expect(card).toContain(`<div class="invest-capital ibkr-gain" data-private><span class="invest-currency">+$</span>${n(1234)}<span class="invest-cents">,56</span></div>`);
  for(const text of ['<dt>Дохідність · TWR</dt><dd class="ibkr-gain" data-private>+45,5%</dd>',`<dt>Внесено</dt><dd data-private>$${n(5000)}</dd>`,`<dt>Виведено</dt><dd data-private>$${n(2000)}</dd>`,'<dt>Проти S&amp;P 500</dt><dd class="ibkr-gain" data-private>+$25</dd><small>на 2089-12-31</small>'])expect(card).toContain(text);
  // Years are a chart with a screen-reader list in order and sign; the best closed positions are the largest realized gains only.
  expect(card).toContain('data-ibkr-years');expect([...card.matchAll(/<li>(\d+): <span data-private>([^<]+)<\/span><\/li>/gu)].map(m=>`${m[1]} ${m[2]}`)).toEqual(['2089 +12,5%','2090 -3%']);
  expect([...card.matchAll(/<div class="ibkr-row"><span>([^<]+)<\/span><strong class="ibkr-gain" data-private>([^<]+)<\/strong>/gu)].map(m=>`${m[1]} ${m[2]}`)).toEqual(['SYN_A +$500','SYN_C +$300','SYN_D +$100']);
  expect(card).toContain('<p class="invest-caption" data-private>3 з 4 позицій у плюс</p>');
  // The rejected card is gone: no charts, attribution table, drawdown or source disclosure.
  for(const text of ['data-investment-analysis','invest-attribution','Просідання','Усі результати й джерело','Trade Summary','IBKR і S&amp;P 500'])expect(card).not.toContain(text);
  expect(page.renderInvestments({journal:null,broker,comparisons:null},{asOf:'2090-03-04',positions:[],crypto:[]},{...options,money:uk})).not.toContain('Проти S&amp;P 500');
 });
 it('joins the same-flow S&P 500 alternatives to capital dates by exact date, without arithmetic',()=>{
  const history=[{asOf:'2090-01-31',brokerMinor:'1'},{asOf:'2090-02-01',brokerMinor:'2'},{asOf:'2090-02-28',brokerMinor:'3'}];
  const merged=page.withBenchmarks(history,{broker:{points:[{date:'2090-01-31',eurMinor:'100'},{date:'2090-02-28',eurMinor:null}]},near:{points:[{date:'2090-02-01',eurMinor:'250'}]},cash:{alternatives:{points:[{date:'2090-02-28',spxMinor:'700'}]}}}) as Array<{brokerSpxMinor?:string|null;nearSpxMinor?:string|null;bankSpxMinor?:string|null}>;
  expect(merged.map(p=>[p.brokerSpxMinor,p.nearSpxMinor,p.bankSpxMinor])).toEqual([['100',null,null],[null,'250',null],[null,null,'700']]);
  expect(page.withBenchmarks(history,{broker:null,near:null})).toBe(history);expect(page.withBenchmarks(history,null)).toBe(history);
 });
 it('splits the exact headline for display and keys the chart components with unchanged server subtotals',()=>{
  const html=page.renderInvestments({journal:null},capital,{...options,money:uk});
  const whole=(12345).toLocaleString('uk-UA');
  expect(html).toContain(`<div class="invest-capital" data-private><span class="invest-currency">€</span>${whole}<span class="invest-cents">,67</span></div>`);
  // The key repeats server subtotals; it never derives them from the headline. Shares are display ratios of those subtotals.
  for(const [label,value,share] of [['IBKR','100000','17%'],['Крипто','200000','33%'],['Гроші','300000','50%']])expect(html).toContain(`${label}</span><strong data-private>${uk(value,0)}</strong><small data-private>${share}</small>`);
  // Each component lists its positions flat, with parts and stamps visible; no accordions (UIP-08). The period change is filled when the history mounts.
  expect(html).not.toMatch(/<details|<summary|invest-chevron/u);expect(html.match(/<div class="invest-group /gu)).toHaveLength(3);expect(html).toContain('<div class="invest-group capital-line-banks"><button type="button" class="invest-part" data-invest-jump="investment-cash-title">');
  // Without an IBKR report or NEAR result on the page, those headers stay plain rows (UIP-09).
  expect(html).toContain('<div class="invest-group capital-line-ibkr"><div class="invest-part">');expect(html).toContain('<div class="invest-group capital-line-crypto"><div class="invest-part">');
  expect(html).toContain('<div class="invest-holding"><div class="invest-holding-head">');expect(html).toMatch(/<div class="invest-holding-detail"><div class="invest-position-part">.*?<span class="invest-caption">Залишок на /u);
  expect(html.indexOf('SYNTHETIC broker')).toBeGreaterThan(html.indexOf('>IBKR</span>'));expect(html.indexOf('SYNTHETIC broker')).toBeLessThan(html.indexOf('>Крипто</span>'));
  expect(html).toContain('<p class="invest-change" data-invest-change="knownMinor" hidden></p>');expect(html).toContain('<svg class="invest-alloc"');
  const unvalued=page.renderInvestments({journal:null},{...capital,crypto:[{...capital.crypto[0],eurMinor:null}]},{...options,money:uk});
  expect(unvalued).toContain('Крипто</span><strong data-private>—</strong>');
  expect(readFileSync('src/web/investments.css','utf8')).toContain('.amounts-hidden .invest-cents{display:none}');
 });
});

describe('investment history views',()=>{
 const chartSource=webScript('capital-chart.js');
 const chart=runInNewContext(chartSource+'\n({capitalChartOption,investmentHistoryHtml,capitalAnnouncement,capitalInvestments,capitalInvestmentTotal})',{}) as {
  capitalChartOption:(options:object)=>{legend:{selected:Record<string,boolean>};series:Array<{id:string;data:unknown;areaStyle?:object;markPoint:{label:{formatter:string}}}>;tooltip:{formatter:(params:object[])=>string}};
  investmentHistoryHtml:(options?:object)=>string;
  capitalAnnouncement:(point:object,series:object[],options:object)=>string;
  capitalInvestments:object[];capitalInvestmentTotal:object;
 };
 const points=[{asOf:'2090-01-31',investmentMinor:'35099',brokerMinor:'10000',cryptoMinor:'25099',cryptoValuedCount:1,knownMinor:'999999',missingCount:16,cryptoUnpricedCount:2},{asOf:'2090-03-04',investmentMinor:'42000',brokerMinor:'12000',cryptoMinor:'30000',cryptoValuedCount:1,knownMinor:'888888'}];
 const option=(extra:object={})=>chart.capitalChartOption({points,kind:'investments',money,date,...extra});
 type Stacked={series:Array<{id:string;stack?:string;data:unknown;areaStyle?:object;lineStyle:{type?:unknown};markPoint?:{label:{show?:boolean;formatter?:string}}}>;tooltip:{formatter:(params:object[])=>string}};
 const stacked=(extra:object={})=>option(extra) as unknown as Stacked;
 it('stacks the same bands as the overview, every part shown by default; the top edge replaces the «Усього» line (owner, 2026-10-24)',()=>{
  const o=stacked();expect(o.series.map(s=>s.id)).toEqual(['brokerMinor','bankMinor','cryptoMinor']);
  expect(o.series.every(s=>s.stack==='capital'&&s.areaStyle)).toBe(true);
  const tip=o.tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}]);expect(tip.match(/Усього/gu)).toHaveLength(1);expect(tip).toContain('€9999.99');
 });
 it('marks no records on either history (owner, 2026-10-07 and 2026-10-24)',()=>{
  const peakPoints=[{asOf:'2090-01-31',brokerMinor:'90000',cryptoMinor:'10000',cryptoValuedCount:1,knownMinor:'100000',valuedCount:2},{asOf:'2090-02-28',brokerMinor:'20000',cryptoMinor:'40000',cryptoValuedCount:1,knownMinor:'60000',valuedCount:2}];
  for(const kind of ['investments','components']){
   const o=chart.capitalChartOption({points:peakPoints,kind,money,date,hidden:new Set()}) as unknown as Stacked;
   expect(JSON.stringify(o.series.map(s=>s.markPoint))).not.toContain('Рекорд');
   expect(o.tooltip.formatter([{dataIndex:0,seriesId:'brokerMinor'}])).not.toContain('capital-tip-record');
  }
 });
 it('preserves the complete source total when bands are hidden and masks values',()=>{
  const o=stacked({hidden:new Set(['brokerMinor'])}),tip=o.tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}]);
  expect(o.series.map(s=>s.id)).toEqual(['bankMinor','cryptoMinor']);
  expect(tip).toContain('€250.99');expect(tip).toContain('capital-tip-total');expect(tip).toContain('€9999.99');expect(tip).not.toContain('IBKR');
  expect(stacked({masked:true}).tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}])).not.toContain('€');
 });
 it('draws one dashed «S&P 500» line over the shown bands, each evidenced source scope replaced by its twin, and keeps every twin in the tooltip (IPF-11, 2026-10-24)',()=>{
  const day=(d:string)=>Date.parse(`${d}T00:00:00Z`),twinPoints=points.map((p,i)=>({...p,brokerSpxMinor:i===0?'9000':null,nearSpxMinor:['20000','41000'][i],bankSpxMinor:null}));
  const make=(extra:object={})=>chart.capitalChartOption({points:twinPoints,kind:'investments',money,date,hidden:new Set(),...extra}) as unknown as Stacked;
  const o=make(),spx=o.series.find(s=>s.id==='spx')!;
  // The broker alternative has ended by the second date, so its band counts as it is there.
  expect(spx.data).toEqual([[day('2090-01-31'),290,0],[day('2090-03-04'),530,1]]);expect(spx.lineStyle.type).toEqual([6,5]);expect(spx.stack).toBeUndefined();
  const tip=o.tooltip.formatter([{dataIndex:0,seriesId:'brokerMinor'}]);
  expect(tip.indexOf('NEAR у S&amp;P 500')).toBeGreaterThan(tip.indexOf('Крипто'));expect(tip.indexOf('IBKR у S&amp;P 500')).toBeGreaterThan(tip.indexOf('IBKR<'));
  expect(tip).toContain('€90.00');expect(tip).toContain('€200.00');expect(tip).toContain('capital-twin');
  expect(o.tooltip.formatter([{dataIndex:1,seriesId:'brokerMinor'}])).not.toContain('IBKR у S&amp;P 500');
  expect((make({hidden:new Set(['brokerMinor'])}).series.find(s=>s.id==='spx')!.data as number[][])[0]![1]).toBe(200);
  const off=make({hidden:new Set(['spx'])});expect(off.series.map(s=>s.id)).not.toContain('spx');expect(off.tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}])).not.toContain('S&amp;P');
  expect(make({masked:true}).tooltip.formatter([{dataIndex:0,seriesId:'cryptoMinor'}])).not.toContain('€');
  expect((chart.capitalChartOption({points:twinPoints,kind:'components',money,date}) as unknown as Stacked).series.map(s=>s.id)).not.toContain('spx');
  // The S&P 500 chip starts off (owner, 2026-10-07).
  expect(chart.investmentHistoryHtml({benchmark:true})).toContain('data-capital-toggle="spx" aria-pressed="false"');expect(chart.investmentHistoryHtml()).not.toContain('data-capital-toggle="spx"');
  expect((chart.capitalChartOption({points:twinPoints,kind:'investments',money,date}) as unknown as Stacked).series.map(s=>s.id)).not.toContain('spx');
  // Cash gets its own twin (the same stored euros in CSPX) right after the cash row.
  const withCash=points.map((p,i)=>({...p,bankMinor:['5000','6000'][i],bankValuedCount:1,bankSpxMinor:['5100','6500'][i]}));
  const cashOption=chart.capitalChartOption({points:withCash,kind:'investments',money,date,hidden:new Set()}) as unknown as Stacked;
  expect((cashOption.series.find(s=>s.id==='spx')!.data as number[][])[1]![1]).toBe(120+300+65);
  const cashTip=cashOption.tooltip.formatter([{dataIndex:1,seriesId:'bankMinor'}]);expect(cashTip.indexOf('Гроші в S&amp;P 500')).toBeGreaterThan(cashTip.indexOf('Гроші<'));expect(cashTip).toContain('€65.00');
 });
 it('toggles the three bands and the S&P 500 line, with a real all-hidden state',()=>{
  const html=chart.investmentHistoryHtml();expect(html.match(/data-capital-chart=/gu)).toHaveLength(1);expect(html).not.toContain('data-investment-mode');
  expect(html.match(/data-capital-toggle="(\w+)"/gu)).toEqual(['data-capital-toggle="brokerMinor"','data-capital-toggle="cryptoMinor"','data-capital-toggle="bankMinor"']);
  expect(html).toContain('data-capital-toggle="bankMinor" aria-pressed="true"');
  expect(chart.investmentHistoryHtml({hidden:new Set(['brokerMinor','cryptoMinor','bankMinor'])})).toContain('capital-card-investments is-empty');
  expect(chart.investmentHistoryHtml({hidden:new Set(['brokerMinor','cryptoMinor'])})).not.toContain('is-empty');
 });
});

describe('investment dashboard (IPF-06, 2026-10-07)',()=>{
 it('derives display shares from server subtotals only',()=>{
  expect(analytics.shares(['100000','200000','300000'])).toEqual(['17%','33%','50%']);
  expect(analytics.shares(['1','100000',null])).toEqual(['<1%','100%',null]);
  expect(analytics.shares([null,'-5','0'])).toEqual([null,null,null]);
 });
 it('measures the period change as an exact difference of the first and last valued points',()=>{
  expect(analytics.periodChange(['100000',null,'90000','125000'])).toEqual({diffMinor:'25000'});
  expect(analytics.periodChange(['1000000000000000001','1000000000000000002'])!.diffMinor).toBe('1');
  // No percentage: from a near-zero start it would read as noise.
  expect(analytics.periodChange(['1','14065700'])).toEqual({diffMinor:'14065699'});
  expect(analytics.periodChange(['500'])).toBeNull();expect(analytics.periodChange([null,null])).toBeNull();
 });
 it('draws IBKR years as signed bars and hides them with the amounts',()=>{
  const years=[{year:2089,twr:12.5},{year:2090,twr:-3}],o=analytics.ibkrYearsOption(years),bars=o.series[0]!.data;
  expect(bars.map(b=>[b.value,b.itemStyle.color,b.itemStyle.opacity])).toEqual([[12.5,'#f59e0b',1],[-3,'#b4381f',1]]);
  expect(o.series[0]!.label.formatter({value:-3})).toBe('−3%');
  const masked=analytics.ibkrYearsOption(years,{masked:true});
  expect(masked.series[0]!.data.every(b=>b.itemStyle.opacity===0)).toBe(true);expect(masked.series[0]!.label.formatter({value:12.5})).toBe('****');
  // Option A (2026-10-24): no axis amounts at all; the bar labels carry the values.
  expect(masked.yAxis.axisLabel).toMatchObject({show:false});
 });
 it('has no tile strip; the component headers jump to their cards and the cash and NEAR cards are paired (UIP-09)',()=>{
  const capital={asOf:'2090-03-04',knownNetMinor:'600000',brokerMinor:'100000',cryptoMinor:'200000',bankNetMinor:'300000',
   positions:[{type:'brokerage',name:'SYN broker',currency:'USD',reportMinor:'100000',nativeMinor:'110000',observedAt:'2090-03-04',source:'broker'},{type:'bank',name:'SYN bank',reportMinor:'300000'}],
   crypto:[{chain:'near',eurMinor:'200000',observedAt:'2090-03-04',parts:[]}]};
  const near={latest:{valueMinor:'9977800',profitMinor:'-271300'},points:[]},broker={start:'2089-08-01',end:'2090-01-31',profitMinor:'123456',depositsMinor:'1',withdrawalsMinor:'1',twr:1,annualReturns:[],attribution:{instruments:[]}};
  const html=page.renderInvestments({journal:null,broker,nearPerformance:{usdt:near},comparisons:{cash:{points:[{date:'2090-03-04',lossMinor:'66900'}]}}},capital,{money:(v:string)=>`€${Number(v)/100}`,date:(v:string)=>v,hasHistory:false});
  // The strip repeated IBKR, NEAR and Гроші between the capital card and the subject cards; it is gone with its sparklines.
  for(const text of ['invest-tile','data-invest-spark','data-invest-change="near"','data-invest-change="brokerMinor"','data-invest-change="bankMinor"'])expect(html).not.toContain(text);
  expect(html.match(/data-invest-change=/gu)).toHaveLength(1);
  // Each component header is one button to its card; its figure appears once.
  expect([...html.matchAll(/<button type="button" class="invest-part" data-invest-jump="([^"]+)">/gu)].map(m=>m[1])).toEqual(['invest-broker-title','near-performance-title','investment-cash-title']);
  expect(html).toContain('<button type="button" class="invest-part" data-invest-jump="invest-broker-title"><span><i aria-hidden="true"></i>IBKR</span><strong data-private>€1000</strong><small data-private>17%</small></button>');
  expect(html.match(/>€3000</gu)).toHaveLength(1);
  expect(html.indexOf('</section>')).toBeLessThan(html.indexOf('<div class="invest-pair">'));expect(html.slice(html.indexOf('</section>'),html.indexOf('<div class="invest-pair">')).trim()).toBe('</section>');
  expect(html).toContain('<div class="invest-pair"><div data-cash-chart></div></div>');
 });
});
