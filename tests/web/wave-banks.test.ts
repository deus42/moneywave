import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {webScript} from './support/web-script';
import {init,type EChartsOption} from 'echarts';
import type {WavesView,WaveEntry} from '@/server/workspace/waves';

const source=webScript('wave-banks.js');
const privacy=readFileSync('src/web/privacy.js','utf8').replaceAll('export function','function');
const invoke=(expression:string,values:Record<string,unknown>)=>runInNewContext(privacy+'\n'+source+'\n'+expression,{merchantName:(s:string)=>s,...values});
const entry=(id:string,amount:string,extra:Partial<WaveEntry>={}):WaveEntry=>({id,accountId:'synthetic-erste',date:'2090-02-10',amountMinor:amount,currency:'EUR',reportMinor:amount,direction:BigInt(amount)<0n?'debit':'credit',kind:BigInt(amount)<0n?'terminal_personal_expense':'transfer_in',description:'SYNTHETIC '+id,groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[{parser:'synthetic',row:1}],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:false,inPeriod:true,...extra});
const fixture=():WavesView=>{
 const entries=[entry('cash','100000',{cashSignal:'deposit'}),entry('transfer','20000',{groupId:'synthetic-transfer',groupStatus:'confirmed',transferLike:true}),entry('purchase','-12345'),entry('fee','-55',{kind:'explicit_fee'}),entry('interest','8',{purpose:'account_adjustment'}),entry('refund','1000',{purpose:'refund',origin:'SYNTHETIC refund',groupId:'synthetic-refund',groupStatus:'confirmed'}),entry('unvalued','-3100',{accountId:'synthetic-usd',currency:'USD',reportMinor:null}),entry('usd-in','10000',{accountId:'synthetic-usd',currency:'USD',reportMinor:'8000'}),entry('prior','100',{date:'2090-01-01'}),entry('later','900',{date:'2090-03-01'}),entry('undated','900',{date:null})];
 const ids=entries.map(e=>e.id);
 entries.push(entry('counterpart','-20000',{accountId:'synthetic-wise',date:'2090-01-31',groupId:'synthetic-transfer',groupStatus:'confirmed'}),entry('original-purchase','-4000',{accountId:'synthetic-wise',groupId:'synthetic-refund',groupStatus:'confirmed'}),entry('estimated-cash:fake','999999'),{...entries[0]!});
 return {range:{from:'2090-02-01',to:'2090-02-28'},accountEntryIds:ids,accounts:[{id:'synthetic-erste',provider:'erste',name:'SYNTHETIC EUR',currency:'EUR',scope:'PERSONAL',type:'card'},{id:'synthetic-usd',provider:'erste',name:'SYNTHETIC USD',currency:'USD',scope:'PERSONAL',type:'card'},{id:'synthetic-wise',provider:'wise',name:'SYNTHETIC Wise',currency:'EUR',scope:'PERSONAL',type:'card'}],entries,routes:[],cash:[],counts:{credits:0,confirmed:0,unlinked:0,hypotheses:0,undated:0,omittedCandidates:0},balances:{asOf:'2090-02-28',positions:[{id:'synthetic-erste',currency:'EUR',nativeMinor:'555550',observedAt:'2090-02-25',precision:'day',source:'statement',status:'known',carriedForward:true,manualEvidence:null}]}};
};
const read=(expression:string,data=fixture(),extra:Record<string,unknown>={})=>invoke('const model=bankWaveModel(data,"erste");'+expression,{data,...extra});

describe('complete bank Waves (WAV-29)',()=>{
 it('labels statement card debits, owner settlements and exchanges without unknown counterparties',()=>{
  const d=fixture();d.entries=d.entries.filter(e=>e.id!=='purchase');
  for(const e of [entry('card','-901',{kind:'unclassified'}),entry('settlement','17',{purpose:'personal_settlement',description:'from SYNTHETIC payer'}),entry('exchange','23',{purpose:'personal_settlement',description:'Exchanged to EUR'}),entry('unpaired-own','55',{transferLike:true,purpose:'own_transfer',counterpartyAccountId:'synthetic-wise'})]){d.entries.push(e);d.accountEntryIds!.push(e.id);}
  expect(read('Object.fromEntries(model.entries.map(e=>[e.id,e.peer.label]))',d)).toMatchObject({card:'Витрати',settlement:'SYNTHETIC payer',exchange:'Обмін валют','unpaired-own':'Wise'});
 });
 it('includes every dated credit and debit exactly once, independently of transfer graph membership',()=>{
  const data=fixture(),before=structuredClone(data);
  expect(read('model.entries.map(e=>e.id).sort()',data)).toEqual(['cash','fee','interest','purchase','refund','transfer','unvalued','usd-in']);
  expect(read('model.summaries.map(s=>({currency:s.account.currency,in:s.incoming.toString(),out:s.outgoing.toString(),net:s.net.toString()}))',data)).toEqual([{currency:'EUR',in:'121008',out:'12400',net:'108608'},{currency:'USD',in:'10000',out:'3100',net:'6900'}]);
  expect(data).toEqual(before);
 });
 it('uses confirmed cross-period peers, keeps refunds distinct from their original purchase, and never guesses unknown sources',()=>{
  expect(read('Object.fromEntries(model.entries.map(e=>[e.id,e.peer.label]))')).toMatchObject({transfer:'Wise',cash:'Готівка',fee:'Комісії',purchase:'Витрати',refund:'SYNTHETIC refund',interest:'Відсотки й коригування','usd-in':'Невідоме джерело'});
  expect(read('model.groups.flatMap(g=>g.entryIds).sort()')).toEqual(read('model.entries.map(e=>e.id).sort()'));
 });
 it('lists detail operations as flat rows with their description and source line, without accordions (UIP-08)',()=>{
  const html=read('renderBankDetail(model,{kind:"account",id:"synthetic-erste"})') as string;
  expect(html).not.toMatch(/<details|<summary/u);
  expect(html).toMatch(/<div class="wave-operation-path" data-bank-entry="[^"]+" tabindex="-1"><div class="wv-op-head"><time>/u);
  expect(html).toMatch(/<\/div><div class="wv-op-evidence"><p data-private>[^<]*<\/p><small>[^<]* · рядок /u);
 });
 it('retains unvalued activity in native totals and details without inventing a EUR ribbon',()=>{
  expect(read('model.unpriced')).toBe(1);
  expect(read('bankWaveEntries(model,{kind:"account",id:"synthetic-usd"}).map(e=>e.id).sort()')).toEqual(['unvalued','usd-in']);
  expect(read('bankWaveOption(model).series[0].links.reduce((n,l)=>n+BigInt(l.minor),0n).toString()')).toBe('141408');
  const html=read('renderBankWaves(data)') as string;
  expect(html).not.toMatch(/wv-bank-summary|wv-bank-figures|data-bank-balance|Без EUR-оцінки|5 555,50 EUR|25.02.2090|Не підтверджено/u);
  expect(html).toContain('class="wv-bank-keys"');expect(html).toContain('data-bank-account="synthetic-usd"');
  const eurDetail=read('renderBankDetail(model,{kind:"account",id:"synthetic-erste"})') as string;
  expect(eurDetail).toContain('5 555,50 EUR');expect(eurDetail).toContain('25.02.2090 · виписка');
  const usdDetail=read('renderBankDetail(model,{kind:"account",id:"synthetic-usd"})') as string;
  expect(usdDetail).toContain('Без EUR-оцінки: 1');expect(usdDetail).toContain('Не підтверджено');
  expect(html).not.toContain('data-bank-wave="privatbank"');expect(html).not.toContain('data-bank-wave="monobank"');
 });
 it('provides the full signed operation list with pagination, original evidence and escaped text',()=>{
  const d=fixture();for(let i=0;i<60;i++){const e=entry('synthetic-extra-'+i,'-1');d.entries.push(e);d.accountEntryIds!.push(e.id);}
  d.entries.find(e=>e.id==='purchase')!.description='<script>SYNTHETIC</script>';
  const html=read('renderBankDetail(model,{kind:"account",id:"synthetic-erste"},100)',d) as string;
  expect(html.match(/data-bank-entry=/gu)).toHaveLength(66);expect(html).not.toContain('<script>');expect(html).toContain('&lt;script&gt;');expect(html).toContain('−123,45 EUR');expect(html).toContain('+1 000,00 EUR');expect(html).toContain('synthetic · рядок 1');
  expect((read('renderBankDetail(model,{kind:"account",id:"synthetic-erste"})',d) as string).match(/data-bank-entry=/gu)).toHaveLength(50);
  expect(read('renderBankDetail(model,{kind:"account",id:"synthetic-erste"})',d)).toContain('data-bank-more');
 });
 it('draws finite desktop/mobile incoming and outgoing graphs and keeps tooltip values exact',()=>{
  for(const width of [320,390,1280]){
   const o=read('bankWaveOption(model,{width})',fixture(),{width}) as {bankLayout:{height:number};series:Array<{links:Array<{minor:string}>}>};
   const chart=init(null,undefined,{renderer:'svg',ssr:true,width,height:o.bankLayout.height});
   try{chart.setOption(o as EChartsOption);expect(chart.renderToSVGString()).not.toMatch(/NaN|Infinity/u);}finally{chart.dispose();}
  }
  const d=fixture();d.entries.find(e=>e.id==='transfer')!.amountMinor='9007199254740993';d.entries.find(e=>e.id==='transfer')!.reportMinor='9007199254740993';
  expect(read('(()=>{const o=bankWaveOption(model),l=o.series[0].links.find(l=>l.minor==="9007199254740993");return o.tooltip.formatter({dataType:"edge",data:l})})()',d)).toContain('90 071 992 547 409,93 EUR');
 });
 it('masks amounts and geometry, including financial text inside a source label',()=>{
  const d=fixture();d.entries.find(e=>e.id==='refund')!.origin='SYNTHETIC 300 EUR';
  const a=read('bankWaveOption(model,{hidden:true}).series',d);
  for(const e of d.entries)e.amountMinor=(BigInt(e.amountMinor)*15n).toString();
  expect(read('bankWaveOption(model,{hidden:true}).series',d)).toEqual(a);
  expect(read('bankWaveOption(model,{hidden:true}).series[0].links.every(l=>l.value===1&&!l.minor)',d)).toBe(true);
  expect(read('bankWaveOption(model,{hidden:true}).series[0].data.some(n=>n.labelText.includes("300 EUR"))',d)).toBe(false);
 });
 it('keeps an ambiguous multi-account peer together without splitting an observed principal',()=>{
  const d=fixture();d.entries.push(entry('second-peer','-5000',{accountId:'synthetic-usd',groupId:'synthetic-transfer',groupStatus:'confirmed'}));
  expect(read('model.entries.find(e=>e.id==="transfer").peer.label',d)).toBe('Wise + Erste');
  expect(read('model.groups.find(g=>g.entryIds.includes("transfer")).eurMinor.toString()',d)).toBe('20000');
 });
 it('renders and mounts only the requested bank when the overview names one (UIP-09)',()=>{
  const data=fixture();
  expect([...(invoke('renderBankWaves(data,"zen")',{data}) as string).matchAll(/data-bank-wave="([^"]+)"/gu)].map(m=>m[1])).toEqual(['zen']);
  expect([...(invoke('renderBankWaves(data)',{data}) as string).matchAll(/data-bank-wave="([^"]+)"/gu)].map(m=>m[1])).toEqual(['wise','revolut','erste','zen']);
  // mountBankWaves skips every other bank section before reading it.
  const read:string[]=[],section=(bank:string)=>({dataset:{bankWave:bank},querySelector:()=>{read.push(bank);return null;}});
  const document={querySelectorAll:()=>[section('wise'),section('erste')],body:{classList:{contains:()=>false}}};
  try{invoke('mountBankWaves(data,{bank:"erste"})',{data,document});}catch{/* the stub section has no chart host */}
  expect([...new Set(read)]).toEqual(['erste']);
 });
});
