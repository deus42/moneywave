// Operator report refresh (RRF-01–07, docs/specs/report-refresh.md). Aggregate output only.
// Default: rehearsal on a verified backup copy. `--commit`: the rehearsal, then a verified backup and the live database.
import { openEncryptedDatabase } from '../src/server/db/database';
import { getDatabase, getSecretStore } from '../src/server/runtime/services';
import { reportRefreshLogCode, runReportRefresh } from './report-refresh-job';

async function main() {
  const db = await getDatabase(), key = await getSecretStore().get('database-key');
  try { console.log(JSON.stringify(await runReportRefresh({ database: db, key, openDatabase: openEncryptedDatabase, commit: process.argv.includes('--commit') }))); }
  finally { key.fill(0); await db.close(); }
}

try { await main(); }
catch (error) { console.log(JSON.stringify({ error: reportRefreshLogCode(error) })); process.exitCode = 1; }
