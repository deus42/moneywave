import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEncryptedDatabase, type EncryptedDatabase } from '@/server/db/database';
import { applyMigrations } from '@/server/db/migrations';
import { hmacIdentifier } from '@/domain/privacy';
import { deriveIdentifierHmacKey } from '@/server/secrets/key-derivation';
import type { SecretStore } from '@/server/secrets/keychain-store';
import type { AccountStatementSource } from '../../scripts/account-statements';
import { BankIntegrations } from '../../scripts/bank-integrations';
import { workbookFromRows } from '../helpers/workbook';

const key = Buffer.alloc(32, 53), identifierKey = deriveIdentifierHmacKey(key);
const headers = ['Дата', 'Категорія', 'Картка', 'Опис операції', 'Сума в валюті картки', 'Валюта картки', 'Сума в валюті транзакції', 'Валюта транзакції', 'Залишок на кінець періоду', 'Валюта залишку'];
const statement = (rows: [string, string, string][]) => workbookFromRows([['SYNTHETIC PRIVAT EXPORT'], headers, ...rows.map(([at, text, amount]) => [`${at}:00`, 'Synthetic', 'SYNTH-CARD-0001', text, amount, 'UAH', amount, 'UAH', '10.00', 'UAH'])]);
const secrets = (): SecretStore => ({ get: async () => Buffer.from(key), set: async () => {}, has: async () => true, delete: async () => {} }) as unknown as SecretStore;
type Window = { validatePrivatWindow(bytes: Buffer, ids: string[], window?: { from: string; to: string }): Promise<void> };
let directory: string, db: EncryptedDatabase, integrations: BankIntegrations;
const amounts = () => db.all<{ amount: number }>('SELECT amount_minor AS amount FROM ledger_entries ORDER BY occurred_at');

beforeEach(async () => {
  directory = await mkdtemp(join(await realpath(tmpdir()), 'moneywave-privat-settle-'));
  db = await openEncryptedDatabase(join(directory, 'synthetic.db'), key); await applyMigrations(db);
  await db.run("INSERT INTO providers(id,code,display_name) VALUES('provider-privatbank','privatbank','Synthetic Privat')");
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name,identifier_hmac) VALUES('privat','provider-privatbank','PERSONAL','card','UAH','SYNTHETIC',?)", [hmacIdentifier('SYNTHETIC-PRIVAT', identifierKey)]);
  await db.run("INSERT INTO account_instruments(id,account_id,instrument_kind,identifier_hmac,masked_display) VALUES('card','privat','card',?,'SYNTHETIC')", [hmacIdentifier('SYNTH-CARD-0001', identifierKey)]);
  await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind,private_description) VALUES('hold','privat',-100,'UAH','debit','2090-10-01T10:00:00','unclassified','SYNTHETIC SHOP')");
  integrations = new BankIntegrations({ database: db, secrets: secrets(), statements: {} as AccountStatementSource, directory });
});
afterEach(async () => { await integrations.close(); await db.close(); await rm(directory, { recursive: true, force: true }); });

it('accepts a settled amount in the automatic personal-Privat window check without changing storage (SYN-10)', async () => {
  const bytes = statement([['01.10.2090 11:00', 'SYNTHETIC SHOP', '-1.25'], ['02.10.2090 09:00', 'SYNTHETIC NEW', '-3.00']]);
  await expect((integrations as unknown as Window).validatePrivatWindow(bytes, ['privat'], { from: '2090-10-01', to: '2090-10-02' })).resolves.toBeUndefined();
  expect(await amounts()).toEqual([{ amount: -100 }]);
});

it('still stops an ambiguous personal-Privat change and reports the refusal reason (SYN-10)', async () => {
  const bytes = statement([['01.10.2090 10:15', 'SYNTHETIC SHOP', '-1.25'], ['01.10.2090 10:30', 'SYNTHETIC SHOP', '-0.50']]);
  await expect((integrations as unknown as Window).validatePrivatWindow(bytes, ['privat'], { from: '2090-10-01', to: '2090-10-02' })).rejects.toThrow('STATEMENT_SOURCE_OVERLAP_UNRESOLVED');
  expect((await integrations.read()).find(status => status.id === 'privat-personal')?.detail).toMatch(/^overlap:missing-1:.*:settle-shape-s1-r2-m1-t0-a0-x0$/u);
  expect(await amounts()).toEqual([{ amount: -100 }]);
});

it('accepts an omitted charge and reversal that net to zero in the automatic personal-Privat window check (SYN-10)', async () => {
  const entry = (id: string, amount: number, at: string) => db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind,private_description) VALUES(?,'privat',?,'UAH',?,?,'unclassified','SYNTHETIC SHOP')", [id, amount, amount < 0 ? 'debit' : 'credit', at]);
  await entry('charge', -50, '2090-10-01T11:00:00'); await entry('refund', 50, '2090-10-01T12:00:00');
  const bytes = statement([['01.10.2090 10:00', 'SYNTHETIC SHOP', '-1.00'], ['02.10.2090 09:00', 'SYNTHETIC NEW', '-3.00']]);
  await expect((integrations as unknown as Window).validatePrivatWindow(bytes, ['privat'], { from: '2090-10-01', to: '2090-10-02' })).resolves.toBeUndefined();
  expect(await amounts()).toEqual([{ amount: -100 }, { amount: -50 }, { amount: 50 }]);
});
