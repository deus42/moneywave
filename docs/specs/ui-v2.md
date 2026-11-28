# UI v2 — laconic chapters (UIV-01–05)

Owner-approved on 2026-09-29 («роби») after the v2 mockup of 2026-09-28: pages built like the finished overview — card, exact headline, parts, bar, lines — with only the essentials and no explanatory paragraphs. Extends [UX, BUD, COL and CASH](../specification.md) presentation. Delivered in steps; every step keeps each existing function, calculation, route, privacy rule and data boundary unless it says otherwise. No new provider, API, migration or financial mutation.

## UIV-01 — Five chapters and Budget tabs

- **Chapters:** the header lists five chapters: Огляд, Інвестиції, Бюджет, Операції, Готівка. Поїздки and Покупки leave the header and become tabs of Бюджет. A segmented switch «Категорії · Поїздки · Покупки» opens the category budget (`/budget`), trips and events (`/events`) and purchases (`/purchases`).
- **Routes and history:** canonical paths, legacy `?page=` links, distinct document titles, screen-reader headings with focus after navigation, private filters, period retention and Back/Forward stay as in UX-02.
- **Links:** tabs are real anchors carrying the selected period. An ordinary click switches in place and adds a history entry, resetting list search and filters like a chapter change. Cmd/Ctrl-, Shift- or middle-click and the browser link menu work natively and leave the current tab unchanged. The active tab has `aria-current="page"`. In the header, Бюджет is the filled current chapter on all three paths: `aria-current="page"` on `/budget` and `aria-current="true"` on `/events` and `/purchases`.
- **Layout:** the switch starts the chapter-actions row, and the tab's own actions stay on its right: За роками and Налаштування, + Поїздка, or + Покупка. Narrow screens keep all three tab labels unclipped and may show icon-only actions with accessible names. The row wraps rather than overflowing.
- **Mobile bar (≤700 px):** the chapter navigation is a fixed bottom bar with five equal items, each an icon above its label. The current chapter's icon and label are green and bold. There is no clipping or horizontal scrolling down to 320 px, and page content keeps clearance above the bar, including the safe-area inset.
- **Contrast:** inactive header and tab labels keep at least 4.5:1.
- **Non-goals:** Budget, trip and purchase content (UIV-04), printing, data, API and calculations are unchanged.
- **Acceptance:** at 1440 and 390/360 px on synthetic data:
  - five chapters are shown;
  - each tab opens its page with the period retained and Бюджет highlighted;
  - Back/Forward restores tab, period and scroll;
  - a modified click on a tab opens a second tab and leaves the current one unchanged;
  - legacy `?page=events` normalizes;
  - keyboard focus is visible;
  - there is no document overflow and no console error.
  Surfaces: [header layout](../../tests/web/header-layout.test.ts), [navigation](../../tests/web/navigation.test.ts), [Budget tabs](../../tests/web/budget-tabs.test.ts) and rendered browser checks.

## UIV-02 — Record panel and operation

Owner clarification, 2026-09-30: finish record and transaction drill-downs; preserve the current Overview, Investments and the Budget summary/table, including all difference/comparison columns. Panel styling is scoped to record views; these chapter renderers and investment assets are not redesigned.

- **Beside the page:** operations (with their split view), cash expenses, collection payments, category names, budget settings and budget periods open in one record panel. The chapter page stays visible with its filters, list and scroll position:
  - superseded on 2026-11-28 by [UIP-08](ui-pro.md#uip-08--no-side-panels-sheets-or-accordions-one-control-language) (owner rule 2026-11-17): the panel is a centered modal on every width over the dimmed, inert page, which keeps its layout; there is no side column, right-side cover or bottom sheet. History, focus, stepping and discard rules below are unchanged.
  Trip and purchase pages, reports (accounts, crypto, months, costs, savings, history, budget years, printing) and records opened from those full pages keep the full-page view in this step.
- **Header:** × closes the panel. Operations add up/down steppers for the previous and next record of the list beside it; a stepper is disabled at the list's end or when the record is not listed. Esc closes the panel. The open record's row is highlighted in the list.
- **Operation:** from top to bottom:
  - the title, with date · account (· trip) below it;
  - the exact EUR amount as the headline (refunds as a green negative), with the native original beside it;
  - for expenses, the category's line for the operation's month: spent of the monthly limit, with a bar only when a limit exists. It comes from the same period read model as the Budget page;
  - the fields Категорія and Тип (the existing four types, as a select; the category shows for expenses only), the effect note, «Змінено вручну» when an owner correction exists, Назва and Нотатка;
  - its purchase links, the original bank description when renamed, and «Розподілити оплату» when a split is possible.
  Save and Cancel appear only after a change and stay at the panel's bottom. Cancel restores the saved values. Saving keeps the existing notice and closes the panel.
- **History:** opening a record from the page adds one history entry. Opening another record from the page, or stepping, replaces that entry and updates `transaction`, so Back and × return to the page. Views opened inside the panel (split editor, a category's periods from the settings) add an entry. Unsaved changes use the existing discard confirmation before any close, step or switch. Reloads and copied `transaction` links reopen the operation beside Operations.
- **Semantics:** the panel is a labelled region. Focus moves to its title and returns to the originating row. Amount masking applies as elsewhere.
- **Budget periods:** the range and amount fields stack in the narrow panel so the full selected range stays legible. The month calendar expands within the panel and remains reachable without horizontal scrolling on desktop or mobile.
- **Non-goals:** no field, type, calculation, mutation or record-kind change. The Cash, trip and purchase pages are UIV-03/04.
- **Acceptance:** at 1440, 1100 and 390 px on synthetic data:
  - open an operation from the list and step up and down through it;
  - Back and × return to the same list position with the row focused;
  - the budget line equals the Budget page's category figures for that month;
  - an edit shows Save, and saving updates the row;
  - an unsaved step or close asks before discarding;
  - `?transaction=` reopens the panel, and a missing ID shows the unavailable panel;
  - cash expenses, payments, categories and budget periods open in the same panel;
  - masking holds, and there is no document overflow or console error.

## UIV-03 — Cash

Superseded on 2026-10-05 by [CSH-05](cash-ledger.md#csh-05--cash-chapter) for the cards' content, the monthly projection and the markers. The text below is the earlier step.

Three overview-style cards replace the summary strip, the monthly table with its source cells, the explanatory notes, the full expense list and the separate currency-purchase table.

- **Готівка · на the current capital date:** the EUR headline of the current cash positions, their currency parts with a stacked bar, and one line per cash account with its native balance and EUR value.
  - A line shows «не пояснено рухами ±X» in the native currency when the existing `cash_record_gap` is non-zero, and «потребує звірки» for a conflict.
  - The balance basis (month observation or recorded movements) is in the line's hover title.
  - A position without a EUR value shows a dash, stays out of the parts, and the headline says «частина без оцінки».
  - An empty wallet with no gap and no conflict has no line, unless every wallet is empty.
- **Витрати готівкою · the period:** «+ Витрата» opens the record panel. The headline is the period's EUR total. Below are the latest five cash expenses (date, description, category, EUR amount, and the native amount when not EUR); each opens its record. The footer has the period's record count and «Усі ↗», which opens Operations filtered to cash for the same period. An empty period says so and keeps the add action.
- **Історія залишків:** month-end manual observations of the selected period, one currency at a time.
  - A switch lists the currencies that have observations; the default is the currency with the most observations, EUR on a tie.
  - The chart keeps its scale, month labels, exact values on hover and keyboard, and a tag with the latest value.
  - A month whose change recorded movements do not explain carries an amber marker. The three largest such changes that fit are labelled with the signed native amount; every marker shows its amount on hover and keyboard. The legend line appears only when such a month is shown.
  - «Купівля валюти готівкою · N ↗» opens Operations filtered to cash currency purchases for the period, when N > 0.
- **Monthly projection (read-only):** `/api/workspace` adds `unexplainedMinor` to each cash month observation.
  - It is computed for a non-conflicting observation linked to a cash account whose opening date is on or before that month's end.
  - `gap = observed − (opening + account ledger entries in its currency from the opening date through the month end − the account's cash expenses in that range)`.
  - `unexplainedMinor = gap − previous gap`, where the previous gap belongs to the account's preceding eligible observation, or is 0 at the opening.
  - Amounts are exact minor-unit strings. The monthly values sum to the latest observation's cumulative gap, which is the card's «не пояснено рухами» amount.
  - Observations that are conflicting, unlinked or before the opening get `null`.
  - There is no valuation, carry-forward, inferred movement or write.
- **Non-goals:** balances, expenses, capital, rates, the add-expense form and the Operations filters are unchanged.
- **Acceptance:**
  - Synthetic tests cover the projection: month boundaries, expenses, other accounts and currencies, a skipped month, conflicting and pre-opening observations, and the sum against the cumulative gap.
  - Browser checks at 1440, 1100 and 390 px on synthetic data: the three cards, the currency switch, markers with exact hover and keyboard values, both Operations links keeping the period, the «+ Витрата» panel, masking, no document overflow and no console error.
  Surfaces: [cash history](../../tests/server/workspace-cash-history.test.ts), [Cash page](../../tests/web/cash-page.test.ts) and rendered browser checks.

## UIV-04 — Trips and purchases

- **Поїздки (list):**
  - The summary follows the Budget's: «Витрачено на поїздки», the listed trips' spending, «із» the travel category's plan for the period with its bar, and the plan's name and dates below. The plan stays the category's period plan whatever the list filter shows (BUD-05); it opens the category's budget periods; without a plan the line shows a dash and no bar.
  - Search stays. The kind filter is a segmented switch (Усі · Поїздки · Події · Святкові) that lists only the kinds that narrow the period's list and is hidden when there is nothing to choose.
  - Trips are grouped by completion year, newest first, with the year's total whenever the list spans several years or the whole period.
  - A trip card shows the name, its spending, its dates, and «із» its own budget with a bar that turns red when the budget is exceeded. A trip that has not started is marked «заплановано»; a partial-coverage trip keeps «Частина витрат».
- **Trip (page):** a trip or event opens as a page inside the Поїздки tab: the tabs stay, and «Редагувати» and «+ Оплата» are its actions. Browser Back and the Поїздки tab return to the list at its place. The open trip is kept in tab memory only; it is never in the URL.
  - **Spending card:** the name, its dates with the number of days, the spending headline, the spending types as parts with a stacked bar, then every own payment and refund in date order (type colour, description, date · account, exact purchase price in EUR; refunds green). Below them, where present: «Сплачено» and «Повернуто», the bank estimate of the debits, and payments by others and deposits, which stay outside the trip's spending.
  - **Budget card:** the trip budget as the headline, the spent and remaining shares with a bar, and the remainder (or the excess, in red) in an accent block. Without a budget the card offers «Додати бюджет». The partial-coverage note and the trip note close the card.
  - A payment opens in the record panel beside the page, with the steppers following the payment list; «+ Оплата» and additional payments use the same panel. «Редагувати» and a new trip keep the full-page form.
- **Покупки (list):**
  - The summary shows «Великі покупки», the listed purchases' spending, their count and the period; collection budgets stay visible as «із» with the number of budgeted purchases when not all have one. When every listed purchase was paid in cash, the existing source-amount note replaces the total.
  - Search stays. Status filters are chips with counts (Усі, З транзакцією, Без транзакції, Сплачено готівкою, Потребує звірки, Святкові, Архів); a chip appears only when it narrows the list, and the archive whenever it holds a purchase.
  - Purchases are grouped by year with the year's total. A row shows the date, the name, its items, the amount (the source amount is labelled as such), refunds and its own budget. A status is printed only when evidence needs attention: «потребує звірки» or «без транзакції».
  - The purchase page itself is unchanged in this step.
- **Non-goals:** collection totals, link status rules, budgets, forms, printing and mutations are unchanged.
- **Acceptance:** at 1440, 1100 and 390 px on synthetic data:
  - the trip summary equals the listed trips' spending and the category's period plan, and the filter changes the list but not the plan;
  - open a trip, open a payment in the panel, step through the payments, close, add a payment (synthetic), edit the trip and return to the same trip page; Back returns to the list position;
  - purchase chips show only non-empty statuses with correct counts, and the archive still finds archived purchases across periods;
  - masking holds, and there is no document overflow or console error.
  Surfaces: [trip summary](../../tests/web/trip-category-budget.test.ts), [trip chronology](../../tests/web/trip-chronology.test.ts), [trip page](../../tests/web/trip-page.test.ts), [purchase list](../../tests/web/purchase-list.test.ts), [purchase archive](../../tests/web/purchase-archive.test.ts) and rendered browser checks.

## UIV-05 — Category drill-down context

- Category insights (B, implemented 2026-10-06): [BCI-01–07](budget-category-insights.md) adds monthly history, matching-day known-payment comparison with report-bound dated balances and limiting-account context, and largest payments. Its scope, source and acceptance guards apply before enabling the comparison.
- Clicking a Budget category keeps the existing transition to `/transactions`, the selected period, the exact category identity and expense/refund filter. The owner authorized restorable category URLs on 2026-10-10 (MW-016): `category` retains the exact existing identity, with `type` preserving the category list's operation-type filter. Direct opening, reload and copied links restore them after workspace data loads; display aliases are not identities. Search/source filters, scroll and drafts remain in private tab memory.
- The list opens with the category name, the category's actual spending, its period plan and the existing budget-difference presentation. These use `view.categories` for the same period/revision as the Budget; no alternative aggregation or inferred limit is introduced.
- Search, bank/type/category filters and the filtered result subtotal remain available below that context. Filtering the list does not relabel the full category actual as the filtered subtotal. While the selection equals the category actual, the results line shows only the count (owner decision, 2026-10-06); the amount appears once filters narrow it. The unfiltered Operations chapter keeps its existing heading/list behavior.
- Opening an operation preserves the category list beside the record panel. Close/Back returns to that list with its filters, period, scroll and record focus; the next Back returns to Budget. Previous/next follows the displayed list order and replaces the open record entry.
- The Budget summary and table renderers, Overview and Investments remain unchanged. No financial write occurs through navigation.
- Acceptance: browser checks at the normal desktop viewport, 1100px and 390px; a category context equal to the Budget figures; search/empty/reset behavior; record stepping and nested split/cancel/save; Back/Forward and direct transaction links; category/type URL round-trip (including Ukrainian and reserved characters), reload/copied link, change/clear/Reset, period changes and record close; unknown or oversized category clears without guessing, invalid type becomes all. Only Operations persists category/type; private search/source/account labels, aliases and drafts stay out of URL and all private fields stay out of history payload. No document overflow or console errors.
