import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';
import type {WavesView} from '@/server/workspace/waves';
const source=readFileSync('src/web/wave-sankey.js','utf8').replaceAll('export function','function').replaceAll('export const','const');
interface Edge {source:string;target:string;value:number;rootId:string;context:boolean;memberIds:string[];lineStyle:{opacity:number};emphasis:{disabled:boolean}}
interface Option {waveLayout:{width:number;height:number;columns:number;nodeWidth:number};series:Array<{data:Array<{name:string;identity:string;x:number;y:number;layoutOnly?:boolean}>;links:Edge[];emphasis:{disabled:boolean}}>;tooltip:{formatter:(p:unknown)=>string}}
const invoke=(expression:string,args:Record<string,unknown>={})=>runInNewContext(source+'\n'+expression,args);
const option=(data:WavesView,options:Record<string,unknown>={})=>invoke('waveSankeyOption(data,options)',{data,options}) as Option;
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
  const s=option(data,{mode:'routes'}).series[0]!,total=s.links.reduce((n,l)=>n+Math.round(l.value*100),0);
  expect(total).toBe(data.flow!.links.reduce((n,l)=>n+Number(l.eurMinor),0));
  expect(s.data.filter(n=>n.identity==='bank:privatbank:fop')).toHaveLength(1);
  expect(s.links.some(l=>l.source==='bank:erste'&&l.target==='bank:privatbank:fop')).toBe(true);
  expect(new Set(s.links.flatMap(l=>l.memberIds)).size).toBe(data.flow!.links.length);
 });
 it('masks tooltip and all edge geometry independently of financial amounts',()=>{
  const data=syntheticFlow(),before=option(data,{hidden:true,root:'root:pay1'});
  for(const l of data.flow!.links){l.eurMinor='9007199254740993';for(const a of l.allocations)a.eurMinor='3000000000000000';}
  const after=option(data,{hidden:true,root:'root:pay1'});
  expect(after.series).toEqual(before.series);expect(after.series[0]!.links.every(l=>l.value===1)).toBe(true);
  const tooltip=after.tooltip.formatter({dataType:'edge',data:after.series[0]!.links[0]});expect(tooltip).not.toMatch(/\d+,\d{2} EUR/u);expect(tooltip).not.toContain('300000');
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
  data.mapping={status:'needs_evidence',unresolvedTransfers:[{entryId:entry.id,reason:'recipient_not_mapped'}],materialBankTransfers:[{entryId:entry.id,reason:'recipient_not_mapped'}],minorBankTransfers:2,investmentCounterpartGaps:3,otherUnresolvedTransfers:0,uncoveredDebitRoots:['synthetic-gap'],knownRouteMissingEvidence:4,excludedDetails:0};
  const html=invoke('renderFlowWaves(data)',{data}) as string;
  expect(html).toContain('1 великих банківських без пари');expect(html).toContain('Дрібні банківські рухи: 2');expect(html).toContain('Інвестиційні сторони без підтвердження: 3');expect(html).toContain(`data-wave-link="flow:entry:${entry.id}"`);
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
 it('fits its only graph canvas to desktop and narrow viewports',()=>{
  const data=syntheticFlow();
  for(const width of [1200,390,320]){
   const o=option(data,{viewportWidth:width,mode:'routes'}),nodes=o.series[0]!.data.filter(n=>!n.layoutOnly);
   expect(o.waveLayout.width).toBe(width);
   expect(o.waveLayout.columns).toBe(width===1200?6:width===390?3:2);
   for(const n of nodes){expect(n.x-o.waveLayout.nodeWidth/2).toBeGreaterThanOrEqual(0);expect(n.x+o.waveLayout.nodeWidth/2).toBeLessThanOrEqual(width);expect(n.y).toBeGreaterThan(0);expect(n.y).toBeLessThan(o.waveLayout.height);}
  }
  expect(invoke('renderFlowWaves(data)',{data})).toContain('id="wave-drill-toolbar"');
  expect(invoke('renderWaveExpansion(data,{kind:"root",id:"root:pay1"})',{data})).not.toContain('wave-expanded-chart');
 });
 it('does not sum both sides of a multi-debit junction in source detail',()=>{
  const data=syntheticFlow(),f=data.flow!,base=f.links[0]!;f.links=[{...base,id:'x',routeId:'multi',from:'a',to:'junction:multi',creditIds:[],debitIds:['d1'],eurMinor:'10000',allocations:[{rootId:'root:pay1',eurMinor:'10000'}]},{...base,id:'y',routeId:'multi',from:'junction:multi',to:'b',creditIds:['c1'],debitIds:[],eurMinor:'10000',allocations:[{rootId:'root:pay1',eurMinor:'10000'}]}];
  const html=invoke('renderFlowDetail(data,"root:pay1")',{data}) as string;expect(html).toContain('100,00 EUR');expect(html).not.toContain('200,00 EUR');
 });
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
 const html=invoke('renderWaveExpansion(data,{kind:"bank",id:"revolut"})',{data}) as string;
 expect(html).toContain('Компенсація за готель · &lt;Synthetic guest&gt;');
 expect(html).toContain('Особистий переказ · Synthetic friend');
 expect(html).not.toContain('Зарахування відсотків');
});
