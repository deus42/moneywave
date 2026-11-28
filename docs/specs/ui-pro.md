# MoneyWave Pro — calm, professional presentation (UIP-01–09)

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
