# Waves: complete credits and account linkage

Status: requested 2026-09-22; implementation and acceptance tracked in the change set. Extends MOV-01–04, CASH-01, PER-01–04, UX-02/03/05 and INV-01–08.

## Outcome and scope

Add a seventh chapter, Waves, beside the report workspace. The chapter answers which account was debited, which account received money, which legs are recorded, and what remains a possible explanation. It consumes the complete canonical ledger and stored movement groups, not the expense-only workspace projection. All credits remain discoverable regardless of category or whether a counterpart is known. Full history extends through today independently of the spending report end date; the calendar label shows the actual Waves evidence boundary. Keep unknown dates explicitly discoverable in full history; do not assign them to a calendar period.

The shared calendar filters Waves. Account, status/type and private search filters compose before progressive rendering. A movement touching the selected period shows all its existing legs, with outside-period dates visibly retained. Account identity must not collapse several accounts at the same provider. Details show exact native debit/credit amounts, dates, original descriptions, source references and known costs. Native amounts are primary for routes; cached EUR values are secondary and remain unavailable when absent. “All incoming” means gross posted credits, including own transfers and refunds; it must not be labelled earned income.

## Simplified presentation — 2026-09-22 follow-up

The requester rejected the dense Waves presentation. Replace the overview counters, descriptive subtitle, instructional paragraphs, card frames, repeated status headings and per-card footers with a flat compact list. Each row shows source → destination, a native amount and date; uncertain/pending evidence retains a short visible label. Do not duplicate equal same-currency debit/credit amounts. Multiple legs and different currencies remain explicit without inventing a combined value.

Keep the shared calendar, one view selector and one filter disclosure. Account/search controls are inside the disclosure; active filtering stays indicated, composes before pagination and survives details/Back. Escape and outside clicks dismiss filters. Native amounts and descriptions remain masked by the existing privacy control.

Details show each actual leg once. Provider/source references, matching rules and calculation explanation are available on demand, not repeated above every result. Cash rows show the month and observed change; detail leads with observed balances and unexplained change, followed by possible sources. Keep conflicts, first observations and gaps explicit where relevant. All reads, candidates, data coverage and financial invariants remain unchanged.

Verification: the default desktop/mobile first viewport reaches real rows without a counters/explanation block; rows have no panel frames. Exercise filters/open-close/focus, exact incoming identity, native amounts including FX/multiple legs, hypotheses, cash details, sources, Back/Forward, privacy and unchanged API readback. Full verification plus private stage/restart checks still apply.

## Evidence and hypotheses

- Confirmed/reconciled groups use existing canonical membership. Multiple debit/credit legs remain one group without invented pairwise allocation; one-sided provider FX retains its source-pool meaning. Do not infer which later withdrawal used a specific deposit into a pooled account.
- Unlinked incoming/outgoing transfer-shaped records remain visible. A single ledger row must not disappear because no candidate was found. Proven expense, tax and fee debits are excluded from transfer candidate generation, including confirmed workspace expense corrections.
- Local deterministic heuristics may propose exact same-currency or nearby cached EUR-value pairs within a bounded date window, supported by transfer/FX/cash signals. Keep exact amounts and explicit date/value differences. Any cross-currency comparison uses only existing dated valuations, never an invented rate. Same amount alone is not confirmation.
- A possible third-party/cash path is explicitly a hypothesis, never a created account or an asserted person identity. Keep alternatives visible and bound the number of suggestions; disclose truncation. Candidates do not enter confirmed totals, mutate matches, or allocate a ledger row several times. They remain reproducible read-only presentation.
- Cash withdrawal/deposit source currency and amount follow original operation evidence when present; conflicting source evidence suppresses inference. Bank settlement amounts remain intact. Already generated cash legs are never counted again as new cash movements.

## Monthly cash explanation

Use existing imported workbook facts and cell provenance. For each consecutive available pair for the same cash identity/currency, show start/end observed balances, their net change, recorded signed cash movements, manual cash spending and the residual. The interval is after the preceding month-end through the current month-end. Missing intermediate months produce an interval, not invented monthly observations; conflicting endpoints suppress arithmetic and suggestions.

`unexplained net change = ending observation - starting observation - recorded cash movements + manual cash expenses`.

The first observation has no invented zero starting balance. A positive residual is a possible unrecorded net addition; a negative residual is an unexplained net reduction, not automatically spending. Source candidates may use unlinked transfer/currency-purchase debits for additions, bank credits for reductions, or explicit withdrawal/deposit evidence not already represented in recorded cash. Show bounded individual/combined candidates and residual differences; never claim a monthly net change proves gross inflow, a day or a person. Approximate EUR comparisons remain labelled estimates. Plans, formula caches and totals never become transactions.

## Interfaces and preservation

`GET /api/waves?period=…` uses the existing owner/session/Host protection and same accepted calendar periods as the workspace. No raw source metadata/artifact bytes, account identifiers from statements, or secrets are returned. Private filters stay in tab memory. Details participate in existing Back/Forward and amount masking. No financial browser persistence, external calls, new packages, schema changes, imports or financial writes are part of this increment.

## Acceptance

- **WAV-01:** Every posted credit is represented once as a member of a confirmed group or an unlinked record; details resolve by stable identity. Group counterparts outside the selected period remain visible and dated. Undated records remain explicit in all-history mode.
- **WAV-02:** Native integer amounts stay exact, including values outside JavaScript safe-integer range. Grouped costs/legs are not duplicated; multi-leg groups and missing FX evidence remain explicit.
- **WAV-03:** Synthetic direct, cash, intermediary-shaped and cross-currency scenarios produce labelled, explainable hypotheses. Ambiguous matches keep alternatives; mismatched identity/currency, unknown dates/rates, confirmed spending, future evidence and already linked direct legs cannot silently become matches.
- **WAV-04:** Cash observations reconcile by identity and interval with recorded movements/manual expenses once. Test positive/negative/zero residual, first observation, gaps, conflicts, original cash currency and combined candidate amounts. No inferred fact changes balances or spending.
- **WAV-05:** Protected API and browser flow: calendar → account/type/search → route → exact evidence → Back. Desktop/mobile, privacy masking, empty state, load more, no console errors/external calls/writes. Repeat real readback and restart checks after private deployment.
