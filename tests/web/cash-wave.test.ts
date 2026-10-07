import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';
import {buildWaveLineage} from '@/server/workspace/wave-lineage';
import {estimateCashLineage} from '@/server/workspace/wave-cash-estimates';
import type {WavesView} from '@/server/workspace/waves';
const source=readFileSync('src/web/wave-sankey.js','utf8').replaceAll('export function','function').replaceAll('export const','const');
const invoke=(expression:string,data:WavesView,extra:Record<string,unknown>={})=>runInNewContext(source+'\n'+expression,{data,...extra});
function fixture(){
 const d=syntheticFlow();Object.assign(d.accounts[2]!,{provider:'cash',type:'cash'});
 d.routes[1]!.via='cash';d.routes[1]!.intermediaries=['SYNTHETIC courier'];
 d.entries.find(e=>e.id==='d2')!.cashSignal='withdrawal';
 d.flow=buildWaveLineage(d.entries,d.accounts,d.routes,d.range);return d;
}
// A click on the cash diagram opens the route details of its ribbons; nothing is listed under the diagram (owner, 2026-10-07).
const opened=(d:WavesView)=>invoke('(()=>{const o=waveSankeyOption(data,{flow:"cash"}),ids=[...new Set([...o.series[0].links,...o.waveLayout.returnLinks].flatMap(l=>l.memberIds))];return renderWaveExpansion(data,{kind:"links",ids,unfiltered:true});})()',d) as string;
const cashSection=(d:WavesView)=>{const html=invoke('renderFlowWaves(data)',d) as string;return html.slice(html.indexOf('data-wave-flow="cash"'));};
describe('cash Waves lens (WAV-28)',()=>{
 it('selects whole cash routes without unrelated salary/bank routes or changing the three partitions',()=>{
  const d=fixture(),before=structuredClone(d);
  expect(invoke('waveCashLinks(data).map(l=>l.routeId)',d)).toEqual(['second','return']);
  expect(invoke('waveFlows.length',d)).toBe(3);expect(d).toEqual(before);
  const html=opened(d);
  expect(html).toContain('через SYNTHETIC courier');expect(html).toContain('8 лют 2090');
  expect(html.match(/data-wave-member="second"/gu)).toHaveLength(1);expect(html).not.toContain('data-wave-member="first"');
 });
 it('shows the diagram only: no legend, route list, gap lists or balance line under it',()=>{
  const html=cashSection(fixture());
  expect(html).toContain('id="wave-sankey-cash"');expect(html).toContain('data-wave-part="detail"');
  expect(html).not.toMatch(/wv-cash|wave-operation-path|оцінка|Рухи готівки|Прогалини|Останні залишки|без дати/u);
  expect(html).toContain('Немає рухів із EUR-оцінкою для графіка.</p>');expect(html).not.toContain('нижче');
 });
 it('includes historical cash graph members and keeps the selected-period boundary',()=>{
  const d=fixture();d.graphScope={cutoff:'2090-03-01',historicalLinkIds:d.flow!.links.map(l=>l.id),unavailableOwnerEntries:0};
  const members=invoke('(()=>{const o=waveSankeyOption(data,{flow:"cash",scope:"current"});return [...new Set([...o.series[0].links,...o.waveLayout.returnLinks].flatMap(l=>l.memberIds))]})()',d) as string[];
  expect(members).toEqual(d.flow!.links.filter(l=>l.routeId==='second').map(l=>l.id));
 });
 it('keeps all legs in a route when a sender is before the period and only the receiver is within it',()=>{
  const d=fixture(),l=d.flow!.links.find(l=>l.routeId==='second')!;
  d.flow!.links.push({...l,id:'synthetic:prior-leg',from:'a',to:'junction:second',inPeriod:false,date:'2090-01-31'});
  expect(invoke('waveCashLinks(data).map(l=>l.id)',d)).toContain('synthetic:prior-leg');
  const members=invoke('(()=>{const o=waveSankeyOption(data,{flow:"cash"});return [...o.series[0].links,...o.waveLayout.returnLinks].flatMap(l=>l.memberIds)})()',d) as string[];
  expect(members).toContain('synthetic:prior-leg');
 });
 it('draws no invented proportional ribbon for unvalued movements',()=>{
  const d=fixture();for(const l of d.flow!.links.filter(l=>l.routeId==='second')){l.eurMinor=null;l.allocations.forEach(a=>{a.eurMinor=null;});}
  expect(invoke('waveSankeyOption(data,{flow:"cash"}).series[0].links.length',d)).toBe(0);
 });
 it('an existing estimate draws one receipt with its conditional date and leaves the canonical flow unchanged',()=>{
  const d=fixture(),debit=d.entries.find(e=>e.id==='d1')!,out=d.entries.find(e=>e.id==='d3')!,received=d.entries.find(e=>e.id==='c1')!;
  Object.assign(debit,{purpose:'cash_fx',declaredDestination:'cash',provenance:'owner_confirmed',intermediary:'SYNTHETIC courier',missing:'SYNTHETIC missing handover'});
  Object.assign(out,{date:'2090-02-15',occurredAt:'2090-02-15T12:00:00',inPeriod:true,amountMinor:'-8000',reportMinor:'-8000'});
  Object.assign(received,{date:'2090-02-15',occurredAt:'2090-02-15T12:00:00',amountMinor:'8000',reportMinor:'8000'});
  d.entries=[d.entries[0]!,debit,out,received];
  d.routes=[{...d.routes[0]!,id:'entry:d1',status:'unlinked',entryIds:['d1']},{...d.routes[1]!,id:'deposit',entryIds:['d3','c1']}];
  d.flow=buildWaveLineage(d.entries,d.accounts,d.routes,d.range);
  const canonical=structuredClone(d.flow);d.estimatedFlow=estimateCashLineage(d.entries,d.accounts,d.routes,d.flow,d.range,[],[],{estimatedLineage:true});
  expect(d.estimatedFlow?.estimates).toHaveLength(1);
  const html=opened(d);
  expect(html).toContain('<p class="wv-op-note">Умовне отримання:');expect(html).toContain('<em>≈ оцінка</em>');
  expect(html).not.toContain('data-wave-member="entry:d1"');expect(html.match(/data-wave-member="group:estimated-cash-group:d1"/gu)).toHaveLength(1);
  expect(d.flow).toEqual(canonical);
 });
 it('names a classified cash purchase without making up a receipt or intermediary',()=>{
  const d=fixture(),e=d.entries.find(e=>e.id==='d1')!;e.cashIntent='exchange';
  d.routes=d.routes.filter(r=>r.id!=='first');d.entries=d.entries.filter(e=>e.id!=='c1');
  d.routes.push({...d.routes[0]!,id:'entry:d1',status:'unlinked',entryIds:['d1'],intermediaries:[]});
  d.flow=buildWaveLineage(d.entries,d.accounts,d.routes,d.range);
  const html=opened(d);
  expect(html).toContain('Готівка · отримання не підтверджене');
 });
 it('shows owner deposit origins inside the opened route with private amounts and no pooled split',()=>{
  const d=fixture();
  const purchase=d.entries.find(e=>e.id==='d1')!;Object.assign(purchase,{declaredDestination:'cash',purpose:'cash_fx',missing:'SYNTHETIC unknown handover'});
  d.cashReconstruction={method:'reference_fx_owner_origins_v1',confirmedOn:'2090-03-01',
   origins:[{sourceEntryIds:['d1','s1'],depositEntryIds:['c2'],cashAccountId:'c',currency:'EUR',depositMinor:'6000',estimatedSourceMinor:'19000',estimatedRemainderMinor:'13000',provenance:'owner_confirmed',pooled:true}],
   receipts:[{entryId:'d1',accountId:'c',currency:'EUR',conditionalDate:'2090-02-05',estimatedMinor:'19000',provenance:'reference_fx_estimate',window:{from:'2090-02-05',to:'2090-03-08'},linkedDepositMinor:null,pooled:true}],
   observations:[{observationId:'synthetic:2090-02',estimatedInMinor:'19000',conditionalResidualMinor:'-6700',timingUncertain:true}]};
  const before=structuredClone(d),html=opened(d);
  expect(html).toContain('Походження підтверджено тобою');expect(html).toContain('спільне джерело, поділ між обмінами невідомий');
  // The origin reads inside the opened route, never as a chip in the route line.
  expect(html).not.toMatch(/<em>Походження/u);expect(html).toMatch(/Походження підтверджено тобою: [^<]*<span data-private>/u);
  expect(d).toEqual(before);
 });
});
