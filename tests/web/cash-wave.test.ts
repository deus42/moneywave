import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';
import {buildWaveLineage} from '@/server/workspace/wave-lineage';
import {estimateCashLineage} from '@/server/workspace/wave-cash-estimates';
import type {CashExplanation,WavesView} from '@/server/workspace/waves';
const source=readFileSync('src/web/wave-sankey.js','utf8').replaceAll('export function','function').replaceAll('export const','const');
const invoke=(expression:string,data:WavesView,extra:Record<string,unknown>={})=>runInNewContext(source+'\n'+expression,{data,...extra});
function fixture(){
 const d=syntheticFlow();Object.assign(d.accounts[2]!,{provider:'cash',type:'cash'});
 d.routes[1]!.via='cash';d.routes[1]!.intermediaries=['SYNTHETIC courier'];
 d.entries.find(e=>e.id==='d2')!.cashSignal='withdrawal';
 d.flow=buildWaveLineage(d.entries,d.accounts,d.routes,d.range);return d;
}
const observation=(period:string,residualMinor:string|null,extra:Partial<CashExplanation>={}):CashExplanation=>({id:'synthetic:'+period,accountId:'c',name:'SYNTHETIC cash',currency:'EUR',from:period+'-01',to:period+'-28',observations:[],startMinor:'0',endMinor:'10000',changeMinor:'10000',recordedMinor:'0',expensesMinor:'0',residualMinor,entryIds:[],conflict:false,spansMonths:false,suggestions:[],candidatesTruncated:false,...extra});
describe('cash Waves lens (WAV-28)',()=>{
 it('selects whole cash routes without unrelated salary/bank routes or changing the three partitions',()=>{
  const d=fixture(),before=structuredClone(d);
  expect(invoke('waveCashLinks(data).map(l=>l.routeId)',d)).toEqual(['second','return']);
  expect(invoke('waveCashEvidence(data).links.map(l=>l.routeId)',d)).toEqual(['second']);
  expect(invoke('waveFlows.length',d)).toBe(3);expect(d).toEqual(before);
  const html=invoke('renderCashWaveEvidence(data)',d) as string;
  expect(html).toContain('через SYNTHETIC courier');expect(html).toContain('08.02.2090');
  expect(html.match(/data-wave-member="second"/gu)).toHaveLength(1);expect(html).not.toContain('data-wave-member="first"');
 });
 it('includes historical cash graph members and keeps the selected-period boundary',()=>{
  const d=fixture();d.graphScope={cutoff:'2090-03-01',historicalLinkIds:d.flow!.links.map(l=>l.id),unavailableOwnerEntries:0};
  const members=invoke('(()=>{const o=waveSankeyOption(data,{flow:"cash",scope:"current"});return [...new Set([...o.series[0].links,...o.waveLayout.returnLinks].flatMap(l=>l.memberIds))]})()',d) as string[];
  expect(members).toEqual(d.flow!.links.filter(l=>l.routeId==='second').map(l=>l.id));
 });
 it('keeps all legs in a route when a sender is before the period and only the receiver is within it',()=>{
  const d=fixture(),l=d.flow!.links.find(l=>l.routeId==='second')!;
  d.flow!.links.push({...l,id:'synthetic:prior-leg',from:'a',to:'junction:second',inPeriod:false,date:'2090-01-31'});
  expect(invoke('waveCashEvidence(data).links.map(l=>l.id)',d)).toContain('synthetic:prior-leg');
  const members=invoke('(()=>{const o=waveSankeyOption(data,{flow:"cash"});return [...o.series[0].links,...o.waveLayout.returnLinks].flatMap(l=>l.memberIds)})()',d) as string[];
  expect(members).toContain('synthetic:prior-leg');
 });
 it('retains unvalued movements in details without an invented proportional ribbon',()=>{
  const d=fixture();for(const l of d.flow!.links.filter(l=>l.routeId==='second')){l.eurMinor=null;l.allocations.forEach(a=>{a.eurMinor=null;});}
  expect(invoke('waveSankeyOption(data,{flow:"cash"}).series[0].links.length',d)).toBe(0);
  const html=invoke('renderCashWaveEvidence(data)',d) as string;expect(html).toContain('data-wave-member="second"');expect(html).toContain('60 EUR');
 });
 it('does not hide opposite residuals, approximate evidence, conflicts or missing anchors',()=>{
  const d=fixture();d.range={from:'2090-01-01',to:'2090-06-30'};
  d.cash=[observation('2090-01',null,{from:null}),observation('2090-02','9007199254740993',{approximate:true}),observation('2090-03','-9007199254740993'),observation('2090-04',null,{conflict:true}),observation('2090-05','0')];
  expect(invoke('waveCashEvidence(data).gaps.map(c=>c.residualMinor)',d)).toEqual([null,'9007199254740993','-9007199254740993',null]);
  const html=invoke('renderCashWaveEvidence(data)',d) as string;
  expect(html).toContain('90 071 992 547 409,93 EUR');expect(html).toContain('−90 071 992 547 409,93 EUR');
  expect(html).toContain('приблизні залишки');expect(html).toContain('Суперечливі спостереження');expect(html).toContain('Немає попереднього залишку');
 });
 it('keeps the first month as an anchor rather than an unexplained receipt from zero',()=>{
  const d=fixture();d.cash=[observation('2090-02',null,{from:null})];
  expect(invoke('waveCashEvidence(data).gaps[0].residualMinor',d)).toBeNull();
  expect(invoke('renderCashWaveEvidence(data)',d)).toContain('Немає попереднього залишку');
 });
 it('does not pull future observations or allocate undated evidence to a period',()=>{
  const d=fixture();d.cash=[observation('2090-03','500')];
  d.entries.push({...d.entries[0]!,id:'undated',date:null,accountId:'c',inPeriod:false});
  const html=invoke('renderCashWaveEvidence(data)',d) as string;
  expect(invoke('waveCashEvidence(data).observations.length',d)).toBe(0);
  expect(html).toContain('Готівкові записи без дати · 1');expect(html).toContain('немає спостережень залишку');expect(html).not.toContain('500 EUR');
 });
 it('an existing estimate draws one receipt while canonical funding and handover gaps remain',()=>{
  const d=fixture(),debit=d.entries.find(e=>e.id==='d1')!,out=d.entries.find(e=>e.id==='d3')!,received=d.entries.find(e=>e.id==='c1')!;
  Object.assign(debit,{purpose:'cash_fx',declaredDestination:'cash',provenance:'owner_confirmed',intermediary:'SYNTHETIC courier',missing:'SYNTHETIC missing handover'});
  Object.assign(out,{date:'2090-02-15',occurredAt:'2090-02-15T12:00:00',inPeriod:true,amountMinor:'-8000',reportMinor:'-8000'});
  Object.assign(received,{date:'2090-02-15',occurredAt:'2090-02-15T12:00:00',amountMinor:'8000',reportMinor:'8000'});
  d.entries=[d.entries[0]!,debit,out,received];
  d.routes=[{...d.routes[0]!,id:'entry:d1',status:'unlinked',entryIds:['d1']},{...d.routes[1]!,id:'deposit',entryIds:['d3','c1']}];
  d.flow=buildWaveLineage(d.entries,d.accounts,d.routes,d.range);
  const canonical=structuredClone(d.flow);d.estimatedFlow=estimateCashLineage(d.entries,d.accounts,d.routes,d.flow,d.range,[],[],{estimatedLineage:true});
  expect(d.estimatedFlow?.estimates).toHaveLength(1);
  expect(invoke('waveCashEvidence(data).funding.length',d)).toBe(1);expect(invoke('waveCashEvidence(data).missing.length',d)).toBe(1);
  const html=invoke('renderCashWaveEvidence(data)',d) as string;
  expect(html).toContain('Умовне отримання:');expect(html).toContain('≈ Оціночний шлях');
  expect(html).not.toContain('data-wave-member="entry:d1"');expect(html.match(/data-wave-member="group:estimated-cash-group:d1"/gu)).toHaveLength(1);
  expect(d.flow).toEqual(canonical);
 });
 it('includes a classified cash purchase without making up a receipt or intermediary',()=>{
  const d=fixture(),e=d.entries.find(e=>e.id==='d1')!;e.cashIntent='exchange';
  d.routes=d.routes.filter(r=>r.id!=='first');d.entries=d.entries.filter(e=>e.id!=='c1');
  d.routes.push({...d.routes[0]!,id:'entry:d1',status:'unlinked',entryIds:['d1'],intermediaries:[]});
  d.flow=buildWaveLineage(d.entries,d.accounts,d.routes,d.range);
  const html=invoke('renderCashWaveEvidence(data)',d) as string;
  expect(html).toContain('Готівка · отримання не підтверджене');expect(invoke('waveCashEvidence(data).missing.map(e=>e.id)',d)).toContain('d1');
 });
 it('does not claim complete reconciliation when cash evidence is absent',()=>{
  const d=syntheticFlow(),html=invoke('renderCashWaveEvidence(data)',d) as string;
  expect(html).toContain('Немає спостережень залишку для порівняння');expect(html).toContain('немає записаних маршрутів');
 });
});
