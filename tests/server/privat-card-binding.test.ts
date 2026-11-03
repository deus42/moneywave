import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEncryptedDatabase, type EncryptedDatabase } from '@/server/db/database';
import { applyMigrations } from '@/server/db/migrations';
import { hmacIdentifier } from '@/domain/privacy';
import { deriveIdentifierHmacKey } from '@/server/secrets/key-derivation';
import { bindCoListedPrivatCards } from '@/server/import/privat-card-binding';
import { detectStatementAccount } from '../../scripts/statement-account-detection';
import { workbookFromRows } from '../helpers/workbook';

const key = Buffer.alloc(32, 47), identifierKey = deriveIdentifierHmacKey(key);
const headers = ['Дата', 'Категорія', 'Картка', 'Опис операції', 'Сума в валюті картки', 'Валюта картки', 'Сума в валюті транзакції', 'Валюта транзакції', 'Залишок на кінець періоду', 'Валюта залишку'];
const statement = (cards: [string, string][]) => workbookFromRows([['SYNTHETIC PRIVAT EXPORT'], headers, ...cards.map(([card, currency], i) => [`0${i + 1}.10.2090 10:00:00`, 'Synthetic', card, 'SYNTHETIC', '-1.00', currency, '-1.00', currency, '10.00', currency])]);
let directory: string, db: EncryptedDatabase;
const backup = vi.fn(async () => {});
const cards = () => db.all<{ account: string; display: string }>('SELECT account_id AS account, masked_display AS display FROM account_instruments ORDER BY created_at, rowid');

beforeEach(async () => {
  directory = await mkdtemp(join(await realpath(tmpdir()), 'moneywave-privat-cards-'));
  db = await openEncryptedDatabase(join(directory, 'synthetic.db'), key); await applyMigrations(db); backup.mockClear();
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-privat','privatbank','Synthetic Privat')");
  for (const [id, scope, currency] of [['personal-uah', 'PERSONAL', 'UAH'], ['personal-other', 'PERSONAL', 'UAH'], ['business-uah', 'SOLE_PROPRIETOR', 'UAH']])
    await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES(?,'provider-privat',?,'card',?,'SYNTHETIC',?)", [id, scope, currency, hmacIdentifier(`SYNTHETIC-${id}`, identifierKey)]);
  for (const [card, account] of [['SYNTH-CARD-0001', 'personal-uah'], ['SYNTH-CARD-0002', 'personal-other'], ['SYNTH-CARD-0003', 'business-uah']])
    await db.run("INSERT INTO account_instruments(id,account_id,instrument_kind,identifier_hmac,masked_display) VALUES(?,?,'card',?,'SYNTHETIC')", [`card-${card}`, account, hmacIdentifier(card, identifierKey)]);
});
afterEach(async () => { await db.close(); await rm(directory, { recursive: true, force: true }); });

it('attaches a reissued card co-listed with one known personal card, audits it and makes detection unambiguous', async () => {
  const bytes = statement([['SYNTH-CARD-0001', 'UAH'], ['SYNTH-CARD-0009', 'UAH']]);
  expect(await detectStatementAccount(db, bytes, key)).toMatchObject({ status: 'ambiguous' });
  expect(await bindCoListedPrivatCards({ database: db, bytes, identifierKey, backup })).toBe(1);
  expect(backup).toHaveBeenCalledOnce();
  expect((await cards()).at(-1)).toEqual({ account: 'personal-uah', display: '•••• 0009' });
  const audit = await db.get<{ details: string }>("SELECT safe_details_json AS details FROM audit_events WHERE event_code='ACCOUNT_INSTRUMENT_BOUND'");
  expect(JSON.parse(audit!.details)).toMatchObject({ reason: 'privat_statement_co_listed', sha256: expect.stringMatching(/^[0-9a-f]{64}$/u) });
  expect(await detectStatementAccount(db, bytes, key)).toMatchObject({ status: 'matched', accountId: 'personal-uah' });
});

it.each([
  ['a currency mismatch', [['SYNTH-CARD-0001', 'UAH'], ['SYNTH-CARD-0009', 'USD']]],
  ['known cards of two accounts', [['SYNTH-CARD-0001', 'UAH'], ['SYNTH-CARD-0002', 'UAH'], ['SYNTH-CARD-0009', 'UAH']]],
  ['a business card', [['SYNTH-CARD-0003', 'UAH'], ['SYNTH-CARD-0009', 'UAH']]],
  ['no new card', [['SYNTH-CARD-0001', 'UAH']]],
  ['no known card', [['SYNTH-CARD-0008', 'UAH'], ['SYNTH-CARD-0009', 'UAH']]],
] as [string, [string, string][]][])('leaves %s unbound', async (_label, rows) => {
  const before = await cards();
  expect(await bindCoListedPrivatCards({ database: db, bytes: statement(rows), identifierKey, backup })).toBe(0);
  expect(await cards()).toEqual(before);
  expect(backup).not.toHaveBeenCalled();
  expect(await db.get<{ count: number }>("SELECT COUNT(*) AS count FROM audit_events WHERE event_code='ACCOUNT_INSTRUMENT_BOUND'")).toEqual({ count: 0 });
});
