import {describe,expect,it} from 'vitest';
import {groupWaveRoutes} from '@/server/workspace/wave-groups';
import type {WaveEntry,WaveRoute} from '@/server/workspace/waves';
const entry=(id:string,accountId:string,amountMinor:string,date:string,currency='EUR'):WaveEntry=>({id,accountId,amountMinor,currency,reportMinor:null,direction:BigInt(amountMinor)<0n?'debit':'credit',date,kind:'transfer_in',description:'SYNTHETIC transfer',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:true});
const movement=(id:string,from:string,to:string,date:string,currency='EUR')=>{
 const entries=[entry(id+'-out',from,'-1000',date,currency),entry(id+'-in',to,'1000',date,currency)];
 const route:WaveRoute={id,status:'confirmed',entryIds:entries.map(e=>e.id),evidence:'synthetic',via:null,reasons:[],days:null,differenceMinor:null,comparisonCurrency:null,estimated:false,costs:[],fx:null};
 return {entries,route};
};
const grouped=(items:ReturnType<typeof movement>[])=>groupWaveRoutes(items.map(i=>i.route),items.flatMap(i=>i.entries));
describe('complete account-activity waves',()=>{
 it('groups repeated transfers and retains every route and entry once without a double-counted amount',()=>{
  const r=grouped([movement('one','a','b','2090-01-10'),movement('two','a','b','2090-01-12')]);
  expect(r).toHaveLength(1);expect(r[0]).toMatchObject({routeIds:['one','two'],from:'2090-01-10',to:'2090-01-12'});expect(r[0]?.entryIds).toHaveLength(4);expect(r[0]).not.toHaveProperty('amountMinor');
 });
 it('groups consecutive steps through the actual intermediate account, preserving each separate transfer',()=>{
  const items=[movement('first','a','b','2090-01-10'),movement('second','b','c','2090-01-11')];items[1]!.entries[0]!.amountMinor='-700';items[1]!.entries[1]!.amountMinor='700';
  expect(grouped(items)[0]?.routeIds).toEqual(['first','second']);expect(items[1]?.entries[0]?.amountMinor).toBe('-700');
 });
 it('does not connect unrelated identities, incompatible currencies or a debit preceding the supposed receipt',()=>{
  expect(grouped([movement('one','a','b','2090-01-10'),movement('two','x','y','2090-01-10')])).toHaveLength(2);
  expect(grouped([movement('one','a','b','2090-01-10'),movement('two','b','c','2090-01-10','USD')])).toHaveLength(2);
  expect(grouped([movement('one','a','b','2090-01-11'),movement('two','b','c','2090-01-10')])).toHaveLength(2);
 });
 it('retains a transitive activity wave beyond three days deterministically',()=>{
  const items=[movement('one','a','b','2090-01-10'),movement('two','a','b','2090-01-12'),movement('three','a','b','2090-01-14')],r=grouped(items);
  expect(r.map(w=>w.routeIds.length)).toEqual([3]);expect(grouped([...items].reverse())).toEqual(r);expect(new Set(r.flatMap(w=>w.routeIds)).size).toBe(3);
 });
 it('keeps routes with long intrinsic date spans and conflicting source evidence standalone',()=>{
  const one=movement('one','a','b','2090-01-10'),two=movement('two','b','c','2090-01-12');one.entries[1]!.date='2090-01-14';expect(grouped([one,two])).toHaveLength(2);
  one.entries[1]!.date='2090-01-10';one.entries[1]!.sourceConflict=true;expect(grouped([one,two])).toHaveLength(2);
 });
 it('groups only selected hypotheses, excluding their standalone duplicates and competing alternatives',()=>{
  const one=movement('one','a','b','2090-01-10'),two=movement('two','b','c','2090-01-11');two.route.status='hypothesis';two.route.suggested=true;
  const duplicate={...two.route,id:'standalone',status:'unlinked' as const,suggested:false,entryIds:[two.entries[1]!.id]},alternative={...two.route,id:'alternative',suggested:false};
  const r=groupWaveRoutes([one.route,two.route,duplicate,alternative],[...one.entries,...two.entries]);expect(r).toHaveLength(1);expect(r[0]?.routeIds).toEqual(['one','two']);expect(r[0]?.entryIds).toHaveLength(4);
 });
 it('does not join two arrivals without a departure, and excludes pending records',()=>{
  const one=movement('one','a','b','2090-01-10'),income=movement('income','a','b','2090-01-10');income.route.status='unlinked';income.route.entryIds=[income.entries[1]!.id];income.entries[1]!.kind='business_income';
  expect(grouped([one,income])).toHaveLength(2);income.entries[1]!.pending=true;expect(grouped([one,income])).toHaveLength(1);
 });
 it('connects income, exchange and branching withdrawals over several weeks without allocating the income',()=>{
  const income=movement('income','external','business','2090-01-01');income.route.status='unlinked';income.route.entryIds=[income.entries[1]!.id];income.entries[1]!.kind='business_income';
  const fx=movement('exchange','business','personal','2090-01-10'),first=movement('foreign','personal','foreign','2090-01-20'),second=movement('cash','personal','cash','2090-01-22');
  const items=[income,fx,first,second],before=structuredClone(items),waves=grouped(items);
  expect(waves).toHaveLength(1);expect(waves[0]?.routeIds).toEqual(['income','exchange','foreign','cash']);expect(waves[0]?.connections?.filter(c=>c.kind==='account_activity')).toHaveLength(3);expect(items).toEqual(before);
 });
 it('uses the known receipt of one-sided FX and keeps unknown inbound/outbound endpoints inside their activity wave',()=>{
  const fx=movement('exchange','missing','a','2090-01-01');fx.route.entryIds=[fx.entries[1]!.id];fx.route.fx={soldMinor:'900',soldCurrency:'USD',receivedMinor:'1000',receivedCurrency:'EUR'};
  const transfer=movement('onward','a','b','2090-01-08'),unknown=movement('unknown','b','missing','2090-01-10');unknown.route.status='unlinked';unknown.route.entryIds=[unknown.entries[0]!.id];
  const r=grouped([fx,transfer,unknown]);expect(r).toHaveLength(1);expect(r[0]?.entryIds).toHaveLength(4);expect(r[0]?.routeIds).toEqual(['exchange','onward','unknown']);
 });
 it('keeps distant activity in distinct waves but connects the nearest subsequent wave and all same-day alternatives',()=>{
  const items=[movement('first','a','b','2090-01-01'),movement('local','b','c','2090-01-03'),movement('later','b','d','2090-02-01'),movement('tie','b','e','2090-02-01'),movement('distant','b','f','2090-03-01')];
  const r=grouped(items),first=r.find(w=>w.routeIds.includes('first'))!;
  expect(first.routeIds).toEqual(['first','local']);expect(first.continuations?.filter(c=>c.direction==='after').map(c=>c.waveId).sort()).toEqual(['later','tie']);
  expect(r.find(w=>w.id==='later')?.continuations).toContainEqual({waveId:first.id,accountId:'b',currency:'EUR',direction:'before',days:31});
 });
 it('connects a uniquely supported possible FX source without creating or copying a ledger debit',()=>{
  const income=movement('income','external','business','2090-01-01');income.route.status='unlinked';income.route.entryIds=[income.entries[1]!.id];
  const fx=movement('fx','missing','uah','2090-01-10');fx.route.entryIds=[fx.entries[1]!.id];fx.route.sourceCandidates=[{accountId:'business',entryIds:income.route.entryIds,days:9}];
  const r=grouped([income,fx]);expect(r).toHaveLength(1);expect(r[0]?.entryIds).toHaveLength(2);expect(r[0]?.connections).toContainEqual({fromRouteId:'income',toRouteId:'fx',accountId:'business',currency:'EUR',days:9,kind:'possible_fx_source'});
  fx.route.sourceCandidates.push({accountId:'other',entryIds:[],days:1});expect(grouped([income,fx])).toHaveLength(2);
 });

});
