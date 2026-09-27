import {expect,it} from 'vitest';
import {estimateCashLineage} from '@/server/workspace/wave-cash-estimates';
import {buildWaveLineage} from '@/server/workspace/wave-lineage';
import type {WaveAccount,WaveEntry,WaveRoute} from '@/server/workspace/waves';

const range={from:'2099-02-01',to:'2099-02-28'};
function fixture(){
 const accounts:WaveAccount[]=[{id:'fop',name:'Synthetic FOP',provider:'privatbank',currency:'UAH',type:'bank',scope:'SOLE_PROPRIETOR'},{id:'cash',name:'Synthetic Cash',provider:'cash',currency:'EUR',type:'cash',scope:'PERSONAL'},{id:'bank',name:'Synthetic Bank',provider:'erste',currency:'EUR',type:'bank',scope:'PERSONAL'},{id:'next',name:'Synthetic Next',provider:'wise',currency:'EUR',type:'bank',scope:'PERSONAL'}];
 const e=(id:string,accountId:string,amountMinor:string,date:string,groupId:string|null=null):WaveEntry=>({id,accountId,amountMinor,currency:accountId==='fop'?'UAH':'EUR',reportMinor:accountId==='fop'?(BigInt(amountMinor)/50n).toString():amountMinor,direction:BigInt(amountMinor)<0n?'debit':'credit',date,occurredAt:date+'T12:00:00',kind:BigInt(amountMinor)<0n?'transfer_out':'transfer_in',description:'SYNTHETIC MOVEMENT',groupId,groupStatus:groupId?'confirmed':null,evidence:groupId?'statement':null,legKind:null,sources:[],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:true});
 const entries=[{...e('salary','fop','100000','2099-02-01'),kind:'business_income',origin:'Synthetic Employer'}, {...e('exchange','fop','-100000','2099-02-02'),purpose:'cash_fx',intermediary:'Synthetic Helper',provenance:'owner_confirmed',declaredDestination:'cash' as const},e('deposit-out','cash','-2000','2099-02-03','deposit'),e('deposit-in','bank','2000','2099-02-03','deposit'),e('next-out','bank','-1000','2099-02-04','next'),e('next-in','next','1000','2099-02-04','next')];
 const route=(id:string,entryIds:string[]):WaveRoute=>({id,status:'confirmed',entryIds,evidence:'statement',via:null,reasons:[],days:0,differenceMinor:null,comparisonCurrency:null,estimated:false,costs:[],fx:null});
 const routes=[route('deposit',['deposit-out','deposit-in']),route('next',['next-out','next-in'])];
 const canonical=buildWaveLineage(entries,accounts,routes,range),quotes=[{currency:'UAH',date:'2099-02-02',publicationDate:'2099-02-02',rate:'0.02',source:'SYNTHETIC'}];
 return {entries,accounts,routes,canonical,quotes};
}
it('carries estimated portions through downstream accounts without altering canonical money or root identities',()=>{
 const x=fixture(),before=structuredClone(x),p=estimateCashLineage(x.entries,x.accounts,x.routes,x.canonical,range,[],x.quotes,{estimatedLineage:true})!;
 expect(x).toEqual(before);expect(x.canonical.coverage.fundingGaps).toBe(1);expect(p.flow.coverage.fundingGaps).toBe(0);
 expect(p.estimates[0]).toMatchObject({minor:'2000',conditionalDate:'2099-02-02',publicationDate:'2099-02-02',provenance:'reference_fx_estimate'});
 expect(p.flow.allocations['next-in']).toEqual([{rootId:'root:salary',minor:'1000',estimatedMinor:'1000'}]);
 expect(p.flow.links.filter(l=>['deposit','next'].includes(l.routeId)).every(l=>l.status==='owner_estimate')).toBe(true);
 expect(p.flow.roots.filter(r=>r.kind==='salary')).toHaveLength(1);expect(p.flow.totals).toEqual(x.canonical.totals);
 for(const e of x.entries)expect(p.flow.allocations[e.id]!.reduce((n,a)=>n+BigInt(a.minor),0n)).toBe(BigInt(e.amountMinor)<0n?-BigInt(e.amountMinor):BigInt(e.amountMinor));
 expect(p.routes[0]!.costs).toEqual([]);
});
it('prefers an exact-entry owner estimate and retains uncovered remainder as a gap',()=>{
 const x=fixture(),p=estimateCashLineage(x.entries,x.accounts,x.routes,x.canonical,range,[],x.quotes,{estimatedLineage:true,estimatedProceeds:{exchange:{minor:'900',currency:'EUR',provenance:'owner_estimate'}}})!;
 expect(p.estimates[0]).toMatchObject({minor:'900',provenance:'owner_estimate'});expect(p.estimates[0]!.rate).toBeUndefined();
 expect(p.coverage[0]).toMatchObject({canonicalGapMinor:'2000',estimatedMinor:'900',remainingGapMinor:'1100'});
 expect(p.flow.links.find(l=>l.routeId==='deposit')?.status).toBe('owner_estimate');
});
it('does not fill missing or stale rates and requires explicit estimate authorization',()=>{
 const x=fixture();expect(estimateCashLineage(x.entries,x.accounts,x.routes,x.canonical,range,[],x.quotes,{})).toBeUndefined();
 for(const quotes of [[],[{...x.quotes[0]!,date:'2099-01-01',publicationDate:'2099-01-01'}]]){
  const p=estimateCashLineage(x.entries,x.accounts,x.routes,x.canonical,range,[],quotes,{estimatedLineage:true})!;
  expect(p.estimates).toEqual([]);expect(p.entries).toEqual([]);expect(p.flow).toBe(x.canonical);expect(p.missing).toEqual([{entryId:'exchange',reason:'cash_estimate_rate_missing'}]);
 }
});
it('keeps full-history estimated allocations identical when the calendar changes',()=>{
 const x=fixture(),policy={estimatedLineage:true},a=estimateCashLineage(x.entries,x.accounts,x.routes,x.canonical,range,[],x.quotes,policy)!;
 const b=estimateCashLineage(x.entries,x.accounts,x.routes,x.canonical,{from:'2099-02-04',to:'2099-02-04'},[],x.quotes,policy)!;
 expect(b.flow.allocations).toEqual(a.flow.allocations);
});
