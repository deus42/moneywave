# Full-history Waves and Routes

Accepted implementation contract, 2026-09-26. Extends MOV-01–04, WAV-01–11 and the common period/privacy contracts. Supersedes proximity-based wave identity and the amount-independent visible graph in WAV-07–11. Existing source disclosure, exact money and uncertainty requirements remain.

## Pipeline and boundaries

Immutable source evidence → audited normalization/matching → complete-history FIFO → period/view projection → local ECharts flow graph. Matching and owner confirmations persist in SQLCipher through an explicit operator with verified backup, preview and per-record readback. GET requests never mutate financial state. Original statements remain immutable. Repeated execution creates no duplicate entries, mappings or costs.

Import all available Zen statement periods and bind the existing owned account observation series, avoiding duplicate capital and legacy expense rows. Correct demonstrably malformed dates without changing their day. Recover a missing instrument only when exactly one same-currency balance discontinuity proves the assignment. Match internal source observations by known account identity and exact amount; explicit included fees participate in net settlement matching. Amount/date proximity alone is a hypothesis. Preserve source row order for equal timestamps.

Owner confirmations retain their provenance and actual dates, including later compensation, intermediaries, cash, loan repayments and independent crypto-funded bank inflows. A missing statement side remains missing; no inferred bank row or invented transfer date. Undated observations stay outside dated FIFO and period totals. Reconciliation gaps remain unexplained differences, separate from explicit fees and dated FX estimates.

## FIFO and roots

One salary credit creates one immutable root identified by its source entry, even when several arrive in one month. Other income, known opening balances, owner-declared external funding, loan sources and unresolved funding have distinct roots. FIFO is an accounting attribution, not proof of physical banknote lineage. Compute once over all available dated evidence before any month/year/range filter.

Consume exact integer native-currency lots by account/currency and source order. Confirmed transfers carry consumed root shares to destinations; currency conversion conserves each side independently using deterministic remainder allocation. A transfer may contain multiple roots. Expenses and explicit fees consume lots; terminal purchases do not expand the graph. Missing opening coverage creates a labelled funding gap, never a fabricated observed balance. A confirmed later compensation preserves both actual dates and discloses advance funding rather than moving either date. Hypotheses cannot propagate confirmed lineage. Loan principal returned is not salary or additional earned income.

## Calendar and display

The existing shared calendar supports month, year, arbitrary range and all history. Both views are always available. Month/year/range default to **Хвилі**; all history defaults to **Маршрути**. Explicit selection survives calendar changes and browser navigation.

**Хвилі:** one selectable salary/source root; selection highlights only its allocated shares through shared account nodes and opens its complete path. Out-of-period operations are labelled context and excluded from period statistics.

**Маршрути:** aggregate directed account/currency/status paths in the selected period, retaining exact member operations and root allocations for drill-down. Period statistics use each leg's actual date, not the root date. Undated evidence has a separate disclosure and never enters a calendar bucket.

The calculation identity is the actual account plus currency. The main visual identity is the institution: exactly one location per bank, with its accounts and currency conversions nested inside it. Return flows connect the same locations; they must not clone bank nodes. Clicking a bank or ribbon expands visual account/operation detail in place, preserving the overview and selected salary. A graph click must not navigate to a transaction page. Links use positive EUR-equivalent principal; native amounts, valuations, dates and evidence remain available in the expanded view. Missing valuation is disclosed, not replaced with a rate. Explicit fees, FX estimates and residuals have separate amounts and statuses. No income total may sum repeated movement of the same principal.

Broker cash-flow evidence contributes only real contributions/withdrawals, with missing bank counterparts explicit; NAV observations are not transfers. Crypto receipts, transaction fees, staking and tokens retain their layer and source references; internal events do not multiply capital flows. Unreconciled crypto coverage stays explicit.

## Acceptance

- **WAV-12:** deterministic, idempotent historical normalization/mapping; immutable originals; protected mutation preview, backup and itemized readback; unresolved cases remain visible.
- **WAV-13:** stable income roots and full-history FIFO; exact native allocations, several salaries per movement, terminal consumption, explicit fees, cross-currency rounding, opening gaps, refund/loan/advance handling; no duplicate consumption.
- **WAV-14:** both modes in every period; stable explicit mode choice; full-path context distinct from date-filtered totals; exact aggregate membership and conservation.
- **WAV-15:** local flow rendering with one institution node, return ribbons and share-based selection; accessible in-place visual expansion of banks and routes; desktop/mobile no page overflow; all monetary labels/tooltips/geometry masked together; no remote assets or data transmission.
- **WAV-16:** source coverage includes bank/owner/manual/broker/crypto evidence with honest missing-side/undated/reconciliation status. GET leaves stored data unchanged. Full verification and private-stage restart/readback complete delivery.

Unknown cash proceeds never become FIFO lots through a reference-rate estimate. The NEAR node covers owned native/wrapped/staked NEAR as one investment position; internal principal movements are omitted from external funding, while missing rewards and reconciliation coverage remain explicit.

## Corrective mapping acceptance

A provider FX order without a timestamp can be connected to its dated settlement only through verified source structure and exact economic evidence. For the Privat journal, require adjacent original rows, identical receiving account, sold currency and exact sold amount, and a unique one-to-one assignment across all adjacent candidates. Retain the blank original date and label the resolved timestamp as the settlement timestamp. Materialize only the sold-currency debit; the order's apparent foreign-currency credit to the local-currency account is evidence of that same conversion, not another asset. Attach it to the actual proceeds without manufacturing another ledger credit. Reject ambiguous assignments atomically.

Verify complete real salary paths through operating account, FX sale, owner draw and onward transfers where the source evidence contains those steps. Passing graph interaction tests without this check does not establish completion.

Owner-confirmed source constraints are encrypted, auditable facts. They constrain reconciliation without inventing exact amounts, dates, intermediate legs or per-operation assignments. Loan repayment and compensation remain distinct from earned income. Bank interest can contribute to balances without becoming a prominent salary-wave source. Approximate historical funding targets are search hints, never ledger values.

## Mapping completion gate (WAV-17–20)

- **WAV-17:** Review accepted links as well as unlinked transfers. Corrections retire the previous group with an optimistic membership check and an audit record; archive its exact legs in encrypted audit and keep its group, costs and original source bytes. Replacement groups are disjoint and applied atomically. An explicit owner correction supersedes an older annotation with before/after evidence. Repeated preview must be empty.
- **WAV-18:** Confirmed card/account aliases use dated, same-provider, same-currency balance identities before FIFO. Keep original account references available in details. Detect conflicting periods, alias cycles and duplicate economic observations; never merge by amount alone. A business card key draws on the business balance. Main graph identities are Privat business, Privat personal, and one location for each other institution; currency stays in detail. Salary roots use the encrypted owner-confirmed employer label.
- **WAV-19:** The NEAR evidence view includes native receipts and fungible-token events with original references and exact quantities. Wrap/mint/burn, swaps, staking and parent transaction layers are internal position activity, never independent external capital. Daily market valuations are estimates, not observed sale proceeds or fees. Broker portfolio performance remains separate from cash deposits. Owner-confirmed origins and intermediate routes can be known while individual exchange fills and costs remain unavailable; expose these as separate coverage fields.
- **WAV-20:** Valid salary credits, known origins, account migrations, fees and owner-excluded one-off settlements are not unresolved transfer matches. Excluding a one-off from the graph must preserve its ledger and FIFO effect and its actual confidence. Expose remaining material transfer IDs and reasons in a mapping audit. Significant unresolved transfers block graph redesign/deployment; finish the mapping or ask a specific evidence-backed question first. Verify on the full raw ledger, including terminal debits, not on the filtered graph entries.

For WAV-20, source statement transfer evidence takes precedence over an ambiguous automatic spending category. A debit imported as a terminal expense still enters the mapping audit when the original bank category or transfer MCC identifies a person-to-person transfer, unless an explicit owner correction or consistently categorized recurring final payee establishes consumption. The recurring rule requires at least three categorized payments with the same account and payee description. Owner-confirmed intermediary routes may identify cash EUR without asserting a particular payout amount or date. Rounded manual cash observations are approximate checks: their differences must be labelled approximate, and exact-match suggestions cannot close a transfer or create a FIFO lot.

Statement-marked refunds and same-account equal-amount reversals remain account details and retain their actual FIFO effect; they do not create unknown transfer routes.
An outgoing bank transfer whose statement identifies the owned broker may reach the existing broker node with source-level destination evidence, even when the broker statement stops earlier. Its missing broker-side receipt remains explicit and no synthetic deposit is created.
An explicit same-currency ATM withdrawal may create an auditable owned-cash counterpart for the exact bank amount and date. This does not imply that any later cash deposit used those particular notes; rounded manual cash positions remain approximate.
A masked destination card repeatedly confirmed against one institution can identify that institution on a later outgoing bank entry when the receiving statement is missing. Require at least two earlier confirmed transfers from the same source account with exactly the same masked payee description and one unambiguous receiver provider. Label this as a historical destination inference, distinct from a recipient named in the current statement. Keep the current receiving transaction and its amount unresolved; do not promote a destination identity into an exact pair.

No interface completion is claimed until the mapping audit passes, the full paths are checked on real data and in-place expansion fits the actual desktop/mobile viewport. Missing trade fills, unknown fees and the unreconciled NEAR position remain disclosed even after economic origins are identified.

For an owner-confirmed credit facility, a native FIFO shortage may be attributed to revolving credit only when the debit has an actual negative statement balance. Later credits repay that derived outstanding principal before becoming available for onward attribution; an observed negative opening balance participates in the same repayment calculation. This is a labelled read-model attribution, not a fabricated loan transaction or limit. Unproven shortages retain their coverage-gap status. A confirmed zero-net same-account migration is retained in evidence without creating or consuming origin lots.
