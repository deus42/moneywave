# Bank balances between observations: calculated, observed in George, compared (CAP-07–08)

Owner report, 2026-11-03: after the Erste update and the report refresh, the Erste balance was wrong. Cause: the automatic Erste update imports George transaction CSVs, which carry no balance, so the position stayed at the last statement balance (3 September) although operations were imported through 31 October. Owner decision the same day: «do both calculate and compare».

Extends [CAP-01/03/05/06](../specification.md#cap--accounts-cash-positions-and-capital) and [account integrations](account-integrations.md). No migration, new provider, external request or report change.

## CAP-07 — Calculated balance after the latest observation

- **Scope.** Own non-cash accounts whose latest eligible observed balance (statement, bank API or a CAP-08 bank-page observation, after CAP-06) is known, with ledger entries in the account currency dated after it and on or before the capital cutoff.
- **After the observation:**
  - for a day-precision observation (time `00:00:00`, an end-of-day balance), entries on later days count;
  - otherwise, entries strictly after its timestamp count.
- **Value.** The observed net balance (the CAP credit projection's net when present) plus the exact signed sum of those entries. No rate, fee, pending item or missing operation is inferred.
- **Position:**
  - source `calculated_bank`;
  - `observedAt` is the last applied entry's date;
  - `calculation` gives the base observation's time and the number of applied entries;
  - the credit breakdown of the base observation is dropped, because its parts no longer apply.
- **Unchanged:**
  - accounts without later entries keep the observed balance exactly as before;
  - cash accounts keep CAP-04;
  - a conflicting or unavailable observation stays as it is and is not rolled forward.
- **History.** Capital history uses the same rule for every date, so a month end after the observation includes that month's operations instead of carrying the older balance forward.

## CAP-08 — Erste balance observed in George, compared

- **Reading.** During an automatic Erste update, after login, the local extension reads the account balance that George displays:
  - on the account overview, inside the exported account's card;
  - on the account page, inside its main content;
  - only a single visible amount is accepted: either the only amount, or the only one labelled as the balance. An available, disposable or overdraft figure never counts, and anything ambiguous or missing records nothing, leaving CAP-07 as the result.
- **Transfer.** The extension sends the displayed text once per job to the loopback bridge's `/balance` endpoint. This is Erste only and JSON `{amount}`, bounded like the other control messages. The host parses an exact amount with exactly two decimals, either thousands convention, and an optional EUR sign; anything else is rejected without effect.
- **Storage.**
  - **When:** only after that job's CSV import has verified and committed, with exactly one Erste account covered.
  - **Snapshot:** the host stores a balance snapshot with `evidence_kind` `api` (the bank's own figure, acquired automatically) and no source record, at the host's local time of reading.
  - **Audit:** a `BANK_PAGE_BALANCE_OBSERVED` audit event without amounts.
  - **Duplicates:** the same account and time with an equal amount is a no-op; with a different amount it is rejected.
  - **Status:** the integration status reports whether a balance was observed (`balanceObserved`).
- **Comparison:**
  - for a bank-page observation, the calculated value is the previous observation plus the entries after it up to the observation (CAP-07 arithmetic);
  - the position keeps the observed bank figure;
  - `reconciliation` gives the calculated value and the difference (observed − calculated);
  - a non-zero difference is shown on the account as «різниця з розрахунком» with the amount, and is never resolved silently.
- **Display.** The Рахунки table's account line replaces «залишок перенесено з попередньої дати» with «розраховано з операцій після <дата>» for a calculated balance, and shows the difference only when non-zero. No other page gains text.

## Acceptance

- **Synthetic read-model tests:**
  - a day-precision statement balance plus later entries, while same-day and other-currency entries are excluded;
  - a timestamped observation and strictly later entries;
  - the cutoff excludes later entries, and history month ends roll forward;
  - an account without later entries is unchanged;
  - a conflict is not rolled forward;
  - the credit breakdown is dropped only when rolled forward;
  - a bank-page observation equal to and different from the calculation, with its reconciliation fields.
- **Host and bridge tests:**
  - amount parsing (both conventions, sign, EUR, rejects);
  - `/balance` accepts only Erste and a single field, once per job;
  - storage only after a verified import with one covered account, duplicate equal and conflicting, and the audit event without amounts.
- **Extension tests:** the reader on a synthetic page returns the single or balance-labelled amount, and null for available-only or several unlabelled amounts.
- **Real checks (read-only, masked):**
  - after deploy, the Erste position is `calculated_bank` with 7 applied entries and the expected base date;
  - the owner's next Erste update reports `balanceObserved`;
  - the comparison is then shown or, when equal, stays silent.

Status: implemented 2026-11-03.
- **Verified:** synthetic read-model, host, bridge, extension and table tests. On the private stage since `stage-20261103164045418`, the masked check and a restart check show Erste as `calculated_bank` from the 3 September statement plus 7 operations.
- **Not yet verified:** the George reading (CAP-08) ships in extension 0.6.2, but until the owner's next Erste update reports `balanceObserved`, it is unverified on the real George page.
