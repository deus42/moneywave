import {it,expect} from 'vitest';
import {projectWaveFxCost} from '@/server/workspace/wave-costs';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';
it('separates included fees from a dated FX estimate and retains exact conversion evidence',()=>{
 const data=syntheticFlow(),route=data.routes[0]!,d={...data.entries.find(e=>e.id==='d1')!,currency:'USD',amountMinor:'-10200'},c={...data.entries.find(e=>e.id==='c1')!,amountMinor:'8800'};
 route.costs=[{method:'explicit_statement_fee',minor:'200',currency:'USD'}];
 projectWaveFxCost(route,[d,c],[{date:d.date!,publicationDate:d.date!,currency:'USD',rate:'0.9',source:'ECB'}]);
 expect(route.costs).toEqual([{method:'explicit_statement_fee',minor:'200',currency:'USD'},{method:'fx_spread_estimate',minor:'200',currency:'EUR',date:d.date}]);
 expect(route.fx).toMatchObject({soldMinor:'10200',receivedMinor:'8800'});expect(route.fxBenchmark).toMatchObject({source:'ECB',onDate:d.date});
 projectWaveFxCost(route,[d,c],[]);expect(route.costs).toHaveLength(2);
});
it('never uses future or stale quotes to price a missing conversion',()=>{
 const data=syntheticFlow(),route=data.routes[0]!,d={...data.entries.find(e=>e.id==='d1')!,currency:'USD'},c=data.entries.find(e=>e.id==='c1')!;
 projectWaveFxCost(route,[d,c],[{date:'2090-02-03',publicationDate:'2090-02-03',currency:'USD',rate:'0.9',source:'ECB'},{date:'2090-01-01',publicationDate:'2090-01-01',currency:'USD',rate:'0.9',source:'ECB'}]);
 expect(route.fx).toBeDefined();expect(route.fxBenchmark).toBeUndefined();expect(route.costs).toEqual([]);
});
it('does not mislabel a refunded purchase or loan settlement difference as FX loss',()=>{
 for(const evidence of ['owner_refund','owner_loan_return']){
  const data=syntheticFlow(),route={...data.routes[0]!,evidence},d={...data.entries.find(e=>e.id==='d1')!,currency:'USD'},c=data.entries.find(e=>e.id==='c1')!;
  projectWaveFxCost(route,[d,c],[{date:d.date!,publicationDate:d.date!,currency:'USD',rate:'0.9',source:'ECB'}]);
  expect(route.costs).toEqual([]);expect(route.fx).toBeNull();
 }
});
