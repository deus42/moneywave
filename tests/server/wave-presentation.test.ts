import {describe,it,expect} from 'vitest';
import {projectOwnerFlowRoutes,waveGraphScope} from '@/server/workspace/wave-presentation';
import {buildWaveLineage} from '@/server/workspace/wave-lineage';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';

describe('owner routing and independent history scope',()=>{
 it('applies a pinned source without creating cash or matching an absent bank side',()=>{
  const data=syntheticFlow(),credit=data.entries.find(e=>e.id==='pay1')??data.entries.find(e=>e.direction==='credit')!;
  credit.groupId=null;const account=data.accounts.find(a=>a.id===credit.accountId)!;
  const before=data.entries.map(e=>({id:e.id,amount:e.amountMinor,date:e.date,account:e.accountId}));
  projectOwnerFlowRoutes(data.entries,data.accounts,{flowRoutes:[{entryId:credit.id,provider:account.provider,direction:'credit',origin:'SYNTHETIC previous funds',sourceRoute:['synthetic-old-bank',account.provider],purpose:'investment_contribution',missing:'SYNTHETIC missing bank statement'}]});
  expect(credit).toMatchObject({origin:'SYNTHETIC previous funds',provenance:'owner_route_and_statement',groupId:null});
  expect(data.entries.map(e=>({id:e.id,amount:e.amountMinor,date:e.date,account:e.accountId}))).toEqual(before);
  const flow=buildWaveLineage([credit],data.accounts,[],{from:'2089-01-01',to:'2099-12-31'});
  expect(flow.roots[0]).toMatchObject({kind:'investment',missing:'SYNTHETIC missing bank statement'});
  expect(flow.totals.sourceEurMinor).toBe('0');
 });
 it('rejects conflicting identities and directions instead of applying another record’s testimony',()=>{
  const data=syntheticFlow(),e=data.entries[0]!,a=data.accounts.find(a=>a.id===e.accountId)!;
  const route={entryId:e.id,provider:'wrong-provider',direction:e.direction,purpose:'investment_contribution',missing:'SYNTHETIC'};
  expect(()=>projectOwnerFlowRoutes(data.entries,data.accounts,{flowRoutes:[route]})).toThrow('WAVE_OWNER_ROUTE_CONFLICT');
  e.groupId=null;e.direction='debit';
  expect(()=>projectOwnerFlowRoutes(data.entries,data.accounts,{flowRoutes:[{...route,provider:a.provider,direction:'debit',origin:'SYNTHETIC'}]})).toThrow('WAVE_OWNER_ROUTE_DIRECTION');
 });
 it('records only a declared cash destination and leaves native allocations unchanged',()=>{
  const data=syntheticFlow(),e=data.entries.find(e=>e.direction==='debit')!;
  Object.assign(e,{purpose:'cash_fx',intermediary:'SYNTHETIC helper',provenance:'owner_confirmed_cash_route'});
  const before=JSON.stringify(data.flow),count=data.entries.length;
  projectOwnerFlowRoutes(data.entries,data.accounts,{});
  expect(e.declaredDestination).toBe('cash');expect(data.entries).toHaveLength(count);expect(JSON.stringify(data.flow)).toBe(before);
 });
 it('separates legacy funding after the cutoff without filtering or recalculating FIFO',()=>{
  const data=syntheticFlow(),f=data.flow!,first=f.links[0]!,later=f.links.at(-1)!;
  for(const id of first.entryIds)data.entries.find(e=>e.id===id)!.date='2089-12-20';
  const values={graphHistory:{cutoff:'2090-01-01',legacyEntryIds:later.entryIds}},before=JSON.stringify(data);
  const scope=waveGraphScope(f,data.entries,values)!;
  expect(scope.historicalLinkIds).toContain(first.id);expect(scope.historicalLinkIds).toContain(later.id);
  expect(new Set(scope.historicalLinkIds).size).toBe(scope.historicalLinkIds.length);expect(scope.unavailableOwnerEntries).toBe(0);
  expect(JSON.stringify(data)).toBe(before);
  data.entries.find(e=>e.id===first.entryIds.at(-1))!.date='2090-01-01';
  expect(waveGraphScope(f,data.entries,{graphHistory:{cutoff:'2090-01-01',legacyEntryIds:['SYNTHETIC absent']}})).toMatchObject({unavailableOwnerEntries:1});
  expect(waveGraphScope(f,data.entries,{graphHistory:{cutoff:'2090-01-01',legacyEntryIds:[]}})!.historicalLinkIds).not.toContain(first.id);
 });
});
