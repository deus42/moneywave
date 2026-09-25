import {describe,expect,it} from 'vitest';
import {attachWaveFundingCandidates} from '@/server/workspace/wave-funding';
import type {WaveEntry,WaveAccount,WaveRoute} from '@/server/workspace/waves';
const account=(id:string,currency:string):WaveAccount=>({id,currency,name:'SYNTHETIC account',provider:'synthetic',type:'current',scope:'SOLE_PROPRIETOR'});
const entry=(id:string,accountId:string,date:string,currency='USD'):WaveEntry=>({id,accountId,date,currency,amountMinor:'100000',reportMinor:null,direction:'credit',kind:'business_income',creditKind:'income',description:'SYNTHETIC income',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:false,inPeriod:true});
const fixture=()=>{
 const accounts=[account('usd','USD'),account('uah','UAH')],entries=[entry('income','usd','2090-01-01'),{...entry('receipt','uah','2090-01-10','UAH'),kind:'fx_buy',creditKind:null}];
 const routes:WaveRoute[]=[{id:'fx',status:'confirmed',entryIds:['receipt'],evidence:'provider_fx_description',via:null,reasons:[],days:null,differenceMinor:null,comparisonCurrency:null,estimated:false,costs:[],fx:{soldMinor:'20000',soldCurrency:'USD',receivedMinor:'900000',receivedCurrency:'UAH'}}];
 return {accounts,entries,routes};
};
describe('provider FX source account hypotheses',()=>{
 it('retains a possible account for a partial sale without allocating or changing income and confirmed legs',()=>{
  const {accounts,entries,routes}=fixture(),before=structuredClone(entries);attachWaveFundingCandidates(routes,entries,accounts);
  expect(routes[0]?.sourceCandidates).toEqual([{accountId:'usd',entryIds:['income'],days:9}]);expect(routes[0]?.entryIds).toEqual(['receipt']);expect(routes[0]?.status).toBe('confirmed');expect(entries).toEqual(before);
 });
 it('retains multiple possible accounts without arbitrarily selecting one',()=>{
  const {accounts,entries,routes}=fixture();accounts.push(account('usd-other','USD'));entries.push(entry('income-other','usd-other','2090-01-08'));
  attachWaveFundingCandidates(routes,entries,accounts);expect(routes[0]?.sourceCandidates).toHaveLength(2);
 });
 it('uses the latest observed income batch, keeping same-day ties, never future or stale credits',()=>{
  const {accounts,entries,routes}=fixture();entries.push(entry('new','usd','2090-01-08'),entry('same-day','usd','2090-01-08'),entry('future','usd','2090-01-11'),entry('old','usd','2089-01-01'));
  attachWaveFundingCandidates(routes,entries,accounts);expect(routes[0]?.sourceCandidates).toEqual([{accountId:'usd',entryIds:['new','same-day'],days:2}]);
 });
 it.each(['provider','scope','currency','conflict','pending','correction','stale','future'])('excludes %s evidence',reason=>{
  const {accounts,entries,routes}=fixture();
  if(reason==='provider')accounts[0]!.provider='other';if(reason==='scope')accounts[0]!.scope='PERSONAL';if(reason==='currency')accounts[0]!.currency='EUR';
  if(reason==='conflict')entries[0]!.sourceConflict=true;if(reason==='pending')entries[0]!.pending=true;if(reason==='correction')entries[0]!.creditKind=null;
  if(reason==='stale')entries[0]!.date='2089-01-01';if(reason==='future')entries[0]!.date='2090-01-11';
  attachWaveFundingCandidates(routes,entries,accounts);expect(routes[0]?.sourceCandidates).toEqual([]);
 });
 it('preserves a known debit and rejects a conflicting FX receipt',()=>{
  const {accounts,entries,routes}=fixture();entries.push({...entry('out','usd','2090-01-10'),direction:'debit',amountMinor:'-20000'});routes[0]!.entryIds.push('out');
  attachWaveFundingCandidates(routes,entries,accounts);expect(routes[0]?.sourceCandidates).toBeUndefined();routes[0]!.entryIds.pop();entries[1]!.sourceConflict=true;
  attachWaveFundingCandidates(routes,entries,accounts);expect(routes[0]?.sourceCandidates).toBeUndefined();
 });
});
