import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {webScript} from './support/web-script';
import {init,type EChartsOption} from 'echarts';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';
import type {WavesView} from '@/server/workspace/waves';
const source=webScript('wave-sankey.js');
interface Edge {source:string;target:string;value:number;rootId:string;context:boolean;focused:boolean;memberIds:string[];lineStyle:{opacity:number;color:string};emphasis:{focus?:string;disabled?:boolean}}
interface Option {waveLayout:{width:number;height:number;columns:number;nodeWidth:number;vertical:boolean;returnLinks:Edge[];names:Record<string,string>};series:Array<{type:string;orient:string;left:number;right:number;roam:boolean;data:Array<{name:string;identity:string;value:number;depth:number;emphasis:{focus?:string;disabled?:boolean}}>;links:Edge[];emphasis:{focus?:string;disabled?:boolean}}>;tooltip:{formatter:(p:unknown)=>string}}
const invoke=(expression:string,args:Record<string,unknown>={})=>runInNewContext(source+'\n'+expression,args);
const option=(data:WavesView,options:Record<string,unknown>={})=>invoke('waveSankeyOption(data,options)',{data,options}) as Option;
const allEdges=(o:Option)=>[...o.series[0]!.links,...o.waveLayout.returnLinks];
interface Position {id:string;x:number;y:number;width:number;height:number;value:number}
const render=(o:Option)=>{
 const chart=init(null,undefined,{renderer:'svg',ssr:true,width:o.waveLayout.width,height:o.waveLayout.height});
 try{
  chart.setOption(o as unknown as EChartsOption);
  const model=(chart as unknown as {getModel():{getSeriesByIndex(i:number):{layoutInfo:{x:number;y:number;width:number;height:number};getData():{getItemLayout(i:number):{x:number;y:number;dx:number;dy:number;value:number}}}}}).getModel().getSeriesByIndex(0),box=model.layoutInfo;
  const positions:Position[]=o.series[0]!.data.map((n,i)=>{const p=model.getData().getItemLayout(i);return {id:n.name,x:box.x+p.x,y:box.y+p.y,width:p.dx,height:p.dy,value:p.value};});
  const returns=invoke('waveReturnPaths(o,positions,box)',{o,positions,box}) as Array<{d:string;lane:number;edge:Edge}>;
  return {svg:chart.renderToSVGString(),positions,returns,box};
 }finally{chart.dispose();}
};
describe('Sankey contracts',()=>{
 // W5: legacy /waves and view=routes links open the overview (tests/web/navigation.test.ts); the renderer has no view switch.
 it('has one Waves view, without a route view switch',()=>{
  const html=invoke('renderFlowWaves(syntheticFlow)',{syntheticFlow:syntheticFlow()}) as string;
  expect(html).not.toContain('data-wave-view');expect(html).not.toContain('wave-route-index');expect(html).not.toContain('id="wave-account"');
  // OVR-05: the overview card supplies the «Хвилі» heading; the renderer adds only the three flow titles under it.
  expect(html.startsWith('<div class="wv">')).toBe(true);expect(html).not.toContain('<h1');expect(html).not.toContain('class="head"');
  expect(html.match(/<h3 id="wave-title-(?:in|out|privat)" class="wv-flow-title">/gu)).toHaveLength(3);
 });
 it('renders only the requested route diagram when the overview names one (UIP-09)',()=>{
  for(const flow of ['in','out','privat','cash']){
   const html=invoke(`renderFlowWaves(syntheticFlow,${JSON.stringify(flow)})`,{syntheticFlow:syntheticFlow()}) as string;
   expect([...html.matchAll(/data-wave-flow="([^"]+)"/gu)].map(m=>m[1])).toEqual([flow]);expect(html.match(/class="wave-sankey"/gu)).toHaveLength(1);
  }
  const all=invoke('renderFlowWaves(syntheticFlow)',{syntheticFlow:syntheticFlow()}) as string;
  expect([...all.matchAll(/data-wave-flow="([^"]+)"/gu)].map(m=>m[1])).toEqual(['in','out','privat','cash']);
 });
 it('highlights only selected allocations through a shared account and retains out-of-period context',()=>{
  const data=syntheticFlow(),s=option(data,{root:'root:pay1'}).series[0]!;
  // W4: never adjacency or trajectory focus; a ribbon lights only itself and the mount adds its own source's shares.
  expect(s.emphasis.focus).toBe('none');expect(s.links.every(l=>l.emphasis.focus==='self')).toBe(true);
  expect(s.data.every(n=>!['adjacency','trajectory'].includes(n.emphasis.focus??''))).toBe(true);
  expect(s.data.filter(n=>!n.identity.startsWith('salary:')).every(n=>n.emphasis.disabled)).toBe(true);
  expect(s.links.filter(l=>l.rootId==='root:pay1').every(l=>l.lineStyle.opacity>.05)).toBe(true);
  expect(s.links.filter(l=>l.rootId==='root:pay2').every(l=>l.lineStyle.opacity<.06)).toBe(true);
  expect(s.links.filter(l=>l.context).length).toBeGreaterThan(0);expect(data.flow!.totals.sentEurMinor).toBe('21000');
  expect(s.links.filter(l=>l.source==='bank:privatbank:fop'&&l.target==='bank:wise').reduce((n,l)=>n+l.value,0)).toBe(120);
  expect(s.links.filter(l=>l.rootId==='root:pay2')).toHaveLength(0);
 });
 it('keeps exact members and returns to the same unique bank without deleting value',()=>{
  const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
  const o=option(data),s=o.series[0]!,edges=allEdges(o),total=edges.reduce((n,l)=>n+Math.round(l.value*100),0);
  expect(total).toBe(data.flow!.links.reduce((n,l)=>n+Number(l.eurMinor),0));
  expect(s.data.filter(n=>n.identity==='bank:privatbank:fop')).toHaveLength(1);
  expect(o.waveLayout.returnLinks.some(l=>l.source==='bank:erste'&&l.target==='bank:privatbank:fop')).toBe(true);
  expect(new Set(edges.flatMap(l=>l.memberIds)).size).toBe(data.flow!.links.length);
 });
 it('masks tooltip and all edge geometry independently of financial amounts',()=>{
  const data=syntheticFlow(),before=option(data,{hidden:true,root:'root:pay1'});
  for(const l of data.flow!.links){l.eurMinor='9007199254740993';for(const a of l.allocations)a.eurMinor='3000000000000000';}
  const after=option(data,{hidden:true,root:'root:pay1'});
  expect(after.series).toEqual(before.series);expect(after.waveLayout).toEqual(before.waveLayout);expect(allEdges(after).every(l=>l.value===1)).toBe(true);
  const geometry=(o:Option)=>{const r=render(o);return [...(r.svg.match(/<path\b[^>]*\bd="[^"]*"[^>]*>/gu)?.map(path=>path.replace(/ class="[^"]*"/gu,''))??[]),...r.returns.map(p=>p.d)];};
  expect(geometry(after)).toEqual(geometry(before));
  const tooltip=after.tooltip.formatter({dataType:'edge',data:after.series[0]!.links[0]});expect(tooltip).not.toMatch(/\d+,\d{2} EUR/u);expect(tooltip).not.toContain('300000');
 });
 it('renders separate return ribbons rather than painting them over one shared lane',()=>{
  const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
  data.flow!.links.push({...data.flow!.links.at(-1)!,id:'synthetic-second-return',from:'b',eurMinor:'1000',allocations:[{rootId:'root:pay2',eurMinor:'1000'}]});
  for(const width of [1200,390]){
   const o=option(data,{viewportWidth:width}),{returns,positions,box}=render(o);
   expect(o.waveLayout.returnLinks).toHaveLength(2);expect(returns).toHaveLength(2);
   expect(new Set(returns.map(r=>r.lane)).size).toBe(2);
   for(const r of returns){
    expect(r.d).toMatch(/^M [-\d. ]+ C .+ Z$/u);expect(r.d).not.toMatch(/NaN|Infinity/u);
    // Horizontal lanes pass below every bar they span; vertical lanes run beside the flow, inside the canvas.
    const coordinates=[...r.d.matchAll(/-?\d+(?:\.\d+)?/gu)].map(m=>Number(m[0])),xs=coordinates.filter((_,i)=>i%2===0),ys=coordinates.filter((_,i)=>i%2===1);
    if(o.waveLayout.vertical){expect(r.lane).toBeGreaterThan(box.x+box.width);expect(Math.max(...xs)).toBeLessThanOrEqual(o.waveLayout.width);}
    else{expect(r.lane).toBeGreaterThan(Math.max(...positions.filter(p=>p.id===r.edge.source||p.id===r.edge.target).map(p=>p.y+p.height)));expect(Math.max(...ys)).toBeLessThanOrEqual(o.waveLayout.height);}
   }
   expect(allEdges(o).reduce((n,l)=>n+Math.round(l.value*100),0)).toBe(data.flow!.links.reduce((n,l)=>n+Number(l.eurMinor),0));
  }
 });
 it('retains missing valuations in coverage without inventing visible widths',()=>{
  const data=syntheticFlow();for(const l of data.flow!.links){l.eurMinor=null;l.allocations=l.allocations.map(a=>({...a,eurMinor:null}));}
  expect(option(data).series[0]!.links).toHaveLength(0);expect(option(data,{hidden:true}).series[0]!.links.length).toBeGreaterThan(0);
 });
 it('renders accessible members, context and exact large detail amounts, escaping labels',()=>{
  const data=syntheticFlow();data.flow!.roots.find(r=>r.id==='root:pay1')!.label='<script>SYNTHETIC</script>';for(const r of data.flow!.roots)r.inPeriod=true;
  const html=invoke('renderFlowWaves(data)',{data}) as string;expect(html).not.toContain('<script>');
  // No chip row: salaries are chosen in the graph's own source column.
  expect(html).not.toContain('wv-chip');expect(html).not.toContain('data-wave-root');
  expect(html).toContain('class="wv-detail" data-wave-part="detail" aria-live="polite" hidden');for(const zoom of ['in','out','reset'])expect(html).toContain(`data-wave-zoom="${zoom}"`);
  const detail=invoke('renderFlowDetail(data,"root:pay1")',{data}) as string;expect(detail).toContain('контекст поза періодом');expect(detail).toContain('&lt;script&gt;SYNTHETIC');
  expect(invoke('money("9007199254740993")')).toBe(`${(90071992547409).toLocaleString('uk-UA')},93 EUR`);
 });
 it('states explicit fees in each currency with its own precision',()=>{
  expect(invoke('feeMoney("12841","EUR")')).toBe('128,41 EUR');
  expect(invoke('feeMoney("4842318497023400000000","NEAR")')).toBe('0,004842 NEAR');
  expect(invoke('feeMoney("400000000000000000","NEAR")')).toBe('<0,000001 NEAR');
  // Each Sankey heads with its own figures; a route's explicit fee counts once, in the Sankey that shows it.
  const data=syntheticFlow(),f=data.flow!,fee=(currency:string,minor:string,date:string)=>({method:'explicit_statement_fee',currency,minor,date});
  f.links.find(l=>l.routeId==='first')!.costs=[fee('EUR','12841','2090-02-01')];
  f.links.find(l=>l.routeId==='second')!.costs=[fee('NEAR','4842318497023400000000','2090-02-08'),fee('UAH','5000','2089-12-31')];
  const stats=invoke('waveFlowStats(data)',{data}) as Record<string,{fees:Map<string,bigint>}>;
  expect([...stats.privat!.fees]).toEqual([['EUR',12841n],['NEAR',4842318497023400000000n]]);expect(stats.in!.fees.size).toBe(0);
  const html=invoke('renderFlowWaves(data)',{data}) as string,privat=html.slice(html.indexOf('data-wave-flow="privat"'));
  expect(privat).toContain('<dd data-private>128,41 EUR · 0,004842 NEAR</dd>');expect(privat).not.toContain('Переказано');expect(html).not.toContain('UAH');expect(html).not.toContain('wv-stats');
 });
 it('draws one payer block that expands in place into its dated salaries without changing amounts',()=>{
  const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;for(const r of data.flow!.roots)if(r.kind==='salary')r.label='SYNTHETIC payer';
  const total=(o:Option)=>allEdges(o).reduce((n,l)=>n+Math.round(l.value*100),0),members=(o:Option)=>new Set(allEdges(o).flatMap(l=>l.memberIds));
  const collapsed=option(data),open=option(data,{expanded:['payer:SYNTHETIC payer']}),salaryNodes=(o:Option)=>o.series[0]!.data.filter(n=>n.identity.startsWith('salary:'));
  expect(collapsed.series[0]!.data.filter(n=>n.identity==='payer:SYNTHETIC payer')).toHaveLength(1);expect(salaryNodes(collapsed)).toHaveLength(0);
  expect(collapsed.waveLayout.names['payer:SYNTHETIC payer']).toBe('SYNTHETIC payer');
  // Ribbons keep one colour and share per salary even while the payer is one block.
  expect(new Set(collapsed.series[0]!.links.filter(l=>l.source==='payer:SYNTHETIC payer').map(l=>l.rootId))).toEqual(new Set(['root:pay1','root:pay2']));
  expect(salaryNodes(open).map(n=>n.identity).sort()).toEqual(['salary:root:pay1','salary:root:pay2']);expect(open.series[0]!.data.some(n=>n.identity.startsWith('payer:'))).toBe(false);
  expect(total(open)).toBe(total(collapsed));expect(members(open)).toEqual(members(collapsed));
  expect(salaryNodes(option(data,{root:'root:pay1'})).map(n=>n.identity)).toEqual(['salary:root:pay1']);
  expect(collapsed.tooltip.formatter({dataType:'node',data:{identity:'payer:SYNTHETIC payer'}})).toContain('2 зарплати');
 });
 it('draws a declared P2P hop as Binance without losing the real path',()=>{
  const data=syntheticFlow();data.accounts[1]!.provider='binance';
  const credit=data.entries.find(e=>e.id==='c1')!;credit.sourceRoute=['wise','p2p','binance'];
  const o=option(data),edges=allEdges(o),pair=(from:string,to:string)=>edges.filter(l=>l.source===from&&l.target===to).reduce((n,l)=>n+l.value,0);
  expect(o.series[0]!.data.some(n=>/p2p/iu.test(n.identity)||/P2P/u.test(o.waveLayout.names[n.identity]??''))).toBe(false);
  expect(pair('bank:wise','bank:binance')).toBe(150);
  credit.sourceRoute=['p2p','binance'];
  expect(pair.call(null,'bank:privatbank:fop','bank:binance')).toBe(0);
  expect(allEdges(option(data)).filter(l=>l.source==='bank:privatbank:fop'&&l.target==='bank:binance').reduce((n,l)=>n+l.value,0)).toBe(150);
  data.accounts.push({...data.accounts[0]!,id:'p2p-escrow',provider:'p2p',scope:'PERSONAL'});
  expect(invoke('institution(data.accounts.at(-1))',{data})).toBe('binance');
 });
 it('uses source asset precision for native token quantities in graph details',()=>{
  expect(invoke('nativeMoney("123456789","USDC",6)')).toBe('123,456789 USDC');
  expect(invoke('nativeMoney("-123456789","USDC",6)')).toBe('−123,456789 USDC');
  expect(invoke('nativeMoney("123456789","EUR")')).toBe('1 234 567,89 EUR');
  expect(invoke('nativeMoney("1000000000000000000000001","NEAR")')).toBe('1,000000000000000000000001 NEAR');
  const data=syntheticFlow(),base=data.entries[0]!;
  data.accounts.push({id:'synthetic-near',name:'SYNTHETIC NEAR',provider:'near',currency:'NEAR',scope:'PERSONAL',type:'crypto'});
  data.entries.push({...base,id:'synthetic-token',accountId:'synthetic-near',amountMinor:'123456789',currency:'USDC',assetDecimals:6,presentation:'account_detail',purpose:'investment_return',inPeriod:true});
  const html=invoke('renderWaveExpansion(data,{kind:"bank",id:"near"})',{data}) as string;
  expect(html).toContain('123,456789 USDC');
  expect(html).not.toContain('1 234 567,89 USDC');
 });
 it('shows material mapping residue as graph drill-down, separately from minor and investment gaps',()=>{
  const data=syntheticFlow(),entry=data.entries[0]!;
  data.mapping={status:'needs_evidence',unresolvedTransfers:[{entryId:entry.id,reason:'recipient_not_mapped'}],materialBankTransfers:[{entryId:entry.id,reason:'recipient_not_mapped'}],minorBankTransfers:0,investmentCounterpartGaps:0,otherUnresolvedTransfers:0,uncoveredDebitRoots:[],knownRouteMissingEvidence:0,excludedDetails:0};
  // Owner decision, 2026-09-27: the audit is not on the Waves page; it stays available as data for mapping work.
  expect(invoke('renderFlowWaves(data)',{data})).not.toContain('wave-mapping-audit');
  const html=invoke('renderWaveMappingAudit(data)',{data}) as string;
  expect(html).toContain('Банківські рухи від €100 без пари · 1');expect(html).toContain('Дрібні банківські рухи · 0');expect(html).toContain('Інвестиційні сторони без пари · 0');expect(html).toContain(`data-wave-audit-entry="${entry.id}"`);
 });
 it('names an unresolved recipient from its source only in the expanded unmasked graph',()=>{
  const data=syntheticFlow(),entry=data.entries.find(e=>e.id==='d1')!;
  entry.description='SYNTHETIC payee 100 EUR';
  const link={...data.flow!.links[0]!,to:`unknown:entry:${entry.id}`};
  const visible=option(data,{detailLinks:[link]}),masked=option(data,{detailLinks:[link],hidden:true});
  expect(visible.series[0]!.data.find(n=>n.identity===link.to)?.name).toBe(link.to);
  expect(visible.tooltip.formatter({dataType:'node',data:{identity:link.to}})).toContain(entry.description);
  expect(masked.tooltip.formatter({dataType:'node',data:{identity:link.to}})).not.toContain(entry.description);
 });
 it('fits native Sankey bars and filled ribbons to the viewport, reading top-down on phones',()=>{
  const data=syntheticFlow();
  for(const l of data.flow!.links)l.inPeriod=true;
  for(const width of [1200,390,320]){
   const o=option(data,{viewportWidth:width}),rendered=render(o),vertical=width<640,bar=vertical?'height':'width';
   expect(o.waveLayout.width).toBe(width);expect(o.waveLayout.vertical).toBe(vertical);expect(o.series[0]!.orient).toBe(vertical?'vertical':'horizontal');
   expect(o.series[0]!.type).toBe('sankey');expect(o.series[0]!.roam).toBe(true);expect(o.waveLayout.nodeWidth).toBe(vertical?12:14);
   expect(rendered.svg).not.toMatch(/NaN|Infinity/u);expect(rendered.svg).toContain('fill="#3f5a67"');
   for(const n of rendered.positions){expect(n[bar]).toBe(o.waveLayout.nodeWidth);expect(n.x).toBeGreaterThanOrEqual(0);expect(n.x+n.width).toBeLessThanOrEqual(o.waveLayout.width);expect(n.y).toBeGreaterThanOrEqual(0);expect(n.y+n.height).toBeLessThanOrEqual(o.waveLayout.height);}
   expect(rendered.positions.filter(n=>n.id==='bank:privatbank:fop')).toHaveLength(1);
   expect(o.waveLayout.returnLinks).toHaveLength(1);
  }
  const html=invoke('renderFlowWaves(data)',{data}) as string;
  // Three route partitions plus the cash lens, each with its own graph, controls and details.
  for(const flow of ['in','out','privat','cash']){expect(html).toContain(`id="wave-sankey-${flow}"`);expect(html).toContain(`data-wave-flow="${flow}"`);}
  for(const part of ['returns','crumbs','keys','detail'])expect(html.split(`data-wave-part="${part}"`)).toHaveLength(5);
  expect(html).not.toContain('data-wave-scope');expect(html).not.toContain('wave-coverage');
  expect(invoke('renderWaveExpansion(data,{kind:"root",id:"root:pay1"})',{data})).not.toContain('wave-expanded-chart');
 });
 it('expands one institution in place without changing members or amounts, and lights only a selected ribbon',()=>{
  const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
  data.accounts.push({...data.accounts[0]!,id:'a-usd',currency:'USD'});
  const total=(o:Option)=>allEdges(o).reduce((n,l)=>n+Math.round(l.value*100),0),members=(o:Option)=>new Set(allEdges(o).flatMap(l=>l.memberIds));
  const overview=option(data),open=option(data,{expanded:['privatbank:fop']});
  expect(overview.series[0]!.data.some(n=>n.identity==='a')).toBe(false);
  expect(open.series[0]!.data.some(n=>n.identity==='a')).toBe(true);expect(open.series[0]!.data.some(n=>n.identity==='bank:privatbank:fop')).toBe(false);
  expect(open.series[0]!.data.some(n=>n.identity==='bank:wise')).toBe(true);expect(open.series[0]!.data.some(n=>n.identity==='b')).toBe(false);
  expect(total(open)).toBe(total(overview));expect(members(open)).toEqual(members(overview));
  expect(open.waveLayout.names.a).toBe(invoke('accountName(data,"a")',{data}));
  const first=data.flow!.links.find(l=>l.routeId==='first')!,lit=option(data,{focus:[first.id]}),edges=allEdges(lit);
  expect(edges.filter(l=>l.focused).length).toBeGreaterThan(0);
  for(const l of edges)expect(l.lineStyle.opacity).toBe(l.memberIds.includes(first.id)?.82:.1);
  expect(total(lit)).toBe(total(overview));
 });
 it('does not sum both sides of a multi-debit junction in source detail',()=>{
  const data=syntheticFlow(),f=data.flow!,base=f.links[0]!;f.links=[{...base,id:'x',routeId:'multi',from:'a',to:'junction:multi',creditIds:[],debitIds:['d1'],eurMinor:'10000',allocations:[{rootId:'root:pay1',eurMinor:'10000'}]},{...base,id:'y',routeId:'multi',from:'junction:multi',to:'b',creditIds:['c1'],debitIds:[],eurMinor:'10000',allocations:[{rootId:'root:pay1',eurMinor:'10000'}]}];
  const html=invoke('renderFlowDetail(data,"root:pay1")',{data}) as string;expect(html).toContain('100,00 EUR');expect(html).not.toContain('200,00 EUR');
 });
});

it('itemizes the unresolved partition and separate coverage without inventing flows',()=>{
 const data=syntheticFlow(),base=data.entries[0]!;
 data.accounts.push({...data.accounts[0]!,id:'crypto',provider:'near',type:'crypto'});
 data.entries.push({...base,id:'minor',amountMinor:'-2400',reportMinor:'-2400',description:'<SYNTHETIC> 24 EUR',missing:'<Missing receipt>'},{...base,id:'investment',accountId:'crypto',currency:'USDC',assetDecimals:6,amountMinor:'123456789'},{...base,id:'known',origin:'SYNTHETIC source',missing:'SYNTHETIC missing document'});
 const gap={...data.flow!.roots[0]!,id:'gap:synthetic',kind:'unknown' as const,missing:'SYNTHETIC opening evidence absent'};
 data.flow!.roots.push(gap);
 data.mapping={status:'needs_evidence',unresolvedTransfers:[{entryId:base.id,reason:'recipient_not_mapped'},{entryId:'minor',reason:'recipient_not_mapped'},{entryId:'investment',reason:'source_not_mapped'}],materialBankTransfers:[{entryId:base.id,reason:'recipient_not_mapped'}],minorBankTransfers:1,investmentCounterpartGaps:1,otherUnresolvedTransfers:0,uncoveredDebitRoots:[gap.id],knownRouteMissingEvidence:1,excludedDetails:0};
 const before=JSON.stringify(data),html=invoke('renderWaveMappingAudit(data)',{data}) as string;
 expect(html).toContain('Не замаплено · 3 записів');
 for(const id of [base.id,'minor','investment','known'])expect(html.split(`data-wave-audit-item="${id}"`)).toHaveLength(2);
 expect(html).toContain('<small data-private>&lt;SYNTHETIC&gt; 24 EUR</small>');
 expect(html).toContain('<small data-private>&lt;Missing receipt&gt;</small>');
 expect(html).toContain('<b data-private>123,456789 USDC</b>');
 expect(html).toContain('Відомі маршрути без повних документів · 1');
 expect(html).toContain('Непокриті джерела списань FIFO · 1');
 expect(html).not.toContain('data-wave-audit-entry="minor"');
 expect(html).not.toContain(`data-wave-audit-root="${gap.id}"`);
 expect(html).toContain(`data-wave-audit-gap="${gap.id}"`);
 expect(invoke('waveAuditSelection(data,{entryId:"minor"})',{data})).toBeNull();
 expect(invoke('waveAuditSelection(data,{rootId:gap.id})',{data,gap})).toBeNull();
 expect(JSON.stringify(data)).toBe(before);
});

it('opens original audit members outside the period and selected salary without guessed link IDs',()=>{
 const data=syntheticFlow();
 const selection=invoke('waveAuditSelection(data,{entryId:"d3"})',{data}) as {kind:string;ids:string[];audit:boolean;unfiltered:boolean};
 expect(selection).toEqual({kind:'links',ids:data.flow!.links.filter(l=>l.entryIds.includes('d3')).map(l=>l.id),audit:true,unfiltered:true});
 const links=invoke('waveGraphSelection(data,selection)',{data,selection}) as Array<{inPeriod:boolean}>;
 expect(links.length).toBeGreaterThan(0);expect(links.every(l=>!l.inPeriod)).toBe(true);
 expect(option(data,{detailLinks:links}).series[0]!.links.length).toBeGreaterThan(0);
 const rootSelection=invoke('waveAuditSelection(data,{rootId:"root:pay1"})',{data}) as {kind:string;id:string;unfiltered:boolean};
 expect(rootSelection.unfiltered).toBe(true);
 expect(invoke('waveGraphSelection(data,{kind:"account",id:"c",unfiltered:true})',{data})).toContainEqual(data.flow!.links.find(l=>l.entryIds.includes('d3')));
 expect(invoke('waveAuditSelection(data,{rootId:"missing"})',{data})).toBeNull();
});

it('retains same-bank accounts inside one institution and expands them visually in place',()=>{
 const data=syntheticFlow();data.accounts[1]!.provider='privatbank';data.accounts[1]!.scope='SOLE_PROPRIETOR';
 const overview=option(data),internal=invoke('waveSankeyOption(data).waveLayout.internal',{data}) as Array<{id:string;linkIds:string[]}>;
 expect(overview.series[0]!.data.filter(n=>n.identity==='bank:privatbank:fop')).toHaveLength(1);
 expect(internal.find(n=>n.id==='bank:privatbank:fop')?.linkIds.length).toBeGreaterThan(0);
 const selected=invoke('waveGraphSelection(data,{kind:"bank",id:"privatbank:fop"})',{data}) as Array<{inPeriod:boolean}>;
 expect(selected.every(l=>l.inPeriod)).toBe(true);
 const expanded=option(data,{detailLinks:selected});expect(expanded.series[0]!.data.some(n=>n.identity==='a')).toBe(true);expect(expanded.series[0]!.data.some(n=>n.identity==='b')).toBe(true);
 const html=invoke('renderWaveExpansion(data,{kind:"bank",id:"privatbank:fop"})',{data}) as string;
 expect(html).toContain('wave-operation-path');expect(html).toContain('wave-operation-list');expect(html).not.toContain('wave-expanded-chart');expect(html).not.toContain('data-row=');expect(html).not.toContain('data-wave=');
});

it('shows one business Privat and one personal Privat regardless of currency',()=>{
 const data=syntheticFlow();data.accounts[1]!.provider='privatbank';data.accounts[1]!.currency='UAH';
 const o=option(data),nodes=o.series[0]!.data.map(n=>n.identity);
 expect(nodes.filter(n=>n==='bank:privatbank:fop')).toHaveLength(1);
 expect(nodes.filter(n=>n==='bank:privatbank:personal')).toHaveLength(1);
 expect(o.waveLayout.names['bank:privatbank:fop']).toBe('Приват ФОП');expect(o.waveLayout.names['bank:privatbank:personal']).toBe('Приват особистий');
});

it('reads intermediary and salary labels from evidence instead of source-code fallbacks',()=>{
 const data=syntheticFlow();data.accounts.push({id:'boundary:olya',name:'SYNTHETIC intermediary',provider:'olya',currency:'MULTI',scope:'OWNER_CONFIRMED_ROUTE',type:'declared_custody'});
 expect(invoke('bankLabel("olya",data)',{data})).toBe('SYNTHETIC intermediary');
 expect(invoke('rootName({kind:"salary",label:"",date:"2090-02-10"})')).toBe('Зарплата · 10 лют 2090');
 expect(invoke('accountName(data,"boundary:olya")',{data})).toBe('SYNTHETIC intermediary');
});

it('keeps one-off reimbursements and settlements in account detail with honest labels',()=>{
 const data=syntheticFlow(),base=data.entries[0]!;
 data.accounts.push({id:'rev',name:'SYNTHETIC Revolut',provider:'revolut',currency:'EUR',scope:'PERSONAL',type:'bank'});
 data.entries.push({...base,id:'reimbursement',accountId:'rev',date:'2090-02-10',inPeriod:true,presentation:'account_detail',purpose:'personal_settlement',refundReportRowId:'synthetic-hotel',counterpartyName:'<Synthetic guest>',amountMinor:'4900'});
 data.entries.push({...base,id:'settlement',accountId:'rev',date:'2090-02-11',inPeriod:true,presentation:'account_detail',purpose:'personal_settlement',counterpartyName:'Synthetic friend',amountMinor:'1000'});
 data.entries.push({...base,id:'outflow',accountId:'rev',date:'2090-02-12',direction:'debit',inPeriod:true,presentation:'account_detail',purpose:'personal_outflow',amountMinor:'-7000'});
 data.entries.push({...base,id:'loan',accountId:'rev',date:'2090-02-13',direction:'debit',inPeriod:true,presentation:'account_detail',purpose:'loan_principal',counterpartyName:'<Synthetic borrower>',missing:'Repayment source not identified',amountMinor:'-9000'});
 const html=invoke('renderWaveExpansion(data,{kind:"bank",id:"revolut"})',{data}) as string;
 expect(html).toContain('Компенсація за готель · &lt;Synthetic guest&gt;');
 expect(html).toContain('Особистий переказ · Synthetic friend');
 expect(html).toContain('Особистий вихідний переказ · мету не уточнено');
 expect(html).toContain('Позика · &lt;Synthetic borrower&gt;');
 expect(html).toContain('Repayment source not identified');
 expect(html).not.toContain('Зарахування відсотків');
 const accountHtml=invoke('renderWaveExpansion(data,{kind:"account",id:"rev"})',{data}) as string;
 expect(accountHtml).toContain('Позика · &lt;Synthetic borrower&gt;');
});

it('projects a confirmed intermediary in place without inventing ledger entries or totals',()=>{
 const data=syntheticFlow(),before=JSON.stringify(data);
 data.routes[0]!.intermediaries=['Synthetic intermediary'];
 const snapshot=JSON.stringify(data),s=option(data).series[0]!,pair=(from:string,to:string)=>s.links.filter(l=>l.source===from&&l.target===to).reduce((n,l)=>n+l.value,0);
 const via='intermediary:Synthetic intermediary';
 expect(s.data.filter(n=>n.identity===via)).toHaveLength(1);
 expect(pair('bank:privatbank:fop',via)).toBe(150);expect(pair(via,'bank:wise')).toBe(150);
 expect(JSON.stringify(data)).toBe(snapshot);
 expect(data.flow!.totals).toEqual(JSON.parse(before).flow.totals);
 const html=invoke('renderWaveExpansion(data,{kind:"root",id:"root:pay1"})',{data}) as string;
 expect(html).toContain('Synthetic intermediary');
 data.routes[0]!.intermediaries.push('Another intermediary');
 expect(option(data).series[0]!.data.some(n=>n.identity===via)).toBe(false);
});

it('projects only an individually confirmed source route and labels its known-leg width',()=>{
 const data=syntheticFlow();data.accounts[0]!.provider='binance';data.accounts[1]!.provider='zen';
 data.entries.find(e=>e.id==='c1')!.sourceRoute=['ethereum','binance','zen'];
 const o=option(data),edges=o.series[0]!.links,pair=(from:string,to:string)=>edges.filter(l=>l.source===from&&l.target===to).reduce((n,l)=>n+l.value,0);
 const sourceHop=edges.find(l=>l.source==='bank:ethereum'&&l.target==='bank:binance')!;
 expect(pair('bank:ethereum','bank:binance')).toBe(150);
 expect(pair('bank:binance','bank:zen')).toBe(150);
 expect(o.tooltip.formatter({dataType:'edge',data:sourceHop})).toContain('Підтверджений маршрут · сума відомої сторони');
});

it('keeps minor unpaired bank records in drilldown while removing their overview noise',()=>{
 const data=syntheticFlow(),base=data.flow!.links[0]!,minor={...base,id:'flow:entry:minor',routeId:'entry:minor',from:'a',to:'unknown:entry:minor',entryIds:['minor'],debitIds:['minor'],creditIds:[],status:'unlinked' as const,eurMinor:'1500'};
 data.entries.push({...data.entries.find(e=>e.id==='d1')!,id:'minor',amountMinor:'-1500',reportMinor:'-1500'});
 data.flow!.links.push(minor);
 data.mapping={status:'ready',unresolvedTransfers:[{entryId:'minor',reason:'recipient_not_mapped'}],materialBankTransfers:[],minorBankTransfers:1,investmentCounterpartGaps:0,otherUnresolvedTransfers:0,uncoveredDebitRoots:[],knownRouteMissingEvidence:0,excludedDetails:0};
 expect(option(data).series[0]!.links.some(l=>l.memberIds.includes(minor.id))).toBe(false);
 expect(option(data,{hidden:true}).series[0]!.links.some(l=>l.memberIds.includes(minor.id))).toBe(false);
 expect(option(data,{detailLinks:[minor]}).series[0]!.links.some(l=>l.memberIds.includes(minor.id))).toBe(true);
 data.mapping.materialBankTransfers.push({entryId:'minor',reason:'recipient_not_mapped'});
 expect(option(data).series[0]!.links.some(l=>l.memberIds.includes(minor.id))).toBe(true);
});

it('shows a specific evidence gap and keeps a known terminal payee instead of an unknown-purpose label',()=>{
 const data=syntheticFlow(),base=data.entries[0]!;
 data.entries.push({...base,id:'known-personal',presentation:'account_detail',purpose:'personal_outflow',counterpartyName:'Synthetic holiday payee',direction:'debit',inPeriod:true});
 expect(invoke('renderWaveExpansion(data,{kind:"bank",id:"privatbank:fop"})',{data})).toContain('Особистий вихідний переказ · Synthetic holiday payee');
 base.missing='SYNTHETIC receiving statement absent';
 data.mapping={status:'needs_evidence',unresolvedTransfers:[{entryId:base.id,reason:base.missing}],materialBankTransfers:[{entryId:base.id,reason:base.missing}],minorBankTransfers:0,investmentCounterpartGaps:0,otherUnresolvedTransfers:0,uncoveredDebitRoots:[],knownRouteMissingEvidence:0,excludedDetails:0};
 expect(invoke('renderWaveMappingAudit(data)',{data})).toContain(base.missing);expect(invoke('renderFlowWaves(data)',{data})).not.toContain('Не замаплено');
});

it('expands a declared institution using its original underlying route members',()=>{
 const data=syntheticFlow();data.routes[0]!.intermediaries=['Synthetic helper'];
 data.accounts.push({id:'boundary:helper',name:'Synthetic helper',provider:'helper',currency:'MULTI',type:'declared_custody',scope:'OWNER_CONFIRMED_ROUTE'});
 const links=invoke('waveGraphSelection(data,{kind:"bank",id:"helper"})',{data}) as Array<{routeId:string}>;
 expect(links).toHaveLength(1);expect(links[0]!.routeId).toBe('first');
 const o=option(data,{detailLinks:links});expect(o.series[0]!.data.some(n=>n.identity==='boundary:helper')).toBe(true);
});

it('keeps declared provider hops separate from unproven currency accounts and business scope',()=>{
 const data=syntheticFlow();data.entries.find(e=>e.id==='c2')!.sourceRoute=['ibkr','wise','binance','erste'];
 data.accounts.push({...data.accounts[1]!,id:'wise-usd',currency:'USD'});
 const link=data.flow!.links.find(l=>l.creditIds.includes('c2'))!;
 const expanded=option(data,{detailLinks:[link]}).series[0]!;
 expect(expanded.data.some(n=>n.identity==='declared-bank:wise')).toBe(true);
 expect(expanded.data.some(n=>n.identity==='wise-usd'||n.identity==='b')).toBe(false);
 data.accounts.push({...data.accounts[0]!,id:'personal-privat',scope:'PERSONAL'});
 const credit=data.entries.find(e=>e.id==='c2')!;credit.sourceRoute=['privatbank','binance','erste'];credit.origin='SYNTHETIC old bank funds';
 const overview=option(data).series[0]!;
 expect(overview.data.some(n=>n.identity==='origin:investment:SYNTHETIC old bank funds')).toBe(true);
 expect(overview.links.some(l=>l.target==='bank:binance'&&l.source.startsWith('bank:privatbank'))).toBe(false);
});

it('splits the graph by the configured history scope without changing members or amounts',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
 const historical=data.flow!.links.filter(l=>l.routeId==='first').map(l=>l.id);
 data.graphScope={cutoff:'2090-02-05',historicalLinkIds:historical,unavailableOwnerEntries:0};
 const members=(o:Option)=>new Set(allEdges(o).flatMap(l=>l.memberIds)),total=(o:Option)=>allEdges(o).reduce((n,l)=>n+Math.round(l.value*100),0);
 const history=option(data,{scope:'history'}),current=option(data,{scope:'current'}),all=option(data);
 expect([...members(history)]).toEqual(historical);
 expect([...members(current)].some(id=>historical.includes(id))).toBe(false);
 expect(new Set([...members(history),...members(current)])).toEqual(members(all));
 expect(total(history)+total(current)).toBe(total(all));
 delete data.graphScope;expect(members(option(data,{scope:'history'}))).toEqual(members(all));
});

it('shows evidenced balances with date and source beside, not inside, bank volume',()=>{
 const data=syntheticFlow();
 data.accounts.push({...data.accounts[0]!,id:'a-cash',currency:'UAH'});
 data.balances={asOf:'2090-02-28',positions:[
  {id:'a',currency:'EUR',nativeMinor:'54321',observedAt:'2090-02-10',precision:'day',source:'statement',status:'known',carriedForward:true,manualEvidence:null},
  {id:'a-cash',currency:'UAH',nativeMinor:'150000',observedAt:'2090-02-28',precision:'month',source:'manual_document',status:'known',carriedForward:false,manualEvidence:null},
  {id:'b',currency:'EUR',nativeMinor:null,observedAt:null,precision:'day',source:null,status:'missing_balance',carriedForward:false,manualEvidence:null}]} as WavesView['balances'];
 const bank=invoke('renderWaveExpansion(data,{kind:"bank",id:"privatbank:fop"})',{data}) as string;
 expect(bank).toContain('Залишок');
 expect(bank).toContain('10 лют 2090 · виписка · останнє відоме');expect(bank).toContain('<b data-private>543,21 EUR</b>');
 expect(bank).toContain('02.2090 · документ');expect(bank).toContain(`<b data-private>${(1500).toLocaleString('uk-UA')} UAH</b>`);
 expect(bank).not.toContain('data-wave-balance="b"');
 const wise=invoke('renderWaveExpansion(data,{kind:"account",id:"b"})',{data}) as string;
 expect(wise).toContain('<b data-private>не підтверджено</b>');expect(wise).not.toContain('data-wave-balance="a"');
 expect(invoke('renderWaveExpansion(data,{kind:"links",ids:[]})',{data})).not.toContain('wave-balances');
 // A balance observed with a time of day still reads as a plain date.
 data.balances!.positions[0]!.observedAt='2090-02-10T13:22:03Z';expect(invoke('renderWaveExpansion(data,{kind:"bank",id:"privatbank:fop"})',{data})).toContain('10 лют 2090 · виписка');
});

it('keeps IBKR in one place: declared hops and account-less IBKR legs join the institution',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
 const base=data.flow!.links.find(l=>l.routeId==='first')!;
 data.accounts.push({id:'ibkr-usd',name:'SYNTHETIC IBKR USD',provider:'ibkr',currency:'USD',scope:'PERSONAL',type:'broker'});
 data.flow!.links.push({...base,id:'flow:ibkr-out',routeId:'ibkr-out',from:'boundary:ibkr',to:'b',eurMinor:'5000',allocations:[{rootId:'root:pay1',eurMinor:'5000'}]});
 data.entries.find(e=>e.id==='c2')!.sourceRoute=['ibkr','wise','erste'];
 const ids=(o:Option)=>o.series[0]!.data.map(n=>n.identity),ibkr=(o:Option)=>ids(o).filter(id=>/ibkr|boundary/iu.test(id)),total=(o:Option)=>allEdges(o).reduce((n,l)=>n+Math.round(l.value*100),0);
 const collapsed=option(data);
 expect(ibkr(collapsed)).toEqual(['bank:ibkr']);expect(collapsed.waveLayout.names['bank:ibkr']).toBe('IBKR');
 // Expanded with one account: every IBKR leg lands on that account, never on a second IBKR node.
 const single=option(data,{expanded:['ibkr']});expect(ibkr(single)).toEqual(['ibkr-usd']);expect(total(single)).toBe(total(collapsed));
 data.accounts.push({...data.accounts.at(-1)!,id:'ibkr-eur',currency:'EUR'});
 const several=option(data,{expanded:['ibkr']});expect(ibkr(several)).not.toContain('bank:ibkr');expect(ibkr(several)).toContain('unspecified:ibkr');
 expect(several.waveLayout.names['unspecified:ibkr']).toBe('IBKR · рахунок не вказано');expect(total(several)).toBe(total(collapsed));
});

it('never shows a generic "Джерело" node: every endpoint is named by its bank, payer or status',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
 const base=data.flow!.links.find(l=>l.routeId==='first')!;
 data.accounts.push({...data.accounts[0]!,id:'a-personal',scope:'PERSONAL'});
 data.flow!.links.push({...base,id:'flow:privat-out',routeId:'privat-out',from:'boundary:privatbank',to:'c',eurMinor:'700',allocations:[{rootId:'root:pay2',eurMinor:'700'}]});
 for(const expanded of [[],['privatbank:fop','wise','erste']]){
  const o=option(data,{expanded});
  expect(Object.values(o.waveLayout.names)).not.toContain('Джерело');
  expect(o.series[0]!.data.some(n=>n.identity.startsWith('boundary:'))).toBe(false);
 }
 expect(option(data).waveLayout.names['unspecified:privatbank']).toBe('Приват · рахунок не вказано');
 expect(invoke('renderFlowDetail(data,"root:pay1")',{data})).not.toContain('Джерело');
});

// Invented crypto routes shaped like WAV-23: IBKR → Wise → P2P/Binance → NEAR in, NEAR → Binance → ZEN → Wise out.
const cryptoFlow=()=>{
 const data=syntheticFlow(),f=data.flow!,base=f.links.find(l=>l.routeId==='first')!,entry=data.entries.find(e=>e.id==='c1')!;
 for(const l of f.links)l.inPeriod=true;
 data.accounts.push(...[['ibkr1','ibkr','USD'],['bin','binance','EUR'],['nearw','near','NEAR'],['zen1','zen','EUR'],['wise2','wise','USD']].map(([id,provider,currency])=>({id:id!,name:`SYNTHETIC ${id}`,provider:provider!,currency:currency!,scope:'PERSONAL',type:'bank'})));
 f.roots.push({...f.roots[0]!,id:'root:inv',kind:'investment',label:'SYNTHETIC broker',accountId:'b'});
 const share=(n:string)=>[{rootId:'root:inv',eurMinor:n}];
 data.entries.push({...entry,id:'near-in',accountId:'nearw',sourceRoute:['ibkr','wise','p2p','binance','near']},{...entry,id:'zen-in',accountId:'zen1',sourceRoute:['near','binance','zen']});
 const link=(id:string,from:string,to:string,n:string,entryIds:string[]=['d1'])=>({...base,id,routeId:id,from,to,eurMinor:n,allocations:share(n),entryIds,creditIds:entryIds,debitIds:[]});
 f.links.push(link('ibkr-out','ibkr1','boundary:wise','9000'),link('to-near','bin','nearw','8000',['near-in']),link('near-sell','nearw','bin','7000'),link('to-zen','bin','zen1','6000',['zen-in']),link('zen-wise','zen1','b','5000'),link('zen-ibkr','zen1','ibkr1','500'));
 return data;
};
it('splits links into three route Sankeys without changing any link or amount',()=>{
 const data=cryptoFlow(),flows=invoke('waveFlowOf(data)',{data}) as Map<string,string>;
 expect(Object.fromEntries(['ibkr-out','to-near','near-sell','to-zen','zen-wise','zen-ibkr','flow:first:c1'].map(id=>[id,flows.get(id)]))).toEqual({'ibkr-out':'in','to-near':'in','near-sell':'out','to-zen':'out','zen-wise':'out','zen-ibkr':'out','flow:first:c1':'privat'});
 const nodes=(flow:string)=>option(data,{flow}).series[0]!.data.map(n=>n.identity);
 expect(nodes('in')).toEqual(expect.arrayContaining(['bank:ibkr','bank:wise','bank:binance','bank:near']));expect(nodes('in').some(id=>/p2p|junction|boundary/iu.test(id))).toBe(false);
 expect(nodes('out')).toEqual(expect.arrayContaining(['bank:near','bank:binance','bank:zen','bank:wise','bank:ibkr']));
 expect(nodes('privat').some(id=>/binance|near|zen/iu.test(id))).toBe(false);
 // Every link belongs to exactly one Sankey; together they hold every member once.
 const members=(o:Option)=>allEdges(o).flatMap(l=>l.memberIds);
 const union=new Set(['in','out','privat'].flatMap(flow=>members(option(data,{flow}))));
 expect(union).toEqual(new Set(members(option(data))));
});
it('draws the observed IBKR → Wise leg once, not again as a declared hop',()=>{
 const data=cryptoFlow(),o=option(data,{flow:'in'}),pair=allEdges(o).filter(l=>l.source==='bank:ibkr'&&l.target==='bank:wise');
 expect(pair.length).toBeGreaterThan(0);expect(pair.every(l=>!(l as unknown as {declaredHop:boolean}).declaredHop)).toBe(true);
 expect(pair.reduce((n,l)=>n+l.value,0)).toBe(90);
 expect(allEdges(o).find(l=>l.source==='bank:binance'&&l.target==='bank:near')?.value).toBe(80);
});
it('joins a multi-leg transfer to its receiving account instead of a technical junction node',()=>{
 const data=syntheticFlow(),f=data.flow!,base=f.links.find(l=>l.routeId==='first')!;for(const l of f.links)l.inPeriod=true;
 const leg=(id:string,from:string,to:string,n:string)=>({...base,id,routeId:'multi',from,to,eurMinor:n,allocations:[{rootId:'root:pay1',eurMinor:n}]});
 f.links.push(leg('m1','a','junction:multi','400'),leg('m2','c','junction:multi','600'),leg('m3','junction:multi','b','1000'));
 const o=option(data);
 expect(o.series[0]!.data.some(n=>n.identity.startsWith('junction:'))).toBe(false);
 expect(Object.values(o.waveLayout.names)).not.toContain('Спільний переказ');
 // The junction legs become plain transfers: Privat's 4 joins its existing 150 to Wise, Erste's 6 is new; the credit leg is internal.
 const into=(from:string)=>allEdges(o).filter(l=>l.source===from&&l.target==='bank:wise').reduce((n,l)=>n+l.value,0);
 expect(into('bank:privatbank:fop')).toBe(154);expect(into('bank:erste')).toBe(6);
 expect(invoke('kindLabel.opening')).toBe('Залишок до початку виписок');
});

it('adds the original currency or token quantity beside EUR on node labels, and nothing when amounts are hidden',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
 data.accounts[0]!.currency='USD';for(const e of data.entries)if(e.accountId==='a')e.currency='USD';
 const labelOf=(o:Option,id:string)=>(o.series[0]!.data.find(n=>n.identity===id) as unknown as {label:{formatter:string}}).label.formatter;
 expect(labelOf(option(data),'bank:privatbank:fop')).toMatch(/\{u\|[^}]*200 USD\}/u);
 expect(labelOf(option(data),'bank:wise')).not.toContain('{u|');
 expect(labelOf(option(data,{hidden:true}),'bank:privatbank:fop')).not.toMatch(/USD|€/u);
 const crypto=cryptoFlow();Object.assign(crypto.entries.find(e=>e.id==='near-in')!,{currency:'NEAR',amountMinor:'600000000000000000000000000',assetDecimals:24});
 expect(labelOf(option(crypto,{flow:'in'}),'bank:near')).toContain('600 NEAR');
});


it('merges configured intermediary identities while retaining the original counterparties in details',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
 Object.assign(data,{intermediaryGroups:[{id:'intermediary',label:'Посередник',providers:['synthetic-helper'],names:['SYNTHETIC A','SYNTHETIC B']}]});
 data.accounts.push(Object.assign({id:'helper',name:'SYNTHETIC A',provider:'synthetic-helper',currency:'MULTI',scope:'OWNER_CONFIRMED_ROUTE',type:'declared_custody'},{visualInstitution:{id:'intermediary',label:'Посередник'}}));
 data.routes[0]!.intermediaries=['SYNTHETIC A'];data.routes[1]!.intermediaries=['SYNTHETIC B'];
 const o=option(data);expect(o.series[0]!.data.filter(n=>n.identity==='bank:intermediary')).toHaveLength(1);
 expect(o.series[0]!.data.some(n=>n.identity==='intermediary:SYNTHETIC B')).toBe(false);
 const selected=invoke('waveGraphSelection(data,{kind:"bank",id:"intermediary"})',{data}) as Array<{routeId:string}>;
 expect(new Set(selected.map(l=>l.routeId))).toEqual(new Set(['first','second']));
 const detail=invoke('renderWaveExpansion(data,{kind:"bank",id:"intermediary"})',{data}) as string;
 expect(detail).toContain('SYNTHETIC A');expect(detail).toContain('SYNTHETIC B');
 const expanded=option(data,{expanded:['intermediary']});expect(expanded.series[0]!.data.filter(n=>n.identity==='bank:intermediary')).toHaveLength(1);expect(expanded.series[0]!.data.some(n=>n.identity==='unspecified:intermediary')).toBe(false);
});
it('labels the business bank with the same salary principal as the payer, independently of outgoing turnover',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;for(const r of data.flow!.roots)if(r.kind==='salary')r.label='SYNTHETIC payer';
 data.flow!.links.find(l=>l.routeId==='first')!.eurMinor='30000';data.flow!.links.find(l=>l.routeId==='first')!.allocations=[{rootId:'root:pay1',eurMinor:'30000'}];
 const o=option(data),fop=o.series[0]!.data.find(n=>n.identity==='bank:privatbank:fop')!,payer=o.series[0]!.data.find(n=>n.identity==='payer:SYNTHETIC payer')!;
 expect(fop.value).toBeGreaterThan(payer.value); // Geometry still preserves actual outgoing quantities.
 const labels=invoke('Object.fromEntries(waveSankeyOption(data).series[0].data.map(n=>[n.identity,n.label.formatter]))',{data}) as Record<string,string>;
 expect(labels['bank:privatbank:fop']).toContain('€200 · зарплата');expect(labels['payer:SYNTHETIC payer']).toContain('€200');
});
it('uses estimated attribution once, with an approximation marker and unchanged canonical statistics',()=>{
 const data=syntheticFlow(),canonical=structuredClone(data.flow!),stats=invoke('JSON.stringify(waveFlowStats(data),(_,v)=>typeof v==="bigint"?v.toString():v instanceof Map?[...v]:v)',{data});
 const flow=structuredClone(canonical);flow.links[0]!.status='owner_estimate';
 Object.assign(data,{estimatedFlow:{flow,entries:[],routes:[],estimates:[],missing:[],coverage:[]}});
 const edges=allEdges(option(data));expect(edges.filter(e=>e.memberIds.includes(flow.links[0]!.id))).not.toHaveLength(0);
 expect(edges.reduce((n,e)=>n+Math.round(e.value*100),0)).toBe(allEdges(option(Object.assign({...data},{estimatedFlow:undefined}))).reduce((n,e)=>n+Math.round(e.value*100),0));
 const o=option(data),marked=allEdges(o).find(e=>(e as Edge&{status:string}).status==='owner_estimate');
 expect(marked).toBeDefined();expect(o.tooltip.formatter({dataType:'edge',data:marked})).toContain('≈');
 const detail=invoke('renderFlowDetail(data,"root:pay1")',{data}) as string;expect(detail).toContain('≈ оціночний шлях');expect(detail).toContain('data-wave-route=');expect(detail).not.toContain('data-wave=');
 expect(data.flow).toEqual(canonical);expect(invoke('JSON.stringify(waveFlowStats(data),(_,v)=>typeof v==="bigint"?v.toString():v instanceof Map?[...v]:v)',{data})).toBe(stats);
});

it('routes a multi-sender transfer through its named intermediary in order: senders → intermediary → receiver',()=>{
 const data=syntheticFlow(),f=data.flow!,base=f.links.find(l=>l.routeId==='first')!;for(const l of f.links)l.inPeriod=true;
 data.routes.push({...data.routes[0]!,id:'multi',entryIds:[],intermediaries:['SYNTHETIC helper']});
 const leg=(id:string,from:string,to:string,n:string,credit=false)=>({...base,id,routeId:'multi',from,to,eurMinor:n,creditIds:credit?['c1']:[],debitIds:credit?[]:['d1'],allocations:[{rootId:'root:pay1',eurMinor:n}]});
 f.links.push(leg('m1','a','junction:multi','400'),leg('m2','c','junction:multi','600'),leg('m3','junction:multi','b','1000',true));
 const o=option(data),edges=allEdges(o).filter(l=>l.memberIds.some(id=>['m1','m2','m3'].includes(id))),via='intermediary:SYNTHETIC helper';
 const pairs=new Set(edges.map(l=>`${l.source} → ${l.target}`));
 expect(pairs).toEqual(new Set(['bank:privatbank:fop → '+via,'bank:erste → '+via,via+' → bank:wise']));
 const depth=(id:string)=>o.series[0]!.data.find(n=>n.identity===id)!.depth;
 expect(depth('bank:privatbank:fop')).toBeLessThan(depth(via));expect(depth(via)).toBeLessThan(depth('bank:wise'));
});

it('names an income source briefly on the graph and keeps its full description in the tooltip',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
 const r=data.flow!.roots.find(r=>r.id==='root:pay2')!;r.kind='external';r.label='SYNTHETIC Provider · compensation for a delay';
 const o=option(data),node=o.series[0]!.data.find(n=>n.identity.startsWith('origin:external:'))!;
 expect((node as unknown as {label:{formatter:string}}).label.formatter).toMatch(/^\{n\|SYNTHETIC Provider\}/u);
 expect(o.tooltip.formatter({dataType:'node',data:{identity:node.identity}})).toContain('SYNTHETIC Provider · compensation for a delay');
});

it('keeps a bank that holds EUR on its EUR flow only, with other currencies left to details',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
 data.accounts.push({...data.accounts[1]!,id:'b-usd',currency:'USD'});
 const c1=data.entries.find(e=>e.id==='c1')!;Object.assign(c1,{accountId:'b-usd',currency:'USD'});data.flow!.links.find(l=>l.routeId==='first')!.to='b-usd';
 const labelOf=(o:Option,id:string)=>(o.series[0]!.data.find(n=>n.identity===id) as unknown as {label:{formatter:string}}).label.formatter;
 expect(labelOf(option(data),'bank:wise')).not.toContain('{u|');
 expect(invoke('renderWaveExpansion(data,{kind:"bank",id:"wise"})',{data})).toContain('USD');
});

it('keeps every label visible: overlaps shift instead of hiding, and inner labels stop before the next column',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
 for(const width of [888,1280]){
  const o=option(data,{viewportWidth:width}) as unknown as {waveLayout:{width:number;columns:number};series:Array<{left:number;right:number;labelLayout:{hideOverlap?:boolean;moveOverlap?:string};data:Array<{depth:number;label:{width?:number;position:string}}>}>};
  const s=o.series[0]!,spacing=(o.waveLayout.width-s.left-s.right-14)/Math.max(1,o.waveLayout.columns-1);
  expect(s.labelLayout.hideOverlap).toBeFalsy();expect(s.labelLayout.moveOverlap).toBe('shiftY');
  for(const n of s.data.filter(n=>n.depth>0&&n.depth<o.waveLayout.columns-1))expect(n.label.width!).toBeLessThanOrEqual(Math.max(48,Math.round(spacing-(spacing<150?26:36))));
 }
});

it('wraps similar long names onto two lines in tight columns instead of truncating them to the same prefix',()=>{
 const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
 data.accounts.push({...data.accounts[0]!,id:'a-personal',scope:'PERSONAL'});
 const base=data.flow!.links.find(l=>l.routeId==='first')!;
 // A longer chain makes the columns tight, as the real Privat graph is at 888 px.
 const chain=['a','a-personal','c','rev','zen','ibkr1','near1'];
 data.accounts.push(...[['rev','revolut'],['zen','zen'],['ibkr1','ibkr'],['near1','wise']].map(([id,provider])=>({...data.accounts[1]!,id:id!,provider:provider!})));
 for(let i=0;i<chain.length-1;i++)data.flow!.links.push({...base,id:`chain-${i}`,routeId:`chain-${i}`,from:chain[i]!,to:chain[i+1]!,eurMinor:'5000',allocations:[{rootId:'root:pay1',eurMinor:'5000'}]});
 const o=option(data,{viewportWidth:700}),labelOf=(id:string)=>(o.series[0]!.data.find(n=>n.identity===id) as unknown as {label:{formatter:string}}).label.formatter;
 expect(labelOf('bank:privatbank:personal')).toMatch(/^\{n\|Приват\}\n\{n\|особистий\}/u);
});
