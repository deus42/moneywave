import type { EncryptedDatabase } from '../db/database';
import type { NormalizationResult } from './types';

export interface WiseReferenceCandidate { id: string; providerReference: string; occurredAt: string; amountMinor: string; currency: string; direction: string; balanceMinor: string | null }

const HOUR = 3_600_000;
const instant = (value: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/u.test(value) ? Date.parse(`${value}Z`) : Number.NaN;

/** Stored Wise entries of one account with their reference and the running balance their source row observed. */
export function wiseReferenceCandidates(db: Pick<EncryptedDatabase, 'all'>, accountId: string): Promise<WiseReferenceCandidate[]> {
  return db.all<WiseReferenceCandidate>(`SELECT DISTINCT e.id, t.provider_reference AS providerReference, e.occurred_at AS occurredAt, CAST(e.amount_minor AS TEXT) AS amountMinor, e.currency, e.direction,
    (SELECT CAST(b.balance_minor AS TEXT) FROM balance_snapshots b WHERE b.source_record_id = t.source_record_id AND b.account_id = e.account_id LIMIT 1) AS balanceMinor
    FROM ledger_entries e JOIN transaction_evidence t ON t.ledger_entry_id = e.id WHERE e.account_id = ? AND t.provider_reference IS NOT NULL`, [accountId]);
}

/**
 * SYN-10: Wise writes `Date Time` without a zone, so a re-export after a DST change can move a known
 * reference by whole hours. Keep the stored canonical time only for that proven shift; everything else conflicts.
 */
export function alignWiseReferenceTimes(result: NormalizationResult, candidates: readonly WiseReferenceCandidate[]): number {
  const byReference = new Map<string, WiseReferenceCandidate[]>();
  for (const candidate of candidates) byReference.set(candidate.providerReference, [...(byReference.get(candidate.providerReference) ?? []), candidate]);
  let aligned = 0;
  for (const row of result.rows) for (const observation of row.observations) {
    const known = observation.providerReference ? byReference.get(observation.providerReference) ?? [] : [];
    if (!known.length) continue;
    if (new Set(known.map(candidate => candidate.id)).size > 1) throw new Error('WISE_REFERENCE_AMBIGUOUS');
    const match = known[0]!;
    if (match.amountMinor !== observation.amountMinor.toString() || match.currency !== observation.currency || match.direction !== observation.direction) throw new Error('WISE_REFERENCE_CONFLICT');
    if (match.occurredAt === observation.occurredAt) continue;
    const shift = Math.abs(instant(observation.occurredAt) - instant(match.occurredAt));
    if (!(shift === HOUR || shift === 2 * HOUR) || known.some(candidate => candidate.balanceMinor === null || candidate.balanceMinor !== observation.resultingBalanceMinor?.toString())) throw new Error('WISE_REFERENCE_CONFLICT');
    row.sourceMetadata = { ...row.sourceMetadata, providerOccurredAt: observation.occurredAt, overlapTimestampPreserved: 'true' };
    observation.occurredAt = match.occurredAt;
    aligned++;
  }
  return aligned;
}
