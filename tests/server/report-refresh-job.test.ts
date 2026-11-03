import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openEncryptedDatabase, type EncryptedDatabase } from '@/server/db/database';
import { applyMigrations } from '@/server/db/migrations';
import { ledgerFingerprint, WorkspaceStore } from '@/server/workspace/store';
import { refreshReportOnce, reportRefreshErrorCode, runReportRefresh } from '../../scripts/report-refresh-job';

// Obviously synthetic (RRF-06/07): year 2090, SYNTHETIC names, round EUR amounts, so no rate source is needed.
const key = Buffer.alloc(32, 7);
let directory: string, db: EncryptedDatabase;

async function entry(id: string, kind: string, day: string) {
  await db.run(`INSERT INTO ledger_entries (id, account_id, amount_minor, currency, direction, occurred_at, entry_kind, private_description) VALUES (?, 'card', -500, 'EUR', 'debit', ?, ?, 'SYNTHETIC CAFE')`, [id, `2090-02-${day}T10:00:00`, kind]);
}
const state = async () => { const read = await new WorkspaceStore(db).read(); return { revision: read.revision, rows: read.report.rows.length, digest: read.report.ledgerDigest }; };
const files = async (path: string) => (await readdir(path).catch(() => [])).sort();

beforeEach(async () => {
  // Any network request fails the run: these cases must not need ECB/NBU.
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('SYNTHETIC_OFFLINE'); }));
  directory = await mkdtemp(join(tmpdir(), 'moneywave-report-refresh-job-'));
  db = await openEncryptedDatabase(join(directory, 'moneywave.db'), key);
  await applyMigrations(db);
  await db.run("INSERT INTO providers (id, code, display_name) VALUES ('provider-synthetic', 'monobank', 'Synthetic')");
  await db.run("INSERT INTO accounts (id, provider_id, owner_scope, account_type, currency, display_name, identifier_hmac) VALUES ('card', 'provider-synthetic', 'PERSONAL', 'card', 'EUR', 'SYNTHETIC CARD', ?)", ['c'.repeat(64)]);
  await entry('old-cafe', 'terminal_personal_expense', '05');
  await new WorkspaceStore(db).seed({
    version: 1, coverage: { start: '2090-02-01', end: '2090-02-05', generatedAt: '2090-02-06' }, ledgerDigest: await ledgerFingerprint(db), sources: [],
    rows: [{ id: 'old-cafe', date: '2090-02-05', eur: 500, group: 'Кава', homeGroup: 'Кава', description: 'SYNTHETIC CAFE', provider: 'monobank', source: 'ledger' }],
    months: [{ month: '2090-02', income: 0, tax: 0, bank: 0, netSpending: 500, grossSpending: 500, partial: true, fx: null }],
    plan: {}, collections: [], costRows: [],
  } as never);
});
afterEach(async () => { vi.unstubAllGlobals(); await db.close().catch(() => undefined); await rm(directory, { recursive: true, force: true }); });

describe('report refresh job (RRF-07)', () => {
  it('answers a current report at once without a backup or a write', async () => {
    const before = await state();
    expect(await refreshReportOnce({ database: db, key, openDatabase: openEncryptedDatabase })).toEqual({ status: 'current', rows: 0, months: 0, revision: before.revision, previousRevision: before.revision });
    expect(await state()).toEqual(before);expect(await files(join(directory, 'backups'))).toEqual([]);expect(await files(directory)).toEqual(['moneywave.db']);
  });

  it('rehearses on a verified copy and leaves the live database untouched', async () => {
    await entry('new-cafe', 'unclassified', '20');
    const before = await state();
    const run = await runReportRefresh({ database: db, key, openDatabase: openEncryptedDatabase, commit: false });
    expect(run).toMatchObject({ status: 'rehearsed', rehearsal: { rowsBefore: 1, rowsAfter: 2 } });
    expect(await state()).toEqual(before);
    expect((await db.get<{ kind: string }>("SELECT entry_kind AS kind FROM ledger_entries WHERE id='new-cafe'"))?.kind).toBe('unclassified');
    expect(await files(directory)).toEqual(['moneywave.db']);expect(await files(join(directory, 'backups'))).toEqual([]);
  });

  it('runs the live refresh only after its rehearsal, keeps a verified backup and makes the report current', async () => {
    await entry('new-cafe', 'unclassified', '20');
    const before = await state();
    const result = await refreshReportOnce({ database: db, key, openDatabase: openEncryptedDatabase });
    expect(result).toEqual({ status: 'refreshed', rows: 1, months: 1, revision: before.revision + 1, previousRevision: before.revision });
    const after = await new WorkspaceStore(db).read();
    expect(after.report.rows.find(r => r.id === 'new-cafe')).toMatchObject({ group: 'Кава', eur: 500 });
    expect(after.report.ledgerDigest).toBe(await ledgerFingerprint(db));
    expect((await files(join(directory, 'backups'))).map(f => f.replace(/-[0-9a-f-]{36}\.backup$/u, ''))).toEqual(['report-refresh-before']);
    expect(await files(directory)).toEqual(['backups', 'moneywave.db']);
    // A second click finds the report current.
    expect((await refreshReportOnce({ database: db, key, openDatabase: openEncryptedDatabase })).status).toBe('current');
  });

  it('never touches the live database when the rehearsal fails', async () => {
    await entry('new-cafe', 'unclassified', '20');
    const before = await state();
    const failing = async (path: string, k: Buffer) => { if (path.endsWith('.backup')) throw new Error('RRF_SYNTHETIC_REHEARSAL'); return openEncryptedDatabase(path, k); };
    await expect(refreshReportOnce({ database: db, key, openDatabase: failing })).rejects.toThrow('RRF_SYNTHETIC_REHEARSAL');
    expect(await state()).toEqual(before);
    expect((await db.get<{ kind: string }>("SELECT entry_kind AS kind FROM ledger_entries WHERE id='new-cafe'"))?.kind).toBe('unclassified');
    expect(await files(directory)).toEqual(['moneywave.db']);
  });

  it('maps failures to the few owner-facing outcomes', () => {
    const code = (message: string) => reportRefreshErrorCode(new Error(message));
    expect(code('RRF_RATE_MISSING_3')).toBe('REPORT_REFRESH_RATES');expect(code('RRF_RATE_SOURCE_UNAVAILABLE')).toBe('REPORT_REFRESH_RATES');
    expect(code('RRF_HISTORY_CHANGED_2_0')).toBe('REPORT_REFRESH_REVIEW');expect(code('RRF_UNCLASSIFIED_4')).toBe('REPORT_REFRESH_REVIEW');expect(code('REFRESH_WOULD_ORPHAN_EDITS')).toBe('REPORT_REFRESH_REVIEW');
    expect(code('REVISION_CONFLICT')).toBe('REPORT_REFRESH_CONFLICT');
    expect(code('RRF_READBACK_DIGEST')).toBe('REPORT_REFRESH_FAILED');expect(code('private text')).toBe('REPORT_REFRESH_FAILED');expect(reportRefreshErrorCode('x')).toBe('REPORT_REFRESH_FAILED');
  });
});
