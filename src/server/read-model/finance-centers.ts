import Decimal from "decimal.js";
import { currencyMinorDigits } from "@/domain/money";
import { parseReportMonth, type ReportCurrency } from "@/domain/reporting";
import type { EncryptedDatabase } from "@/server/db/database";
import { latestManualPositions, type ManualPositionEvidence } from "@/server/manual/position-reader";
import { monthEnd } from "@/server/manual/position-workbook";
import { readCreditBalanceProjection, type BalanceBreakdown, type CreditProjection } from './credit-balances';

const ExactDecimal = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });

export interface CapitalPosition {
  id: string;
  name: string;
  provider: string;
  providerCode: string;
  scope: "PERSONAL" | "SOLE_PROPRIETOR";
  type: string;
  currency: string;
  nativeMinor: string | null;
  reportMinor: string | null;
  observedAt: string | null;
  source: string | null;
  status: "known" | "missing_balance" | "missing_rate" | "conflict";
  carriedForward: boolean;
  rate: string | null;
  rateSource: string | null;
  publicationDate: string | null;
  rateStale: boolean;
  accountId: string | null;
  precision: "day" | "month";
  manualEvidence: ManualPositionEvidence | null;
  balanceBreakdown?: BalanceBreakdown;
  /** CAP-07: the observed balance this value was rolled forward from, and how many later entries were applied. */
  calculation?: { fromObservedAt: string; entries: number };
  /** CAP-08: a bank-page observation compared with the previous observation plus the entries between them. */
  reconciliation?: { calculatedMinor: string; differenceMinor: string; fromObservedAt: string; entries: number };
}

export interface CapitalView {
  asOf: string;
  currency: ReportCurrency;
  positions: CapitalPosition[];
  knownAssetsMinor: string;
  knownLiabilitiesMinor: string;
  knownNetMinor: string;
  // Imported account coverage is not evidence that the entire estate is known.
  completeNetWorthMinor: null;
  unvaluedCount: number;
  carriedForwardCount: number;
}

export interface SpendingCategory {
  code: string;
  name: string;
  currentMinor: string;
  previousMinor: string | null;
  count: number;
  missingValuations: number;
  currentMissingValuations: number;
}

export interface SpendingView {
  month: string;
  previousMonth: string;
  currency: ReportCurrency;
  currentMinor: string;
  previousMinor: string | null;
  deltaMinor: string | null;
  count: number;
  missingValuations: number;
  currentMissingValuations: number;
  previousMissingValuations: number;
  previousCount: number;
  uncategorizedCount: number;
  categories: SpendingCategory[];
}

function isoDay(value: string | undefined, today: string): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value > today) return today;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : today;
}

function shiftMonth(month: string, offset: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

interface CachedRate { base: string; rate: string; source: string; publicationDate: string }

export interface CapitalHistoryPoint {
  asOf: string;
  knownMinor: string;
  knownAssetsMinor?: string;
  staleRateCount?: number;
  valuedCount: number;
  missingCount: number;
  manualCount: number;
  cashMinor?: string;
  cashValuedCount?: number;
}

export function capitalCashBreakdown(view: CapitalView) {
  const cash = view.positions.filter(p => p.type === 'cash' || p.manualEvidence?.kind === 'cash');
  return {cashMinor: cash.reduce((n,p) => n + BigInt(p.reportMinor ?? 0),0n).toString(),
    cashValuedCount: cash.filter(p => p.reportMinor !== null).length};
}

/** Explicit cash facts supplied by a caller, independent of website storage. */
export interface CashOutflow {accountId:string;currency:string;date:string;amountMinor:number}
/** Owner month-end cash observation (CSH-03): month precision, like a workbook month. */
export interface CashBalanceObservation {id:string;accountId:string;currency:string;period:string;amountMinor:string}
export interface CashFactsInput {outflows:readonly CashOutflow[];balances:readonly CashBalanceObservation[]}
const cashFactsOf=(value:readonly CashOutflow[]|CashFactsInput):CashFactsInput=>'outflows' in value?value:{outflows:value,balances:[]};

/** An owner month later than the account's workbook month becomes its manual anchor; the same month counts once
    when equal and is a conflict otherwise (CSH-03). */
function withOwnerBalances(manual:ManualPositionEvidence[],balances:readonly CashBalanceObservation[],asOf:string):ManualPositionEvidence[]{
  const latest=new Map<string,CashBalanceObservation>();
  for(const b of balances)if(monthEnd(b.period)<=asOf&&(latest.get(b.accountId)?.period??'')<b.period)latest.set(b.accountId,b);
  const result=[...manual];
  for(const b of latest.values()){
    const index=result.findIndex(m=>m.accountId===b.accountId),existing=result[index];
    const owner:ManualPositionEvidence={seriesId:`owner:${b.accountId}`,accountId:b.accountId,name:'',provider:'cash',kind:'cash',currency:b.currency,period:b.period,
      amountMinor:b.amountMinor,conflicting:false,sources:[],comparison:'no_bank_statement',differenceMinor:null,origin:'owner'};
    if(!existing)result.push(owner);
    else if(b.period>existing.period)result[index]=owner;
    else if(b.period===existing.period&&(existing.amountMinor!==b.amountMinor||existing.currency!==b.currency))result[index]={...existing,amountMinor:null,conflicting:true};
  }
  return result;
}

interface SameTimeSnapshot { id: string; amount: string; entryId: string | null; entryAmount: string | null }
type AccountRow = Pick<CapitalPosition, "id" | "name" | "provider" | "providerCode" | "scope" | "type" | "currency">;
type SnapshotRow = SameTimeSnapshot & { observedAt: string; source: string; currency: string; pageObserved: number };
type EntryRow = { amount: string; occurredAt: string; currency: string };
/** CAP-07: entries after an observation; a day-precision (end-of-day) balance already includes its own day. */
function afterObservation(entry: Pick<EntryRow,'occurredAt'>, observedAt: string): boolean {
  return observedAt.length === 10 || observedAt.slice(11, 19) === "00:00:00" ? entry.occurredAt.slice(0, 10) > observedAt.slice(0, 10) : entry.occurredAt.slice(0, 19) > observedAt.slice(0, 19);
}
const sumMinor = (base: string, entries: readonly EntryRow[]) => entries.reduce((sum, entry) => sum + BigInt(entry.amount), BigInt(base)).toString();
/** Reads that do not depend on the date, shared by every date of one capital history: accounts, rate evidence and each
    account's balance snapshots up to `lastDate`. capital() filters them per date exactly as its own queries do. */
export interface CapitalReads { lastDate: string; currency: ReportCurrency; credit: CreditProjection; accounts: AccountRow[];
  rates: Array<CachedRate & { requestedDate: string }>; snapshots: Map<string, SnapshotRow[]>; entries: Map<string, EntryRow[]> }
const ACCOUNTS_SQL = `
      SELECT account.id, account.display_name AS name, provider.display_name AS provider,
        provider.code AS providerCode,
        account.owner_scope AS scope, account.account_type AS type, account.currency
      FROM accounts account JOIN providers provider ON provider.id = account.provider_id
      ORDER BY account.owner_scope, provider.display_name, account.currency, account.display_name, account.id
    `;
// Official rate evidence already stored by the existing valuation engine; publication and requested dates must both be
// on/before the chosen stock date.
const RATES_SQL = `
      SELECT base, rate, source, publicationDate, requestedDate FROM (
        SELECT base_currency AS base, quote_currency AS target, rate_text AS rate, source,
          publication_date AS publicationDate, requested_date AS requestedDate FROM fx_rate_cache
        UNION
        SELECT source_currency, target_currency, rate_text, source, publication_date, requested_date
          FROM ledger_entry_valuations WHERE source != 'identity'
        UNION
        SELECT source_currency, target_currency, rate_text, source, publication_date, requested_date
          FROM balance_snapshot_valuations WHERE source != 'identity'
      ) WHERE target = ? AND publicationDate <= ? AND requestedDate <= ?
      ORDER BY publicationDate DESC, CASE source WHEN 'ECB' THEN 0 ELSE 1 END, requestedDate DESC
    `;
const SNAPSHOT_COLUMNS = `id,CAST(balance_minor AS TEXT) AS amount, observed_at AS observedAt, evidence_kind AS source, currency,
            (SELECT t.ledger_entry_id FROM transaction_evidence t JOIN ledger_entries e ON e.id=t.ledger_entry_id
              WHERE t.source_record_id=balance_snapshots.source_record_id AND e.account_id=balance_snapshots.account_id LIMIT 1) AS entryId,
            (SELECT CAST(e.amount_minor AS TEXT) FROM transaction_evidence t JOIN ledger_entries e ON e.id=t.ledger_entry_id
              WHERE t.source_record_id=balance_snapshots.source_record_id AND e.account_id=balance_snapshots.account_id LIMIT 1) AS entryAmount,
            EXISTS(SELECT 1 FROM audit_events a WHERE a.event_code='BANK_PAGE_BALANCE_OBSERVED' AND a.entity_type='balance_snapshot' AND a.entity_id=balance_snapshots.id) AS pageObserved`;
// CAP-07: entries of non-cash accounts in their own currency, oldest first.
const ENTRIES_SQL = `SELECT e.account_id AS accountId, CAST(e.amount_minor AS TEXT) AS amount, substr(e.occurred_at, 1, 19) AS occurredAt, e.currency
      FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
      WHERE a.account_type <> 'cash' AND e.currency = a.currency AND substr(e.occurred_at, 1, 10) <= ?`;

/** CAP-06: the single end of the operation chain among same-moment balances, or null when it is not unique. */
export function sameTimeChainEnd(rows: readonly SameTimeSnapshot[]): SameTimeSnapshot | null {
  const byEntry = new Map<string, SameTimeSnapshot>();
  for (const row of rows) {
    if (!row.entryId || row.entryAmount === null) return null;
    const seen = byEntry.get(row.entryId);
    if (seen && seen.amount !== row.amount) return null;
    byEntry.set(row.entryId, row);
  }
  const links = [...byEntry.values()].map((row) => ({ row, after: BigInt(row.amount), before: BigInt(row.amount) - BigInt(row.entryAmount!) }));
  const ends = links.filter((link) => !links.some((other) => other !== link && other.before === link.after));
  const starts = links.filter((link) => !links.some((other) => other !== link && other.after === link.before));
  return ends.length === 1 && starts.length === 1 ? ends[0]!.row : null;
}

/** Read-only projections. No import, categorization, FX request or correction on a page read. */
export class FinanceCenters {
  constructor(private readonly database: EncryptedDatabase, private readonly now = () => new Date()) {}

  /** One read of the date-independent capital inputs for every date up to `lastDate` (capital history, 2026-10-23). */
  async capitalReads(lastDate: string, currency: ReportCurrency): Promise<CapitalReads> {
    const [credit, accounts, rates, rows, entryRows] = await Promise.all([readCreditBalanceProjection(this.database),
      this.database.all<AccountRow>(ACCOUNTS_SQL), this.database.all<CachedRate & { requestedDate: string }>(RATES_SQL, [currency, lastDate, lastDate]),
      this.database.all<SnapshotRow & { accountId: string }>(`
          SELECT account_id AS accountId, ${SNAPSHOT_COLUMNS}
          FROM balance_snapshots WHERE substr(observed_at, 1, 10) <= ?
          ORDER BY substr(observed_at, 1, 19) DESC, rowid DESC`, [lastDate]),
      this.database.all<EntryRow & { accountId: string }>(`${ENTRIES_SQL} ORDER BY e.occurred_at, e.id`, [lastDate])]);
    const snapshots = new Map<string, SnapshotRow[]>();
    for (const { accountId, ...row } of rows) { const list = snapshots.get(accountId) ?? []; list.push(row); snapshots.set(accountId, list); }
    const entries = new Map<string, EntryRow[]>();
    for (const { accountId, ...row } of entryRows) { const list = entries.get(accountId) ?? []; list.push(row); entries.set(accountId, list); }
    return { lastDate, currency, credit, accounts, rates, snapshots, entries };
  }

  async capital(requestedDate: string | undefined, currency: ReportCurrency, includePosition?: (position: CapitalPosition) => boolean, cash:readonly CashOutflow[]|CashFactsInput=[], balanceContext?:CreditProjection, reads?:CapitalReads): Promise<CapitalView> {
    const {outflows:cashOutflows,balances:cashBalances}=cashFactsOf(cash);
    const asOf = isoDay(requestedDate, this.now().toISOString().slice(0, 10));
    // Shared reads serve only dates and the currency they cover; any other call reads for itself.
    const shared = reads && reads.currency === currency && asOf <= reads.lastDate ? reads : null;
    const credit = shared?.credit ?? balanceContext ?? await readCreditBalanceProjection(this.database);
    const accounts = shared ? shared.accounts.map((account) => ({ ...account })) : await this.database.all<AccountRow>(ACCOUNTS_SQL);
    const manual = withOwnerBalances(await latestManualPositions(this.database, asOf), cashBalances, asOf);
    for (const position of manual.filter((p) => !p.accountId)) accounts.push({ id: `manual:${position.seriesId}`,
      name: position.name, provider: position.provider, providerCode: position.provider, scope: "PERSONAL", type: "manual", currency: position.currency });
    const rates = shared ? shared.rates.filter((row) => row.publicationDate <= asOf && row.requestedDate <= asOf)
      : await this.database.all<CachedRate & { requestedDate: string }>(RATES_SQL, [currency, asOf, asOf]);
    const positions: CapitalPosition[] = [];
    for (const account of accounts) {
      const expenses=cashOutflows.filter(e=>e.accountId===account.id&&e.currency===account.currency&&e.date<=asOf);
      const spent=(from:string,to:string,inclusive=true)=>expenses.filter(e=>(inclusive?e.date>=from:e.date>from)&&e.date<=to).reduce((sum,e)=>sum+BigInt(e.amountMinor),0n);
      const position: CapitalPosition = { ...account, nativeMinor: null, reportMinor: null, observedAt: null,
        source: null, status: "missing_balance", carriedForward: false, rate: null, rateSource: null,
        publicationDate: null, rateStale: false, accountId: account.type === "manual" ? null : account.id,
        precision: "day", manualEvidence: null };
      if (account.type === "cash") {
        const opening = await this.database.get<{ amount: string; date: string }>(`
          SELECT CAST(balance_minor AS TEXT) AS amount, opening_date AS date FROM cash_opening_balances
          WHERE account_id = ? AND currency = ? AND opening_date <= ?
        `, [account.id, account.currency, asOf]);
        if (opening) {
          const movements = await this.database.all<{ amount: string; occurredAt: string }>(`
            SELECT CAST(amount_minor AS TEXT) AS amount, occurred_at AS occurredAt FROM ledger_entries
            WHERE account_id = ? AND currency = ? AND substr(occurred_at, 1, 10) BETWEEN ? AND ?
            ORDER BY occurred_at, id
          `, [account.id, account.currency, opening.date, asOf]);
          position.nativeMinor = (movements.reduce((sum, row) => sum + BigInt(row.amount), BigInt(opening.amount))-spent(opening.date,asOf)).toString();
          position.observedAt = movements.at(-1)?.occurredAt ?? opening.date;
          position.source = "calculated_cash";
          position.status = BigInt(position.nativeMinor) < 0n ? "conflict" : "known";
        }
      } else {
        const snapshots = (shared ? (shared.snapshots.get(account.id) ?? []).filter((row) => row.observedAt.slice(0, 10) <= asOf)
          : await this.database.all<SnapshotRow>(`
          SELECT ${SNAPSHOT_COLUMNS}
          FROM balance_snapshots WHERE account_id = ? AND substr(observed_at, 1, 10) <= ?
          ORDER BY substr(observed_at, 1, 19) DESC, rowid DESC
        `, [account.id, asOf])).filter(s=>!credit.ignoredSnapshots.has(s.id));
        let latest = snapshots[0];
        if (latest) {
          // CAP-06: same-moment balances of a day-precision statement resolve to the end of the day's operation chain.
          const sameMoment = snapshots.filter((row) => row.observedAt.slice(0, 19) === latest!.observedAt.slice(0, 19));
          let conflicting = sameMoment.some((row) => row.amount !== latest!.amount || row.currency !== latest!.currency);
          const chainEnd = conflicting && sameMoment.every((row) => row.currency === latest!.currency) ? sameTimeChainEnd(sameMoment) : null;
          if (chainEnd) { latest = sameMoment.find((row) => row.id === chainEnd.id)!; conflicting = false; }
          position.observedAt = latest.observedAt;
          position.source = latest.source;
          position.status = conflicting || latest.currency !== account.currency ? "conflict" : "known";
          if (position.status === "known") {
            if (credit.unavailableSnapshots.has(latest.id)) position.status="missing_balance";
            else {
              const detail=credit.bySnapshot.get(latest.id);
              position.nativeMinor=detail?.netMinor??latest.amount;
              if(detail)position.balanceBreakdown=detail;
              const entries = shared ? (shared.entries.get(account.id) ?? []).filter((row) => row.occurredAt.slice(0, 10) <= asOf)
                : await this.database.all<EntryRow>(`${ENTRIES_SQL} AND e.account_id = ? ORDER BY e.occurred_at, e.id`, [asOf, account.id]);
              const base = latest;
              // CAP-08: a balance read from the bank's page is compared with the previous observation plus the entries between.
              const previous = latest.pageObserved ? snapshots.find((row) => row.observedAt.slice(0, 19) < base.observedAt.slice(0, 19)) : undefined;
              if (previous && previous.currency === account.currency && !credit.unavailableSnapshots.has(previous.id)) {
                const between = entries.filter((row) => afterObservation(row, previous.observedAt) && !afterObservation(row, base.observedAt));
                const calculated = sumMinor(credit.bySnapshot.get(previous.id)?.netMinor ?? previous.amount, between);
                position.reconciliation = { calculatedMinor: calculated, differenceMinor: (BigInt(position.nativeMinor) - BigInt(calculated)).toString(),
                  fromObservedAt: previous.observedAt, entries: between.length };
              }
              // CAP-07: operations imported after the observation move the balance by exactly their amounts.
              const later = entries.filter((row) => afterObservation(row, base.observedAt));
              if (later.length) {
                position.nativeMinor = sumMinor(position.nativeMinor, later);
                position.calculation = { fromObservedAt: base.observedAt, entries: later.length };
                position.source = "calculated_bank";
                position.observedAt = later.at(-1)!.occurredAt;
                delete position.balanceBreakdown;
              }
            }
          }
        }
      }
      const manualEvidence = manual.find((m) => m.accountId === account.id || `manual:${m.seriesId}` === account.id);
      if (manualEvidence) {
        position.manualEvidence = manualEvidence;
        const boundary = monthEnd(manualEvidence.period);
        const bankHasAuthority = account.type !== "cash" && position.observedAt && position.observedAt.slice(0, 7) >= manualEvidence.period;
        if (bankHasAuthority) {
          manualEvidence.comparison = position.observedAt!.slice(0, 7) === manualEvidence.period ? "month_precision" : "older_evidence";
          if (manualEvidence.comparison === "month_precision" && position.nativeMinor !== null && manualEvidence.amountMinor !== null) {
            manualEvidence.differenceMinor = (BigInt(manualEvidence.amountMinor) - BigInt(position.nativeMinor)).toString();
          }
        } else {
          if (account.type === "cash" && manualEvidence.amountMinor !== null) {
            const opening = await this.database.get<{ amount: string; date: string }>(`
              SELECT CAST(balance_minor AS TEXT) AS amount, opening_date AS date FROM cash_opening_balances
              WHERE account_id = ? AND currency = ? AND opening_date <= ?`, [account.id, account.currency, boundary]);
            if (opening) {
              const recorded = await this.database.all<{ amount: string }>(`
                SELECT CAST(amount_minor AS TEXT) AS amount FROM ledger_entries WHERE account_id = ? AND currency = ?
                AND substr(occurred_at,1,10) BETWEEN ? AND ?`, [account.id, account.currency, opening.date, boundary]);
              const calculated = recorded.reduce((sum, row) => sum + BigInt(row.amount), BigInt(opening.amount))-spent(opening.date,boundary);
              manualEvidence.differenceMinor = (BigInt(manualEvidence.amountMinor) - calculated).toString();
              manualEvidence.comparison = "cash_record_gap";
            }
          }
          delete position.balanceBreakdown;
          position.source = account.type === "cash" ? "manual_cash" : "manual_document";
          position.observedAt = manualEvidence.period;
          position.precision = "month";
          position.nativeMinor = manualEvidence.amountMinor;
          position.status = manualEvidence.conflicting ? "conflict" : "known";
          if (account.type === "cash" && position.nativeMinor !== null) {
            const later = await this.database.all<{ amount: string }>(`
              SELECT CAST(amount_minor AS TEXT) AS amount FROM ledger_entries WHERE account_id = ? AND currency = ?
              AND substr(occurred_at,1,10) > ? AND substr(occurred_at,1,10) <= ?`, [account.id, account.currency, boundary, asOf]);
            position.nativeMinor = (later.reduce((sum, row) => sum + BigInt(row.amount), BigInt(position.nativeMinor))-spent(boundary,asOf,false)).toString();
            if (BigInt(position.nativeMinor) < 0n) position.status = "conflict";
          }
        }
      }
      position.carriedForward = !!position.observedAt && (position.precision === "month" ? monthEnd(position.observedAt) : position.observedAt.slice(0, 10)) < asOf;
      if (position.status === "known" && position.nativeMinor !== null) {
        const rate = account.currency === currency
          ? { rate: "1", source: "identity", publicationDate: asOf }
          : rates.find((row) => row.base === account.currency);
        if (!rate || !new ExactDecimal(rate.rate).isFinite() || !new ExactDecimal(rate.rate).gt(0)) {
          position.status = "missing_rate";
        } else {
          position.rate = rate.rate;
          position.rateSource = rate.source;
          position.publicationDate = rate.publicationDate;
          position.rateStale = (Date.parse(asOf) - Date.parse(rate.publicationDate)) > 7 * 86_400_000;
          position.reportMinor = new ExactDecimal(position.nativeMinor)
            .mul(rate.rate).mul(new ExactDecimal(10).pow(currencyMinorDigits(currency) - currencyMinorDigits(account.currency)))
            .toFixed(0);
        }
      }
      if (!includePosition || includePosition(position)) positions.push(position);
    }
    const known = positions.filter((position) => position.reportMinor !== null).map((position) => BigInt(position.reportMinor!));
    return { asOf, currency, positions, knownAssetsMinor: known.filter((v) => v > 0n).reduce((a, b) => a + b, 0n).toString(),
      knownLiabilitiesMinor: known.filter((v) => v < 0n).reduce((a, b) => a - b, 0n).toString(),
      knownNetMinor: known.reduce((a, b) => a + b, 0n).toString(), completeNetWorthMinor: null,
      unvaluedCount: positions.length - known.length, carriedForwardCount: positions.filter((p) => p.carriedForward).length };
  }

  async capitalHistory(requestedDate: string | undefined, currency: ReportCurrency, includePosition?: (position: CapitalPosition) => boolean, cash:readonly CashOutflow[]|CashFactsInput=[], reads?:CapitalReads): Promise<CapitalHistoryPoint[]> {
    const facts=cashFactsOf(cash);
    const asOf = isoDay(requestedDate, this.now().toISOString().slice(0, 10));
    // Month-end dates run to the end of the current month; one shared read serves them all.
    const shared=reads&&reads.currency===currency&&reads.lastDate>=monthEnd(asOf.slice(0,7))?reads:await this.capitalReads(monthEnd(asOf.slice(0,7)),currency);
    const rows = await this.database.all<{ period: string }>(`
      SELECT period FROM manual_position_facts
      UNION SELECT substr(observed_at,1,7) FROM balance_snapshots
      UNION SELECT substr(opening_date,1,7) FROM cash_opening_balances ORDER BY period`);
    const periods = [...new Set([...rows.map(r=>r.period),...facts.outflows.map(e=>e.date.slice(0,7)),...facts.balances.map(b=>b.period)])].sort().map(period=>({period})).filter(({ period }) => /^\d{4}-(0[1-9]|1[0-2])$/u.test(period) && period <= asOf.slice(0, 7) && monthEnd(period) <= asOf);
    const history: CapitalHistoryPoint[] = [];
    // These date reads are independent. A small batch keeps the host query pipe busy without
    // queuing the entire history; Promise.all retains chronological output despite completion order.
    for (let offset=0;offset<periods.length;offset+=4) {
      const views=await Promise.all(periods.slice(offset,offset+4).map(({period})=>this.capital(monthEnd(period),currency,includePosition,facts,shared.credit,shared)));
      for(const view of views)history.push({ ...capitalCashBreakdown(view), asOf: view.asOf, knownMinor: view.knownNetMinor, knownAssetsMinor: view.knownAssetsMinor, staleRateCount: view.positions.filter(p => p.rateStale).length, valuedCount: view.positions.length - view.unvaluedCount,
        missingCount: view.unvaluedCount, manualCount: view.positions.filter((p) => p.source === "manual_document" || p.source === "manual_cash").length });
    }
    return history;
  }

  async spending(requestedMonth: string | undefined, currency: ReportCurrency): Promise<SpendingView> {
    const thisMonth = this.now().toISOString().slice(0, 7);
    const parsed = parseReportMonth(requestedMonth);
    const month = parsed && parsed < thisMonth ? parsed : shiftMonth(thisMonth, -1);
    const previousMonth = shiftMonth(month, -1);
    const rows = await this.database.all<{ month: string; code: string; name: string; amount: string | null }>(`
      SELECT substr(entry.occurred_at, 1, 7) AS month,
        COALESCE(parent.code, category.code, 'uncategorized') AS code,
        COALESCE(parent.display_name, category.display_name, 'Без категорії') AS name,
        CASE WHEN entry.currency = ? THEN CAST(entry.amount_minor AS TEXT)
          ELSE CAST(valuation.converted_amount_minor AS TEXT) END AS amount
      FROM ledger_entries entry JOIN accounts account ON account.id = entry.account_id
      LEFT JOIN category_assignments assignment ON assignment.rowid = (
        SELECT inner_assignment.rowid FROM category_assignments inner_assignment
        WHERE inner_assignment.ledger_entry_id = entry.id ORDER BY assigned_at DESC, rowid DESC LIMIT 1)
      LEFT JOIN categories category ON category.id = assignment.category_id
      LEFT JOIN categories parent ON parent.id = category.parent_id
      LEFT JOIN ledger_entry_valuations valuation ON valuation.ledger_entry_id = entry.id AND valuation.target_currency = ?
      WHERE account.owner_scope = 'PERSONAL' AND entry.entry_kind = 'terminal_personal_expense' AND entry.direction = 'debit'
        AND substr(entry.occurred_at, 1, 7) BETWEEN ? AND ? ORDER BY entry.occurred_at, entry.id
    `, [currency, currency, previousMonth, month]);
    const current = rows.filter((r) => r.month === month);
    const previous = rows.filter((r) => r.month === previousMonth);
    const sum = (items: typeof rows) => items.reduce((total, row) => total - BigInt(row.amount ?? "0"), 0n);
    const missingValuations = rows.filter((r) => r.amount === null).length;
    const currentMinor = sum(current);
    const previousMinor = previous.length ? sum(previous) : null;
    const categories = [...new Set(rows.map((r) => r.code))].map((code) => {
      const selected = current.filter((r) => r.code === code);
      const preceding = previous.filter((r) => r.code === code);
      return { code, name: rows.find((r) => r.code === code)!.name, currentMinor: sum(selected).toString(),
        previousMinor: previousMinor === null ? null : sum(preceding).toString(), count: selected.length,
        currentMissingValuations: selected.filter((r) => r.amount === null).length,
        missingValuations: [...selected, ...preceding].filter((r) => r.amount === null).length };
    }).sort((a, b) => BigInt(a.currentMinor) > BigInt(b.currentMinor) ? -1 : BigInt(a.currentMinor) < BigInt(b.currentMinor) ? 1 : a.name.localeCompare(b.name));
    return { month, previousMonth, currency, currentMinor: currentMinor.toString(), previousMinor: previousMinor?.toString() ?? null,
      deltaMinor: previousMinor === null || missingValuations || !current.length ? null : (currentMinor - previousMinor).toString(),
      currentMissingValuations: current.filter((r) => r.amount === null).length,
      previousMissingValuations: previous.filter((r) => r.amount === null).length, previousCount: previous.length,
      count: current.length, missingValuations, uncategorizedCount: current.filter((r) => r.code === "uncategorized").length, categories };
  }
}
