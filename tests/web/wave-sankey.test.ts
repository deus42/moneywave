import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';
import type {WavesView} from '@/server/workspace/waves';
const source=readFileSync('src/web/wave-sankey.js','utf8').replaceAll('export function','function').replaceAll('export const','const');
interface Edge {source:string;target:string;value:number;rootId:string;context:boolean;memberIds:string[];lineStyle:{opacity:number};emphasis:{disabled:boolean}}
interface Option {series:Array<{data:Array<{name:string;identity:string}>;links:Edge[];emphasis:{disabled:boolean}}>;tooltip:{formatter:(p:unknown)=>string}}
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
  expect(s.links.filter(l=>l.source==='bank:privatbank'&&l.target==='bank:wise').reduce((n,l)=>n+l.value,0)).toBe(120);
  expect(s.links.filter(l=>l.rootId==='root:pay2')).toHaveLength(0);
 });
 it('keeps exact members and returns to the same unique bank without deleting value',()=>{
  const data=syntheticFlow();for(const l of data.flow!.links)l.inPeriod=true;
  const s=option(data,{mode:'routes'}).series[0]!,total=s.links.reduce((n,l)=>n+Math.round(l.value*100),0);
  expect(total).toBe(data.flow!.links.reduce((n,l)=>n+Number(l.eurMinor),0));
  expect(s.data.filter(n=>n.identity==='bank:privatbank')).toHaveLength(1);
  expect(s.links.some(l=>l.source==='bank:erste'&&l.target==='bank:privatbank')).toBe(true);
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
 it('does not sum both sides of a multi-debit junction in source detail',()=>{
  const data=syntheticFlow(),f=data.flow!,base=f.links[0]!;f.links=[{...base,id:'x',routeId:'multi',from:'a',to:'junction:multi',creditIds:[],debitIds:['d1'],eurMinor:'10000',allocations:[{rootId:'root:pay1',eurMinor:'10000'}]},{...base,id:'y',routeId:'multi',from:'junction:multi',to:'b',creditIds:['c1'],debitIds:[],eurMinor:'10000',allocations:[{rootId:'root:pay1',eurMinor:'10000'}]}];
  const html=invoke('renderFlowDetail(data,"root:pay1")',{data}) as string;expect(html).toContain('100,00 EUR');expect(html).not.toContain('200,00 EUR');
 });
});

it('retains same-bank accounts inside one institution and expands them visually in place',()=>{
 const data=syntheticFlow();data.accounts[1]!.provider='privatbank';
 const overview=option(data,{mode:'routes'}),internal=invoke('waveSankeyOption(data).waveLayout.internal',{data}) as Array<{id:string;linkIds:string[]}>;
 expect(overview.series[0]!.data.filter(n=>n.identity==='bank:privatbank')).toHaveLength(1);
 expect(internal.find(n=>n.id==='bank:privatbank')?.linkIds.length).toBeGreaterThan(0);
 const selected=invoke('waveGraphSelection(data,{kind:"bank",id:"privatbank"})',{data});
 const expanded=option(data,{detailLinks:selected});expect(expanded.series[0]!.data.some(n=>n.identity==='a')).toBe(true);expect(expanded.series[0]!.data.some(n=>n.identity==='b')).toBe(true);
 const html=invoke('renderWaveExpansion(data,{kind:"bank",id:"privatbank"})',{data}) as string;
 expect(html).toContain('wave-operation-path');expect(html).toContain('data-wave-collapse');expect(html).not.toContain('data-row=');expect(html).not.toContain('data-wave=');
});
