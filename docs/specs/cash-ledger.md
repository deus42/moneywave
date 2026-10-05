# Cash ledger — month-end balances, regular expenses, outside the budget (CSH-01–06)

Owner request, 2026-10-05: «Готівка: треба переробити нормально». The owner's own method: record the cash balance every month, occasionally add a large cash expense, and pay the gym in cash every month; overall, cash need not be in the budget. Owner answers the same day: cash stays outside the budget; the gym is a regular expense; the month-end balance is entered in MoneyWave and the workbook months stay.

This specification supersedes the budget contribution of CASH-04 and the monthly unexplained projection and amber markers of [UIV-03](ui-v2.md#uiv-03--cash). It extends [CASH and CAP-04](../specification.md). It keeps:
- the native-money expense form (CASH-02/03);
- immutable workbook observations (ING-04);
- the capital anchor rule (CAP-04);
- the Waves cash lens (CASH-05);
- the privacy rules.

No database migration, provider, external request or import. New facts live in the existing encrypted, revisioned workspace overlay.

## CSH-01 — Cash outside the budget

- Recorded cash expenses are report rows with `reportingScope: 'cash_only'`. This covers one-off expenses and the occurrences of regular expenses.
- **Excluded from:**
  - budget categories, actuals and plans;
  - the period summary and income remainder;
  - comparisons, budget years and unusual expenses (BUD-06);
  - the spending Sankey (WAV-27), which therefore has no «Готівка» source.
- **Still counted in:**
  - the applicable cash balance;
  - Net Worth, savings and the Waves cash lens;
  - the Cash chapter;
  - Operations.
- **In Operations:**
  - cash rows show «поза бюджетом»;
  - the «Готівка» filter totals exactly its rows as «Витрати готівкою»;
  - other filters keep their totals without cash.
- The rule applies to existing records without rewriting them. The calendar still makes expense months navigable.
- Purchases paid in cash and their source amounts (COL) are a different mechanism and are unchanged.

## CSH-02 — Regular cash expense

- **Fields:** amount, EUR personal cash account, category, optional description, first payment date, and an optional last month («без кінця» when empty).
- **Validation:**
  - only EUR cash is accepted (`CASH_RECURRING_EUR_ONLY`), so every occurrence has an identity EUR value without rate lookups;
  - the first payment cannot precede the account's asserted cash opening;
  - the last month cannot precede the first payment's month;
  - at most 100 regular expenses.
- **Occurrences:**
  - one per month from the first payment's month through the last month;
  - dated on the first payment's day, clamped to the month's last day;
  - an occurrence exists only once its date is on or before today; nothing is generated for the future.
  - Each occurrence is a `cash_only` row `cash-recurring:<id>:<YYYY-MM>` (source `manual_cash_recurring`) and a cash outflow on that date.
- Editing changes every occurrence, including past ones. A price change from a given month is entered by ending the old expense and adding a new one.
- **Mutations:** `cashRecurring` (create/update) and `deleteCashRecurring` go through encrypted revisioned state, and undo restores the previous state.

## CSH-03 — Month-end balance entry

- **Fields:** personal cash account (EUR, USD or UAH), month, and an exact non-negative native amount in minor units (at most 10¹²).
- **Validation (rejected):**
  - a month whose end is after today;
  - a month that ends before the account's asserted opening;
  - a second entry for the same account and month (`CASH_BALANCE_EXISTS`);
  - a month the workbook already observes for that account (`CASH_BALANCE_FROM_WORKBOOK`).
- **Mutations:** `cashBalance` (create/update) and `deleteCashBalance`, with undo.
- **Effect:** an entry is an owner observation with month precision, equivalent to a workbook month (CAP-04):
  - it becomes the account's balance anchor from its month end;
  - later recorded movements, cash expenses and regular occurrences apply after it;
  - nothing is subtracted twice.
- **Agreement with a later workbook import:**
  - an equal value for the same month counts once;
  - a different value marks that month as a conflict («потребує звірки»), and neither value is chosen silently.
- Capital history gains the entry's month.

## CSH-04 — Monthly flow (read-only projection)

- **`/api/workspace` `cashHistory`** lists the eligible observations from the workbook and from owner entries, by account and month:
  - `origin`: `workbook` or `owner`, plus `entryId` for owner entries;
  - `amountMinor` and `conflicting`;
  - the workbook cell sources.
- **Flow fields** are computed for each non-conflicting observation that has a preceding eligible observation of the same account. The interval runs from the day after that observation's month end through this month end, and all amounts are exact minor-unit strings:
  - `changeMinor` = observed − previous observed;
  - `inMinor` = the account's ledger credits in its currency (withdrawals, transfers in, FX receipts), at least 0;
  - `outMinor` = the account's ledger debits (deposits, transfers out), at most 0;
  - `recordedMinor` = cash expenses plus regular occurrences on the account, at least 0;
  - `unrecordedMinor` = `changeMinor − inMinor − outMinor + recordedMinor`, so that `change = in + out − recorded + unrecorded` holds exactly.
- **Null flow fields:**
  - the first observation of an account starts the series;
  - a conflicting observation is excluded from the chain.
- The cumulative difference since the zero opening is no longer a page figure; the Waves cash lens keeps its own residual measures.
- There is no valuation, carry-forward, inferred movement or write.
- «Без запису» is a neutral remainder, never named spending or a fee.

## CSH-05 — Cash chapter

Three overview-style cards (UIV-03 grammar).

**Готівка · на the current date**
- The EUR headline and the currency parts with their bar, as before.
- One line per wallet: currency tile, native balance and EUR value. Below the balance, its basis: «за <місяць>» or «за <місяць> і записами після».
- «потребує звірки» marks a conflict.
- The cumulative «не пояснено рухами» line is removed.
- «Залишок» opens the balance form in the record panel.
- When the latest completed month has no observation for a wallet that has history, the card shows «Залишок за <місяць> не внесено» as a link to the form for that month.

**Витрати готівкою · the period · поза бюджетом**
- «+ Витрата» stays.
- The headline is the period's one-off plus regular cash expenses.
- «Щомісяця» lists the regular expenses that are active in the period: tile, name, amount per month and the period sum. Each opens its form, and «+ Щомісячна» adds one.
- The latest five one-off expenses follow, each with a fixed date · tile · name · amount row that never squeezes the name.
- The footer shows the period's record count and «Усі ↗» (Operations, cash filter, same period).
- An empty period says so and keeps both add actions.

**Історія залишків**
- The month-end balance of one currency (currency switch as before), with exact values on hover and keyboard and the latest-value tag.
- Below the line, monthly flow bars share its months:
  - upward: «з рахунків» (`in`) and «без запису» (positive remainder);
  - downward: «на рахунки» (`out`), «витрати» (`recorded`) and «без запису» (negative remainder).
- The tooltip and live region give the month, the balance with «з таблиці» or «внесено вручну», the change and each non-zero part. Clicking or pressing Enter on a month opens the balance form for that month.
- A compact legend lists only the parts present, and «Купівля валюти готівкою · N ↗» remains.
- Amber unexplained markers are removed.

**Forms (record panel)**
- **Balance form:**
  - fields: account, month (a list from the latest ended month back to the account's opening; defaults to the latest ended month, or the month opened from the prompt or the chart) and amount;
  - the previous observation is shown as a hint;
  - a workbook month shows its value read-only with no save;
  - an owner month is prefilled with «Видалити».
- **Regular-expense form:** amount (EUR), account, category, description, first payment and last month.
- Saving keeps the current chapter and period and shows the existing notice.
- Masking hides every amount.

## CSH-06 — Compatibility

- **Older readers:** they strip unknown overlay fields on save. Each cash field (`cashExpenses`, `cashRecurring`, `cashBalances`) is restored from the newest cash-action history payload that contains it, with undo using the undone action's before-state.
- **Undo of a non-cash action** keeps the current cash fields.
- **Report refresh** preserves all cash facts.

## Acceptance

- **Synthetic server tests:**
  - occurrence dates: day clamping, end month, today cutoff, EUR-only rejection, opening and month bounds;
  - balance validation: future month, duplicate, workbook month, opening;
  - capital anchor from an owner month later than the workbook;
  - regular occurrences after the anchor reduce the current balance, and those before it do not;
  - an equal or conflicting later workbook month;
  - flow fields satisfy the identity, with a skipped month, other accounts and currencies, and the first observation and conflicts null;
  - cash rows are excluded from the summary, budget, outliers and comparisons, while the Operations cash total equals its rows;
  - journal restore after an older reader strips fields, and undo of cash and non-cash actions;
  - capital history includes owner months.
- **Web tests:** the cards and lines above, the fixed recent-row grid, the regular list, the not-entered nudge, the chart option (bars, tooltip, legend, privacy) and the Operations cash label and total.
- **Rendered checks at 1440, 1100 and 390 px** on synthetic data:
  - create, edit and delete for a one-off expense, a regular expense and a balance, and undo;
  - a month click opens the balance form;
  - masking holds, and there is no document overflow and no console error.
- **Real read-only check:** budget totals fall by exactly the recorded cash expenses, and current cash is unchanged until an owner entry exists. The private stage gets the masked check and a restart check.

Status: 2026-10-05 — the server model, API, tests and documents are in this commit. The CSH-05 presentation (cash chapter, chart and forms) builds on the uncommitted UI v2/Next chapter work and is committed together with it; both run on the private stage since release stage-20261005190515471.
