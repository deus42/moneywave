import {describe,it,expect} from 'vitest';
import {applyWaveBalanceAliases} from '@/server/workspace/wave-policies';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';

describe('confirmed dated balance aliases',()=>{
 it('preserves the imported identity while assigning a card to its actual balance',()=>{
  const {entries,accounts}=syntheticFlow(),e=entries[0]!,a=accounts.find(a=>a.id===e.accountId)!;
  accounts.push({...a,id:'synthetic-business',scope:'SOLE_PROPRIETOR'});
  const old=e.accountId,amount=e.amountMinor;
  applyWaveBalanceAliases(entries,accounts,[{accountId:old,targetId:'synthetic-business',from:'2090-01-01T00:00:00',to:'2090-12-31T23:59:59'}]);
  expect(e).toMatchObject({accountId:'synthetic-business',originalAccountId:old,amountMinor:amount});
 });
 it('rejects overlapping bindings and cross-currency identity merges before changing entries',()=>{
  const {entries,accounts}=syntheticFlow(),a=accounts[0]!;accounts.push({...a,id:'synthetic-other'});
  const alias={accountId:a.id,targetId:'synthetic-other',from:'2090-01-01T00:00:00',to:'2090-12-31T23:59:59'};
  expect(()=>applyWaveBalanceAliases(entries,accounts,[alias,alias])).toThrow('WAVE_ALIAS_PERIOD_CONFLICT');
  accounts.at(-1)!.currency='SYNTHETIC';
  expect(()=>applyWaveBalanceAliases(entries,accounts,[alias])).toThrow('WAVE_ALIAS_IDENTITY_CONFLICT');
 });
});
