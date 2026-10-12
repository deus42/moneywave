import { parse } from 'csv-parse/sync';
import { hmacIdentifier } from '@/domain/privacy';
import type { NormalizationResult, OwnershipContext, ReconciliationSummary } from './types';
import { stableDigest } from './workbook';

const HEADER = ['Date', 'Description', 'Category', 'Money in/out', 'Balance', 'Tax withheld', 'Other taxes', 'Fees'];
const MONTHS = new Map(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((month, index) => [month, index]));
const DATE = /^([A-Z][a-z]{2}) ([1-9]|[12]\d|3[01]), (\d{4})$/u;
const EURO = /^(-?)€((?:\d{1,3}(?:,\d{3})+|\d+))\.(\d{2})$/u;

export interface ConsolidatedRevolutRow { line: number; values: string[]; day: string; amountMinor: bigint; balanceMinor: bigint }
export interface ParsedConsolidatedRevolut { rows: ConsolidatedRevolutRow[] }
export interface RevolutOverlapCandidate { id: string; occurredAt: string; amountMinor: string; balanceMinor: string }

/** Both CSV dialects preserve an existing canonical timestamp only for a proven unique overlap. */
export function alignConsolidatedOverlaps(result: NormalizationResult, candidates: readonly RevolutOverlapCandidate[]): { matched: number; newRows: number } {
  const used = new Set<string>();
  let matched = 0;
  for (const row of result.rows) {
    const observation = row.observations[0];
    if (!observation) { if (row.state === 'non_posted') continue; throw new Error('REVOLUT_CONSOLIDATED_ROW_NOT_POSTED'); }
    const matches = candidates.filter(candidate => candidate.occurredAt.slice(0, 10) === observation.occurredAt.slice(0, 10)
      && candidate.amountMinor === observation.amountMinor.toString()
      && candidate.balanceMinor === row.sourceMetadata.balanceMinor);
    if (matches.length > 1) throw new Error('REVOLUT_CONSOLIDATED_OVERLAP_AMBIGUOUS');
    if (!matches.length) {
      const known = candidates.filter(candidate => candidate.occurredAt.slice(0, 10) === observation.occurredAt.slice(0, 10)
        && candidate.amountMinor === observation.amountMinor.toString());
      if (known.some(candidate => !result.rows.some(other => other.observations[0]?.occurredAt.slice(0, 10) === candidate.occurredAt.slice(0, 10)
        && other.observations[0]?.amountMinor.toString() === candidate.amountMinor && other.sourceMetadata.balanceMinor === candidate.balanceMinor))) {
        throw new Error('REVOLUT_CONSOLIDATED_OVERLAP_UNRESOLVED');
      }
      continue;
    }
    const match = matches[0]!;
    if (used.has(match.id)) throw new Error('REVOLUT_CONSOLIDATED_OVERLAP_REUSED');
    used.add(match.id);
    if (observation.occurredAt !== match.occurredAt) row.sourceMetadata = {
      ...row.sourceMetadata, providerOccurredAt: observation.occurredAt,
      canonicalDatePrecision: match.occurredAt.length === 10 ? 'day' : 'second', overlapTimestampPreserved: 'true',
    };
    observation.occurredAt = match.occurredAt;
    matched++;
  }
  return { matched, newRows: result.rows.length - matched };
}

function day(value: string): string | null {
  const match = DATE.exec(value.trim());
  if (!match) return null;
  const month = MONTHS.get(match[1]!);
  if (month === undefined) return null;
  const date = new Date(Date.UTC(Number(match[3]), month, Number(match[2])));
  if (date.getUTCFullYear() !== Number(match[3]) || date.getUTCMonth() !== month || date.getUTCDate() !== Number(match[2])) return null;
  return date.toISOString().slice(0, 10);
}

function euro(value: string): bigint {
  const match = EURO.exec(value.trim());
  if (!match) throw new Error('REVOLUT_CONSOLIDATED_MONEY_INVALID');
  return (match[1] === '-' ? -1n : 1n) * (BigInt(match[2]!.replaceAll(',', '')) * 100n + BigInt(match[3]!));
}

/** Only the dated EUR current-account section is transaction evidence. */
export class RevolutConsolidatedAdapter {
  constructor(private readonly options: { identifierKey: Buffer; accountIdentifier: string }) {
    if (!options.accountIdentifier.trim()) throw new Error('REVOLUT_ACCOUNT_BINDING_REQUIRED');
  }

  parse(bytes: Buffer): ParsedConsolidatedRevolut {
    if (!bytes.length || bytes.length > 25 * 1024 * 1024) throw new Error('REVOLUT_ARTIFACT_SIZE');
    let records: Array<{ record: string[]; info: { lines: number } }>;
    try {
      records = parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes), { bom: true, info: true, relax_column_count: true, max_record_size: 65536 }) as unknown as typeof records;
    } catch { throw new Error('REVOLUT_CONSOLIDATED_CSV_INVALID'); }
    if (records.length < 4 || records.length > 100001 || records[0]?.record[0] !== 'Current Accounts Summaries') throw new Error('REVOLUT_CONSOLIDATED_HEADERS_UNSUPPORTED');
    const headers = records.flatMap((row, index) => JSON.stringify(row.record.slice(0, 8)) === JSON.stringify(HEADER) && row.record.slice(8).every(value => !value.trim()) ? [index] : []);
    if (headers.length !== 1) throw new Error('REVOLUT_CONSOLIDATED_HEADERS_UNSUPPORTED');
    const start = headers[0]!;
    if (!records.slice(Math.max(0, start - 4), start).some(row => /\bEUR\b/u.test(row.record[0] ?? ''))) throw new Error('REVOLUT_CONSOLIDATED_EUR_SECTION_MISSING');
    const rows: ConsolidatedRevolutRow[] = [];
    for (let index = start + 1; index < records.length; index++) {
      const record = records[index]!, values = record.record;
      const date = day(values[0] ?? '');
      if (!date) {
        if (EURO.test((values[3] ?? '').trim()) && EURO.test((values[4] ?? '').trim())) throw new Error('REVOLUT_CONSOLIDATED_DATE_INVALID');
        break;
      }
      if (values.length !== 12 || values.slice(8).some(value => value.trim())) throw new Error('REVOLUT_CONSOLIDATED_COLUMN_COUNT');
      const amountMinor = euro(values[3]!), balanceMinor = euro(values[4]!);
      if (!amountMinor) throw new Error('REVOLUT_CONSOLIDATED_ZERO_AMOUNT');
      if (values.slice(5, 8).some(value => euro(value) !== 0n)) throw new Error('REVOLUT_CONSOLIDATED_NONZERO_ADJUSTMENT_UNSUPPORTED');
      rows.push({ line: record.info.lines, values, day: date, amountMinor, balanceMinor });
    }
    if (!rows.length) throw new Error('REVOLUT_CONSOLIDATED_ROWS_EMPTY');
    const selected = new Set(rows.map(row => row.line));
    if (records.some(row => !selected.has(row.info.lines) && day(row.record[0] ?? '') !== null)) throw new Error('REVOLUT_CONSOLIDATED_OTHER_CURRENCY_ACTIVITY_UNSUPPORTED');
    return { rows };
  }

  discoverAccount() {
    return { identifierHash: hmacIdentifier(this.options.accountIdentifier, this.options.identifierKey), display: 'Revolut EUR · user-bound account', currencies: ['EUR'] };
  }

  normalize(parsed: ParsedConsolidatedRevolut, context: OwnershipContext): NormalizationResult {
    const ownIdentifierHash = this.discoverAccount().identifierHash;
    const target = context.ownership.get(ownIdentifierHash);
    if (!target) throw new Error('OWNERSHIP_MAPPING_REQUIRED');
    const rows = parsed.rows.map(({ line, values, day: date, amountMinor, balanceMinor }) => {
      const fingerprint = stableDigest([ownIdentifierHash, ...values]);
      const sourceRecordId = stableDigest([line, fingerprint]);
      const direction = amountMinor > 0n ? 'credit' as const : 'debit' as const;
      return {
        sourceRowNumber: line, sourceRecordId, dedupeFingerprint: fingerprint, state: 'posted' as const, direction,
        sourceMetadata: { datePrecision: 'day', balanceMinor: balanceMinor.toString(), providerType: 'Consolidated', sourceCategory: values[2]! },
        observations: [{
          id: stableDigest([sourceRecordId, target.accountId]), sourceRecordId, provider: 'revolut', accountId: target.accountId,
          ownerScope: target.ownerScope, direction, amountMinor, currency: 'EUR', occurredAt: date, ownIdentifierHash,
          description: values[1]!, sourceCategory: values[2]!, resultingBalanceMinor: balanceMinor, resultingBalanceCurrency: 'EUR',
        }],
      };
    });
    // A day-only export establishes one end-of-day balance, even when several rows share the day.
    const finalByDay = new Map<string, typeof rows[number]>();
    for (const row of rows) {
      const previous = finalByDay.get(row.observations[0]!.occurredAt);
      if (previous) {
        delete (previous.observations[0] as { resultingBalanceMinor?: bigint }).resultingBalanceMinor;
        delete (previous.observations[0] as { resultingBalanceCurrency?: string }).resultingBalanceCurrency;
      }
      finalByDay.set(row.observations[0]!.occurredAt, row);
    }
    return { kind: 'revolut_personal', rows };
  }

  reconcile(result: NormalizationResult): ReconciliationSummary {
    const issues = new Set<string>();
    for (let index = 1; index < result.rows.length; index++) {
      const previous = result.rows[index - 1]!, current = result.rows[index]!;
      if (previous.observations[0]!.occurredAt > current.observations[0]!.occurredAt) issues.add('REVOLUT_DATE_ORDER_INVALID');
      if (BigInt(previous.sourceMetadata.balanceMinor!) + current.observations[0]!.amountMinor !== BigInt(current.sourceMetadata.balanceMinor!)) issues.add('BALANCE_DISCONTINUITY');
    }
    return { rowCount: result.rows.length, coveredRowCount: result.rows.length, silentlySkippedRowCount: 0,
      stateCounts: { posted: result.rows.length, non_posted: 0, unresolved: 0, rejected: 0 }, issues: [...issues] };
  }
}
