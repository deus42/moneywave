import {expect,it} from 'vitest';
import {reconstructCash} from '@/server/workspace/wave-cash-reconstruction';
import {buildWaveLineage} from '@/server/workspace/wave-lineage';
import type {EstimatedCashLineage} from '@/server/workspace/wave-cash-estimates';
import type {CashExplanation,WaveAccount,WaveEntry} from '@/server/workspace/waves';

function fixture(){
 const accounts:WaveAccount[]=[{id:'bank',name:'SYNTHETIC bank',provider:'erste',type:'bank',scope:'PERSONAL',currency:'EUR'},{id:'cash',name:'SYNTHETIC cash',provider:'cash',type:'cash',scope:'PERSONAL',currency:'EUR'}];
 const e=(id:string,amount:string,date:string,groupId:string|null=null,accountId='bank'):WaveEntry=>({id,accountId,amountMinor:amount,currency:'EUR',reportMinor:amount,direction:BigInt(amount)<0n?'debit':'credit',date,description:'SYNTHETIC evidence',kind:'transfer',groupId,groupStatus:groupId?'confirmed':null,evidence:groupId?'statement':null,legKind:null,sources:[],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:true});
 const entries:WaveEntry[]=[{...e('purchase','-77700','2099-04-26'),purpose:'cash_fx',declaredDestination:'cash',provenance:'owner_confirmed',intermediary:'SYNTHETIC courier'},
  {...e('deposit-a','12400','2099-05-03','group-a'),cashSignal:'deposit'},e('cash-a','-12400','2099-05-03','group-a','cash'),
  {...e('deposit-b','9000','2099-05-15','group-b'),cashSignal:'deposit'},e('cash-b','-9000','2099-05-15','group-b','cash')];
 const estimated:EstimatedCashLineage={flow:buildWaveLineage([],accounts,[],{from:'2099-01-01',to:'2099-12-31'}),entries:[],routes:[],coverage:[],missing:[],estimates:[{entryId:'purchase',receiptId:'estimated-cash:purchase',accountId:'cash',currency:'EUR',minor:'77700',conditionalDate:'2099-04-26',provenance:'reference_fx_estimate'}]};
 const observation=(id:string,from:string|null,to:string,residualMinor:string|null):CashExplanation=>({id,accountId:'cash',name:'SYNTHETIC cash',currency:'EUR',from,to,residualMinor,observations:[],startMinor:null,endMinor:null,changeMinor:null,recordedMinor:'0',expensesMinor:'0',entryIds:[],conflict:false,spansMonths:false,suggestions:[],candidatesTruncated:false});
 const observations=[observation('anchor',null,'2099-03-31',null),observation('april','2099-04-01','2099-04-30','70000'),observation('may','2099-05-01','2099-05-31','-21400')];
 const policy={reconstruction:{method:'reference_fx_owner_origins_v1',confirmedOn:'2099-06-01',origins:[{sourceEntryIds:['purchase'],depositEntryIds:['deposit-a','deposit-b']}]}};
 const run=()=>reconstructCash(entries,accounts,estimated,observations,policy)!;
 return {entries,accounts,estimated,observations,policy,run};
}
it('keeps owner links separate from conditional receipts and canonical FIFO, including crossing-month uncertainty',()=>{
 const x=fixture(),before=structuredClone({...x,run:undefined}),r=x.run();
 expect({...x,run:undefined}).toEqual(before);
 expect(r.origins[0]).toMatchObject({depositMinor:'21400',estimatedSourceMinor:'77700',estimatedRemainderMinor:'56300',pooled:false,provenance:'owner_confirmed'});
 expect(r.receipts[0]).toMatchObject({window:{from:'2099-04-26',to:'2099-05-03'},linkedDepositMinor:'21400',estimatedMinor:'77700'});
 expect(r.observations).toEqual([{observationId:'anchor',estimatedInMinor:'0',conditionalResidualMinor:null,timingUncertain:false},{observationId:'april',estimatedInMinor:'77700',conditionalResidualMinor:'-7700',timingUncertain:true},{observationId:'may',estimatedInMinor:'0',conditionalResidualMinor:'-21400',timingUncertain:true}]);
});
it('preserves a pooled origin without allocating a deposit or lower bound to either source',()=>{
 const x=fixture();x.entries.push({...x.entries[0]!,id:'purchase-b',date:'2099-04-27'});
 x.estimated.estimates.push({...x.estimated.estimates[0]!,entryId:'purchase-b',receiptId:'estimated-cash:purchase-b',conditionalDate:'2099-04-27',minor:'12300'});
 x.policy.reconstruction.origins[0]!.sourceEntryIds.push('purchase-b');
 const r=x.run();expect(r.origins[0]).toMatchObject({pooled:true,estimatedSourceMinor:'90000',depositMinor:'21400'});
 expect(r.receipts.every(e=>e.linkedDepositMinor===null&&e.pooled&&e.window.to==='2099-05-15')).toBe(true);
});
it('preserves absent rates, open-ended windows, conflicting anchors and an estimate shortfall',()=>{
 const x=fixture();x.estimated.estimates[0]!.minor='21000';
 expect(x.run().origins[0]!.estimatedRemainderMinor).toBe('-400');
 x.observations[1]!.conflict=true;expect(x.run().observations[1]!.conditionalResidualMinor).toBeNull();
 x.policy.reconstruction.origins=[];expect(x.run().receipts[0]).toMatchObject({window:{from:'2099-04-26',to:null},linkedDepositMinor:null});
 const y=fixture();y.estimated.estimates=[];const missing=y.run();
 expect(missing.origins[0]).toMatchObject({estimatedSourceMinor:null,estimatedRemainderMinor:null});expect(missing.receipts).toEqual([]);
});
it('rejects duplicate use, absent IDs, a wrong cash counterpart and a source after its deposit',()=>{
 const changes=[(x:ReturnType<typeof fixture>)=>x.policy.reconstruction.origins.push(x.policy.reconstruction.origins[0]!),
  (x:ReturnType<typeof fixture>)=>{x.policy.reconstruction.origins[0]!.sourceEntryIds=['missing'];},
  (x:ReturnType<typeof fixture>)=>{x.entries[2]!.amountMinor='-12401';},
  (x:ReturnType<typeof fixture>)=>{x.entries[0]!.date='2099-05-04';},
  (x:ReturnType<typeof fixture>)=>{x.entries[0]!.sourceConflict=true;}];
 for(const change of changes){const x=fixture();change(x);expect(x.run).toThrow('CASH_RECONSTRUCTION_EVIDENCE_CONFLICT');}
});
it('uses integer arithmetic beyond the floating-point limit and requires explicit opt-in',()=>{
 const x=fixture();x.estimated.estimates[0]!.minor='9007199254740993';
 expect(x.run().origins[0]!.estimatedRemainderMinor).toBe('9007199254719593');
 expect(reconstructCash(x.entries,x.accounts,x.estimated,x.observations,{})).toBeUndefined();
});
it('uses the inclusive CashExplanation interval and counts a boundary-day receipt once',()=>{
 const x=fixture();
 for(const [date,april,may] of [['2099-04-01','77700','0'],['2099-04-30','77700','0'],['2099-05-01','0','77700']]){
  x.entries[0]!.date=date!;x.estimated.estimates[0]!.conditionalDate=date!;
  const r=x.run();expect(r.observations[1]!.estimatedInMinor).toBe(april);expect(r.observations[2]!.estimatedInMinor).toBe(may);
 }
});
