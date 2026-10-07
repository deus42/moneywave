# Budget category history and payment context

Status: implemented and verified locally and on private stage 2026-10-06. Owner review of 2026-10-05 selects B: compare known recorded spending on matching dates, with unconfirmed statement completeness disclosed. The dated statement-balance and limiting-account additions are included. Extends UIV-05/UIN-06; retains BUD-01–03, BUD-06, PER-04, CSH-01 and INV-01–07.

## BCI-01 — Scope and composition

Use the existing Budget category → Operations → operation panel flow. Preserve the category identity in private tab memory, selected period, all search/source/category/type filters, Reset, sticky day groups and daily totals, conditional unassigned-refund adjustment and every operation field. Keep the shared header/ticker, Overview, Investments and Budget summary/table unchanged.

Add category monthly spending/budget history, a previous-month comparison and the three largest payments. The comparison is the fourth fact of the category card, after Різниця, with the same label/value grammar and at most three short lines (window and base, the completeness note for B, the limiting account); the full explanation is its hover title. On phones the card is a grid: Витрачено, then Бюджет and Різниця side by side, then the comparison under a hairline. Put the selection subtotal below the filters; it remains distinct from the full category total and its amount shows only when it differs from the category actual. Rows omit the category chip inside the drill-down. On wide screens history/top use the existing right column as plain titled cards (no disclosure), replaced by the open operation panel without moving the list; the column has no background or padding of its own. From 701 to 1179 px both blocks are disclosures that start open side by side; on phones they start collapsed and remain reachable before the list. Reuse the existing record/history/focus/discard mechanisms.

Budget excess remains at least as prominent as previous-month growth; growth itself uses neutral styling. Exact facts and selected-month values retain two decimal places. Chart ticks use round units without cents; month labels are three-letter names without dots (Січ … Гру) and fit 12 months in the right column and on phones. The chart subtitle is the month range it shows. Call the plan «Бюджет» everywhere; the «Перевищення» legend entry appears only when a shown month exceeds its budget. Inspecting a chart month changes only its explanation, never the global period, URL, filters or list. Do not add amount sorting.

## BCI-02 — Monthly history and plan parity

The server reads at most 12 calendar months. A monthly selection shows that month and up to five preceding months. A year/full-history/range selection shows at most the last 12 intersecting months up to the current month (a range that reaches past today has no future months), labelled by the month range, while the category header keeps its existing period figures. Partially selected edge months are marked; the history is not an alternative period total. Months before the first month with data are not drawn; gaps after it stay visible. The inspected month defaults to the latest shown month with data.

For each month use the same `summary`, `effectiveRows`, `isCashflowRow` and `budgetFor` semantics as Budget. Preserve signed category refunds, overrides, exclusions and split shares. Unassigned monthly refunds remain outside the category. Return integer EUR cents. A budget schedule's monthly value is independent of today's plan. Distinguish an explicit zero from an absent setting; absent budget is null, never inferred from spending. Draw a stepped historical budget line, break it at missing plans, and show an excess cap for every over-budget month.

A month is complete **by the current report standard** only when its original month entry is not partial/manual-only, has zero unknown amount, lies entirely within original `report.coverage`, and ends before today. Do not turn cash/collection extensions into statement coverage. BUD-06 uses these guards for its completeness label; its individual-payment detector can retain known payments from incomplete history. Neither rule proves continuous statements per account.

A report-complete month with no category payments is zero. A month without data is a gap. A partial month shows its known subtotal with incomplete status; no known payments there is not proof of zero spending. History failure leaves the current context/list usable. A revision mismatch discards the stale history instead of displaying it beside newer totals.

## BCI-03 — Explicit account and report evidence

The needed account set must be independent of the selected category, search, source filter and current-month activity. Several cards on one ledger account count once. Never use provider/name matching, all capital accounts or only accounts with current category spending.

Current reusable identity paths are exact report-row IDs → `ledger_entries.id` → `account_id`, and report source SHA-256 → committed `import_batches` → `source_records` → transaction/balance account IDs. The row-ID join is already used by the Waves reader; `report.sources` retains hashes. There is no existing typed `budgetAccounts` manifest or processed per-account interval field. These paths establish identities, not an already implemented category-coverage contract.

Before enabling B, the reader must derive and return the full represented operating-account set using these explicit links across the original report, not just selected payments. Include inactive accounts represented by report-bound statement evidence, including balance-only evidence. Cash-only, manual-position, broker and wallet observations do not supply bank coverage. Scope/type exclusions require recorded account metadata; a retained bank row with a missing/conflicting identity is an unavailable result, not a silently omitted account. An account's creation timestamp is not its opening date. Exclude a closed/not-yet-open account for a window only when an accepted explicit validity interval supports that exclusion.

The implementation must prove that this set covers the reporting scope before it is described as the accounts of Budget. Exact identity for some rows alone is insufficient. If the legacy report/source links cannot establish that set, return `account_scope_unknown` with a reason; do not invent a manifest, infer it from bank labels or write financial metadata on read. The chart, top payments and report-complete historical comparisons remain independently usable.

The bounded reader proves this set using every original ledger/statement row and every report-bound committed statement artifact. Each original bank row must resolve to one ledger account with evidence in those artifacts. Every posted/unresolved financial source record must resolve to an account; contradictory account/amount evidence invalidates the set. Recorded bank/card/current/checking account types supply operating membership; recorded cash/broker/wallet types cannot supply it. Unknown source/type metadata or an unbound report hash makes B unavailable. No current-activity or account-creation-date heuristic removes a member.

## BCI-04 — Current-month comparison B

Compare known category spending for 1–d of the current month against 1–d of the previous month. The previous month must satisfy BCI-02's report-complete standard. A selected completed month instead compares full totals only when both months pass that standard; other incomplete historical months have no percentage comparison. Year/full-history/range category headers have no previous-month comparison.

For every needed account, select the latest exact-day observation already supported by the same report:

- a dated transaction linked to that account and the report's recorded statement evidence; or
- a dated balance from the same successfully committed imported statement included in `report.sources` by exact artifact hash and source-record/account linkage.

A statement-derived balance may advance a quiet account beyond its last payment. A carried-forward balance, owner-declared date, upload receipt, manual monthly valuation, market observation or balance from an import not included in the report cannot advance the window. Account page `dataThrough` alone is insufficient: it mixes transaction/balance/manual dates and is independent of report freshness. Do not synthesize a day for a month-only observation.

The common cutoff is no later than today, original report support and the earliest eligible account observation. Clamp d to the number of days in the shorter month. A cutoff before this month's first day, unknown needed account evidence, missing preceding support or relevant month-only expense allocation makes comparison unavailable with a reason. A more recent unrelated balance must not rescue a stale report. The read must use one coherent report/overlay/evidence snapshot or reject a version change.

Sum effective category rows inside the two exact windows with Budget's inclusion/correction rules. Do not trim the category's existing period total or prorate monthly budgets. Unassigned month-only refunds are never allocated to a category/day. Absolute change is available for the known sums; percentage requires a positive previous sum. A known-payment zero in incomplete coverage is labelled as such.

Labels: «1–5 жов проти 1–5 вер · було €…» (dates in short words, [UIP-01](ui-pro.md#uip-01--words)), «повнота виписок не підтверджена» and the limiting account with its cutoff, the account name linking to the existing Accounts page: «дані Erste до 3 жовт.». A full-month comparison reads «було €… у серп. 2026» with the percentage beside the value. An unavailable comparison shows «—» and a short reason. Name the account as well as the provider when a bank has several accounts; display all tied limiters compactly. Use recorded account ID internally, with no account/category identifiers in navigation URLs. Unknown evidence must identify the affected account when its identity is known.

B reduces the effect of a known lagging account; it cannot detect a missing statement inside a month. Do not describe its date as guaranteed complete coverage. With only transaction evidence it can conservatively shorten the window for an inactive account; the limiter explanation exposes that reason. Capturing verified statement intervals is deferred A, a separately specified import/metadata change. A source-header period is admissible after account identity, processing, report inclusion and interval-gap checks; a SQL migration is not assumed in advance.

## BCI-05 — Largest payments

Rank the three largest effective positive payments that actually contribute to the selected category/period's Budget actual. Exclude unresolved/excluded/historical estimates, own transfers/FX, other payers/deposits, refunds, cash-only and collection-only spending. Follow CSH-01 and existing collection inclusion without duplicating linked payments. «Підтверджена» means a persisted source/accepted correction with resolved amount/date/category, not an additional checkbox or proof of full monthly coverage.

A split payment ranks by this category's parts, not the whole parent debit. Sum same-category parts of one parent into one payment; parent and children never contribute twice. Preserve constituent row IDs so the actual allocation and any BUD-06 finding remain explainable. Ties use newer date, then stable ID. «Решта оплат» sums remaining positive candidates, not category net minus top. Show an empty state if no candidates exist and disclose incomplete known-payment scope where appropriate.

Use the exact existing BUD-06 finding ID/reason for «Незвична сума»; ranking creates no new anomaly. An aggregated payment does not inherit an anomaly on all parts. Search/type/source filters do not change category top. Opening a top payment outside the visible list keeps filters and disables list stepping for that record; close restores focus to its top button. Preserve native amount, original bank description, manual-change flag, trip/event, purchase links and budget context.

## BCI-06 — Read interface and failures

One bounded protected read takes category identity, selected period and expected revision. Private category/account labels remain outside navigation URLs and persisted browser storage. Reuse existing same-origin/session/CSRF transport for a JSON read body; no financial write, import, recalculation, remote request or new host credential path.

`POST /api/category-insights` accepts `{category, period, revision}` in bounded JSON. It returns the original report digest with the revision; the browser discards a different digest. The store serializes the read with workspace operations and checks its change stamp before/after all source reads. Revision/evidence races return 409; invalid scope returns 400; absent Origin/CSRF/session is denied. No URL query contains the category identity.

Return revision/report identity, period/category context, monthly actual/plan/coverage basis, comparison windows/known sums/delta/optional percent, availability reason and limiting accounts, plus top candidates and their existing finding/constituent IDs. Represent absent data explicitly. Keep totals authoritative on the server; no parallel financial algorithm in the browser. Validate bounds and category identity, reject unsupported ranges and stale revisions, and retain current list/context when the insight read fails.

## BCI-07 — Acceptance and delivery

- History actual/plan equals Budget for identical month/category/revision: variable budgets, absent/explicit-zero plan, empty complete month, gap/partial month, refunds, corrections, exclusions and cash-only.
- Prove exact report/ledger account membership, balance-only/inactive represented accounts, multiple cards collapsing to one account, unknown/conflicting IDs and no provider/name guessing. Source hashes, account scope and source-record linkage are mandatory.
- For B, a quiet account's dated report-bound statement balance advances its cutoff; a new/uncommitted/upload-only/unrepresented artifact, manual month balance or unrelated account cannot. Test several accounts, tied limiters and limiter navigation, missing evidence and a report lagging behind imported data. Include short months/leap February, zero baseline and a relevant month-only expense. Retain the unconfirmed-completeness label even when a latest balance exists.
- Top payment parity: category split share/multiple same-category parts, equal-amount stability, linked payment counted once, exclusions/cash/refunds, incomplete known facts and exact BUD-06 findings. Verify opening a result outside the filtered list and restoring its focus.
- HTTP reads reject stale revision/invalid scope and leave original report, overlay, ledger/balances and revision unchanged. A concurrent data change cannot combine versions.
- Real renderer/browser at default desktop, 1100 and 390 px: all original header/filter/day/panel fields, collapsed phone disclosures, chart inspection, privacy, keyboard, Back/Forward/focus/discard, no overflow/errors, fixed list while the inspector opens.
- Before application release: focused tests, `pnpm verify`, diff review and actual browser acceptance. Use a coherent immutable local release source that preserves accepted existing features plus the owned change; an arbitrary HEAD plus only new files is not an accepted baseline. Check the existing stage deployment lock before cutover. Follow AGENTS.md/docs/staging.md for verified backup, asset identity, unchanged-data readback and restart recovery. This specification itself triggers no deployment, Git operation, financial mutation or migration.

## Presentation revision 2026-10-06

Owner review («UI не ідеальний»): the comparison moved from a separate four-line block into the card's fact row, the right column lost its inherited sidebar background and desktop collapse controls, month labels no longer collide in a 12-month history, a year no longer shows future months or inspects an empty December, and history no longer starts with months before the data. No calculation, eligibility or read contract changed except stopping a year/range history at the current month.

## Implementation evidence and retained limitation

The synthetic encrypted-schema suite proves the report/ledger/source/account joins, quiet and balance-only membership, exact-day/report-bound balance cutoff, source conflicts, freshness and unchanged protected reads. Projection checks cover Budget parity, zero/absent/ended budgets, partial history, splits, existing BUD-06 findings and short-month matching. Desktop, middle and phone browser checks use the actual renderer on invented data; the list keeps its position/width when the panel opens.

The current legacy report is not a complete typed account manifest. A minimal query-only local check does not establish all source bindings; preceding-month report completeness can also suppress comparison. These remain explicit unavailable states. This increment does not refresh the report, backfill evidence, change financial metadata or implement continuous statement intervals. A requires separately scoped import/report provenance work. Stage asset/browser/restart acceptance is recorded in the local worklog after cutover.
