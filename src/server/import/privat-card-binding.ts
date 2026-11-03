import { createHash, randomUUID } from 'node:crypto';
import type { EncryptedDatabase } from '../db/database';
import { PrivatPersonalStatementAdapter } from './privat-personal';

interface CardOwner { accountId: string; scope: string; provider: string; currency: string }

/**
 * SYN-10 (owner-approved 2026-11-03): a personal-Privat statement that lists one known personal account's card
 * together with unlinked card numbers (a reissue) attaches those cards to that account. Anything else returns 0.
 */
export async function bindCoListedPrivatCards(input: { database: EncryptedDatabase; bytes: Buffer; identifierKey: Buffer; backup: () => Promise<void> }): Promise<number> {
  const adapter = new PrivatPersonalStatementAdapter({ identifierKey: input.identifierKey });
  const cards = adapter.discoverInstruments(adapter.parse(input.bytes)), owners = new Map<string, CardOwner[]>();
  for (const card of cards) owners.set(card.identifierHash, await input.database.all<CardOwner>(`SELECT a.id AS accountId, a.owner_scope AS scope, p.code AS provider, a.currency
    FROM account_instruments i JOIN accounts a ON a.id = i.account_id JOIN providers p ON p.id = a.provider_id WHERE i.identifier_hmac = ?`, [card.identifierHash]));
  const fresh = cards.filter(card => !owners.get(card.identifierHash)!.length);
  const accounts = new Map(cards.flatMap(card => owners.get(card.identifierHash)!).map(owner => [owner.accountId, owner]));
  const account = [...accounts.values()][0];
  if (!fresh.length || accounts.size !== 1 || account?.provider !== 'privatbank' || account.scope !== 'PERSONAL'
    || fresh.some(card => !card.currencies.length || card.currencies.some(currency => currency !== account.currency))) return 0;
  await input.backup();
  const sha256 = createHash('sha256').update(input.bytes).digest('hex');
  await input.database.transaction(async () => {
    for (const card of fresh) {
      const id = randomUUID();
      await input.database.run("INSERT INTO account_instruments(id, account_id, instrument_kind, identifier_hmac, masked_display) VALUES(?, ?, 'card', ?, ?)", [id, account.accountId, card.identifierHash, card.display]);
      await input.database.run("INSERT INTO audit_events(id, event_code, entity_type, entity_id, safe_details_json) VALUES(?, 'ACCOUNT_INSTRUMENT_BOUND', 'account_instrument', ?, ?)", [randomUUID(), id, JSON.stringify({ reason: 'privat_statement_co_listed', sha256 })]);
      const saved = await input.database.get<{ accountId: string }>('SELECT account_id AS accountId FROM account_instruments WHERE id = ? AND identifier_hmac = ?', [id, card.identifierHash]);
      if (saved?.accountId !== account.accountId) throw new Error('INTEGRATION_INSTRUMENT_READBACK_FAILED');
    }
  });
  return fresh.length;
}
