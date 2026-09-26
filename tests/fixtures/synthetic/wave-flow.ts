import {buildWaveLineage} from '../../../src/server/workspace/wave-lineage';
import type {WaveAccount,WaveEntry,WaveRoute,WavesView} from '../../../src/server/workspace/waves';
export function syntheticFlow():WavesView{
 const accounts:WaveAccount[]=['a','b','c'].map((id,i)=>({id,name:`SYNTHETIC ACCOUNT ${i+1}`,provider:['privatbank','wise','erste'][i]!,currency:'EUR',scope:i?'PERSONAL':'SOLE_PROPRIETOR',type:'bank'}));
 const e=(id:string,accountId:string,n:number,date:string,kind='transfer_in'):WaveEntry=>({id,accountId,date,occurredAt:date+'T12:00:00',amountMinor:String(n),currency:'EUR',reportMinor:String(n),direction:n<0?'debit':'credit',kind,description:'SYNTHETIC transfer',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[{parser:'SYNTHETIC',row:1}],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:date.startsWith('2090-02')});
 const entries=[e('pay1','a',12000,'2090-01-03','business_income'),e('pay2','a',8000,'2090-01-17','business_income'),e('d1','a',-15000,'2090-02-01'),e('c1','b',15000,'2090-02-02'),e('d2','b',-6000,'2090-02-08'),e('c2','c',6000,'2090-02-08'),e('d3','c',-2000,'2090-03-01'),e('c3','a',2000,'2090-03-01')];
 const r=(id:string,entryIds:string[]):WaveRoute=>({id,status:'confirmed',entryIds,evidence:'synthetic',via:null,reasons:[],days:0,differenceMinor:'0',comparisonCurrency:'EUR',estimated:false,costs:[],fx:null});
 const routes=[r('first',['d1','c1']),r('second',['d2','c2']),r('return',['d3','c3'])],range={from:'2090-02-01',to:'2090-02-28'};
 return {accounts,entries,routes,range,flow:buildWaveLineage(entries,accounts,routes,range),cash:[],counts:{credits:2,confirmed:2,unlinked:0,hypotheses:0,undated:0,omittedCandidates:0}};
}
