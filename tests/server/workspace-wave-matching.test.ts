import {describe,expect,it} from 'vitest';
import {suggestWaveRoutes} from '@/server/workspace/wave-matching';
import type {WaveAccount,WaveEntry} from '@/server/workspace/waves';
const accounts:WaveAccount[]=['a','b','c'].map(id=>({id,name:`SYNTHETIC ${id}`,provider:id==='b'?'revolut':'synthetic',currency:'EUR',type:'card',scope:'PERSONAL'}));
const entry=(id:string,accountId:string,amountMinor:string,extra:Partial<WaveEntry>={}):WaveEntry=>({id,accountId,amountMinor,currency:'EUR',reportMinor:amountMinor,direction:BigInt(amountMinor)<0n?'debit':'credit',date:'2090-02-10',kind:BigInt(amountMinor)<0n?'unlinked_transfer_out':'unlinked_transfer_in',description:'SYNTHETIC transfer',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:true,...extra});
const routes=(entries:WaveEntry[])=>suggestWaveRoutes(entries,accounts).routes;
describe('read-only Waves candidate selection',()=>{
 it('uses exact original operation money before cached approximate FX values',()=>{
  const r=routes([entry('out','a','-47000',{currency:'UAH',reportMinor:null,sourceMoney:{minor:'1000',currency:'EUR'}}),entry('in','b','1000')]);
  expect(r).toHaveLength(1);expect(r[0]).toMatchObject({suggested:true,estimated:false,comparisonCurrency:'EUR',differenceMinor:'0'});expect(r[0]?.reasons).toContain('original_operation_amount');
 });
 it('does not replace contradictory original cash amounts with equal bank settlement values',()=>{
  expect(routes([entry('out','a','-1000',{cashSignal:'withdrawal',sourceMoney:{minor:'1100',currency:'USD'}}),entry('in','b','1000',{cashSignal:'deposit',sourceMoney:{minor:'900',currency:'USD'}})])).toHaveLength(0);
 });
 it('selects exact two- and three-debit split transfers without combining different accounts or estimated currencies',()=>{
  for(const amounts of [['-300','-700'],['-200','-300','-500']]){
   const r=routes([...amounts.map((amount,i)=>entry(`out-${i}`,'a',amount)),entry('in','b','1000')]);
   expect(r.filter(r=>r.suggested)).toHaveLength(1);expect(r.find(r=>r.suggested)?.entryIds).toHaveLength(amounts.length+1);expect(r.find(r=>r.suggested)?.reasons).toContain('split_native_amount');
  }
  expect(routes([entry('one','a','-300'),entry('two','c','-700'),entry('in','b','1000')])).toHaveLength(0);
  expect(routes([entry('one','a','-15000',{currency:'UAH',reportMinor:'-300'}),entry('two','a','-35000',{currency:'UAH',reportMinor:'-700'}),entry('in','b','1000')])).toHaveLength(0);
 });
 it('does not invent a split for generic income or far-apart debits',()=>{
  expect(routes([entry('one','a','-300'),entry('two','a','-700'),entry('in','b','1000',{kind:'personal_income'})])).toHaveLength(0);
  expect(routes([entry('one','a','-300',{date:'2090-02-06'}),entry('two','a','-700'),entry('in','b','1000')])).toHaveLength(0);
 });
 it('requires a unique winner on both sides and never resolves ties by identity order',()=>{
  const r=routes([entry('one','a','-1000'),entry('two','a','-1000'),entry('in','b','1000')]);expect(r).toHaveLength(2);expect(r.every(r=>!r.suggested)).toBe(true);
  const reverse=routes([entry('out','a','-1000'),entry('first','b','1000'),entry('second','b','1000')]);expect(reverse.every(r=>!r.suggested)).toBe(true);
 });
 it('keeps competition outside the selected period and does not change selection with the calendar',()=>{
  const full=[entry('out','a','-1000',{date:'2090-01-31'}),entry('before','b','1000',{date:'2090-01-31'}),entry('after','b','1000',{date:'2090-02-01'})];
  const filtered=structuredClone(full);for(const e of filtered)e.inPeriod=e.date!>='2090-02-01';
  expect(routes(full).every(r=>!r.suggested)).toBe(true);const r=routes(filtered);expect(r).toHaveLength(1);expect(r[0]?.suggested).toBe(false);
 });
 it('prefers exact native evidence and never allocates a chosen debit to a weaker estimate',()=>{
  const r=routes([entry('out','a','-1000'),entry('native','b','1000'),entry('estimate','c','40000',{currency:'UAH',reportMinor:'1000'})]);
  expect(r.filter(r=>r.suggested).map(r=>r.entryIds)).toEqual([['out','native']]);
 });
 it('rejects conflicts, unknown dates, confirmed direct legs and expense corrections',()=>{
  for(const change of [{sourceConflict:true},{date:null},{groupId:'known'},{transferLike:false}])expect(routes([entry('out','a','-1000',change),entry('in','b','1000')])).toHaveLength(0);
 });
 it('bounds split search and does not claim uniqueness when competing combinations were skipped',()=>{
  const result=suggestWaveRoutes([...Array.from({length:19},(_,i)=>entry(`out-${i}`,'a',i===0?'-1000':'-1')),entry('in','b','1000')],accounts);
  expect(result.omittedCandidates).toBeGreaterThan(0);expect(result.routes.every(r=>!r.suggested)).toBe(true);
 });
});
