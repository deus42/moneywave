import { expect, it } from 'vitest';
import { RevolutConsolidatedAdapter, alignConsolidatedOverlaps } from '../../src/server/import/revolut-consolidated';

const adapter = new RevolutConsolidatedAdapter({ identifierKey: Buffer.alloc(32, 5), accountIdentifier: 'synthetic-bound-revolut' });
const row = (date: string, description: string, amount: string, balance: string) => `"${date}",${description},Card,${amount},${balance},€0.00,€0.00,€0.00,,,,`;
const csv = (rows: string[]) => [
  'Current Accounts Summaries,,,,,,,,,,,', 'EUR,,,,,,,,,,,',
  'Date,Description,Category,Money in/out,Balance,Tax withheld,Other taxes,Fees,,,,', ...rows,
].join('\n');
function normalize(rows: string[]) {
  const parsed = adapter.parse(Buffer.from(csv(rows)));
  return adapter.normalize(parsed, { mappingComplete: true, ownership: new Map([[adapter.discoverAccount().identifierHash, { accountId: 'synthetic-revolut', ownerScope: 'PERSONAL' }]]) });
}

it('validates balances and retains date-only precision for new activity', () => {
  const result = normalize([
    row('Sep 9, 2026', 'Synthetic incoming', '€100.00', '€100.00'),
    row('Sep 21, 2026', 'Synthetic purchase', '-€25.00', '€75.00'),
  ]);
  expect(adapter.reconcile(result).issues).toEqual([]);
  expect(result.rows[1]!.observations[0]!.occurredAt).toBe('2026-09-21');
  expect(result.rows[0]!.sourceMetadata.datePrecision).toBe('day');
  expect(adapter.reconcile(normalize([row('Sep 9, 2026', 'Synthetic incoming', '€100.00', '€100.00'), row('Sep 21, 2026', 'Synthetic purchase', '-€25.00', '€80.00')])).issues).toContain('BALANCE_DISCONTINUITY');
});

it('joins only an unambiguous account/day/signed-amount/balance overlap', () => {
  const result = normalize([
    row('Sep 9, 2026', 'Synthetic one', '€100.00', '€100.00'),
    row('Sep 9, 2026', 'Synthetic two', '€100.00', '€200.00'),
  ]);
  expect(alignConsolidatedOverlaps(result, [{ id: 'old', occurredAt: '2026-09-09T11:00:00', amountMinor: '10000', balanceMinor: '10000' }])).toEqual({ matched: 1, newRows: 1 });
  expect(result.rows.map(r => r.observations[0]!.occurredAt)).toEqual(['2026-09-09T11:00:00', '2026-09-09']);
  expect(() => alignConsolidatedOverlaps(normalize([row('Sep 9, 2026', 'Synthetic one', '€100.00', '€100.00')]), [
    { id: 'old1', occurredAt: '2026-09-09T11:00:00', amountMinor: '10000', balanceMinor: '10000' },
    { id: 'old2', occurredAt: '2026-09-09T12:00:00', amountMinor: '10000', balanceMinor: '10000' },
  ])).toThrow('REVOLUT_CONSOLIDATED_OVERLAP_AMBIGUOUS');
});

it('rejects activity outside the EUR section', () => {
  expect(() => adapter.parse(Buffer.from(`${csv([row('Sep 9, 2026', 'Synthetic incoming', '€100.00', '€100.00')])}\nUSD,,,,,,,,,,,\n"Sep 10, 2026",Synthetic,Card,$1.00,$1.00,0,0,0,,,,`))).toThrow('REVOLUT_CONSOLIDATED_OTHER_CURRENCY_ACTIVITY_UNSUPPORTED');
  const malformed = csv([
    row('Sep 9, 2026', 'Synthetic incoming', '€100.00', '€100.00'),
    row('Sep 32, 2026', 'Synthetic malformed date', '-€1.00', '€99.00'),
  ]);
  expect(() => adapter.parse(Buffer.from(malformed))).toThrow('REVOLUT_CONSOLIDATED_DATE_INVALID');
});
