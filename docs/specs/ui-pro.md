# MoneyWave Pro — calm, professional presentation (UIP-01–12)

Owner-approved on 2026-10-06 («роби, 1–3 так») after the professional-UI analysis and the clickable mockup on invented data. The owner chose «Капітал» for Net Worth, «Гроші» for the bank-and-cash total, and clean operation names with the bank text kept in the record panel. This pass supersedes the decorative parts of [UIN-01 and UIN-02](ui-next.md) and amends UIN-04–07, the OVR-01/OVR-05 presentation, the header pill of UX-02 and the token reference of UX-05.

Every chapter, tab, element, chart and chart detail (axes, values, periods, estimate labels), function, route, calculation, privacy rule and data boundary stays. An explanation that leaves the page moves into an ⓘ tooltip or «Деталі». The tooltip is keyboard-focusable and readable by screen readers; nothing leaves silently. The theme stays bright. There is no new provider, external request, migration or financial mutation.

The work is delivered in steps; each requirement states its status, and each step updates its tests, is checked on synthetic data at 1440, 1100 and 390 px, and is released to the private stage.

## UIP-01 — Words

Status: step 1 — Overview, Budget, Operations, Cash, the header and the glossary labels of the shared charts (capital chart, Investments legends), dates in words site-wide. Reports, Waves explanations and the Investments texts follow in their own steps.

**Rules.**
1. A label is a noun, not a sentence.
2. No negative definitions («Це не…», «не є…», «не підтверджує…»). A needed explanation is one affirmative sentence in a tooltip.
3. Formulas and method notes live only in tooltips; the page shows the figure.
4. One concept, one word (glossary below).
5. Sign and colour replace words: −€752 in red, not «+€752 понад план»; €1 368, not «€1 368 залишок».
6. One figure, one place: the same amount does not repeat in a title, legend, chart tag and caption of one card.
7. Ukrainian, except proper names (IBKR, Wise, NEAR, S&P 500).
8. Dates in short words: «28 вер 2090», ranges «1 жов 2089 – 30 вер 2090», months «вересень 2090». Never «2090-09».
9. No «↗» on links inside the site.
10. An error says what happened and what to do. Address the owner as «ти» everywhere.

**Glossary.**

| Concept | Term | Replaces |
|---|---|---|
| All valued assets on a date | Капітал | Net Worth |
| Bank accounts and physical cash together | Гроші | Кеш |
| Physical cash | Готівка | — |
| Income minus spending, taxes and fees | Не витрачено | Залишок доходу |
| Budget minus spent | Лишилось | Залишок (budget) |
| Money on an account or in a wallet | Залишок | — (this meaning only) |
| Planned amount of a category | Бюджет | Ліміт, План |
| Spent more than the budget | Понад бюджет | Понад план, Перевищення |
| The period's spending | Витрати («Витрачено» inside Budget) | Особисті витрати, Чисті витрати |
| Taxes, fees and the FX difference | Податки й комісії (the FX state in a tooltip) | Податки, комісії й FX |
| Header button for statements | Виписки | Рахунки |
| Bank names in diagrams | as in the accounts (monobank) | Mono |
| A payment much larger than usual | незвична | Велика оплата, Незвична сума |

**Acceptance.**
- Source tests assert that the step's pages contain none of the replaced terms, no «↗» and no «Це не» in visible text.
- The moved explanations are present in tooltips with accessible names.

## UIP-02 — Look and chrome

Status: steps 2–3 (released together with the Overview and Budget composition, so the stage never shows the new tokens on the old layout).

**Tokens** (`theme.css`):
- **Surfaces:** canvas `#f5f6f5`, white surfaces with a 1 px hairline `#e4e8e6`, radius 12 for cards and 8 for controls.
- **Removed decoration:** no aurora, glass, gradients, glow or card shadows.
- **Colour:** one brand green accent. Red only for over-budget and negative differences.
- **Ink:** `#111a18` · `#4a5855` · `#63716e`, each at least 4.5:1 on white and on the canvas.

**Type:**
- The system font with tabular figures.
- Sizes 12 · 13 · 14 · 20 · 26 · 36. The Капітал headline is 36 (30 on phones). The currency sign is set like the number.
- Visible text is at least 12 px.

**Motion:** no card rise, count-up or chart draw-in (charts render without animation). Hover and focus transitions last 150 ms at most.

**Header:**
- A white sticky bar with a hairline.
- The brand, then the six chapters as text tabs (including «Громадянство» on desktop); the current one has a 2 px brand underline (`aria-current` unchanged).
- The period control is an outlined button with its steppers.
- From 701–1360 px, chapter tabs occupy a second header row so they cannot overlap the brand, period or tools. Sticky content starts below both rows. At 1280 px every header control remains visible and independently clickable, including with a long selected range; phones retain their bottom navigation. Wider headers keep one navigation row and place the period's secondary dates under its title, preserving room for long ranges.
- The period picker stays on screen at every width (QA, 2026-10-07): from 1024 px it opens in two columns under the trigger; on tablets (701–1023 px) in one column under the trigger; on phones at full width under the header.
- Then «Виписки» with its icon, the edit history and the privacy button.
- The ticker is one thin line: quotes in secondary ink, changes coloured, source and date in each quote's title (OVR-04 unchanged).

**Phones (≤700 px):**
- A standard full-width bottom tab bar replaces the floating capsule: hairline top, icon and label, the current chapter in brand colour (records open in the centered modal of UIP-08, never in a bottom sheet). It has exactly as many equal columns as visible tabs: five, since «Громадянство» is a header icon on phones; no stylesheet sizes it for six (site audit, 2026-11-28). The page declares a light-only colour scheme (`<meta name="color-scheme" content="light">`, matching `:root{color-scheme:light}`), so form controls and scrollbars never switch to dark.
- The header is one row: brand mark, period, «Громадянство» and «Виписки» as icons, history, privacy.
- The phone tab bar holds the five money chapters while «Громадянство» sits in the mobile header as an icon (2026-10-23; desktop keeps «Громадянство» as a chapter tab, confirmed 2026-11-28). To keep the period label whole from 360 px, phones up to 430 px drop the trigger's calendar mark, and phones up to 380 px get 30 px icon buttons and a tighter trigger.

**Charts** (all chapters; reference: `capital-chart.js`, `cash-chart.js`):
- No draw-in or update animation.
- **Soft style** (owner, 2026-10-24: after «я не бачу змін», the owner chose option A «М'яко» from a mockup on invented data):
  - Lines 2.5–2.75 px with soft fills: about 25 % to transparent under a single line, bands at 42 % to 20 %.
  - A quiet scale on the right (owner, 2026-10-24: «шкали немає, я б зробив акуратно»): three or four even steps with faint guides `#eef2f0` and compact amounts in 11 px `#9aa6a4` (`€150k`), no axis line or ticks; the stacked bands and the cash chart start at zero (the cash top also keeps the goal in view), NEAR names its unit. Bar charts keep their bar labels instead of a scale.
  - X-axis month labels in muted ink `#7d8e8f`, without an axis line.
  - This supersedes the 2026-10-23 solid hairlines and light areas.
- **Capital history = stacked bands** (owner, 2026-10-24: «Огляд — одним графіком … з комбінованих полос, в інвестиціях більш подробно, але щоб однаково»).
  - The overview and Investments draw the same bands, IBKR at the bottom, then Гроші, then Крипто. Their top edge is the whole capital; an unknown part adds nothing, as in its known total.
  - The overview shows one chart with no switch, toggles or records; the coloured part sums in its headline name the bands.
  - Investments add band toggles, every part with a total in the tooltip, and the S&P 500 line ([IPF-11](investment-comparisons.md)).
  - The single Капітал line kind keeps its records and breaks at missing days; the bands run straight across them.
- The latest point is a plain dot with a white ring, no halo. There is no value tag when a headline already states the latest value. A record (Макс/Рекорд) shows only where it is not the latest point, as a white label with a hairline `#d3d9d6` border. The Investments capital chart shows no record (owner, 2026-10-07: «прибери рекорди»).
- Tooltip: white, borderless, radius 12, a soft floating shadow, 12 px text; a dashed pointer line.
- Colours: the series palette is IBKR `#f59e0b`, crypto `#7c5cff` and cash `#10b981` (`--mw-ibkr/--mw-crypto/--mw-cash`, 2026-10-24) on every chart, dot and bar. The UI accent stays brand `#0b7a5f`; negative `#b4381f`, neutral `#8d9a97`. Hidden amounts render as `****` on labels and tooltips.
- The Investments charts (cash and NEAR) follow these rules (released 2026-10-06).
- Prettier charts (2026-10-23):
  - **Legend toggles are plain:** a 14 px line in the series colour (dashed for a benchmark) and its name; a hidden series is faded. No pill, border or fill.
  - **Investments history:** spans the whole card, with no reserved right margin.
  - **Cash chart:**
    - The S&P 500 and after-inflation lines are thin, solid and quiet.
    - The forecast is dashed over a faintly tinted future.
    - The goal is named at the start of its dashed line.
    - The deadline label sits right-aligned above its line.
  - **NEAR:** the invested line is thin and solid; a loss band is lighter than a gain band.
  - **Tile sparklines:** end in a dot with a white ring.
- Days missing from a daily history break the line. A dashed segment of the same colour joins the two known points, without a tooltip; month-end history stays solid (2026-10-23).
  - Sparse refresh days after a daily history keep every missing stretch dashed, for example 30 Sep → 12 Oct → 19 Oct. Consecutive refresh days are solid. Once a refresh saves the daily closes, those days are points and the line is solid ([CRY-04 refresh days](market-ticker.md)).

**Investments cards** carry the same hairline ring (released with the NEAR card work on 2026-10-06); their composition stays as it is.

**Page width** (2026-10-23): every chapter uses the same 1336 px page, and the statements page no longer narrows to 1040 px. Громадянство is the exception: its 20-column table keeps a wide page (up to 1920 px). A table wider than its card scales down as a whole to fit, so there is no horizontal scroller (owner: «прибери горизонтальний скролер»); below 70 % (tablets) the card scrolls. The citizenship header icon shows on phones only.

**Card rows** (2026-10-23): cards side by side keep their own height, so a short card never shows a stretched blank bottom (Overview «Рахунки»/«Дохід», Cash).

The Investments pair «Гроші · рахунки та готівка» and «NEAR · результат» is the exception (owner: «пофіксай лейаут рівність блоків»). From 960 px the two cards share one row grid of head, figures, key, chart and details:
- Both cards are equally tall.
- The figures go two per row in both cards.
- The key, the plot and the x-axis are on the same lines.
- Opening the NEAR details lengthens only the NEAR card.
- Below 960 px the cards stack as before.

**Acceptance:** UIN-01/02 acceptance with these tokens; no element keeps a shadow, gradient or blur (floating panels and sheets keep a soft elevation); 1440/1100/390 without overflow or console error.

## UIP-03 — Overview

Status: step 1 for words; steps 2–3 for composition (Waves pending its owner).

Layout since 2026-11-28: [UIP-09](#uip-09--balanced-overview-and-one-mounted-wave) places Капітал and Дохід side by side, Рахунки across the row below and Хвилі last; the card contents below are unchanged.

**Капітал:**
- Title «Капітал» with «на 28 вер 2090», the headline, and the components «Гроші · IBKR · Крипто» as links to their details.
- The history chart sits below: one stacked chart of the IBKR, Гроші and Крипто bands, with no switch, toggles, value tag or record (owner, 2026-10-24). Hover and keyboard values are unchanged.

**Рахунки:**
- The allocation bar and a table: monogram, name with currency, amount and share.
- The per-row size bars go; the share column carries them.
- The «частка оціненого капіталу» subtitle goes.

**Дохід:**
- The headline, one stacked bar and one row per part (dot, name, amount, share):
  - Витрати;
  - Податки й комісії — ⓘ share of income and FX state;
  - Не витрачено — ⓘ formula.
- «Заощадження» is a footer row with its own ⓘ.
- No partial-data badge beside «Дохід» (owner, 2026-10-06: «прибери … цю хуйню»); the statements page shows how far each account's statements go. «Деталі» opens the monthly report.

**Хвилі (later, with the Waves owner):**
- Spending-Sankey ribbons take the category colour at low opacity and highlight on hover or focus of a node.
- Two or more categories under 3 % of the drawn total fold into one grey «Ще N» category, so fewer ribbons cross and the diagram is shorter. A click on it opens their operations in the detail panel, each tagged with its category. Totals and conservation are unchanged (2026-10-23; the earlier «expand in place» idea is dropped, so no control appears under the graph).
- The header shows the spending total, with paid amount and refunds in its tooltip. Figures, expansion, zoom, details and privacy stay.
- **Готівка lens (owner, 2026-10-07: «прибери … весь текст під Хвилями»).** The diagram only; nothing sits under it (no legend, route list, gap lists or balance line):
  - a click opens the route in the detail panel, with short tags (≈ оцінка, через …); the confirmed origin and the conditional receipt read inside the opened route;
  - dates are in words and banks are named as in the accounts (monobank);
  - monthly balance differences stay on the Cash page.
  WAV-28 route evidence, signs, estimates and privacy are unchanged.

## UIP-04 — Budget

Status: step 1 for words; steps 2–3 for composition.

**Summary:** one card with four facts:
1. Витрачено: the amount, «з €budget» and a thin bar with the used share.
2. Лишилось.
3. Бюджет на місяць, with ⓘ for the formula.
4. Понад бюджет: the red excess with «N категорії з M». This fact is omitted when no category exceeds its budget.

The facts equal UIN-05's figures.

**Table:** one line per category:
- The icon and name.
- Використано: a bar with the share.
- Витрачено.
- Бюджет: the period budget, with the monthly average in the cell's title.
- Лишилось: signed, red when negative.
- До попередніх 12 місяців: the signed change on one line, with «було €X» in the cell's title. Hidden when no row has a value. This column is the only comparison: the separate «До попередніх 12 місяців» card below the table is gone, and sorting the column shows the largest changes (owner, 2026-10-23).
- Edit: visible on row hover and keyboard focus, always on touch.

Sorts and actions are unchanged. On phones each row shows its name with «€spent з €budget» and, below, the bar with the share and «Лишилось». The comparison stays in the category view a tap away. Phones sort with one list, each choice with its direction, instead of the six header buttons (2026-10-23).

**Незвичні витрати:**
- Each row shows the name, «дата · категорія · рахунок», the sparkline, and the amount with «зазвичай €X» under it. The ratio goes into the row's title.
- The per-row kind label and the subtitle go.
- The method and coverage line moves into the title's ⓘ.

## UIP-05 — Operations

Status: step 1 for words; step 4 for rows, tags, day totals and the record panel.

**Desktop rows** are one line:
- **Icon:** the category icon, or a neutral movement icon for transfers and FX.
- **Name:** UIP-06, with inline tags: «Покупка» (opens the purchase), the trip name, and «незвична» (opens the outlier).
- **Account and category:** the account, then the category as a text button that opens the record. A long category ends with an ellipsis, its full name in the title (2026-10-23).
- **Amount:** the native amount before the EUR amount.

**Other row states:**
- Excluded, split and historical rows keep their state as a short neutral tag.
- Cash rows show the account «Готівка ₴/€/$» in secondary ink; their outside-the-budget rule is in the account's title.
- A day header shows its total only when the day has two or more counted rows.
- **Phones:** two lines (name; account · category), with the amount and native amount on the right.
- **The name keeps its line** (QA, 2026-10-07). When a row is tight, a tag beside the name (a trip, «частина переказу») shortens first, down to a few letters with an ellipsis; its full text stays in its title. Then the account column shortens, down to 56 px. Before this, phone, tablet and 1180 px rows showed two letters of the name beside a whole trip name.

**Toolbar and summary:**
- The search placeholder reads «Назва, рахунок або дата» and the bank filter's first option «Усі рахунки».
- On phones the search and one «Фільтри» button share a row; the button shows the number of active filters («Фільтри · 2») and opens the three lists under it (2026-10-23).
- The summary reads «Витрати» for all spending and «Сума вибірки» for a selection.
- «Показати ще N» loads the next rows.

**Record panel:**
- The title is the display name, then date · account (· trip), then the amount.
- The month context reads «Категорія · місяць · €X з €Y» with its bar, or «Бюджет не задано».
- The trip-date note moves into ⓘ.
- The bank text sits under «Назва» (UIP-06).

The category drill-down follows [BCI-01–07](budget-category-insights.md) with the same words: «Витрачено», «Бюджет», «Лишилось» signed, and the comparison as its fourth fact.

## UIP-06 — Operation names

Status: step 4.

**Clean names:**
- Institution names, Ukrainian month words, HTML escaping and the ECharts locale come from one module, `src/web/format.js` (2026-11-28): «ПриватБанк», «monobank», «Erste», «Wise», «Revolut», «ZEN», «IBKR», «Binance», «NEAR», «Ethereum», «Готівка»; an unknown code shows as is. The Sankey keeps its compact chart label «Приват» («Приват ФОП», «Приват особистий»).
- Bank-sourced rows show a clean name derived deterministically from the bank text by `merchantName()` in `src/web/merchant-name.js`. Card-processor prefixes are resolved and wrappers dropped; bank wording around a counterparty («Sent money to …», «Received money from …», «Card transaction of … issued by …») goes. Card masks, long reference numbers, generic payment words and trailing location codes go. A reference code goes with a comma, semicolon or colon right after it (QA, 2026-10-07).
- When the whole text is upper case, words of five or more letters are title-cased; shorter ones (acronyms) keep their case.
- When the result would keep fewer than two letters, the original text is shown.

**What stays as it is:**
- A name the owner entered in «Назва» always wins: a stored description that differs from the bank text is shown as stored. The same name appears in the record panel, the Budget outliers and the category's largest payments.
- Cash, manual and purchase-payment rows keep their names.

**Boundaries:**
- Presentation only: stored descriptions and overrides, search, categorization, matching, exports and reports are unchanged.
- Search matches both the bank text and the clean name.
- Saving the record panel without editing «Назва» sends the previously stored value, so no rename is recorded.

**Record panel:** it shows the bank text once, under «Назва», as «У виписці: …» whenever it differs from the displayed name. This replaces «Оригінальний опис банку».

**Acceptance:**
- Unit tests on obviously synthetic descriptors.
- A real-data check reads the private stage with amounts hidden and returns counts only: rows, changed names, fallbacks, names still in capitals, names still carrying long numbers.

## UIP-07 — Cash, reports, forms and Investments

Status: step 1 for Cash words; step 5 for Cash composition and the words of reports and forms (monthly, costs, savings, budget years, split payments, IBKR details, budget and collection forms); the Investments page keeps its composition (the owner's call) and the Waves explanations wait for the Waves owner.

**Cash:**
- **Wallets:** a table with the currency tile, name, native balance (its basis in the title), EUR value and share. «Оновити залишок» replaces the bare «Залишок» button.
- **Expenses card:**
  - «+ Витрата» and the headline («поза бюджетом» removed by CSH-07, 2026-11-03);
  - the regular expense row;
  - the latest five as a table;
  - the footer «N записів · + Щомісячна · Усі».
- **History:** «Історія залишків · на кінець місяця» with EUR/USD/UAH and the legend «Залишок · Витрати · Без запису». «Без запису» carries ⓘ «Зміна залишку, для якої немає записів». The link «Купівля валюти · N» stays.

**Reports and forms:** the same tokens, tables, signed differences and words.
- Form errors say what is wrong (QA, 2026-10-07): «Вкажи суму цифрами, наприклад 12,50.» for a malformed amount, «Вкажи суму, більшу за нуль.» for a zero expense (a zero month-end balance stays valid), and a trip end before its start is marked on the end field before sending (COL-01).

**Investments:** the same tokens and words. The page's composition stays the owner's call.

## UIP-08 — No side panels, sheets or accordions; one control language

Owner rule of 2026-11-17 («завжди МІНІМАЛЬНИЙ дизайн»; the shared Vault interface preference): details open as their own page, inline or in a centered modal, never in a panel that slides in from a side or up from the bottom; nothing hides behind an expand control; help is an inline ⓘ. Implemented 2026-11-28 (site audit, wave 3). It supersedes the UIV-02/UIN-08 side panel, the phone bottom sheet and every collapsed disclosure where they differ. «Record panel» in UIP-05/06 now names this record modal.

**Record modal:**
- The records that opened beside their page (an operation, a split, cash expense/balance/regular entries, a payment, a category name, the category list, budget periods and an unusual payment) open as one centered modal on every width: `role="dialog"`, `aria-modal="true"`, labelled by its title, at most 560 px wide and `calc(100dvh - 32px)` tall with its own vertical scroll, rounded on all four corners, over a plain scrim.
- The page behind keeps its layout and scroll: on Операції the list and its right-hand summary stay where they are, rows never narrow, and the page is `inert` while the modal is open. No grabber, no side column, no hidden chapter bar.
- × , the backdrop and Escape close it through the same guarded close: an edited form asks «Є незбережені зміни…» first. Back/Forward, the `transaction` URL, record replacement from the page, ↑/↓ stepping, focus return to the opening row and the full-page views (accounts, crypto, reports, trips, purchases, history, budget years, split editors opened from a full page) are unchanged.

**No accordions:** no `<details>`/`<summary>` anywhere in the site.
- Інвестиції: each allocation component lists its positions flat under it, with their parts and the balance date visible.
- NEAR result: the method and the secondary figures (purchase cost, all inflows and outflows, held NEAR, staking growth) sit in the ⓘ beside «Оцінка · date»; a coverage warning or a non-zero ledger residual stays visible on the card. Each purchase stays in the chart's day readout and the Крипто ledger; the card has no receipt table.
- Рахунки: each account is a flat row (name · provider · currency · scope, EUR value) with one quiet line: native balance, date, status, carried-forward note and rate. The NEAR ledger's source notes are an ⓘ beside its title; an unmatched wallet residual is shown as a plain line.
- Category drill-down: the narrow-screen copies of «Витрати по місяцях» and «Найбільші оплати» are the same flat blocks as the desktop column (one column on phones).
- Waves detail: each operation is a flat row (date, route, amount) with its description and source line under it; the operation list and account costs are titled sections. The mapping audit renders as flat sections.
- Громадянство: evidence, next-step, model and scale sections are flat titled sections.

**ⓘ marks:** a `<button type="button" class="mw-tip">` with `aria-label` and `data-tip`. Click or tap opens one shared popover (hover and keyboard focus open it on pointer devices), clamped to the viewport: above the mark, below when there is no room, never past an edge. Escape, an outside click, scrolling or resizing closes it. Amount privacy masks the `data-tip` text the popover shows.

**Controls:**
- The Waves diagram switch and the Cash currency switch are tab lists (`role="tablist"`, `role="tab"`, `aria-selected`; only the selected tab is in the Tab order); ArrowLeft/ArrowRight wrap, Home/End jump, each selecting like a click. The Waves switch is grouped into five tabs with inline second tab lists since [UIP-09](#uip-09--balanced-overview-and-one-mounted-wave).
- Поїздки and Покупки use the same segmented filter; purchases show their counts in it and the review filter in the warning colour.
- The budget table's pencil is faintly visible at rest (42 %), fully on row hover, focus and touch screens.
- Cash expense and regular cash forms choose the category from a select of the existing categories; «Інша категорія…» reveals one name field. The saved label is the chosen or typed name, as the old free-text field sent it.
- The purchase page offers «Прив’язати оплату» between «Редагувати» and «+ Оплата», as the trip page does.

**Header:** desktop keeps «Громадянство» as a visible chapter tab in `.nav` while phones keep the five money chapters in the bottom bar and show «Громадянство» as the header icon beside «Виписки» (confirmed 2026-11-28). The Виписки icon carries a small warning dot, with «Виписки · звіт потребує перерахунку» as its name and title, while the report waits for «Перерахувати звіт» (RRF-07); it reads `GET /api/report-refresh` on load, after an import and after a recalculation and stays silent when the route is unavailable. `account-updates.css` scopes its masthead rules instead of using `!important`.

**Save toast:** a reversible save through the change route shows «Збережено» with «Скасувати» in the toast for 6 s; it runs the same undo as «Історія правок». An undo itself shows no undo, and only an open form closes after a save.

**Boundaries:** presentation only. No calculation, API, schema, stored value or financial mutation changes; the undo is the existing change-route undo.

**Acceptance:** synthetic tests for the modal CSS/inert/backdrop wiring, zero `<details>` in page modules, flat holdings/accounts/category/wave rows, the NEAR ⓘ and visible warnings, tab list keys, the popover geometry, the toast undo, the stale mark (set, clear, silent failure), the purchase link button, the cash category select and the single citizenship link; a synthetic headless check at 1440 and 390 px.

## UIP-09 — Balanced overview and one mounted wave

Site audit, wave 4 (2026-11-28), under the owner's minimal-design rule of 2026-11-17. Presentation only; it amends the UIN-04 composition and the UIP-03 order.

**Overview layout:**
- From 1000 px the overview is a two-column grid (`minmax(0,1.45fr) minmax(320px,1fr)`): Капітал (headline, «Гроші · IBKR · Крипто», the stacked history chart) on the left and Дохід (headline, stacked bar, Витрати / Податки й комісії / Не витрачено / Заощадження, «Деталі») on the right, at equal height; the income rows share the height, so neither card ends in a blank strip.
- Рахунки spans both columns: the allocation bar, then the holdings in as many columns as fit (each at least 290 px, one on phones), one hairline between rows and none above a column's first row.
- Хвилі follows across the full width. Below 1000 px the cards stack: Капітал, Дохід, Рахунки, Хвилі; no horizontal overflow at 390 px.
- The accounts page no longer draws the old line chart «Історія рахунків і готівки»; the overview history chart (OVR-01) carries that history.

**Waves:**
- Only the shown diagram is rendered and mounted: «Витрати» mounts the spending Sankey alone; Зарплата, Готівка, У крипту and З крипти each mount one route Sankey; Wise, Revolut, Erste and ZEN each mount one bank diagram. No other diagram is laid out behind it.
- A switch disposes the shown diagram, redraws the card with the next one and returns focus to the tab used; the reader's scroll position is kept.
- The switch has five tabs: Витрати, Зарплата, Готівка, Банки, Крипто. Банки and Крипто open their last diagram for the page session (Wise and У крипту at first) and then show an inline second tab list: Wise · Revolut · Erste · ZEN, or У крипту · З крипти. Both lists follow the UIP-08 tab rules (`role="tablist"`, arrows, Home/End).
- The page session keeps the exact diagram (spending, privat, cash, wise, revolut, erste, zen, in, out). Choosing an income in a route diagram (`wave-root-select`) redraws the same diagram with that income.
- While the route data loads, a route tab shows the skeleton with one status line; a failure shows the retry. Without the Waves reader only the spending Sankey exists and the card has no tabs.

**Investments:** see the [dashboard simplification of 2026-11-28](investments-dashboard.md#simplification-2026-11-28): no tile strip; each component header in «Інвестиційний капітал» scrolls to its card.

**Boundaries:** presentation only. No calculation, API, schema, stored value or financial mutation changes; diagrams, details, privacy and figures are unchanged.

**Acceptance:** synthetic tests for the overview order and grid CSS, the holdings grid, the removed accounts chart, one rendered and mounted diagram per tab, disposal on switch, the grouped tabs with remembered bank and direction, the Investments jump buttons and the absent tile strip; a synthetic headless check at 1440 and 390 px (no overflow, one Waves diagram in the page, no console error).

## UIP-10 — Frontend modules and one design-token layer

Road to 10/10, Wave A (2026-11-28), under the owner's minimal-design rule of 2026-11-17. Maintainability and visual craft only; every surface, word and figure stays as it is.

**Modules (native ES modules, no bundler, served under the strict CSP):**
- `src/web/dom-patch.js` — `graftKeeping(container, fresh, keep)`, `fillScreen(screen, html, selector)` and `keepSearchFocus(field, selector, caret)`. A re-render keeps a focused field matching `selector` (`#search`, `#collection-search`) as the same live element, so typing, the caret and an IME composition survive while the markup around it is replaced; otherwise the screen is replaced whole.
- `src/web/modal.js` — the centered record-modal shell (`openModalShell`, `closeModalShell`, `syncModalInert`, `lockPageScroll`, `bindModalBackdrop`) and the shared ⓘ popover runtime (`bindInfoPopovers` with its `showTip` / `hideTip` / `positionTip`, `tipPosition`). The UIP-08 behaviour is unchanged: an inert page that keeps its layout and scroll gutter, `role="dialog"` with `aria-modal`, backdrop close through the guarded close, Escape closing the popover before a modal or picker, one viewport-clamped popover.
- `src/web/period-picker.js` — `titlePeriod`, `periodNeighbours`, `periodCalendarHtml`, `renderPeriodToolbar`, `previewRange`, `openPeriodPopover`, `closePeriodPopover`, `shiftMonthKey`, `monthCount`, `monthRange` and `periodIcon`. Each receives the state it reads (period, calendar months, selected range, today, `validPeriod`, the range anchor), so the picker renders and is tested without the rest of the site.
- `app.js` keeps the state, navigation and side effects and calls these modules; it holds no copy of them. Every frontend module and stylesheet is served by the workspace server and checked by the stage acceptance; a test fails when one is missing from either list.

**Stylesheets:**
- Declarations in `style.css` that a later rule with the identical selector always overrides (same or unconditional context, same property or its shorthand, equal or higher importance) are removed, including the first green-paper palette. Removal is verified as neutral: computed styles of every element and pseudo-element match before and after on every chapter at 1440 and 390 px, on screen, in print, with a record modal and with the period picker open. Rules that existing tests assert stay.
- Near-duplicate literal colours in `style.css` use the theme tokens: secondary text `--mw-ink-3`, hairlines `--mw-hair`, quiet surfaces `--mw-surface-2`, brand tints `--mw-brand-soft` and dark brand `--mw-brand-ink`.
- `theme.css` defines one scale in `:root`: `--mw-space-1…6` (4, 8, 12, 16, 24, 32 px), `--mw-ctl-h` 36 px, `--mw-field-h` 38 px, `--mw-r-modal` 16 px, `--mw-fs-label` 12 px, `--mw-fs-meta` 12.5 px, `--mw-fs-body` 14 px, `--mw-fs-title` 20 px, `--mw-focus-halo` (3 px brand at 14 %) and `--mw-shadow-toast`.

**Shared details on that scale (all chapters):**
- Record modal: 24 px padding (16 px on phones, plus the safe area), a hairline under the heading row, a 20 px title, borderless 36 px panel buttons, a 0.18 s fade-and-rise entrance (none with reduced motion) and a backdrop fade; the sticky actions follow the padding.
- Forms: field labels 12 px, medium weight, `--mw-ink-2`; single-line inputs and selects directly inside a field are at least 38 px high; text fields, selects and searches show a brand border with the soft focus halo instead of an offset outline; primary, secondary and destructive actions keep an 8 × 12 px gap.
- Tables (`table.data`): header cells 12 px, medium weight, `--mw-ink-3`, no capitals; hairline dividers in `--mw-hair`; a `--mw-surface-2` row hover; numeric columns stay right-aligned with tabular figures.
- Rows, cards and switches: clickable rows and trip cards ease their hover background or hairline; segmented switches ease their state change; the toast is a pill (22 px radius) with a soft shadow and a light-brand «Скасувати» underlined on hover and focus.
- Nothing is added: no prose, panels, gradients, glass, extra cards or figures; the citizenship matrix keeps its column geometry (CIT-49, CIT-52, CIT-53).

**Boundaries:** presentation and code structure only. No calculation, API, schema, stored value, import or financial mutation changes.

**Acceptance:** direct unit tests for `dom-patch.js`, `modal.js` and `period-picker.js`; the existing record-modal, ⓘ, search-graft and period tests run against the modules; an asset-registration test for the server and stage lists; `pnpm verify`; a synthetic headless check of Огляд, Інвестиції, Бюджет, Операції, Готівка, Виписки and Громадянство at 1440 and 390 px (new modules load, no console or page error, no horizontal overflow, the equal-height overview row, a centered modal opening and closing, the period picker opening and selecting a range, ⓘ popovers inside the viewport, the desktop «Громадянство» tab and the five-column phone bar).

## UIP-11 — Power tools without visible clutter: inline category, bulk edit and quick search

Road to 10/10, Wave B (2026-11-28), under the owner's minimal-design rule of 2026-11-17 and the 2026-10-07 UI restraint rule. Status: implemented 2026-11-28 (synthetic tests and a synthetic headless check; not yet on the private stage).

**At rest nothing new shows.** The default views keep their content; the only visible addition is one magnifier icon in the header tools. No helper text, hint row, summary or explanation accompanies any of the tools below.

**Inline category on Операції (`src/web/inline-category.js`):**
- A click on the category (`.tx-cat`) of a bank expense opens a small list beside that button instead of the record modal. Eligible: a row the report holds, operation type `expense`, not a split parent or part, not recorded cash and not linked to a trip (a trip-linked row shows the trip's category, so it keeps the modal with its trip field).
- The list: a search field («Категорія…», focused) and the categories, each with its identity dot; the row's current category is marked. Typing filters by every word, names that start with the query first. ArrowDown/ArrowUp move the highlight (wrapping), Enter chooses, Escape, Tab or a press outside closes without saving; focus returns to the category button unless the press lands on another control.
- Geometry: under the button and aligned to its left edge, above it when there is no room, always inside the viewport; it follows the page on scroll and on a phone keyboard resize and closes when its button scrolls away. Position is set through the style object (no inline `style` attribute, strict CSP).
- Choosing a different category saves at once with the single-row `row` change: the stored name, note, exclusion and operation type are sent unchanged and no trip field is sent, so the trip link stays. The page keeps its scroll, the list, budget and summary refresh, focus returns to the row's category and the toast reads «Збережено · Скасувати». The row's main area, every other row type and the filtered category view (no category column) open the record modal as before.

**Bulk edit on Операції:**
- Every list row the report holds that is not a split or recorded cash has a checkbox (`.tx-select`, «Обрати: <name>») lying over its icon. It is invisible until the row is hovered (pointer screens only) or focused, or until something is chosen; then the checkboxes replace the icons. On touch screens a tap on a row's icon chooses it. A chosen row has the brand tint.
- While at least one operation is chosen, a compact bar (`role="region"`, «Масові дії») floats at the bottom centre, above the phone tab bar: «Обрано N», a category choice («Категорія…»), a trip choice («Поїздка…», trips and events newest first, then «Прибрати з поїздки») and «×» (`data-action="clearTxSelection"`, «Скасувати вибір»). It holds nothing else. The page gains bottom room so the last rows stay reachable; the toast rises above the bar.
- A category or trip choice submits one `bulkRow` change at once for every chosen operation (up to 200; a 201st is refused with a short notice). Success clears the choice, keeps the scroll and shows «Оновлено N операцій · Скасувати»; one undo restores every row. A rejected edit changes nothing and keeps the choice.
- The choice is forgotten on a chapter or period change, by «×» and by Escape (when no modal or list is open); opening a record keeps it.

**Atomic `bulkRow` change (server):** `{action:'bulkRow', revision, ids (1–200, unique, no prototype keys), category?, tripId? (null unlinks), excluded?}` with at least one of the three. Each id runs the exact single-row rules on one working copy (category with linked reimbursements following the purchase, trip linking with its locks and eligibility, exclusion with a consistent operation type) while every field not named keeps its stored value; the first `ROW_NOT_FOUND`, `COLLECTION_NOT_FOUND`, `PAYMENT_LINK_LOCKED`, `LINK_INELIGIBLE` or `CASH_FX_REQUIRES_DEBIT` aborts the whole edit before anything is stored. The store commits it as one revision with one history entry («Масова правка операцій»), so the existing undo reverts it whole.

**Quick search (`src/web/command-palette.js`):**
- On phones (≤700 px) the five header icons are 30 px wide side by side (28 px from 380 px) and the period trigger is tighter, so the period label keeps its words from 360 px beside the brand mark.
- ⌘K or Ctrl+K anywhere (also on a Cyrillic layout), or the header magnifier («Швидкий пошук (⌘K)»), opens a centered dialog (`role="dialog"`, `aria-modal`, backdrop, inert page, Escape or the shortcut closes, focus returns to the opener). Over a form with unsaved edits the shortcut does nothing.
- It searches the page state already loaded and makes no request: Розділи (Огляд, Інвестиції, Бюджет, Поїздки, Покупки, Операції, Готівка, Виписки, Громадянство); Дії (+ Витрата готівкою, + Щомісячна витрата, Оновити залишок готівки, + Поїздка, + Покупка, Оновити курси та індекси, Приховати/Показати суми, Історія правок, Скасувати останню правку); Категорії (to Операції filtered by the category); Поїздки й покупки (to their page); Операції from two typed characters (top 8 by clean name, bank text, provider and date; clean name, date, account and the amount marked `data-private`; opens the record); Країни when the citizenship catalog is loaded (to the country page).
- Before typing only Розділи and Дії show. Every typed word must match; a name that starts with the query ranks first, then a name word that starts with it. ArrowDown/ArrowUp cycle the highlight through `aria-activedescendant`, Enter runs it; a miss shows «Нічого не знайдено».

**Boundaries:** presentation plus one new mutation action that composes the existing single-row rules. No calculation, schema, migration, import, external request or new dependency; strict CSP and native ES modules served by the workspace server and checked by the stage acceptance.

**Acceptance:** server tests for `bulkRow` (category, trip link and unlink, linked reimbursements, exclusion types, atomic rollback on one invalid row, one revision and one undo, the 200 / duplicate / prototype bounds); unit tests for the inline list (eligibility, filtering, keyboard, geometry, the preserved fields), the quick search (grouping, ranking, limits, private amounts, keyboard, shortcut, no requests) and the bulk bar (absent at rest, shown on selection, submission, clearing); `pnpm verify`; a synthetic headless check at 1440 and 390 px ([AC-36](../specification.md)).

## UIP-12 — Financial clarity without clutter: action inbox, period change, monthly chart, cash run-rate and Waves drill-down

Road to 10/10, Wave C (2026-11-28), under the owner's minimal-design rule of 2026-11-17 and the 2026-10-07 UI restraint rule. Status: implemented 2026-11-28 (synthetic tests and a synthetic headless check; not yet on the private stage).

**At rest nothing new shows when nothing needs attention.** Each addition below is one quiet element where its figure belongs; no helper text, summary block, banner or explanation accompanies it.

**Action inbox (`src/web/action-inbox.js`):**
- `buildActionInbox({reportStale, reviewRowsCount, missingCashBalances, purchaseReviewCount, unmatchedRetailerCount})` returns only deterministic items, in this order, each with `id`, `kind`, `title`, `count` (null where a count says nothing), `meta` and the navigation patch it opens:
  1. `reportStale === true` (the RRF-07 state route): «Звіт потребує перерахунку» → Виписки.
  2. Operations without an assignment in the selected period (the Операції filter «Без призначення», same predicate): «Операції без призначення» with the count → Операції filtered to them.
  3. Each wallet whose last ended month has no balance (the exact Готівка list, CSH-05): «Залишок готівки за <місяць>», with the currency when several wallets are behind → Готівка with the balance form for that wallet and month.
  4. Purchases whose link needs reconciling in the selected period (the Покупки filter «Потребує звірки») plus Amazon payments without a linked purchase: one item «Покупки потребують звірки» with the combined count and its split («N покупок · M оплат без покупки») → Покупки filtered to «Потребує звірки», or the full list when only payments remain. Without the purchase link audit nothing is counted (every purchase would otherwise read «потребує звірки»).
- Counts are non-negative integers; anything else is no item. The counts come from the loaded page state; the inbox makes no request.
- The header holds one button (`#action-inbox`, `type="button"`) that is `hidden` with no item, so it takes no pixel; with items it shows a small amber count badge and is named «Потребує уваги · N» (N = number of items). It is hidden on Громадянство with the period, privacy and history controls. A click opens a centered modal «Потребує уваги» (the record-modal shell, on every chapter) with one flat list of jump buttons; a jump closes it and opens the place. With no item left the modal says only «Нічого не потребує уваги.» While items exist, «Потребує уваги · N» leads the quick search actions (UIP-11).
- Phones: the inbox icon is 30 px wide (28 px from 380 px); with it visible at ≤380 px all six header icons are 26 px, so the period label keeps its words at 360 px.

**Капітал period change (Огляд):** beside the hero amount, the exact BigInt difference between the last and first valued capital history points of the selected period (`capitalPeriodDelta` in `capital-chart.js`), signed («+€12 450,00», «−€3 200,00», «€0,00») in muted brand green, red or ink and marked `data-private`, followed by «з <дата>» and an ⓘ «Зміна капіталу за період з урахуванням рухів і переоцінки». It includes deposits, withdrawals and revaluation, so no percentage return is shown (investments-dashboard rule). It is absent with fewer than two valued points and while the history loads.

**«За місяцями» chart (`src/web/monthly-chart.js`):**
- `monthlySeries(months, spending)` gives per month, oldest first, exact BigInt strings: income (null for manual-only months), spending with taxes and fees (spending as in the table; taxes and fees only when income is known; an unestimated FX difference counts as zero, as in the table), the unspent remainder and its share of income in tenths of a percent rounded half away from zero. The share exists only when the month is not manual-only and its income is positive; otherwise it is null — never a division by zero, NaN, Infinity or an invented 0 %.
- With at least two months the page shows above the table one ECharts chart: grouped bars Дохід (green) and Витрати й податки (coral) on the amount axis, and the dashed line «Не витрачено, % доходу» on a quiet right percentage axis with gaps where the share is null; a small legend names the three series. The tooltip shows the month's figures; the chart is focusable and ArrowLeft/ArrowRight/Home/End step through months with an `aria-live` announcement of the same figures; Escape hides the tooltip.
- Hidden amounts hide the bars and the line and print **** on both axes, in the tooltip and in the announcement; the page redraws when the privacy control changes.
- The table's «Не витрачено» cell gains the share as a subline where it exists. The chart, its observers and listeners are disposed when the page closes or another detail opens.

**Cash run-rate (Готівка):** beside the «Щомісяця» heading of «Витрати готівкою», the exact BigInt monthly sum of the regular cash expenses active today (started on or before today and not ended before this month), «€N / міс.» marked `data-private`. Regular cash expenses are EUR only (CSH-02); an active one in another currency or no active one shows no figure. Ended items stay listed for their period but are not counted.

**Waves → Операції:** in the spending Sankey's details, a selected concrete category or a ribbon into one adds «В Операції →» (`type="button"`, `data-category`) beside ✕; it opens Операції filtered by that category in the selected period through the existing category jump. «Ще N» (folded categories) and a source span many categories and get no button.

**Boundaries:** presentation only. No calculation of record, schema, API, stored value, import, external request, financial mutation or dependency changes; strict CSP (no inline `style` attributes) and native ES modules served by the workspace server and checked by the stage acceptance.

**Acceptance:** unit tests for the inbox (empty state, each kind, combined counts, order, modal markup without `<details>` and with explicit button types), the monthly series and chart (exact sums, null shares, masking, structure), the capital change (exact, omitted with fewer than two points, private with its ⓘ), the cash run-rate (active total, ended and non-EUR cases) and the Waves jump (category and ribbon, none for «Ще N» or a source); `pnpm verify`; a synthetic headless check at 1440, 390 and 360 px ([AC-37](../specification.md)).

## UIP-13 — Permanent synthetic browser verification

Run `pnpm verify:ui` under Node 24. The gate starts the real loopback workspace server with a fixed synthetic report and ephemeral SQLCipher storage. Its Waves reader returns synthetic flows. It serves the normal local assets under the application CSP and blocks off-origin browser requests. It uses installed Chrome or Playwright Chromium and closes the browser, server and database before removing the temporary workspace.

At 1440×900, 390×844 and 360×844, load all seven chapters and verify navigation, header fit, page and console health, horizontal fit, explicit button types and the absence of accordions. Exercise Overview layout, capital delta and privacy, lazy Waves tabs and category navigation, the monthly chart and disposal, Operations search and inline/bulk changes with Undo, quick search, Action Inbox visibility and jumps, Cash run-rate and editors, Investments component links and record overlay focus restoration. Check that browser mutations persist only in the synthetic database. The command reports named checks and exits nonzero on failure. See [AC-38](../specification.md).
