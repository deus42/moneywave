# MoneyWave Pro — calm, professional presentation (UIP-01–07)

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
- The brand, then the five chapters as text tabs; the current one has a 2 px brand underline (`aria-current` unchanged).
- The period control is an outlined button with its steppers.
- From 701–1360 px, chapter tabs occupy a second header row so they cannot overlap the brand, period or tools. Sticky content starts below both rows. At 1280 px every header control remains visible and independently clickable, including with a long selected range; phones retain their bottom navigation. Wider headers keep one navigation row and place the period's secondary dates under its title, preserving room for long ranges.
- The period picker stays on screen at every width (QA, 2026-10-07): from 1024 px it opens in two columns under the trigger; on tablets (701–1023 px) in one column under the trigger; on phones at full width under the header.
- Then «Виписки» with its icon, the edit history and the privacy button.
- The ticker is one thin line: quotes in secondary ink, changes coloured, source and date in each quote's title (OVR-04 unchanged).

**Phones (≤700 px):**
- A standard full-width bottom tab bar replaces the floating capsule: hairline top, icon and label, the current chapter in brand colour, hidden while a bottom sheet is open.
- The header is one row: brand mark, period, «Громадянство» and «Виписки» as icons, history, privacy.
- The tab bar holds the five money chapters; «Громадянство» is the header icon instead of a sixth tab (2026-10-23). Desktop keeps it as a chapter tab. To keep the period label whole from 360 px, phones up to 430 px drop the trigger's calendar mark, and phones up to 380 px get 30 px icon buttons and a tighter trigger.

**Charts** (all chapters; reference: `capital-chart.js`, `cash-chart.js`):
- No draw-in or update animation.
- Lines 2 px (component lines 1.75 px) without line or point shadows. A single-series chart may carry an area from 14 % opacity to transparent.
- Grid: dashed hairlines `#e3ebe6`, no axis ticks; axis labels 11–11.5 px in muted ink `#7d8e8f`, amounts compact (€30k).
- The latest point is a plain dot with a white ring, no halo. There is no value tag when a headline already states the latest value. A record (Макс/Рекорд) shows only where it is not the latest point, as a white label with a hairline `#d3d9d6` border. The Investments capital chart shows no record (owner, 2026-10-07: «прибери рекорди»).
- Tooltip: white, 1 px `#d3d9d6` border, radius 8, a soft shadow, 12 px text.
- Colours: cash/brand `#0b7a5f`, IBKR `#d4651f`, crypto `#6450cf`, negative `#b4381f`, neutral `#8d9a97`. Hidden amounts render as `****` on axes, labels and tooltips.
- The Investments charts (cash and NEAR) follow these rules (released 2026-10-06).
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

**Капітал:**
- Title «Капітал» with «на 28 вер 2090», the headline, and the components «Гроші · IBKR · Крипто» as links to their details.
- The history chart sits below, with the «Разом · Склад» switch.
- The latest-value tag shows only when it differs from the headline. The maximum marker shows only when the maximum is not the latest point. Hover and keyboard values are unchanged.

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
