import {describe,it,expect} from 'vitest';
import {allocateMinor,buildWaveLineage} from '@/server/workspace/wave-lineage';
import type {WaveEntry,WaveRoute,WaveAccount} from '@/server/workspace/waves';
const accounts=['a','b','c'].map(id=>({id,name:`SYNTHETIC ${id}`,provider:'synthetic',currency:'EUR',scope:'PERSONAL',type:'bank'} satisfies WaveAccount));
const entry=(id:string,accountId:string,amountMinor:string,date:string,extra:Partial<WaveEntry>={}):WaveEntry=>({id,accountId,amountMinor,date,currency:'EUR',reportMinor:amountMinor,direction:BigInt(amountMinor)<0n?'debit':'credit',kind:'unclassified',description:'SYNTHETIC',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:true,...extra});
const route=(id:string,...entryIds:string[]):WaveRoute=>({id,status:'confirmed',entryIds,evidence:'synthetic',via:null,reasons:[],days:null,differenceMinor:null,comparisonCurrency:null,estimated:false,costs:[],fx:null});
const range={from:'2090-01-01',to:'2090-12-31'};
describe('full history FIFO and projections',()=>{
 it('uses proven revolving credit and repays it before making a later salary available',()=>{
  const es=[entry('credit-use','a','-30','2090-01-01',{financing:'statement_credit'}),entry('salary','a','100','2090-01-02',{kind:'business_income'}),entry('out','a','-70','2090-01-03'),entry('in','b','70','2090-01-03')];
  const f=buildWaveLineage(es,accounts,[route('transfer','out','in')],range);
  expect(f.coverage.fundingGaps).toBe(0);expect(f.roots.find(r=>r.id==='credit:a:EUR')).toMatchObject({kind:'credit',amountMinor:'30',eurMinor:'30',provenance:'statement_negative_balance'});
  expect(f.allocations.in).toEqual([{rootId:'root:salary',minor:'70'}]);expect(f.totals.sourceEurMinor).toBe('100');
  const more=buildWaveLineage([...es,entry('over','a','-10','2090-01-04')],accounts,[route('transfer','out','in')],range);
  expect(f.repayments).toEqual([{entryId:'salary',accountId:'a',date:'2090-01-02',currency:'EUR',minor:'30',allocations:[{rootId:'root:salary',minor:'30'}]}]);
  expect(more.coverage.fundingGaps).toBe(1); // no proof means no invented borrowing
  const reused=buildWaveLineage([...es,entry('reuse','a','-10','2090-01-04',{financing:'statement_credit'})],accounts,[route('transfer','out','in')],range);
  expect(reused.roots.filter(r=>r.kind==='credit')).toHaveLength(1);expect(reused.roots.find(r=>r.kind==='credit')).toMatchObject({amountMinor:'40',entryIds:['credit-use','reuse']});
 });
 it('does not turn known own funds before statement coverage or excluded one-offs into earned income',()=>{
  const es=[entry('prior','a','300','2090-01-01',{origin:'SYNTHETIC prior business funds',purpose:'own_transfer',provenance:'owner_confirmed',missing:'Earlier statement unavailable'}),entry('settlement','a','50','2090-01-02',{origin:'SYNTHETIC settlement',purpose:'personal_settlement',presentation:'account_detail'}),entry('out','a','-350','2090-01-03')];
  const f=buildWaveLineage(es,accounts,[],range);
  expect(f.roots.find(r=>r.id==='root:prior')).toMatchObject({kind:'opening',label:'SYNTHETIC prior business funds',missing:'Earlier statement unavailable'});
  expect(f.roots.find(r=>r.id==='root:settlement')?.kind).toBe('adjustment');expect(f.totals.sourceEurMinor).toBe('0');
  expect(f.allocations.out?.reduce((n,a)=>n+BigInt(a.minor),0n)).toBe(350n);
 });
 it('retires an observed opening debt and keeps a neutral same-account migration out of FIFO',()=>{
  const es=[entry('salary','a','100','2090-01-01',{kind:'business_income'}),entry('migration-d','a','-300','2090-01-02',{purpose:'account_migration',presentation:'account_detail'}),entry('migration-c','a','300','2090-01-02',{purpose:'account_migration',presentation:'account_detail'}),entry('out','a','-75','2090-01-03')];
  const rs=[route('migration','migration-d','migration-c')],f=buildWaveLineage(es,accounts,rs,range,[{accountId:'a',date:'2090-01-01',minor:'-25',source:'statement_credit_balance'}]);
  expect(f.allocations.out).toEqual([{rootId:'root:salary',minor:'75'}]);expect(f.coverage.fundingGaps).toBe(0);expect(f.allocations['migration-c']).toBeUndefined();
  expect(()=>buildWaveLineage(es.map(e=>e.id==='migration-c'?{...e,amountMinor:'299'}:e),accounts,rs,range)).toThrow('WAVE_MIGRATION_NOT_NEUTRAL');
 });
 it('keeps two salaries separate, consumes purchases and carries both shares through a branch',()=>{
  const es=[entry('salary1','a','10000','2090-01-01',{kind:'business_income'}),entry('purchase','a','-3000','2090-01-02',{transferLike:false}),entry('salary2','a','10000','2090-01-03',{kind:'business_income'}),entry('out','a','-12000','2090-01-04'),entry('in','b','12000','2090-01-04'),entry('out2','b','-9000','2090-02-01'),entry('in2','c','9000','2090-02-01')];
  const rs=[route('one','out','in'),route('two','out2','in2')],full=buildWaveLineage(es,accounts,rs,range),feb=buildWaveLineage(es,accounts,rs,{from:'2090-02-01',to:'2090-02-28'});
  expect(full.roots.filter(r=>r.kind==='salary')).toHaveLength(2);
  expect(full.allocations.in).toEqual([{rootId:'root:salary1',minor:'7000'},{rootId:'root:salary2',minor:'5000'}]);
  expect(full.allocations.in2).toEqual([{rootId:'root:salary1',minor:'7000'},{rootId:'root:salary2',minor:'2000'}]);
  expect(feb.allocations).toEqual(full.allocations);
  expect(feb.totals.sentEurMinor).toBe('9000');expect(feb.totals.receivedEurMinor).toBe('9000');
  expect(feb.links.find(l=>l.routeId==='one')!.inPeriod).toBe(false);
  expect(feb.roots.map(r=>r.id)).toEqual(full.roots.map(r=>r.id));
  expect(full.links.some(l=>l.entryIds.includes('purchase'))).toBe(false);
 });
 it('uses native FIFO after conversion and conserves exact destination rounding',()=>{
  const es=[entry('s1','a','2','2090-01-01',{kind:'business_income'}),entry('s2','a','1','2090-01-02',{kind:'business_income'}),entry('d','a','-3','2090-01-03'),entry('c','b','100','2090-01-03',{currency:'USD',reportMinor:'91'})];
  const f=buildWaveLineage(es,accounts,[route('fx','d','c')],range);
  expect(f.allocations.c).toEqual([{rootId:'root:s1',minor:'67'},{rootId:'root:s2',minor:'33'}]);
  expect(f.links[0]!.allocations.reduce((n,a)=>n+BigInt(a.eurMinor!),0n)).toBe(91n);
  expect(allocateMinor(9007199254740993n,[{id:'a',minor:2n},{id:'b',minor:1n}]).reduce((n,a)=>n+a.minor,0n)).toBe(9007199254740993n);
 });
 it('preserves credit-before-compensation dates while resolving descendants',()=>{
  const es=[entry('salary','a','10000','2090-01-01',{kind:'business_income'}),entry('advance','b','10000','2090-01-02'),entry('spend','b','-2000','2090-01-03',{transferLike:false}),entry('compensation','a','-10000','2090-01-06')];
  const f=buildWaveLineage(es,accounts,[{...route('exchange','compensation','advance'),evidence:'owner_exchange'}],range);
  expect(f.allocations.spend).toEqual([{rootId:'root:salary',minor:'2000'}]);expect(f.links[0]).toMatchObject({date:'2090-01-06',toDate:'2090-01-02',advance:true});
 });
 it('does not let a hypothesis consume or invent funding, and isolates undated entries',()=>{
  const es=[entry('d','a','-100','2090-01-01'),entry('c','b','100','2090-01-02'),entry('pending','a','999','2090-01-01',{date:null,pending:true})];
  const f=buildWaveLineage(es,accounts,[{...route('maybe','d','c'),status:'hypothesis'}],range);
  expect(f.allocations.c).toEqual([{rootId:'root:c',minor:'100'}]);expect(f.allocations.pending).toBeUndefined();expect(f.coverage.fundingGaps).toBe(1);expect(f.coverage.undated).toBe(1);
 });
 it('aggregates exact member edges, charges an included fee once and retains opening provenance',()=>{
  const es=[entry('d1','a','-102','2090-01-02'),entry('c1','b','100','2090-01-02'),entry('d2','a','-50','2090-02-02'),entry('c2','b','50','2090-02-02')];
  const f=buildWaveLineage(es,accounts,[{...route('one','d1','c1'),costs:[{method:'explicit_statement_fee',minor:'2',currency:'EUR'}]},route('two','d2','c2')],range,[{accountId:'a',date:'2090-01-01',minor:'152',source:'statement'}]);
  expect(f.routes).toHaveLength(1);expect(f.routes[0]).toMatchObject({eurMinor:'150',entryIds:['d1','c1','d2','c2']});expect(f.totals).toMatchObject({sentEurMinor:'152',receivedEurMinor:'150',explicitFees:[{currency:'EUR',minor:'2'}]});expect(f.roots[0]!.kind).toBe('opening');
 });
 it('handles round trips without duplicating roots and keeps loan repayment distinct',()=>{
  const es=[entry('salary','a','100','2090-01-01',{kind:'business_income'}),entry('d1','a','-100','2090-01-02'),entry('c1','b','100','2090-01-02'),entry('d2','b','-100','2090-01-03'),entry('c2','a','100','2090-01-03'),entry('loan','a','50','2090-01-04',{purpose:'loan_return'})];
  const f=buildWaveLineage(es,accounts,[route('one','d1','c1'),route('two','d2','c2')],range);
  expect(f.allocations.c2).toEqual([{rootId:'root:salary',minor:'100'}]);expect(f.roots.filter(r=>r.kind==='salary')).toHaveLength(1);expect(f.roots.find(r=>r.id==='root:loan')!.kind).toBe('loan_return');expect(f.totals.sourceEurMinor).toBe('100');
 });
});

it('attributes a separately posted fee to its actual month only',()=>{
 const es=[entry('d','a','-100','2090-01-31'),entry('c','b','100','2090-02-01'),entry('fee','a','-2','2090-02-01',{kind:'explicit_fee',legKind:'explicit_fee'})],rs=[{...route('r','d','c','fee'),costs:[{method:'explicit_statement_fee',minor:'2',currency:'EUR'}]}];
 expect(buildWaveLineage(es,accounts,rs,{from:'2090-01-01',to:'2090-01-31'}).totals.explicitFees).toEqual([]);
 expect(buildWaveLineage(es,accounts,rs,{from:'2090-02-01',to:'2090-02-28'}).totals.explicitFees).toEqual([{currency:'EUR',minor:'2'}]);
});

it('discloses a statement fee even while the counterpart is missing',()=>{
 const f=buildWaveLineage([entry('d','a','-105','2090-01-01',{explicitFee:{minor:'5',currency:'EUR'}})],accounts,[],range);
 expect(f.totals.explicitFees).toEqual([{currency:'EUR',minor:'5'}]);expect(f.links[0]!.costs[0]).toMatchObject({method:'explicit_statement_fee',minor:'5'});expect(f.allocations.d![0]!.minor).toBe('105');
});

it('uses the existing destination node without inventing a deposit or double-counting its fee',()=>{
 const broker={id:'broker',name:'SYNTHETIC broker',provider:'ibkr',currency:'USD',scope:'PERSONAL',type:'brokerage'} satisfies WaveAccount;
 for(const provenance of ['statement_payee','confirmed_payee_history']){
  const es=[entry('salary','a','10000','2090-01-01',{kind:'business_income'}),entry('send','a','-6025','2090-01-02',{counterpartyProvider:'ibkr',provenance,explicitFee:{minor:'25',currency:'EUR'}})];
  const f=buildWaveLineage(es,[...accounts,broker],[],range);
  expect(f.links.find(l=>l.entryIds.includes('send'))).toMatchObject({from:'a',to:'broker',status:provenance==='statement_payee'?'statement_destination':'historical_destination',eurMinor:'6000',allocations:[{rootId:'root:salary',eurMinor:'6000'}],costs:[{method:'explicit_statement_fee',minor:'25',currency:'EUR'}]});
  expect(f.links.some(l=>l.from==='broker')).toBe(false);
 }
});

it('keeps account adjustments out of waves and still counts the actual fee debit',()=>{
 const es=[entry('salary','a','1000','2090-01-01',{kind:'business_income'}),entry('interest','a','2','2090-01-02',{presentation:'account_detail',purpose:'account_adjustment',creditKind:'income'}),entry('account-fee','a','-10','2090-01-03',{presentation:'account_detail',transferLike:false,kind:'explicit_fee',explicitFee:{minor:'10',currency:'EUR'}})];
 const f=buildWaveLineage(es,accounts,[],range);
 expect(f.links).toHaveLength(1);expect(f.roots.find(r=>r.id==='root:interest')?.kind).toBe('adjustment');expect(f.totals.sourceEurMinor).toBe('1000');expect(f.totals.explicitFees).toEqual([{currency:'EUR',minor:'10'}]);expect(f.allocations['account-fee']).toEqual([{rootId:'root:salary',minor:'10'}]);
});
