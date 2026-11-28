# MoneyWave Next — visual language (UIN-01–08)

Owner-approved on 2026-09-30 («давай зроби так все класно») after the site-wide design audit and the clickable «MoneyWave Next» prototype on invented data. It extends [UI v2](ui-v2.md) and the [UX, OVR, BUD, COL and CASH](../specification.md) presentation. Every step keeps each chapter, element, chart and chart detail (axes, values, periods, estimate labels), function, route, calculation, privacy rule and data boundary unless it says otherwise. The theme stays bright. No new provider, external request, migration or financial mutation. Delivered in releases; each requirement states its status. Releases 1–5 reached the private stage on 2026-09-30 (last `stage-20260930193158080`).

Words follow [UIP-01](ui-pro.md#uip-01--words) from 2026-10-06; [UIP-02](ui-pro.md#uip-02--look-and-chrome) supersedes the aurora, glass, shadows, pills, capsule and motion of UIN-01/02 when it ships.

## UIN-01 — One visual language

Status: release 1.

- **Tokens:** `src/web/theme.css`, loaded after the legacy sheets, owns one `:root` token set: ink `#0f2b2e`, secondary ink `#4b6263`, tertiary ink `#5f7376` (at least 4.5:1 on cards and on the page), a light glyph tone `#84979a` only for the currency sign of headlines of 24 px and more, brand `#0a8a6b`/`#16a882`, surfaces, hairlines, positive, negative `#c2503a`, warning `#a66300`, IBKR `#e27630`, crypto `#6c5ad6`, cash green; radii 24 (cards), 18 (blocks), 12 (controls), pill; layered card shadows.
- **Type:** the system font with tabular figures. Sizes 12 · 13 · 15 · 17 · 22 · 32 · 56, the Net Worth headline 76; weights about 400 · 560 · 650. Visible text is at least 12 px. A money headline shows a smaller, muted € before the number.
- **Surfaces:** a fixed, decorative «aurora» at the top of the page in the cash, crypto and IBKR colours; cards with the new radius and shadow; segmented switches (a white active pill on a tinted track) for chapter tabs, chart modes and filters; primary, secondary and quiet buttons; styled text fields, selects and date fields that keep their native semantics and labels; progress bars whose over-plan part is red.
- **Motion:** cards rise in, chart lines draw in and money headlines count up once per render. `prefers-reduced-motion` disables all of it; hidden amounts never animate.
- **Legacy:** rules that the new language supersedes are removed from the legacy sheets as each surface migrates; no page depends on both.
- **Acceptance:** at 1440, 1100 and 390 px on synthetic data every chapter renders in the new tokens with no document overflow and no console error; muted text keeps at least 4.5:1; reduced motion shows final states.

## UIN-02 — Chrome

Status: release 1.

- **Ticker (OVR-04):** one line per quote: pair, value and day change. The source, date and delayed/stale notes stay available in the quote's hover title and accessible label; missing and stale states stay visible (a dash; a stale quote shows a muted value with an amber dot). Motion, pause and keyboard scrolling are unchanged.
- **Header:** a sticky translucent bar (blur) with the brand, the five chapters as pills in a tinted track with the current chapter white, the period picker as a raised pill with its steppers, the edit history and the privacy button. Everything else in UX-02/UIV-01 stays: real anchors, `aria-current`, the period on every link.
- **Phones (≤700 px):** one header row — the brand mark (the name stays the accessible label), the period pill and the two buttons. The ticker hides its second line. The chapter bar becomes a floating translucent capsule above the safe area with icon and label per chapter and the current one in a green pill; content keeps clearance above it.
- **Acceptance:** UIV-01's acceptance plus: the header stays visible while scrolling, the ticker's source and date are in each quote's title, the phone header is one row and the capsule never covers the last content.

## UIN-03 — Category identity

Status: release 2 for the Overview holdings and the spending Sankey; release 3 for Budget and Operations; release 4 for cash expenses and the trip page.

- Each category has one colour and one line icon (`src/web/identity.js`), the same wherever it appears: Budget rows, Operations rows and tags, the operation panel, cash expense rows and the spending Sankey. Known names map to a fixed icon and colour; any other name (including new owner categories) gets a stable colour derived from its key and a neutral tag icon. Colours travel as tone classes of `theme.css`, because the content security policy allows no inline styles. The identity is presentation only and never changes category meaning or totals.
- Account and provider rows show a monogram tile in their asset-class colour (cash green by size, IBKR orange, crypto purple); physical cash shows a banknote.
- Trip spending types keep their colours and gain matching icons.

## UIN-04 — Overview

Status: release 2. Amends the OVR-01 row-alignment rule and the OVR-05/AC-26 order.

- **Net Worth:** one full-width block: title and date, the Net Worth headline (76 px), the cash · IBKR · crypto totals with their links, the history chart below it across the block with the Net Worth · Склад switch, maximum marker, latest-value tag, hover and keyboard values and period behaviour of OVR-01. Its skeleton and retry stay in the chart's place.
- **Рахунки:** holdings in one column: monogram, name and detail, a bar of the holding's size against the largest holding, amount and share. The allocation bar stays above them. Rows keep their links. On phones the size bar is omitted.
- **Дохід:** unchanged content (headline, shares, bar, lines, Заощадження) in the new card.
- **Хвилі:** one diagram at a time behind a switch «Витрати · Приват · Готівка · У крипту · З крипти», the spending Sankey first (since [UIP-09](ui-pro.md#uip-09--balanced-overview-and-one-mounted-wave), 2026-11-28: five grouped tabs, and only the shown diagram is rendered and mounted). Inactive diagrams stay laid out behind the visible one (hidden from view and assistive technology), so each keeps its size and state. Every diagram keeps its figures, expansion, zoom, details and privacy; the route Sankeys load after the overview as in OVR-05 and their loading and retry states show under the route tabs. Without the Waves reader the switch is omitted and the spending Sankey stays. The chosen tab lasts for the page session. In the spending Sankey categories use UIN-03 colours and ribbons run from the source's colour to the category's.
- **Acceptance:** at 1440, 1100 and 390 px: the block, the holdings card and the income card render with the history's switch, skeleton and retry; the switch shows each diagram with its figures; masking holds; no overflow or console error.

## UIN-05 — Budget

Status: release 3.

- The summary becomes two cards: «Витрачено за період» (headline «із» plan, bar, used share and remainder) and «Середній бюджет / місяць» (headline and basis). When categories exceed their plan, the second card adds a red accent with their count and the sum of their excess — the same figures as the table's difference column.
- The category table sits in a card and keeps every column, sort and action; rows gain the category tile. Narrow screens stack each row with all its values.
- **Acceptance:** the accent's count and sum equal the categories whose spending exceeds their plan and the sum of their difference-column excess; no accent when none exceeds; 1440/1100/390 without overflow.

## UIN-06 — Operations

Status: release 3. Refines UIV-02 layout.

- Implemented category-only extension (2026-10-06): [BCI-01–07](budget-category-insights.md) places monthly history/top in the existing right column and selection subtotal under filters; below 1180 px the same blocks show flat above the list (collapsed phone disclosures removed by [UIP-08](ui-pro.md#uip-08--no-side-panels-sheets-or-accordions-one-control-language), 2026-11-28). Unfiltered Operations retains this section's released behavior.
- From 1180 px the list keeps a fixed column; the right column shows «Чисті витрати» (or «Сума вибірки») for the current selection — headline, count and unassigned refunds, replacing the results line — and stays there while a record is open. Since UIP-08 (owner rule 2026-11-17, implemented 2026-11-28) a record opens as a centered modal over the inert page on every width, so opening, stepping or closing never reflows the list, its summary or the clicked row. The former side column (UIV-02) and the 701–1179 px right-side panel are removed.
- Filters sit on one line as styled selects next to the search. The list sits in a card with sticky day headers. Rows show the category tile (a neutral movement icon for currency purchases and excluded transfers), name and account, the category chip in its tone and the amount with the native original. Inside a category drill-down every row shares the category, so the chip is omitted there (owner decision, 2026-10-06); the record modal keeps the category field.
- **Acceptance:** at 1440, 1100 and 390 px the clicked row and the right-hand summary keep their position and size when the modal opens, steps and closes; the modal is centered over the dimmed, inert page and closes by ×, backdrop or Escape behind the discard guard; the summary equals the results line's figures; no overflow or console error.
- Phones open the same centered modal (no bottom sheet, no grabber; the tab bar stays). UIV-02 history, focus, stepping and discard rules are unchanged.

## UIN-07 — Other chapters, pages, reports and forms

Status: release 4.

- Готівка, Інвестиції, Поїздки/Покупки, the trip page and the record panel adopt the tokens and identity.
- **Purchase page:** a purchase is a page of the Покупки tab (like a trip of Поїздки; kept in tab memory, never in the URL), in the trip-page grammar: a spending card (name, date · category, the spending headline or the source amount labelled «за джерелом», payments opening in the record panel, «Прив’язати оплату» for bank payments beside «Редагувати» and «+ Оплата» as on the trip page (UIP-08), paid/refunded when informative, additional payments with deposits and others' payments marked outside) and an items card (the item table and the sources with their amounts and order links), beside the purchase budget card shared with trips. The link status shows as a flag only when evidence needs attention, with its reason as the hover title; the explanatory notes of the items and sources move to hover titles. «Редагувати» and «+ Оплата» sit beside the tabs.
- **Cash:** wallet lines carry their currency tile and the latest expenses their category tile (UIN-03).
- **Reports** (accounts, months, costs, crypto, savings, edit history, budget years): full-width cards; months and reasons in words (not `2089-10` or internal identifiers); a note repeated on every row appears once.
- **Forms** (trip, purchase, cash expense, budget periods): styled controls; the trip/purchase form puts its fields and its payment picker in two cards, the picker using the card's height; provider names are shown as in the rest of the site.

## UIN-08 — Waiting

Status: release 1 (chapter switch, skeleton); release 5 (savings).

- **Chapter switch:** changing only the chapter, tab or drill-down reuses the loaded period data of the same period and data revision instead of reading it again: a read-only `GET /api/revision` returns `{revision}` and, when it equals the loaded revision, the page renders at once. A period change, a revision change (for example an edit in another tab) or Investments without its data still read as before, keeping the existing busy state. Opening and closing a record panel renders without the probe, as before.
- **Superseded reads:** every navigation invalidates an older period/investment read, including a switch that reuses the loaded period or opens Citizenship. An older result or error cannot replace the selected view or show a failure notice. Clear its busy state when the newer navigation reuses loaded data; a new period read owns its own busy state. Verify delayed success and failure while navigating between chapters without changing financial records (UX-02 / QUA-02).
- **First load:** the header shows at once, the period and ticker as soon as their data arrive, and the chapter shows a skeleton of cards instead of a bare «Завантаження…». The skeleton is `aria-hidden` with one status line for assistive technology.
- **Savings (release 5):** the overview savings line reads only the period bridge (`/api/savings?months=0`: the balances on the day before the period and at its end); the savings report adds the monthly breakdown. The server keeps the latest four savings results per period, depth, day and data stamp (like the Waves read), so repeat visits reuse them; any saved change gives a new stamp. Until the line arrives it shows a skeleton line with a screen-reader status.
- **Acceptance:** switching Огляд → Бюджет → Операції → Готівка → Огляд for one period makes no `/api/period` request after the first and shows no busy dimming; a period change still reads once; Back/Forward and drill-downs keep their state.
