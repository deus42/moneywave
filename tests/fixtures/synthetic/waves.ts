import {groupWaveRoutes} from '../../../src/server/workspace/wave-groups';
import type {WaveEntry,WaveRoute,WavesView} from '../../../src/server/workspace/waves';

/** Deliberately synthetic UI evidence, never derived from personal records. */
export function syntheticWaves():WavesView {
 const accounts=[{id:'synthetic-privat',name:'SYNTHETIC card A',provider:'privatbank',currency:'EUR',type:'card',scope:'PERSONAL'},{id:'synthetic-revolut',name:'SYNTHETIC card B',provider:'revolut',currency:'EUR',type:'card',scope:'PERSONAL'},{id:'synthetic-cash',name:'SYNTHETIC cash',provider:'cash',currency:'EUR',type:'cash',scope:'PERSONAL'}];
 const entry=(id:string,accountId:string,amountMinor:string,extra:Partial<WaveEntry>={}):WaveEntry=>({id,accountId,amountMinor,currency:'EUR',reportMinor:amountMinor,direction:BigInt(amountMinor)<0n?'debit':'credit',date:'2090-02-10',kind:'transfer_in',description:'SYNTHETIC transfer',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[{parser:'synthetic',row:1}],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:true,...extra});
 const route=(id:string,status:WaveRoute['status'],entryIds:string[],extra:Partial<WaveRoute>={}):WaveRoute=>({id,status,entryIds,evidence:null,via:null,reasons:[],days:null,differenceMinor:null,comparisonCurrency:null,estimated:false,costs:[],fx:null,...extra});
 const entries=[entry('synthetic-out','synthetic-privat','-80000',{date:'2090-01-31',groupId:'synthetic-group'}),entry('synthetic-in','synthetic-revolut','80000',{date:'2090-02-01',groupId:'synthetic-group'}),entry('synthetic-source','synthetic-privat','-50000',{description:'SYNTHETIC transfer to PERSON DEMO'}),entry('synthetic-credit','synthetic-revolut','50000',{description:'SYNTHETIC transfer from PERSON DEMO <script>alert(1)</script>'}),entry('synthetic-large','synthetic-revolut','9007199254740993',{description:'SYNTHETIC exact integer'}),entry('pending:synthetic-undated','synthetic-privat','1000',{date:null,pending:true,transferLike:false,reportMinor:null})];
 const routes=[route('synthetic-group','confirmed',['synthetic-out','synthetic-in'],{evidence:'exact_amount'}),route('synthetic-hypothesis','hypothesis',['synthetic-source','synthetic-credit'],{via:'third_party',reasons:['same_native_amount','near_dates','shared_description'],days:0,differenceMinor:'0',comparisonCurrency:'EUR'})];
 for(let i=0;i<62;i++)entries.push(entry(`synthetic-income-${i}`,'synthetic-privat','100',{kind:'business_income',transferLike:false,description:`SYNTHETIC income ${i}`}));
 for(const e of entries.filter(e=>!e.groupId))routes.push(route(`entry:${e.id}`,'unlinked',[e.id]));
 const obs=(period:string,amountMinor:string)=>({accountId:'synthetic-cash',seriesId:'synthetic-series',name:'SYNTHETIC cash',currency:'EUR',period,amountMinor,conflicting:false,sources:[{sheet:'SYNTHETIC',address:'B2'}]});
 return {range:{from:'2090-01-01',to:'2090-03-05'},accounts,entries,routes,cash:[{id:'synthetic-cash-month',accountId:'synthetic-cash',name:'SYNTHETIC cash',currency:'EUR',from:'2090-02-01',to:'2090-02-28',observations:[obs('2090-01','100000'),obs('2090-02','150000')],startMinor:'100000',endMinor:'150000',changeMinor:'50000',recordedMinor:'0',expensesMinor:'0',residualMinor:'50000',entryIds:[],conflict:false,spansMonths:false,suggestions:[{entryIds:['synthetic-source'],amountMinor:'50000',differenceMinor:'0',estimated:false}],candidatesTruncated:false}],counts:{credits:65,confirmed:1,unlinked:66,hypotheses:1,undated:1,omittedCandidates:0}};
}

/** Same synthetic ledger with a close pair of transfers for grouped-wave browser acceptance. */
export function syntheticGroupedWaves():WavesView {
 const data=syntheticWaves();
 data.routes.find(r=>r.id==='synthetic-hypothesis')!.suggested=true;
 for(const id of ['synthetic-source','synthetic-credit'])data.entries.find(e=>e.id===id)!.date='2090-02-02';
 data.waves=groupWaveRoutes(data.routes,data.entries);
 return data;
}

/** A synthetic account chain, reverse direction and split for visual acceptance. */
export function syntheticVisualWaves():WavesView {
 const data=syntheticGroupedWaves();
 data.accounts.push({id:'synthetic-privat-second',name:'SYNTHETIC second account with a deliberately long <label>',provider:'privatbank',currency:'EUR',type:'card',scope:'PERSONAL'});
 const add=(id:string,legs:[string,string][],date:string)=>{
  const entryIds=legs.map(([accountId,amountMinor],i)=>{
   const entryId=`${id}-${i}`;
   data.entries.push({...data.entries[0]!,id:entryId,accountId,amountMinor,reportMinor:amountMinor,direction:BigInt(amountMinor)<0n?'debit':'credit',date,groupId:id,description:'SYNTHETIC visual transfer'});
   return entryId;
  });
  data.routes.push({...data.routes[0]!,id,entryIds});
 };
 add('synthetic-to-cash',[['synthetic-revolut','-20000'],['synthetic-cash','20000']],'2090-02-02');
 add('synthetic-return',[['synthetic-cash','-10000'],['synthetic-privat','10000']],'2090-02-03');
 add('synthetic-split',[['synthetic-privat','-20000'],['synthetic-privat-second','-40000'],['synthetic-revolut','60000']],'2090-02-03');
 data.counts.credits+=3;data.counts.confirmed+=3;
 data.waves=groupWaveRoutes(data.routes,data.entries);
 return data;
}

/** Two arrivals join one actual account, then branch to cash and a second bank. */
export function syntheticBranchWaves():WavesView {
 const data=syntheticGroupedWaves();
 data.accounts.push({id:'synthetic-wise',name:'SYNTHETIC destination',provider:'wise',currency:'EUR',type:'card',scope:'PERSONAL'});
 for(const [id,target,amount] of [['synthetic-cash-branch','synthetic-cash','30000'],['synthetic-wise-branch','synthetic-wise','100000']]){
  const entryIds=[`${id}-out`,`${id}-in`];
  data.entries.push({...data.entries[0]!,id:entryIds[0]!,accountId:'synthetic-revolut',amountMinor:`-${amount}`,reportMinor:`-${amount}`,date:'2090-02-03',groupId:id!}, {...data.entries[1]!,id:entryIds[1]!,accountId:target!,amountMinor:amount!,reportMinor:amount!,date:'2090-02-03',groupId:id!});
  data.routes.push({...data.routes[0]!,id:id!,entryIds});
 }
 data.counts.credits+=2;data.counts.confirmed+=2;
 data.waves=groupWaveRoutes(data.routes,data.entries);
 return data;
}

/** End-to-end synthetic funding, missing debit, branch, unknown destination and later continuation. */
export function syntheticCompleteWaves():WavesView {
 const data=syntheticBranchWaves();
 data.accounts.push({id:'synthetic-business-usd',name:'SYNTHETIC business USD',provider:'privatbank',currency:'USD',type:'current',scope:'SOLE_PROPRIETOR'});
 const add=(id:string,accountId:string,amountMinor:string,date:string,currency:string,kind:string)=>{
  const e:WaveEntry={...data.entries[0]!,id,accountId,amountMinor,date,currency,reportMinor:null,direction:BigInt(amountMinor)<0n?'debit':'credit',kind,creditKind:kind==='business_income'?'income':null,groupId:null,description:'SYNTHETIC complete path'};data.entries.push(e);return e;
 };
 add('synthetic-funding','synthetic-business-usd','100000','2090-01-25','USD','business_income');
 add('synthetic-fx-receipt','synthetic-privat','80000','2090-01-30','EUR','fx_buy');
 add('synthetic-unknown-out','synthetic-cash','-10000','2090-02-05','EUR','unlinked_transfer_out');
 data.routes.push({...data.routes[0]!,id:'entry:synthetic-funding',status:'unlinked',entryIds:['synthetic-funding'],evidence:null}, {...data.routes[0]!,id:'synthetic-provider-fx',entryIds:['synthetic-fx-receipt'],evidence:'provider_fx_description',fx:{soldMinor:'100000',soldCurrency:'USD',receivedMinor:'80000',receivedCurrency:'EUR'},sourceCandidates:[{accountId:'synthetic-business-usd',entryIds:['synthetic-funding'],days:5}]}, {...data.routes[0]!,id:'entry:synthetic-unknown-out',status:'unlinked',entryIds:['synthetic-unknown-out'],evidence:null});
 add('synthetic-later-out','synthetic-wise','-20000','2090-03-05','EUR','transfer_out');
 add('synthetic-later-in','synthetic-cash','20000','2090-03-05','EUR','transfer_in');
 data.routes.push({...data.routes[0]!,id:'synthetic-later',entryIds:['synthetic-later-out','synthetic-later-in']});
 data.counts.credits+=3;data.counts.confirmed+=2;data.counts.unlinked+=2;
 data.waves=groupWaveRoutes(data.routes,data.entries);
 return data;
}
