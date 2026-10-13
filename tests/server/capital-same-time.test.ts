import { describe, expect, it } from 'vitest';
import { sameTimeChainEnd } from '@/server/read-model/finance-centers';

// CAP-06, synthetic balances: two operations on one day-precision date and a duplicate copy of the first one.
const row = (id: string, amount: string, entryId: string | null, entryAmount: string | null) => ({ id, amount, entryId, entryAmount });

describe('same-moment statement balances (CAP-06)', () => {
  it('resolves to the end of the operation chain, ignoring duplicate copies of one operation', () => {
    const rows = [row('second', '700', 'e2', '-300'), row('first', '1000', 'e1', '-500'), row('first-copy', '1000', 'e1', '-500')];
    expect(sameTimeChainEnd(rows)?.id).toBe('second');
  });
  it('stays unresolved when a balance has no operation, copies disagree or the chain has two ends', () => {
    expect(sameTimeChainEnd([row('a', '700', 'e2', '-300'), row('b', '1000', null, null)])).toBeNull();
    expect(sameTimeChainEnd([row('a', '1000', 'e1', '-500'), row('b', '999', 'e1', '-500')])).toBeNull();
    expect(sameTimeChainEnd([row('a', '700', 'e2', '-300'), row('b', '400', 'e3', '-100')])).toBeNull();
  });
});
