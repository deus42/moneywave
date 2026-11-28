import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openEncryptedDatabase, type EncryptedDatabase } from "@/server/db/database";
import { applyMigrations } from "@/server/db/migrations";
import { FinanceCenters } from "@/server/read-model/finance-centers";
import { pageBalanceToStore, parseDisplayedBalance, recordBankPageBalance } from "@/server/integrations/bank-page-balance";
import { balanceMessage } from "@/server/integrations/brave-bridge";
import { accountSavings } from "@/server/workspace/savings";

// CAP-07/08, obviously synthetic: year 2099, SYNTHETIC accounts, round EUR amounts.
describe("bank balances between observations (CAP-07/08)", () => {
  let directory: string, database: EncryptedDatabase, centers: FinanceCenters;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "moneywave-roll-forward-"));
    database = await openEncryptedDatabase(join(directory, "synthetic.db"), Buffer.alloc(32, 43));
    await applyMigrations(database);
    centers = new FinanceCenters(database, () => new Date("2099-09-10T12:00:00Z"));
    await database.run("INSERT INTO providers VALUES ('synthetic', 'synthetic', 'Synthetic Bank')");
    await database.run("INSERT INTO accounts (id, provider_id, owner_scope, account_type, currency, display_name) VALUES ('bank', 'synthetic', 'PERSONAL', 'bank', 'EUR', 'SYNTHETIC bank')");
  });
  afterEach(async () => { await database.close(); await rm(directory, { recursive: true, force: true }); });
  const snapshot = (id: string, value: string, at: string, kind = "statement") =>
    database.run("INSERT INTO balance_snapshots (id, account_id, balance_minor, currency, observed_at, evidence_kind) VALUES (?, 'bank', CAST(? AS INTEGER), 'EUR', ?, ?)", [id, value, at, kind]);
  const entry = (id: string, amount: string, at: string, currency = "EUR") =>
    database.run("INSERT INTO ledger_entries (id, account_id, amount_minor, currency, direction, occurred_at, entry_kind) VALUES (?, 'bank', CAST(? AS INTEGER), ?, ?, ?, 'terminal_personal_expense')", [id, amount, currency, BigInt(amount) < 0n ? "debit" : "credit", at]);
  const bank = async (date: string) => (await centers.capital(date, "EUR")).positions.find((p) => p.id === "bank")!;

  it("rolls a day-precision statement balance forward by later operations only, up to the cutoff", async () => {
    await snapshot("s1", "100000", "2099-09-01T00:00:00");
    await entry("same-day", "-500", "2099-09-01T00:00:00");
    await entry("e1", "-2000", "2099-09-02T00:00:00");
    await entry("e2", "1500", "2099-09-03T00:00:00");
    await entry("other-currency", "-999", "2099-09-02T00:00:00", "USD");
    expect(await bank("2099-09-04")).toMatchObject({ nativeMinor: "99500", reportMinor: "99500", source: "calculated_bank", status: "known", observedAt: "2099-09-03T00:00:00",
      calculation: { fromObservedAt: "2099-09-01T00:00:00", entries: 2 }, carriedForward: true });
    expect(await bank("2099-09-02")).toMatchObject({ nativeMinor: "98000", calculation: { entries: 1 } });
    // The shared reads of capital history give the same value for every date.
    const reads = await centers.capitalReads("2099-09-30", "EUR");
    expect((await centers.capital("2099-09-04", "EUR", undefined, [], undefined, reads)).positions[0]).toMatchObject({ nativeMinor: "99500", calculation: { entries: 2 } });
  });

  it("uses strictly later operations after a timestamped balance and leaves an account without later operations unchanged", async () => {
    await snapshot("s1", "50000", "2099-09-02T10:00:00");
    expect(await bank("2099-09-04")).toMatchObject({ nativeMinor: "50000", source: "statement", observedAt: "2099-09-02T10:00:00" });
    expect((await bank("2099-09-04")).calculation).toBeUndefined();
    await entry("before", "-100", "2099-09-02T09:00:00");
    await entry("after", "-300", "2099-09-02T11:00:00");
    expect(await bank("2099-09-04")).toMatchObject({ nativeMinor: "49700", calculation: { fromObservedAt: "2099-09-02T10:00:00", entries: 1 } });
  });

  it("never rolls a conflicting balance forward", async () => {
    await snapshot("a", "1000", "2099-09-01T00:00:00");
    await snapshot("b", "2000", "2099-09-01T00:00:00");
    await entry("e1", "-100", "2099-09-02T00:00:00");
    const position = await bank("2099-09-04");
    expect(position).toMatchObject({ status: "conflict", nativeMinor: null, source: "statement" });
    expect(position.calculation).toBeUndefined();
  });

  it("compares a balance read from the bank page with the calculation and rolls forward from it", async () => {
    await snapshot("s1", "100000", "2099-09-01T00:00:00");
    await entry("e1", "-2000", "2099-09-02T00:00:00");
    await recordBankPageBalance(database, { accountId: "bank", currency: "EUR", amountMinor: 98000n, observedAt: "2099-09-03T15:00:00", provider: "erste" });
    expect(await bank("2099-09-04")).toMatchObject({ nativeMinor: "98000", source: "api", observedAt: "2099-09-03T15:00:00",
      reconciliation: { calculatedMinor: "98000", differenceMinor: "0", fromObservedAt: "2099-09-01T00:00:00", entries: 1 } });
    await recordBankPageBalance(database, { accountId: "bank", currency: "EUR", amountMinor: 97000n, observedAt: "2099-09-05T15:00:00", provider: "erste" });
    await entry("e2", "-100", "2099-09-06T00:00:00");
    const position = await bank("2099-09-07");
    expect(position).toMatchObject({ nativeMinor: "96900", source: "calculated_bank", calculation: { fromObservedAt: "2099-09-05T15:00:00", entries: 1 },
      reconciliation: { calculatedMinor: "98000", differenceMinor: "-1000", fromObservedAt: "2099-09-03T15:00:00", entries: 0 } });
    // The Рахунки table gets the calculation basis and only a non-zero difference.
    const start = await centers.capital("2099-09-02", "EUR"), end = await centers.capital("2099-09-07", "EUR");
    expect(accountSavings(start, end, () => true)[0]).toMatchObject({ calculatedFrom: "2099-09-05T15:00:00", differenceMinor: "-1000" });
  });

  it("stores a bank-page balance once with an audit event that carries no amount", async () => {
    expect(await recordBankPageBalance(database, { accountId: "bank", currency: "EUR", amountMinor: 961134n, observedAt: "2099-09-03T15:00:00", provider: "erste" })).toBe(true);
    expect(await recordBankPageBalance(database, { accountId: "bank", currency: "EUR", amountMinor: 961134n, observedAt: "2099-09-03T15:00:00", provider: "erste" })).toBe(false);
    await expect(recordBankPageBalance(database, { accountId: "bank", currency: "EUR", amountMinor: 1n, observedAt: "2099-09-03T15:00:00", provider: "erste" })).rejects.toThrow("BANK_BALANCE_CONFLICT");
    await expect(recordBankPageBalance(database, { accountId: "bank", currency: "EUR", amountMinor: 1n, observedAt: "2099-09-03", provider: "erste" })).rejects.toThrow("BANK_BALANCE_INVALID");
    expect(await database.all("SELECT evidence_kind AS kind, source_record_id AS ref, CAST(balance_minor AS TEXT) AS amount FROM balance_snapshots")).toEqual([{ kind: "api", ref: null, amount: "961134" }]);
    const events = await database.all<{ details: string }>("SELECT safe_details_json AS details FROM audit_events WHERE event_code = 'BANK_PAGE_BALANCE_OBSERVED'");
    expect(events).toEqual([{ details: '{"provider":"erste"}' }]);
  });
});

describe("displayed balance text (CAP-08)", () => {
  it("reads exact amounts with two decimals in either thousands convention", () => {
    expect(parseDisplayedBalance("9.611,34 EUR")).toBe(961134n);
    expect(parseDisplayedBalance("EUR 9,611.34")).toBe(961134n);
    expect(parseDisplayedBalance("−12,30 €")).toBe(-1230n);
    expect(parseDisplayedBalance("-12.30")).toBe(-1230n);
    expect(parseDisplayedBalance("1 234 567,89")).toBe(123456789n);
    expect(parseDisplayedBalance("961,34")).toBe(96134n);
  });
  it("refuses anything ambiguous or malformed", () => {
    for (const text of ["9.611", "9.611.34", "12,3", "1,23,456.00", "1.2345,00", "SYNTHETIC", "", "1".repeat(41)]) expect(parseDisplayedBalance(text)).toBeNull();
    expect(parseDisplayedBalance(12)).toBeNull();
  });
  it("stores only a parsed balance for exactly one covered account", () => {
    const at = new Date("2099-09-03T15:00:00Z");
    expect(pageBalanceToStore({ text: "9.611,34 EUR", at }, new Set(["bank"]))).toMatchObject({ accountId: "bank", amountMinor: 961134n });
    expect(pageBalanceToStore({ text: "9.611,34 EUR", at }, new Set(["a", "b"]))).toBeNull();
    expect(pageBalanceToStore({ text: "SYNTHETIC", at }, new Set(["bank"]))).toBeNull();
    expect(pageBalanceToStore(undefined, new Set(["bank"]))).toBeNull();
  });
  it("lets an Erste job send one bounded balance text and nothing else", () => {
    expect(balanceMessage({ provider: "erste" }, { amount: "9.611,34 EUR" })).toBe("9.611,34 EUR");
    for (const [job, value] of [[{ provider: "wise" }, { amount: "1,00" }], [{ provider: "erste", balanceSeen: true }, { amount: "1,00" }], [{ provider: "erste" }, { amount: "1,00", extra: 1 }],
      [{ provider: "erste" }, { amount: "" }], [{ provider: "erste" }, { amount: "1".repeat(41) }], [{ provider: "erste" }, null]] as const)
      expect(() => balanceMessage(job, value)).toThrow("INTEGRATION_INPUT_INVALID");
  });
});
