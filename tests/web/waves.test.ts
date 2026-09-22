import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {syntheticWaves} from '../fixtures/synthetic/waves';
import type {WavesView} from '../../src/server/workspace/waves';
const source=readFileSync('src/web/waves.js','utf8').replaceAll('export function','function');
const render=(data:WavesView,options:Record<string,unknown>={})=>runInNewContext(source+'\nrenderWaves(data,options)',{data,options}) as string;
const detail=(data:WavesView,id:string,cash=false)=>runInNewContext(source+`\n${cash?'renderCashWaveDetail':'renderWaveDetail'}(data,id)`,{data,id}) as string;
describe('Waves evidence presentation',()=>{
 it('shows credits exactly once before pagination, without counting pending evidence or alternative routes',()=>{
  const data=syntheticWaves(),html=render(data,{status:'incoming',limit:100});
  expect((html.match(/class="wave-incoming"/g)??[]).length).toBe(data.counts.credits);
  expect(html).not.toContain('data-wave="synthetic-hypothesis"');expect(html).not.toContain('data-wave="entry:pending:');
  expect(render(data,{status:'incoming'})).toContain('Ще · 5');
 });
 it('filters by exact account and private description before applying the limit; escapes source content',()=>{
  const data=syntheticWaves(),html=render(data,{status:'incoming',account:'synthetic-revolut',query:'PERSON DEMO',limit:1});
  expect((html.match(/class="wave-incoming"/g)??[]).length).toBe(1);expect(html).toContain('entry:synthetic-credit');expect(html).toContain('&lt;script&gt;');expect(html).not.toContain('<script>');
  expect(render(data,{account:'synthetic-cash',query:'no such source'})).toContain('За цими умовами рухів немає');
 });
 it('keeps native integers exact and group counterparts outside the period labelled',()=>{
  const data=syntheticWaves();data.entries.find(e=>e.id==='synthetic-out')!.inPeriod=false;
  expect(detail(data,'entry:synthetic-large').replaceAll('\u00a0',' ')).toContain('90 071 992 547 409,93 EUR');
  const html=detail(data,'synthetic-group');expect(html).toContain('поза вибраним періодом');expect(html).toContain('Списано');expect(html).toContain('Зараховано');
 });
 it('marks intermediary links as hypotheses and never presents undated observations as posted credits',()=>{
  const data=syntheticWaves(),html=detail(data,'synthetic-hypothesis');
  expect(html).toContain('Можливо через посередника');expect(html).toContain('не підтвердження');expect(html).toContain('Однакова сума й валюта');
  const pending=detail(data,'entry:pending:synthetic-undated');expect(pending).toContain('Непроведене спостереження');expect(pending).toContain('Не входить до проведених зарахувань');expect(pending).not.toContain('>Зараховано<');
 });
 it('shows monthly provenance, unexplained net change and separately labelled possible sources',()=>{
  const html=detail(syntheticWaves(),'synthetic-cash-month',true);
  expect(html).toContain('Непояснена чиста зміна');expect(html).toContain('SYNTHETIC!B2');expect(html).toContain('Можливі пояснення');expect(html).toContain('день передачі готівки невідомий');expect(html).toContain('ще не пояснено: <span data-private>0,00 EUR');
 });
});
