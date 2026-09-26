import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {syntheticWaves,syntheticGroupedWaves,syntheticVisualWaves,syntheticBranchWaves,syntheticCompleteWaves} from '../fixtures/synthetic/waves';
import type {WavesView} from '../../src/server/workspace/waves';
const source=readFileSync('src/web/waves.js','utf8').replace(/^import .*;$/gm,'').replaceAll('export function','function');
const render=(data:WavesView,options:Record<string,unknown>={})=>runInNewContext(source+'\nrenderWaves(data,options)',{data,options}) as string;
const detail=(data:WavesView,id:string,cash=false)=>runInNewContext(source+`\n${cash?'renderCashWaveDetail':'renderWaveDetail'}(data,id)`,{data,id}) as string;
describe('Waves evidence presentation',()=>{
 it('shows credits exactly once before pagination, without counting pending evidence or alternative routes',()=>{
  const data=syntheticWaves(),html=render(data,{status:'incoming',limit:100});
  expect((html.match(/class="wave-incoming wave-row"/g)??[]).length).toBe(data.counts.credits);
  expect(html).not.toContain('data-wave="synthetic-hypothesis"');expect(html).not.toContain('data-wave="entry:pending:');
  expect(render(data,{status:'incoming'})).toContain('data-action="moreWaves"');
 });
 it('filters by exact account and private description before applying the limit; escapes source content',()=>{
  const data=syntheticWaves(),html=render(data,{status:'incoming',account:'synthetic-revolut',query:'PERSON DEMO',limit:1});
  expect((html.match(/class="wave-incoming wave-row"/g)??[]).length).toBe(1);expect(html).toContain('entry:synthetic-credit');expect(html).toContain('&lt;script&gt;');expect(html).not.toContain('<script>');
  expect(render(data,{account:'synthetic-cash',query:'no such source'})).toContain('Нічого не знайдено.');
 });
 it('keeps the first screen flat and shows equal transfer amounts only once',()=>{
  const data=syntheticWaves(),html=render(data,{status:'confirmed'});
  expect(html).not.toMatch(/wave-overview|wave-context|wave-route-foot|wave-path/);
  expect(html).toContain('ПриватБанк → Revolut');expect((html.match(/800,00 EUR/g)??[]).length).toBe(1);
  expect(html).toContain('<details id="wave-filters"');expect(html).not.toContain('wave-filters" open');
  expect(detail(data,'synthetic-group')).toContain('<details class="wave-sources">');
 });
 it('retains both different-currency values and exposes multi-leg amounts in the detail',()=>{
  const data=syntheticWaves(),out=data.entries.find(e=>e.id==='synthetic-out')!;out.amountMinor='-3200000';out.currency='UAH';
  const html=render(data,{status:'confirmed'}).replaceAll('\u00a0',' ');expect(html).toContain('32 000,00 UAH');expect(html).toContain('800,00 EUR');
  data.routes.find(r=>r.id==='synthetic-group')!.entryIds.push('synthetic-credit');
  expect(render(data,{status:'confirmed'})).toContain('2 записи');expect((detail(data,'synthetic-group').match(/class="wave-evidence"/g)??[]).length).toBe(3);
 });
 it('keeps native integers exact and group counterparts outside the period labelled',()=>{
  const data=syntheticWaves();data.entries.find(e=>e.id==='synthetic-out')!.inPeriod=false;
  expect(detail(data,'entry:synthetic-large').replaceAll('\u00a0',' ')).toContain('90 071 992 547 409,93 EUR');
  const html=detail(data,'synthetic-group');expect(html).toContain('поза вибраним періодом');expect(html).toContain('Списано');expect(html).toContain('Зараховано');
 });
 it('marks intermediary links as hypotheses and never presents undated observations as posted credits',()=>{
  const data=syntheticWaves(),html=detail(data,'synthetic-hypothesis');
  expect(html).toContain('Можливий зв’язок через посередника');expect(html).toContain('не підтвердження');expect(html).toContain('Однакова сума й валюта');
  const pending=detail(data,'entry:pending:synthetic-undated');expect(pending).toContain('Непроведене спостереження');expect(pending).toContain('Не входить до проведених зарахувань');expect(pending).not.toContain('>Зараховано<');
 });
 it('shows selected suggestions in the default list and incoming detail without duplicate standalone rows',()=>{
  const data=syntheticWaves();data.routes.find(r=>r.id==='synthetic-hypothesis')!.suggested=true;
  const html=render(data,{limit:100});expect(html).toContain('data-wave="synthetic-hypothesis"');expect(html).not.toContain('data-wave="entry:synthetic-credit"');expect(html).not.toContain('data-wave="entry:synthetic-source"');expect(html).toContain('Можливий зв’язок');
  expect(render(data,{status:'incoming',query:'PERSON DEMO'})).toContain('data-wave="synthetic-hypothesis"');
  const unknown=render(data,{status:'unlinked',limit:100});expect(unknown).not.toContain('synthetic-hypothesis');expect(unknown).not.toContain('synthetic-income-');expect(unknown).not.toContain('pending:');expect(unknown).toContain('synthetic-large');
  expect(render(data,{status:'pending'})).toContain('pending:synthetic-undated');expect(html).not.toContain('data-wave="entry:pending:');expect(html).toContain('Дохід → ПриватБанк');
 });
 it('preserves an explicitly overridden income classification in route naming and the unlinked view',()=>{
  const data=syntheticWaves(),e=data.entries.find(e=>e.id==='synthetic-credit')!;e.kind='business_income';e.creditKind=null;
  expect(render(data,{status:'unlinked',query:'PERSON DEMO'})).toContain('entry:synthetic-credit');
  const title=runInNewContext(source+'\nwaveDetailTitle(data,id)',{data,id:'entry:synthetic-credit'});expect(title).toBe('Невідомо → Revolut');
 });
 it('shows a grouped wave once, opens its member transfers and preserves all incoming rows',()=>{
  const data=syntheticGroupedWaves(),wave=data.waves!.find(w=>w.routeIds.length>1)!;
  const html=render(data,{account:'synthetic-revolut',query:'PERSON DEMO'});expect(html).toContain('>Хвилі</h1>');expect(html).toContain(`data-wave="${wave.id}"`);expect(html).toContain('2 перекази');expect(html).toContain('Є можливі зв’язки');expect(html).not.toContain('data-wave="synthetic-group"');
  const inside=detail(data,wave.id);expect(inside).toContain('data-wave="synthetic-group"');expect(inside).toContain('data-wave="synthetic-hypothesis"');expect(inside).toContain('Про цю хвилю');expect(inside).not.toContain('Разом');
  expect(render(data,{status:'confirmed'})).not.toContain(`data-wave="${wave.id}"`);
  expect(render(data,{status:'incoming',query:'PERSON DEMO'})).toContain(`data-wave="${wave.id}"`);
  expect((render(data,{status:'incoming',limit:100}).match(/class="wave-incoming wave-row"/g)??[]).length).toBe(65);
  expect((render(data,{limit:100}).match(/data-wave="/g)??[]).length).toBe(data.waves!.length);
 });
 it('shows monthly provenance, unexplained net change and separately labelled possible sources',()=>{
  const html=detail(syntheticWaves(),'synthetic-cash-month',true);
  expect(html).toContain('Не пояснено');expect(html).toContain('SYNTHETIC!B2');expect(html).toContain('Можливі джерела');expect(html).toContain('день передачі готівки невідомий');expect(html).toContain('<details class="wave-sources">');expect(html).not.toContain('Ще не пояснено');
 });
 it('joins distinct actual accounts through one native transfer junction per route, excluding fees',()=>{
  const data=syntheticVisualWaves(),wave=data.waves!.find(w=>w.routeIds.length>1)!;
  expect(wave.routeIds).toHaveLength(5);
  data.accounts.push({...data.accounts[0]!,id:'synthetic-fee-only',name:'SYNTHETIC fee-only account'});
  data.entries.push({...data.entries[0]!,id:'synthetic-fee',accountId:'synthetic-fee-only',amountMinor:'-100',legKind:'explicit_fee'});
  data.routes.find(r=>r.id==='synthetic-split')!.entryIds.push('synthetic-fee');
  const html=detail(data,wave.id);
  expect((html.match(/class="wave-graph-account"/g)??[]).length).toBe(4);expect(html).not.toContain('style=');expect(html).not.toContain('SYNTHETIC fee-only account');
  expect(html).toContain('&lt;label&gt;');expect(html).not.toContain('<label>');
  expect((html.match(/class="wave-route wave-chip/g)??[]).length).toBe(5);
  expect((html.match(/class="wave-chip-box"/g)??[]).length).toBe(5); // One junction chip per route, including the split; no pairwise allocation.
  expect(html).toContain('Можливий зв’язок');expect(html).toContain('через посередника');expect(html).toContain('Готівка');
  expect(html).not.toContain('Разом');expect(html).not.toContain('data-amount');
  for(const id of wave.routeIds)expect(html).toContain(`data-wave="${id}"`);
 });
 it('preserves native cross-currency integers and does not encode money in diagram geometry or accessible attributes',()=>{
  const data=syntheticGroupedWaves(),wave=data.waves!.find(w=>w.routeIds.length>1)!;
  data.entries.find(e=>e.id==='synthetic-in')!.amountMinor='9007199254740993';
  Object.assign(data.entries.find(e=>e.id==='synthetic-out')!,{amountMinor:'-3200000',currency:'UAH'});
  const html=detail(data,wave.id).replaceAll('\u00a0',' ');
  expect(html).toContain('<b data-private>90 071 992 547 409,93 EUR</b>');expect(html).toContain('<small data-private>з 32 000,00 UAH</small>');
  expect(html.match(/(?:d|x|y|width|height|viewBox)="[^"]*"/g)?.join('')).not.toMatch(/9007199254740993|3200000|EUR|UAH/);
  expect(html.match(/aria-label="[^"]*"/g)?.join('')).not.toMatch(/EUR|UAH|409,93/);
 });
 it('connects two incoming and two outgoing routes through one actual intermediate account in both orientations',()=>{
  const data=syntheticBranchWaves(),wave=data.waves!.find(w=>w.routeIds.length>1)!;
  for(const vertical of [false,true]){
   const graph=runInNewContext(source+'\nconst context=waveContext(data),model=waveDiagramModel(wave,wave.routeIds.map(id=>data.routes.find(r=>r.id===id)),context);({model,layout:waveDiagramLayout(model,context,{vertical})})',{data,wave,vertical}) as {model:{links:Array<{from:string[];to:string[]}>};layout:{nodes:Array<{id:string}>;width:number;height:number;available:number}};
   expect(graph.layout.nodes.filter(n=>n.id==='synthetic-revolut')).toHaveLength(1);
   expect(graph.model.links.filter(l=>l.to.includes('synthetic-revolut'))).toHaveLength(2);
   expect(graph.model.links.filter(l=>l.from.includes('synthetic-revolut'))).toHaveLength(2);
   expect(new Set(graph.layout.nodes.map(n=>n.id)).size).toBe(4);
   expect(graph.layout.width).toBeGreaterThan(0);expect(graph.layout.height).toBeGreaterThan(0);
   expect(graph.layout.width).toBeLessThanOrEqual(graph.layout.available);
  }
  const html=detail(data,wave.id);expect((html.match(/class="wave-graph-account"/g)??[]).length).toBe(4);
  expect((html.match(/class="wave-route wave-chip/g)??[]).length).toBe(4);
  expect(html).toContain('Невідомо · 1');expect(html).toContain('не підтверджений');
 });
 it('separates unknowns with independent pagination while preserving every primary identity and incoming credit',()=>{
  const data=syntheticGroupedWaves();
  for(let i=0;i<35;i++){
   const id=`synthetic-unknown-${i}`,routeId=`entry:${id}`;
   data.entries.push({...data.entries.find(e=>e.id==='synthetic-large')!,id});
   data.routes.push({...data.routes.find(r=>r.id==='entry:synthetic-large')!,id:routeId,entryIds:[id]});
   data.waves!.push({id:routeId,routeIds:[routeId],entryIds:[id],from:'2090-02-10',to:'2090-02-10'});
  }
  const small=render(data,{limit:100}),parts=small.split('<section class="wave-unknown">');
  expect(parts).toHaveLength(2);expect(parts[0]).not.toContain('data-wave="entry:synthetic-large"');
  expect(parts[1]).toContain('data-action="moreUnknownWaves"');expect(parts[1]).not.toContain('synthetic-income-');expect(parts[1]).not.toContain('pending:');
  const full=render(data,{limit:100,unknownLimit:100}),ids=[...full.matchAll(/data-wave="([^"]+)"/g)].map(m=>m[1]);
  expect(new Set(ids).size).toBe(data.waves!.length);expect(ids.length).toBe(data.waves!.length);
  expect((render(data,{status:'incoming',limit:200}).match(/class="wave-incoming wave-row"/g)??[]).length).toBe(100);
 });
 it('draws complete income and possible FX source paths with explicit unknown endpoints and no invented debit',()=>{
  const data=syntheticCompleteWaves(),wave=data.waves!.find(w=>w.routeIds.includes('synthetic-provider-fx'))!,html=detail(data,wave.id);
  expect(wave.routeIds).toHaveLength(7);expect(html).not.toMatch(/NaN|Infinity|undefined/);
  expect(html).toContain('Можливе джерело');expect(html).toContain('Отримувач не встановлений');expect(html).toContain('Зовнішнє зарахування');expect(html).toContain('Вихідний рахунок припускається');
  expect((html.match(/class="wave-chip-box"/g)??[]).length).toBe(7);expect(html).toContain('marker-end="url(#wave-arrow-hypothesis)"');expect(html).toContain('Продовження по рахунках');expect(html).toContain('data-wave="synthetic-later"');
  const fx=detail(data,'synthetic-provider-fx');expect((fx.match(/class="wave-evidence"/g)??[]).length).toBe(1);expect(fx).toContain('Можливе джерело обміну');expect(fx).toContain('конкретне надходження не розподіляємо');
  for(const vertical of [false,true]){
   const graph=runInNewContext(source+'\nconst context=waveContext(data),layout=waveDiagramLayout(waveDiagramModel(wave,wave.routeIds.map(id=>data.routes.find(r=>r.id===id)),context),context,{vertical});({layout,possible:layout.edges.filter(e=>e.link.id===\'synthetic-provider-fx\'&&e.tone===\'hypothesis\').length})',{data,wave,vertical}) as {layout:{width:number;height:number;available:number};possible:number};
   expect(Number.isFinite(graph.layout.width)&&Number.isFinite(graph.layout.height)).toBe(true);expect(graph.layout.width).toBeLessThanOrEqual(graph.layout.available);
   expect(graph.possible).toBe(1); // The possible source account reaches the confirmed sale over one dashed edge.
  }
 });
 it('retains an unknown FX source pool when several accounts remain possible',()=>{
  const data=syntheticCompleteWaves(),fx=data.routes.find(r=>r.id==='synthetic-provider-fx')!,wave=data.waves!.find(w=>w.routeIds.includes(fx.id))!;
  fx.sourceCandidates!.push({accountId:'synthetic-privat',entryIds:[],days:1});
  expect(detail(data,wave.id)).toContain('Рахунок продажу невідомий');expect(detail(data,fx.id)).toContain('Кілька можливих рахунків. Жоден не обраний.');
 });
 it('links cash intervals to bank waves in both directions, preserving monthly residual evidence',()=>{
  const data=syntheticCompleteWaves(),wave=data.waves!.find(w=>w.routeIds.includes('synthetic-provider-fx'))!;
  expect(detail(data,wave.id)).toContain('data-wave-cash="synthetic-cash-month"');
  expect(detail(data,'synthetic-cash-month',true)).toContain(`data-wave="${wave.id}"`);
 });
 it('keeps contextual waves navigable without adding their credits or routes to calendar lists',()=>{
  const data=syntheticCompleteWaves(),later=data.waves!.find(w=>w.id==='synthetic-later')!;data.contextWaves=[later];data.waves=data.waves!.filter(w=>w!==later);
  for(const id of later.entryIds)data.entries.find(e=>e.id===id)!.inPeriod=false;
  expect(render(data,{limit:100})).not.toContain('data-wave="synthetic-later"');expect(render(data,{status:'incoming',limit:100})).not.toContain('data-wave="synthetic-later"');
  expect(detail(data,'synthetic-later')).toContain('поза вибраним періодом');expect(detail(data,'synthetic-later')).toContain('Продовження по рахунках');
 });

});
