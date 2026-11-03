// Report refresh job (RRF-01–07, docs/specs/report-refresh.md), shared by the operator command, the local site and the stage
// host. It needs only an open connection, the key and a way to open a copy, so the host can run it beside the container.
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { FxService } from '../src/domain/fx-service';
import { runAutonomousAnalysis } from '../src/server/analysis/autonomous-analysis';
import { AutonomousCategorizationService, type AutonomousBatchCategoryClassifier } from '../src/server/categorization/autonomous-service';
import { CategoryPolicyService } from '../src/server/categorization/category-policy-service';
import { EntryClassificationService } from '../src/server/categorization/entry-classification';
import { ReclassificationPreparationService } from '../src/server/categorization/reclassification-preparation';
import { DatabaseFxRateCache } from '../src/server/fx/database-cache';
import { HistoricalRateBook } from '../src/server/fx/historical-rates';
import { EcbHistoricalRateLoader, EcbRateProvider, NbuHistoricalRateLoader, NbuRateProvider } from '../src/server/fx/official-providers';
import { ValuationService } from '../src/server/fx/valuation-service';
import { AutonomousCostService } from '../src/server/movements/autonomous-cost-service';
import { MovementService } from '../src/server/movements/service';
import { AutomaticFxRepairService } from '../src/server/reconciliation/automatic-fx-repair';
import { AutonomousReconciliationService } from '../src/server/reconciliation/autonomous-service';
import { reconcileToFixedPoint } from '../src/server/reconciliation/fixed-point';
import { ProviderFxEvidenceService } from '../src/server/reconciliation/provider-fx-evidence';
import { UndatedReconciliationService } from '../src/server/reconciliation/undated-service';
import { saveWorkspaceCategoryRules } from '../src/server/workspace/processing-rules';
import { projectReportRefresh, type RefreshEntry } from '../src/server/workspace/report-refresh';
import { ledgerFingerprint, WorkspaceStore } from '../src/server/workspace/store';
import { effectiveRows, isCashflowRow, reportSchema } from '../src/server/workspace/model';
import { normalizeReportCategories } from '../src/server/workspace/category-policy';
import { categoryCodeForGroup, policyCategoryCode } from '../src/domain/category-policy';
import type { EncryptedDatabase } from '../src/server/db/database';
import { verifiedBackup } from './account-statements';

export interface ReportRefreshResult { status: 'current' | 'refreshed'; rows: number; months: number; revision: number; previousRevision: number }
export interface ReportRefreshSource { refresh(): Promise<ReportRefreshResult> }

const fail = (code: string): never => { throw new Error(code); };

/** Codex categorization is not part of this refresh (RRF-01): such entries stay uncategorized and are counted. */
const noAi: AutonomousBatchCategoryClassifier = { categorizeBatch: async () => { throw new Error('OPENAI_DISABLED'); } };

async function snapshot(db: EncryptedDatabase) {
  const rows = await db.all<{ id: string; kind: string; category: string | null; method: string | null; valued: number }>(`SELECT e.id,e.entry_kind AS kind,
    (SELECT ca.category_id FROM category_assignments ca WHERE ca.ledger_entry_id=e.id ORDER BY ca.rowid DESC LIMIT 1) AS category,
    (SELECT ca.method FROM category_assignments ca WHERE ca.ledger_entry_id=e.id ORDER BY ca.rowid DESC LIMIT 1) AS method,
    (CASE WHEN e.currency='EUR' OR EXISTS(SELECT 1 FROM ledger_entry_valuations v WHERE v.ledger_entry_id=e.id AND v.target_currency='EUR') THEN 1 ELSE 0 END) AS valued
    FROM ledger_entries e`);
  return new Map(rows.map(r => [r.id, r]));
}

async function entries(db: EncryptedDatabase, before: Awaited<ReturnType<typeof snapshot>>): Promise<RefreshEntry[]> {
  const rows = await db.all<Omit<RefreshEntry, 'kindBefore' | 'movementLeg'> & { movementLeg: number }>(`SELECT e.id,e.account_id AS accountId,p.code AS provider,a.owner_scope AS scope,
    substr(e.occurred_at,1,10) AS date,CAST(e.amount_minor AS TEXT) AS minor,e.currency,e.direction,e.entry_kind AS kind,e.private_description AS description,
    c.id AS categoryCode,c.display_name AS categoryName,
    CASE WHEN e.currency='EUR' THEN CAST(e.amount_minor AS TEXT) ELSE (SELECT CAST(v.converted_amount_minor AS TEXT) FROM ledger_entry_valuations v WHERE v.ledger_entry_id=e.id AND v.target_currency='EUR') END AS eur,
    EXISTS(SELECT 1 FROM movement_legs l WHERE l.ledger_entry_id=e.id) AS movementLeg,
    s.id AS sourceRecordId,s.source_row_number AS sourceRow,ar.parser_version AS parser,ar.sha256 AS artifactSha,
    json_extract(s.source_metadata_json,'$.waveRefundReportRowId') AS refundReportRowId
    FROM ledger_entries e JOIN accounts a ON a.id=e.account_id JOIN providers p ON p.id=a.provider_id
    LEFT JOIN categories c ON c.id=(SELECT ca.category_id FROM category_assignments ca WHERE ca.ledger_entry_id=e.id ORDER BY ca.rowid DESC LIMIT 1)
    LEFT JOIN source_records s ON s.id=(SELECT t.source_record_id FROM transaction_evidence t WHERE t.ledger_entry_id=e.id ORDER BY t.rowid LIMIT 1)
    LEFT JOIN import_batches b ON b.id=s.batch_id LEFT JOIN import_artifacts ar ON ar.id=b.artifact_id
    ORDER BY e.occurred_at,e.id`);
  return rows.map(r => ({ ...r, movementLeg: Boolean(r.movementLeg), kindBefore: before.get(r.id)?.kind ?? null }));
}

/** EUR values for exactly the entries that lack one (RRF-02); existing valuations stay untouched. */
async function valueNewEntries(db: EncryptedDatabase, ids: string[]) {
  if (!ids.length) return 0;
  const bounds = (await db.get<{ from: string; to: string }>(`SELECT MIN(substr(occurred_at,1,10)) AS "from",MAX(substr(occurred_at,1,10)) AS "to" FROM ledger_entries WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)]))!;
  const currencies = (await db.all<{ currency: string }>(`SELECT DISTINCT currency FROM ledger_entries WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)])).map(r => r.currency);
  const start = new Date(Date.parse(bounds.from) - 14 * 864e5).toISOString().slice(0, 10), today = new Date().toISOString().slice(0, 10);
  const loaded = await Promise.allSettled([new EcbHistoricalRateLoader(), new NbuHistoricalRateLoader()].map(l => l.load({ currencies: [...new Set([...currencies, 'UAH', 'EUR', 'USD'])], startDate: start, endDate: bounds.to < today ? bounds.to : today })));
  if (loaded.some(r => r.status === 'rejected')) fail('RRF_RATE_SOURCE_UNAVAILABLE');
  const book = new HistoricalRateBook(loaded.flatMap(r => r.status === 'fulfilled' ? r.value : []));
  const result = await new ValuationService(db, book).materialize({ fromDate: bounds.from, toDate: bounds.to, targetCurrencies: ['UAH', 'EUR', 'USD'], scope: { ledgerEntryIds: ids, balanceSnapshotIds: [] } });
  if (result.missingRates.length) fail(`RRF_RATE_MISSING_${result.missingRates.length}`);
  return result.entryValuations;
}

/** One refresh on the given connection (RRF-01–05). A failed check throws an RRF code before the report is installed. */
export async function refreshReport(db: EncryptedDatabase) {
  const store = new WorkspaceStore(db), start = await store.read();
  const before = await snapshot(db);
  const fx = new FxService({ ecb: new EcbRateProvider(), nbu: new NbuRateProvider(), cache: new DatabaseFxRateCache(db) });
  await saveWorkspaceCategoryRules(db);
  await new CategoryPolicyService(db).apply();
  const analysis = await runAutonomousAnalysis({
    recoverUndated: () => new UndatedReconciliationService(db).refresh(),
    repairAutomaticFx: () => new AutomaticFxRepairService(db).run(),
    materializeProviderFx: () => new ProviderFxEvidenceService(db).run(),
    prepareClassifications: () => new ReclassificationPreparationService(db).run(),
    discoverMovements: () => new MovementService(db).refresh(),
    reconcileMovements: () => reconcileToFixedPoint(new AutonomousReconciliationService(db, fx)),
    analyzeCosts: () => new AutonomousCostService(db, fx).run(),
    classifyEntries: () => new EntryClassificationService(db).refresh(),
    categorizePersonalEntries: () => new AutonomousCategorizationService(db, noAi).run(),
  });
  const after = await snapshot(db);
  // History may change only as the established pipeline intends (RRF-01): categories follow the owner's report groups or the
  // category policy; entry kinds may change from new evidence and are counted. Anything else stops the refresh.
  const reportGroups = new Map(effectiveRows(normalizeReportCategories(start.report), start.state).map(r => [r.id, r]));
  const code = (category: string | null) => category?.replace(/^personal-/u, '').replace(/-/gu, '_') ?? null;
  let unexplainedCategories = 0, lostValuations = 0, customGroupChanges = 0;
  const unexplained: Record<string, number> = {};
  const kinds: Record<string, number> = {};
  for (const [id, old] of before) {
    const now = after.get(id);
    if (!now) fail('RRF_ENTRY_REMOVED');
    if (old.valued && !now!.valued) lostValuations++;
    if (old.kind !== 'unclassified' && old.kind !== now!.kind) { const k = `${old.kind}>${now!.kind}|report:${reportGroups.has(id)}`; kinds[k] = (kinds[k] ?? 0) + 1; }
    if (old.category === null || old.category === now!.category) continue;
    const row = reportGroups.get(id), next = code(now!.category);
    const byReport = row && (next === categoryCodeForGroup(row.group) || next === 'transfers' || (!categoryCodeForGroup(row.group) && next?.startsWith('custom_workspace_')));
    const byPolicy = next === policyCategoryCode(code(old.category)!) || next === policyCategoryCode(`personal_${code(old.category)}`);
    // Exact owner rules and merchant aliases are confirmed decisions, not inference.
    const byRule = ['manual', 'user_rule', 'alias'].includes(now!.method ?? '');
    // A custom report group is not a policy category: its ledger category is not governed by the report and its row stays as curated.
    const customGroup = Boolean(row && !categoryCodeForGroup(row.group));
    if (customGroup) customGroupChanges++;
    if (!byReport && !byPolicy && !byRule && !customGroup) { unexplainedCategories++; if (process.env.RRF_DIAGNOSE === '1') { const k = `${old.category}>${now!.category}|${now!.method}|group:${row?.group ?? '-'}|excluded:${row?.excluded ?? '-'}`; unexplained[k] = (unexplained[k] ?? 0) + 1; } }
  }
  if (process.env.RRF_DIAGNOSE === '1' && unexplainedCategories) console.log(JSON.stringify({ unexplained }));
  if (unexplainedCategories || lostValuations) fail(`RRF_HISTORY_CHANGED_${unexplainedCategories}_${lostValuations}`);
  const stillUnclassified = [...after.values()].filter(e => e.kind === 'unclassified').length;
  if (stillUnclassified) fail(`RRF_UNCLASSIFIED_${stillUnclassified}`);
  const needValue = [...after.entries()].filter(([, e]) => !e.valued).map(([id]) => id);
  const valued = await valueNewEntries(db, needValue);
  const ledgerDigest = await ledgerFingerprint(db), now = new Date().toISOString();
  const { report, summary } = projectReportRefresh({ report: start.report, overrides: start.state.overrides, entries: await entries(db, before), now, ledgerDigest, currentMonth: now.slice(0, 7), sourceLabel: `Statement refresh ${now.slice(0, 10)}` });
  // Seed re-adds report collections missing from the state; collections the owner deleted must stay deleted.
  const live = new Set(start.state.collections.map(c => c.id)), baseline = report.collections.length;
  report.collections = report.collections.filter(c => live.has(c.id));
  const deletedCollectionsKept = baseline - report.collections.length;
  reportSchema.parse(report);
  // Existing rows and untouched months stay byte-identical (RRF-04).
  if (JSON.stringify(report.rows.slice(0, start.report.rows.length)) !== JSON.stringify(start.report.rows)) fail('RRF_EXISTING_ROWS_CHANGED');
  for (const m of start.report.months) if (!summary.monthsTouched.includes(m.month) && JSON.stringify(report.months.find(x => x.month === m.month)) !== JSON.stringify(m)) fail('RRF_UNTOUCHED_MONTH_CHANGED');
  for (const m of report.months) if (report.rows.filter(r => r.date.startsWith(m.month) && isCashflowRow(r)).reduce((a, r) => a + r.eur, 0) !== m.grossSpending) fail('RRF_MONTH_MISMATCH');
  if ((await store.read()).revision !== start.revision) fail('REVISION_CONFLICT');
  const result = await store.seed(report, true);
  // Readback: the installed report matches the ledger and every user edit survived.
  const installed = await store.read();
  if (installed.report.ledgerDigest !== await ledgerFingerprint(db)) fail('RRF_READBACK_DIGEST');
  if (installed.report.rows.length !== report.rows.length) fail('RRF_READBACK_ROWS');
  for (const id of Object.keys(start.state.overrides)) if (!Object.hasOwn(installed.state.overrides, id)) fail('RRF_READBACK_OVERRIDE_LOST');
  if (installed.state.collections.length !== start.state.collections.length) fail('RRF_READBACK_COLLECTIONS');
  return {
    inserted: result.inserted, revision: [start.revision, installed.revision], rowsBefore: start.report.rows.length, rowsAfter: installed.report.rows.length,
    ...summary, deletedCollectionsKept, valued, historyKindChanges: kinds, customGroupLedgerCategoryChanges: customGroupChanges,
    analysis: { classification: analysis.classification, categorization: analysis.categorization },
  };
}

/** The rehearsal: the same refresh on a verified backup copy beside the database, removed afterwards (RRF-05). */
async function rehearse(input: { database: EncryptedDatabase; key: Buffer; openDatabase: (path: string, key: Buffer) => Promise<EncryptedDatabase> }) {
  const root = join(dirname(input.database.path), `report-refresh-rehearsal-${randomUUID()}`);
  await mkdir(root, { mode: 0o700 });
  try {
    const copy = await input.openDatabase(await verifiedBackup({ ...input, directory: root, name: 'report-refresh-rehearsal' }), input.key);
    try { return await refreshReport(copy); } finally { await copy.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
}

/** RRF-07: a report that already matches the ledger returns at once. Otherwise the rehearsal runs first; only when it passes and
    `commit` is set, a verified backup is kept and the same refresh runs on the live connection. */
export async function runReportRefresh(input: { database: EncryptedDatabase; key: Buffer; openDatabase: (path: string, key: Buffer) => Promise<EncryptedDatabase>; commit: boolean }) {
  const start = await new WorkspaceStore(input.database).read();
  if (start.report.ledgerDigest === await ledgerFingerprint(input.database)) return { status: 'current' as const, revision: start.revision };
  const rehearsal = await rehearse(input);
  if (!input.commit) return { status: 'rehearsed' as const, revision: start.revision, rehearsal };
  await verifiedBackup({ ...input, directory: join(dirname(input.database.path), 'backups'), name: 'report-refresh-before' });
  return { status: 'refreshed' as const, revision: start.revision, rehearsal, live: await refreshReport(input.database) };
}

/** The button's answer: counts only. */
export async function refreshReportOnce(input: Omit<Parameters<typeof runReportRefresh>[0], 'commit'>): Promise<ReportRefreshResult> {
  const run = await runReportRefresh({ ...input, commit: true });
  if (run.status !== 'refreshed') return { status: 'current', rows: 0, months: 0, revision: run.revision, previousRevision: run.revision };
  return { status: 'refreshed', rows: run.live.rowsAfter - run.live.rowsBefore, months: run.live.monthsTouched.length, revision: run.live.revision[1]!, previousRevision: run.live.revision[0]! };
}

/** Safe log code: RRF codes carry counts only. */
export const reportRefreshLogCode = (error: unknown) => error instanceof Error && /^[A-Z][A-Z0-9_]{2,120}$/u.test(error.message) ? error.message : 'RRF_FAILED';

/** The owner-facing outcome of a failed click (RRF-07). */
export function reportRefreshErrorCode(error: unknown) {
  const code = reportRefreshLogCode(error);
  if (/^REPORT_REFRESH_[A-Z]+$/u.test(code)) return code;
  if (code.startsWith('RRF_RATE_')) return 'REPORT_REFRESH_RATES';
  if (code === 'REVISION_CONFLICT') return 'REPORT_REFRESH_CONFLICT';
  return /^(RRF_(HISTORY_CHANGED|UNCLASSIFIED|ENTRY_REMOVED|EXISTING_ROWS_CHANGED|UNTOUCHED_MONTH_CHANGED|MONTH_MISMATCH)|REFRESH_WOULD_ORPHAN_EDITS|REPORT_MONTH_MISMATCH|DUPLICATE_REPORT_ROW)/u.test(code) ? 'REPORT_REFRESH_REVIEW' : 'REPORT_REFRESH_FAILED';
}
