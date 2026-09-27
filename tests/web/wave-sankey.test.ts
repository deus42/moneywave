import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {init,type EChartsOption} from 'echarts';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';
import type {WavesView} from '@/server/workspace/waves';
const source=readFileSync('src/web/wave-sankey.js','utf8').replaceAll('export function','function').replaceAll('export const','const');
interface Edge {source:string;target:string;value:number;rootId:string;context:boolean;memberIds:string[];lineStyle:{opacity:number};emphasis:{disabled:boolean}}
interface Option {waveLayout:{width:number;height:number;columns:number;nodeWidth:number;returnLinks:Edge[]};series:Array<{type:string;left:number;right:number;data:Array<{name:string;identity:string;value:number;depth:number}>;links:Edge[];emphasis:{disabled:boolean}}>;tooltip:{formatter:(p:unknown)=>string}}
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
  const returns=invoke('waveReturnSeries(o,positions,box)',{o,positions,box});
  if(o.waveLayout.returnLinks.length)chart.setOption({series:[o.series[0],returns]} as EChartsOption);
  return {svg:chart.renderToSVGString(),positions};
 }finally{chart.dispose();}
};
describe('Sankey contracts',()=>{
 it('defaults by period and preserves explicit choices',()=>{
  for(const period of ['2090','2090-02','range:2090-01-01:2090-03-31'])expect(invoke('waveMode("",period)',{period})).toBe('waves');
  expect(invoke('waveMode("","all")')).toBe('routes');expect(invoke('waveMode("waves","all")')).toBe('waves');expect(invoke('waveMode("routes","2090")')).toBe('routes');
 });
 it('highlights only selected allocations through a shared account and retains out-of-period context',()=>{
  const data=syntheticFlow(),s=option(data,{root:'root:pay1'}).series[0]!;
  expect(s.emphasis.disabled).toBe(true);expect(s.links.every(l=>l.emphasis.disabled)).toBe(true);
  expect(s.links.filter(l=>l.rootId==='root:pay1').every(l=>l.lineStyle.opacity>.05)).toBe(true);
  expect(s.links.filter(l=>l.rootId==='root:pay2').every(l=>l.lineStyle.opacity<.06)).toBe(true);
  expect(s.links.filter(l=>l.context).length).toBeGreaterThan(0);expect(data.flow!.totals.sentEurMinor).toBe('21000');
  expect(s.links.filter(l=>l.source==='bank:privatbank:fop'&&l.target==='bank:wise').reduce((n,l)=>n+l.value,0)).toBe(120);
  expect(s.links.filter(l=>l.rootId==='root:pay2')).toHaveLength(0);
 });
 it('keeps exact members and returns to the same unique bank without deleting value',()=>{
  const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
  const o=option(data,{mode:'routes'}),s=o.series[0]!,edges=allEdges(o),total=edges.reduce((n,l)=>n+Math.round(l.value*100),0);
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
  const geometry=(o:Option)=>render(o).svg.match(/<path\b[^>]*\bd="[^"]*"[^>]*>/gu)?.map(path=>path.replace(/ class="[^"]*"/gu,''));
  expect(geometry(after)).toEqual(geometry(before));
  const tooltip=after.tooltip.formatter({dataType:'edge',data:after.series[0]!.links[0]});expect(tooltip).not.toMatch(/\d+,\d{2} EUR/u);expect(tooltip).not.toContain('300000');
 });
 it('renders separate return ribbons rather than painting them over one shared lane',()=>{
  const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
  data.flow!.links.push({...data.flow!.links.at(-1)!,id:'synthetic-second-return',from:'b',eurMinor:'1000'});
  const o=option(data,{mode:'routes'}),svg=render(o).svg;
  expect(o.waveLayout.returnLinks).toHaveLength(2);
  const lanes=[...svg.matchAll(/<path d="([^"]+)"[^>]*ecmeta_series_index="1"/gu)].map(m=>Number(m[1]!.match(/L[-\d.]+ ([-\d.]+)/u)![1]));
  expect(lanes).toHaveLength(2);expect(new Set(lanes).size).toBe(2);
  for(const y of lanes)expect(y).toBeLessThan(o.waveLayout.height);
  expect(allEdges(o).reduce((n,l)=>n+Math.round(l.value*100),0)).toBe(data.flow!.links.reduce((n,l)=>n+Number(l.eurMinor),0));
 });
 it('retains missing valuations in coverage without inventing visible widths',()=>{
  const data=syntheticFlow();for(const l of data.flow!.links){l.eurMinor=null;l.allocations=l.allocations.map(a=>({...a,eurMinor:null}));}
  expect(option(data).series[0]!.links).toHaveLength(0);expect(option(data,{hidden:true}).series[0]!.links.length).toBeGreaterThan(0);
 });
 it('renders accessible members, context and exact large detail amounts, escaping labels',()=>{
  const data=syntheticFlow();data.flow!.roots[0]!.label='<script>SYNTHETIC</script>';data.flow!.roots[0]!.kind='external';
  const html=invoke('renderFlowWaves(data)',{data}) as string;expect(html).toContain('&lt;script&gt;');expect(html).toContain('aria-pressed');expect(html).toContain('data-wave-expand="aggregate:');
  const detail=invoke('renderFlowDetail(data,"root:pay1")',{data}) as string;expect(detail).toContain('контекст поза періодом');
  expect(invoke('money("9007199254740993")')).toBe('90 071 992 547 409,93 EUR');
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
  const html=invoke('renderFlowWaves(data)',{data}) as string;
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
 it('restores native Sankey bars, filled ribbons and readable spacing at every viewport',()=>{
  const data=syntheticFlow();
  for(const l of data.flow!.links)l.inPeriod=true;
  for(const width of [1200,390,320]){
   const o=option(data,{viewportWidth:width,mode:'routes'}),rendered=render(o);
   expect(o.waveLayout.width).toBe(Math.max(width,950,340+(o.waveLayout.columns-1)*220));
   expect(o.series[0]!.type).toBe('sankey');expect(o.waveLayout.nodeWidth).toBe(12);
   expect(rendered.svg).not.toMatch(/NaN|Infinity/u);expect(rendered.svg).toContain('fill="#5b98c5"');
   for(const n of rendered.positions){expect(n.width).toBe(12);expect(n.x).toBeGreaterThanOrEqual(0);expect(n.x+n.width).toBeLessThanOrEqual(o.waveLayout.width);expect(n.y).toBeGreaterThanOrEqual(0);expect(n.y+n.height).toBeLessThanOrEqual(o.waveLayout.height);}
   expect(rendered.positions.filter(n=>n.id==='bank:privatbank:fop')).toHaveLength(1);
   expect(o.waveLayout.returnLinks).toHaveLength(1);
  }
  expect(invoke('renderFlowWaves(data)',{data})).toContain('id="wave-drill-toolbar"');
  expect(invoke('renderWaveExpansion(data,{kind:"root",id:"root:pay1"})',{data})).not.toContain('wave-expanded-chart');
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
 const overview=option(data,{mode:'routes'}),internal=invoke('waveSankeyOption(data).waveLayout.internal',{data}) as Array<{id:string;linkIds:string[]}>;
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
 const nodes=option(data,{mode:'routes'}).series[0]!.data.map(n=>n.identity);
 expect(nodes.filter(n=>n==='bank:privatbank:fop')).toHaveLength(1);
 expect(nodes.filter(n=>n==='bank:privatbank:personal')).toHaveLength(1);
 const html=invoke('renderFlowWaves(data)',{data}) as string;
 expect(html).toContain('Приват ФОП');expect(html).toContain('Приват особистий');
});

it('reads intermediary and salary labels from evidence instead of source-code fallbacks',()=>{
 const data=syntheticFlow();data.accounts.push({id:'boundary:olya',name:'SYNTHETIC intermediary',provider:'olya',currency:'MULTI',scope:'OWNER_CONFIRMED_ROUTE',type:'declared_custody'});
 const html=invoke('renderFlowWaves(data)',{data}) as string;
 expect(html).toContain('SYNTHETIC intermediary');
 expect(invoke('rootName({kind:"salary",label:"",date:"2090-02-10"})')).toBe('Зарплата · 10.02.2090');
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
 const snapshot=JSON.stringify(data),s=option(data,{mode:'routes'}).series[0]!;
 const via='intermediary:Synthetic intermediary';
 expect(s.data.filter(n=>n.identity===via)).toHaveLength(1);
 expect(s.links.some(l=>l.source==='bank:privatbank:fop'&&l.target===via&&l.value===150)).toBe(true);
 expect(s.links.some(l=>l.source===via&&l.target==='bank:wise'&&l.value===150)).toBe(true);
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
 const o=option(data,{mode:'routes'}),edges=o.series[0]!.links;
 const sourceHop=edges.find(l=>l.source==='bank:ethereum'&&l.target==='bank:binance')!;
 expect(sourceHop.value).toBe(150);
 expect(edges.find(l=>l.source==='bank:binance'&&l.target==='bank:zen')?.value).toBe(150);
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
 expect(invoke('renderFlowWaves(data)',{data})).toContain(base.missing);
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
 const overview=option(data,{mode:'routes'}).series[0]!;
 expect(overview.data.some(n=>n.identity==='origin:investment:SYNTHETIC old bank funds')).toBe(true);
 expect(overview.links.some(l=>l.target==='bank:binance'&&l.source.startsWith('bank:privatbank'))).toBe(false);
});
