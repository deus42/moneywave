import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { getDatabase, getSecretStore } from '../src/server/runtime/services';
import { deriveIdentifierHmacKey } from '../src/server/secrets/key-derivation';
import { resolveMoneyWavePaths } from '../src/server/runtime/paths';
import { createVerifiedBackup } from '../src/server/db/backup';
import { ImportRepository } from '../src/server/import/repository';
import { RevolutConsolidatedAdapter, alignConsolidatedOverlaps } from '../src/server/import/revolut-consolidated';

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function main() {
  const args = process.argv.slice(2), commit = args.includes('--commit');
  const files = args.filter(arg => arg !== '--commit');
  if (files.length !== 1 || args.length > 2) throw new Error('REVOLUT_CONSOLIDATED_ARGUMENTS');
  const path = resolve(files[0]!);
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  let bytes: Buffer;
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.uid !== process.getuid?.() || before.size < 1 || before.size > 25 * 1024 * 1024) throw new Error('REVOLUT_CONSOLIDATED_SOURCE_INVALID');
    bytes = await handle.readFile();
    const after = await handle.stat();
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw new Error('REVOLUT_CONSOLIDATED_SOURCE_CHANGED');
  } finally { await handle.close(); }
  const key = await getSecretStore().get('database-key'), identifierKey = deriveIdentifierHmacKey(key), db = await getDatabase();
  try {
    if (!commit) await db.exec('PRAGMA query_only=ON');
    const artifactHash = digest(bytes), repository = new ImportRepository(db);
    const existingArtifact = await repository.hasArtifact(artifactHash);
    const series = await db.all<{ id: string; account: string | null }>("SELECT id,account_id AS account FROM manual_position_series WHERE provider_code='revolut' AND currency='EUR' AND position_kind='bank'");
    if (series.length !== 1 || !series[0]!.account) throw new Error('REVOLUT_ACCOUNT_BINDING_AMBIGUOUS');
    const adapter = new RevolutConsolidatedAdapter({ identifierKey, accountIdentifier: `revolut-local-user-binding:${series[0]!.id}` });
    const identity = adapter.discoverAccount(), accountId = series[0]!.account!;
    const account = await db.get<{ id: string }>("SELECT a.id FROM accounts a JOIN providers p ON p.id=a.provider_id WHERE a.id=? AND a.identifier_hmac=? AND a.owner_scope='PERSONAL' AND a.currency='EUR' AND p.code='revolut'", [accountId, identity.identifierHash]);
    if (!account) throw new Error('REVOLUT_ACCOUNT_BINDING_CONFLICT');
    const parsed = adapter.parse(bytes), normalization = adapter.normalize(parsed, { mappingComplete: true, ownership: new Map([[identity.identifierHash, { accountId, ownerScope: 'PERSONAL' }]]) });
    const check = adapter.reconcile(normalization);
    if (check.issues.length || check.stateCounts.posted !== parsed.rows.length) throw new Error('REVOLUT_CONSOLIDATED_PREFLIGHT_FAILED');
    const candidates = await db.all<{ id: string; occurredAt: string; amountMinor: string; balanceMinor: string }>(`
      SELECT e.id,e.occurred_at AS occurredAt,CAST(e.amount_minor AS TEXT) AS amountMinor,json_extract(s.source_metadata_json,'$.balanceMinor') AS balanceMinor
      FROM ledger_entries e JOIN transaction_evidence t ON t.ledger_entry_id=e.id JOIN source_records s ON s.id=t.source_record_id
      JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts a ON a.id=b.artifact_id
      WHERE e.account_id=? AND a.parser_kind='revolut_personal' AND a.parser_version='revolut-personal@1'
        AND json_extract(s.source_metadata_json,'$.balanceMinor') IS NOT NULL`, [accountId]);
    const alignment = alignConsolidatedOverlaps(normalization, [...new Map(candidates.map(c => [c.id, c])).values()]);
    process.stdout.write(`revolut_consolidated_preview ${JSON.stringify({ rows: parsed.rows.length, overlaps: alignment.matched, newRows: alignment.newRows, alreadyImported: existingArtifact, balanceIssues: check.issues.length })}\n`);
    if (!commit) return;
    if (!existingArtifact) {
      const paths = resolveMoneyWavePaths();
      const backup = await createVerifiedBackup({ database: db, key, destinationPath: join(paths.backupDirectory, `before-revolut-consolidated-${randomUUID()}.backup`), reason: 'manual' });
      if (backup.integrity !== 'ok' || backup.sizeBytes < 1) throw new Error('REVOLUT_CONSOLIDATED_BACKUP_FAILED');
      const result = await repository.commitImport({ artifact: { bytes, sha256: artifactHash, parserKind: 'revolut_personal', parserVersion: 'revolut-consolidated@1' }, normalization,
        provider: { code: 'revolut', displayName: 'Revolut' }, registrations: [{ accountId, displayName: 'Revolut EUR', ownerScope: 'PERSONAL', accountType: 'bank', currency: 'EUR', identifierHash: identity.identifierHash, identifierKind: 'account', maskedDisplay: identity.display, manualPositionSeriesId: series[0]!.id }] });
      if (result.rowCount !== parsed.rows.length || result.conflictsCreated || result.evidenceMerged !== alignment.matched || result.canonicalEntriesCreated !== alignment.newRows) throw new Error('REVOLUT_CONSOLIDATED_COMMIT_MISMATCH');
    }
    const readback = await db.all<{ line: number; amountMinor: string; date: string; balanceMinor: string; entryId: string }>(`
      SELECT s.source_row_number AS line,CAST(t.observed_amount_minor AS TEXT) AS amountMinor,e.occurred_at AS date,
        json_extract(s.source_metadata_json,'$.balanceMinor') AS balanceMinor,e.id AS entryId
      FROM import_artifacts a JOIN import_batches b ON b.artifact_id=a.id JOIN source_records s ON s.batch_id=b.id
      JOIN transaction_evidence t ON t.source_record_id=s.id JOIN ledger_entries e ON e.id=t.ledger_entry_id
      WHERE a.sha256=? ORDER BY s.source_row_number`, [artifactHash]);
    const expected = normalization.rows.map(r => ({ line: r.sourceRowNumber, amountMinor: r.observations[0]!.amountMinor.toString(), date: r.observations[0]!.occurredAt, balanceMinor: r.sourceMetadata.balanceMinor }));
    if (readback.length !== expected.length || readback.some((r, i) => r.line !== expected[i]!.line || r.amountMinor !== expected[i]!.amountMinor || r.date !== expected[i]!.date || r.balanceMinor !== expected[i]!.balanceMinor) || new Set(readback.map(r => r.entryId)).size !== readback.length) throw new Error('REVOLUT_CONSOLIDATED_ROW_READBACK');
    if ((await db.get<{ integrity_check: string }>('PRAGMA integrity_check'))?.integrity_check !== 'ok' || (await db.all('PRAGMA foreign_key_check')).length) throw new Error('REVOLUT_CONSOLIDATED_INTEGRITY');
    if (digest(bytes) !== artifactHash) throw new Error('REVOLUT_CONSOLIDATED_SOURCE_CHANGED');
    if (!existingArtifact) await createVerifiedBackup({ database: db, key, destinationPath: join(resolveMoneyWavePaths().backupDirectory, `after-revolut-consolidated-${randomUUID()}.backup`), reason: 'after_import' });
    process.stdout.write(`revolut_consolidated_readback ${JSON.stringify({ rows: readback.length, distinctEntries: new Set(readback.map(r => r.entryId)).size })}\n`);
  } finally { bytes.fill(0); identifierKey.fill(0); key.fill(0); await db.close(); }
}
main().catch((error: unknown) => { const code = error instanceof Error && /^[A-Z][A-Z0-9_]{2,80}$/u.test(error.message) ? error.message : 'REVOLUT_CONSOLIDATED_FAILED'; process.stdout.write(`revolut_consolidated FAIL ${code}\n`); process.exitCode = 1; });
