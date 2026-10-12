# Investments dashboard (IPF-06, 2026-10-07)

Owner request, 2026-10-07: «зроби гарний дизайн сторінки Інвестицій — зараз все в різнобій». The owner was shown three directions on invented data (dashboard, report, coloured tiles) and chose **A — Дашборд**. This amends the [IPF-06 composition](investments.md). It changes presentation only: no calculation, API or data change, and every existing value, estimate label, disclosure and privacy rule stays.

## Layout

From 1100 px wide, top to bottom:

1. **Capital card**, full width, in two columns.
   - Left column:
     - the title «Інвестиційний капітал» and its date;
     - the exact headline (36/600, currency set like the number);
     - the change over the selected period;
     - an allocation bar;
     - one row per component: IBKR, Крипто, Гроші, each with its server subtotal and share. A component with positions opens to them (Interactive Brokers under IBKR; NEAR and Ethereum under Крипто); each position keeps its expandable detail. Owner correction, same day («виглядає дуже натикано»): positions stay closed by default, so the column shows only the three components.
   - Right column: the existing capital history chart with its chips. Owner correction, 2026-10-07 («прибери рекорди і S&P вимкни за замовчуванням»): this chart marks no records (labels or tooltip marks; the overview keeps its own), and the S&P 500 chip starts off for the session ([IPF-11](investment-comparisons.md)).
2. **Three tiles**: IBKR, NEAR, Гроші. Each tile shows:
   - its colour dot and name;
   - its value: IBKR and Гроші as the EUR server subtotals, NEAR as the USDT estimate;
   - the change over the selected period;
   - one existing fact: the IBKR report profit with the report's end month, the NEAR result, or the cash inflation estimate;
   - a sparkline of the same series over the selected period.

   A tile links to its card.
3. **Гроші and NEAR cards side by side.** Each keeps its figures (in two columns), key, chart and «Деталі».
4. **IBKR card.**
   - Headline and figures.
   - Two columns:
     - «По роках» as a vertical bar chart: gains in the IBKR colour, losses in the negative colour, a value label on each bar;
     - «Найкращі угоди» as rows: symbol and realized gain.
   - The «N з M позицій у плюс» caption.

Below 1100 px the two capital columns stack. The tiles and the paired cards stack below 900 px.

## Derived display values

- **Period change** of a series is the exact BigInt difference between its last and first valued points in the selected range, shown as an amount with «з <first date>». The capital headline uses `knownMinor` of the investment history; on the server this is the same value as `knownNetMinor`. It is omitted when the series has fewer than two valued points. No percentage is shown: from a near-zero start, as in the all-time view, it reads as noise (owner correction, 2026-10-07). The figure is a change in value and includes deposits and withdrawals; its hover title says so. It is not a return.
- **Shares** are each component's server subtotal over the sum of the shown positive subtotals, rounded to whole percent; a non-zero share below 1 % shows «<1%». They are display ratios, as on the Cash page.
- The browser computes no other amount.

## Privacy and accessibility

- With amounts hidden, these show `****`: the headline, the period change, every subtotal, share, tile value and fact, and the bar labels and axis of the IBKR years.
- The allocation bar and the sparklines keep their shapes, as the overview allocation bar and the existing charts do. The IBKR year bars are hidden, as before.
- Sparklines are decorative (`aria-hidden`); their values stay in the tile text. The years chart has an accessible label and a screen-reader list of the years and returns.

## Verification

- Unit tests for period change (exact difference, percentage, omissions), shares, tile content and masking hooks, and the IBKR rows.
- Rendering at 1440, 1100 and 390 px with no overflow or console errors, masked and unmasked on synthetic data.
- The masked stage check before and after a restart.
