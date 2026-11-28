# Report refresh after statement imports (RRF-01–07)

Owner request: 2026-10-13 («перерахуй звіт і чому за жовтень по нулям»). Statement imports and bank integrations update the ledger and account dates, but the curated report projection stayed at its 2026-10-07 state, so October showed no income or spending. This increment implements the explicit operator refresh from ING-05 / OPS-02 as an **incremental append**: it extends the existing curated report with ledger operations it does not yet contain and never rebuilds or rewrites curated history.

## RRF-01 — Derived ledger state first

Run the established autonomous analysis (`runAutonomousAnalysis`, the same steps as `refreshDerivedState`): workspace category rules, category policy, undated recovery, FX repair, provider FX evidence, reclassification preparation, movement discovery and reconciliation, costs, entry classification and personal categorization. The optional Codex categorizer is disabled for this command: entries that would need it stay uncategorized and are counted. ECB/NBU public rates are the only external requests (MW decision on public FX).

Stop before writing the report when any previously classified entry changes its entry kind, when a previously categorized entry changes category, or when unclassified entries remain in the refreshed window.

## RRF-02 — EUR values for new entries

New entries without an EUR valuation get one through `ValuationService.materialize` scoped to exactly those entries, using official ECB/NBU rates loaded for the needed window. Existing valuations are never deleted or rewritten. A missing rate or an unavailable rate source stops the refresh. A source counts as unavailable only after three attempts (2026-11-03): the ECB data API can answer a gateway error while it builds an uncached series and serve the same query moments later. Each historical ECB or NBU request is retried twice, after short pauses, on a network failure or a 429/5xx answer. Any other answer fails at once, and no other source or rate is substituted.

## RRF-03 — Which operations become report rows

Candidates are ledger entries on personal accounts that no report row represents (by row id or `sourceRefs.ledgerEntryId`) and that are dated after the last report row of the same account. Older unrepresented entries are counted, not added.

| Entry | Report row |
|---|---|
| `terminal_personal_expense` debit | `eur` = EUR value (positive). Group: the single group already used for the same provider and description, counting the owner's row corrections (a corrected row counts in its corrected group, a row the owner excluded does not count; trip collections are not corrections); otherwise the report group named exactly like the entry's ledger category; otherwise the report group the category policy maps that category to; otherwise `Інше`, `unresolved: true`. `originalCategory` keeps the ledger category name. |
| Credit linked to a report purchase (`waveRefundReportRowId`) | Reimbursement row through the existing `projectWaveReimbursements`. |
| `unlinked_transfer_out` debit, or a payment to a person (`personal-p2p`) without recipient history | `Призначення не з’ясоване`, `excluded: true`, `unresolved: true`, as the curated unknown-purpose rows. |
| Own transfers, FX, owner draws, unlinked incoming transfers, other personal credits | No row (not spending). Counted. |

Bank category labels (2026-11-03): the refresh's automatic categorization reads the bank's own label. An online-shop label (Privat «Інтернет-магазини», «online shop/store») means purchases and is checked before the utilities rule, so it is never utilities. «Комуналка…», «Комунальні…», internet, telecom and mobile top-up labels mean utilities. Existing categories and report rows are not rewritten; a misfiled row is corrected by the owner, and from then on merchant history follows that correction.

Row ids are ledger entry ids; `source: 'ledger'`; `sourceRefs` use the canonical shape `{source:'canonical_statement', ledgerEntryId, sourceRecordId, parser, row}`; `nativeMinor`/`currency` are the ledger amount; `nativeEur` is the positive EUR value.

## RRF-04 — Months, costs and coverage

Only months that receive new rows or new business/fee evidence change; every other month stays byte-identical.

- `grossSpending` and `netSpending` increase by the new cashflow rows (`REPORT_MONTH_MISMATCH` still holds).
- `income` increases by entries that became `business_income` credits in this refresh; `tax` and `costRows` (kind `tax`) by new `tax`/`mandatory_payment` debits — the definitions that reproduce every complete curated month exactly.
- `bank` and `costRows` (kind `bank`, label «‹банк› · Комісія») increase by new `explicit_fee` debits that are not movement legs. Transfer gaps and embedded provider fees were measured by the September audit and are not re-estimated.
- `fx` stays as it is (`null` stays «not estimated»).
- `unknown` increases by new unknown-purpose rows and by new unresolved spending rows; the summary subtracts unresolved cashflow rows, so unexplained transfers stay unchanged.
- A month created by this refresh and the current calendar month are `partial: true`.
- `coverage.end` moves to the latest ledger date included; `generatedAt` to the run time; `sources` gains the committed statement artifacts that contributed; `ledgerDigest` is the post-refresh ledger fingerprint.

## RRF-05 — Installation and safety

The operator command `scripts/refresh-report.ts` (dry run by default, `--commit` to write):

1. Runs only after the operator confirms that no provider job is waiting or running; stops when the workspace revision moves during the run.
2. Creates a verified encrypted backup before any write.
3. Runs RRF-01–04, then installs through `WorkspaceStore.seed(report, true)`, which normalizes categories, keeps every override, split, collection and note, and refuses orphaned edits.
4. Reads back: month invariants, unchanged months and rows, preserved overlay, report digest equal to the ledger fingerprint.
5. Prints aggregate counts only — no amounts, descriptions or identifiers.

A rehearsal runs the same refresh on a verified backup copy before the live run; `--commit` performs the live run only after its rehearsal passed. Since RRF-07 a successful run clears the «Звіт потребує перерахунку» state itself; no container restart is needed.

## RRF-06 — Acceptance

- Synthetic unit tests: expense with merchant history, expense mapped by category, expense without category, reimbursement, unknown transfer, ignored transfer/FX/credit, business income and tax deltas, explicit fee, month creation, untouched months, idempotent second run, refusal on reclassified history.
- Rehearsal on the restored copy: no unexpected reclassification, valuations complete, invariants hold, overlay preserved.
- Live: same counts as the rehearsal, readback, stage restart; the owner sees September and October filled.

## RRF-07 — Owner button (2026-11-03)

Owner request: after bank updates the Виписки page said «Імпортовано. Звіт потребує перерахунку.» and offered nothing to do about it. The owner first asked for an automatic refresh, then corrected it: «а краще кнопкою». The click is the only trigger; imports, page reads, schedules and deploys never start a refresh.

- **Button.** The Виписки title row shows one «Перерахувати звіт» action while the report is stale and no import is running; otherwise it is absent. Nothing else is added: the cards keep their status text, no counts or explanations.
- **Stale.** The report is stale when its `ledgerDigest` differs from the ledger fingerprint at server start, or a statement upload or provider import created ledger entries since. A successful refresh makes it current.
- **Run.** The click runs RRF-01–05 on the macOS host's own connection: a verified backup copy gets the full refresh first (rehearsal); only when that passes, a verified backup of the live database is kept and the same refresh runs on it, with the RRF-05 readback. A report already matching the ledger returns at once without writing. The container asks through one allow-listed attach-channel operation (`reportRefresh`) with no SQL or parameters.
- **Exclusive.** The server refuses the click while an upload, statement processing or a provider job is waiting or running (`REPORT_REFRESH_BUSY`). While it runs, the host refuses workspace writes, imports, provider starts, the NEAR refresh and the crypto backup. A workspace change during the run aborts it (RRF-05).
- **Long click.** As MW-055: each POST answers within 20 s, `202 {pending:true}` while it works or the result; the browser asks again every 2 s with the button disabled and «Перераховую…». The host keeps the attach call alive while it works.
- **Result.** Success removes the button, clears the stale state and the provider cards' «Звіт потребує перерахунку» without a restart, and says «Звіт перераховано.». Cached reads rebuild from the new store version. The open site rereads the workspace, the selected period and capital history in place — after a successful recalculation and after an import that changed the data revision — and drops its cached Investments, Waves and category-evidence reads, so Огляд and Інвестиції open with the new report without a reload; Виписки itself is not redrawn. A chapter switch whose revision probe finds a change also rereads capital history (site audit, 2026-11-28). A failure keeps the button and says one short line: busy («Спершу дочекайся завершення імпорту.»), missing rates («Немає курсу валют для нових операцій. Спробуй пізніше.»), history that needs review — RRF-01 stops, changed rows or months («Звіт не перераховано: нові операції потребують перевірки.»), a concurrent change («Дані змінилися під час перерахунку. Спробуй ще раз.») or anything else («Не вдалося перерахувати звіт. Спробуй ще раз.»). The host log keeps only the RRF code with counts.
- **Failure safety.** A failed rehearsal leaves the live database untouched. A live run that fails after its rehearsal passed keeps the verified backup taken right before it; analysis steps that completed before the failure stay, exactly as with the operator command.
- **Operator command.** `pnpm report:refresh` uses the same job: rehearsal only by default, rehearsal then live with `--commit`.

Acceptance: synthetic tests for the job (rehearsal leaves the source untouched, a failing rehearsal blocks the live run, current report is a no-op, live run installs and clears staleness), the HTTP route (session, CSRF, empty body, busy refusal, pending/collect, error codes, staleness cleared), the host channel allow-list and busy gates, and the page controller (hidden when current, disabled while running, success and failure lines). Stage: masked real click, the button gone afterwards, a repeat read showing current, and a container restart.

Not in scope: re-estimating transfer gaps, embedded provider fees or FX for new periods, new categorization with Codex, rewriting curated rows or months, cash and investment projections.
