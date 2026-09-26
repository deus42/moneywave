import {it,expect} from 'vitest';
import {monoBalanceGaps} from '@/server/workspace/wave-coverage';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';
it('uses original order for same-time balance evidence and exposes only the exact residual',()=>{
 const data=syntheticFlow(),a=data.accounts[0]!;a.provider='monobank';
 const base=data.entries[0]!,entries=[{...base,id:'later',amountMinor:'-20',sourceOrder:2},{...base,id:'first',amountMinor:'100',sourceOrder:1},{...base,id:'last',amountMinor:'-30',sourceOrder:3}];
 const proofs=[{accountId:a.id,entryId:'first',minor:'100',date:base.date!},{accountId:a.id,entryId:'later',minor:'80',date:base.date!},{accountId:a.id,entryId:'last',minor:'45',date:base.date!}];
 expect(monoBalanceGaps(entries,[a],proofs)).toEqual([{accountId:a.id,from:base.date,to:base.date,currency:'EUR',differenceMinor:'-5'}]);
 expect(entries).toHaveLength(3);
});
