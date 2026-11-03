# Report refresh after statement imports (RRF-01–06)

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
| `terminal_personal_expense` debit | `eur` = EUR value (positive). Group: the single group already used for the same provider and description; otherwise the report group named exactly like the entry's ledger category; otherwise the report group the category policy maps that category to; otherwise `Інше`, `unresolved: true`. `originalCategory` keeps the ledger category name. |
| Credit linked to a report purchase (`waveRefundReportRowId`) | Reimbursement row through the existing `projectWaveReimbursements`. |
| `unlinked_transfer_out` debit, or a payment to a person (`personal-p2p`) without recipient history | `Призначення не з’ясоване`, `excluded: true`, `unresolved: true`, as the curated unknown-purpose rows. |
| Own transfers, FX, owner draws, unlinked incoming transfers, other personal credits | No row (not spending). Counted. |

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

A rehearsal runs the same command on a restored copy of the backup (`MONEYWAVE_DATA_DIR`) before the live run. After the live run the stage container restarts so the «Звіт потребує перерахунку» state clears.

## RRF-06 — Acceptance

- Synthetic unit tests: expense with merchant history, expense mapped by category, expense without category, reimbursement, unknown transfer, ignored transfer/FX/credit, business income and tax deltas, explicit fee, month creation, untouched months, idempotent second run, refusal on reclassified history.
- Rehearsal on the restored copy: no unexpected reclassification, valuations complete, invariants hold, overlay preserved.
- Live: same counts as the rehearsal, readback, stage restart; the owner sees September and October filled.

Not in scope: re-estimating transfer gaps, embedded provider fees or FX for new periods, new categorization with Codex, rewriting curated rows or months, cash and investment projections.
