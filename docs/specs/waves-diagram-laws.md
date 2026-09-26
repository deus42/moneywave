# Waves diagram laws — WAV-11

Status: requested 2026-09-25; implementation and acceptance tracked in the change set. Adopts the BATS Catalog diagram-building laws (Vault-Tec library reference, snapshot 2026-09-25) for the Waves chapter. Extends [Waves account linkage](waves-account-linkage.md) WAV-08–10 and supersedes their orientation, per-transfer boxes and "one button per route" rule.

## Source and boundary

The source is a project reference written for another diagram system, not a universal policy. The requester adopted it for Waves on 2026-09-25, so this file is MoneyWave's own rulebook: every law below is marked **adopted**, **adapted** or **not applicable**. The source's toolchain (DSL, layout engine), file references, collaboration export and model-routing notes are not carried over. No data or code from the source system is used.

The change is presentation-only. Read model, API, grouping, matching, persistence and financial records stay unchanged. WAV-01–10 invariants remain binding: exact native amounts, visible uncertainty, unique membership, amount masking, geometry that never depends on money, and no inline styles.

## Views and pipeline

- **V1 — wave diagram:** the grouped wave detail.
- **V2 — folded transfers:** the list opened from a ×N chip.
- **V3 — list rows:** account marks on wave, transfer, incoming and cash rows.

Route and cash details remain evidence text.

API facts → semantic model (`waveDiagramModel`: links, folds and endpoint ports; no geometry) → layered layout (`waveDiagramLayout`: deterministic, reads topology, dates and labels only) → presentation (SVG edges plus HTML cards and chips in `foreignObject`). No stage invents facts. Every dimension comes from `waveDiagramSystem` in `src/web/waves.js`; the layout and renderer contain no other size literals.

## Laws

- **W0 — Evidence (adopted).** A diagram change ships only with green law-audit tests (`tests/web/waves-diagram-laws.test.ts`), measured values in the task worklog and screenshots of every affected view at 1440×1100 and 390×844, plus the 320 px floor. A new primitive enters this file and the legend before it is rendered. Measure envelopes; do not guess them. The source's model-routing clause is not adopted.
- **W1 — Direction (adapted).** The wave diagram declares one axis, DOWN, at every width: accounts form rows and money flows from top to bottom. List marks read left to right. Rows come from longest-path layering in first-activity order. Every edge runs downward except a declared return: an edge that closes a cycle or reaches the same or an earlier row. A return uses the right-hand return lane, enters its target from the side when the target is the last box in its row (otherwise from above), and has a legend entry. No other edge may run upward. Serpentine wrapping is not used.
- **W2 — Size classes (adapted).** C1 account card: width 200 (wide) or 132–224 (narrow, from the available width). Height = padding + provider line + wrapped-name lines (at most 4 wide / 5 narrow), equalised within a row. C2 transfer chip: 148×44, plus one 14 px line for a conversion. C3 endpoint pill: height 36, width from its fixed label vocabulary, uniform within a view. The same role keeps the same class. No width or height depends on money. An amount wider than its chip line wraps inside the chip instead of being clipped; this declared exception occurs only above roughly 10¹³ minor units.
- **W3 — Information budget (adapted).** Account face: provider mark, provider name, account name · currency. Chip face: native amount, optional `з <debited amount>` for a conversion, date (day.month when the wave stays within one year) and at most one status word (`можливо`, `N записи`). Scope, full dates, descriptions, sources, costs, reasons and alternatives stay in the drill-down. The line style and that one word are the only status markers on a face.
- **W4 — Boxes and edges (adopted).** Only accounts and endpoint ports are boxes. A transfer is an edge with one chip, placed in the band below its departure row. A multi-leg route joins at its single chip, without pairwise allocation. A fee is never drawn as a recipient. Legs, costs and sources are rows in the route detail.
- **W5 — Placeholders (adapted).** An unknown source or recipient, an external origin (income or refund) and an FX source pool are C3 pills, never account cards. Their edges are dotted (unknown) or muted (external). Unlike the source, which suppresses its placeholder, MoneyWave keeps these endpoints visible (WAV-10) and lists them in «Невідомо».
- **W6 — Edge labels (adapted).** Each transfer has one chip. Chips never overlap boxes or each other. Three or more transfers with the same account path, status and chip kind fold into one ×N chip. It reads `N × amount` when all native amounts are equal and `N перекази` otherwise, and shows the span of dates. The chip opens V2, which lists its member transfers. Folding never sums amounts or mixes statuses or currencies. Folded endpoint pills are shared and plural; they do not assert a common counterparty.
- **W7 — Geometry (adapted; MoneyWave measurements).** Wide profile: gap between boxes in a row ≥ 32, gap between chips ≥ 12, box-to-chip clearance 32, empty band 32, margin 16, dummy slot 8, return lane 18, grid 8. Narrow profile: 16 / 8 / 28 / 24 / 4 / 6 / 14, grid 4. A long edge passes intermediate rows and bands through dummy slots, so no edge crosses a box. Each layer is fitted to its neighbours by order-preserving least squares inside the measured width. A row over capacity wraps into sub-rows. Measured acceptance: no box overlap, no clipped face, canvas no wider than its container at 1440, 390 and 320 px.
- **W8 — Legend (adopted).** The legend lists exactly the edge styles, box kinds and chip marks projected in the current view. It sits beside the diagram (sticky) when the wide canvas leaves room, otherwise below it.
- **W9 — Checkpoints (adapted).** Uncertainty stays inline in the graph as dashed possible links, dotted unknown endpoints and the `можливо` word. It is also listed in the «Невідомо» section below the canvas. Nothing appears only outside the graph.
- **W10 — Adjacency (adapted).** Account identity is the account id, never a name or provider. Accounts at one provider stay distinct boxes. Row order follows first activity. List marks deduplicate by provider only as a visual fingerprint. Adjacency never implies a transfer.

## Interaction

Chips are native buttons: Enter or Space opens the route or V2. Back/Forward restore focus to the chip or row. Hover or focus on a chip emphasises its link and dims the others (CSS only). Reduced motion removes transitions. An overflowing canvas stays keyboard-scrollable. Amount masking covers all chip text; geometry and attributes carry no amounts.

## Verification

- Automated: direction and declared returns; class widths and amount-independent geometry; one box per account and one chip per link; fees excluded; ports as pills; folding threshold, labels and V2 resolution; no overlap or gap violations at 940, 657, 354 and 284 px; legend equals projected primitives; escaping, masking hooks and determinism.
- Browser (synthetic only): the `visual` and `complete` fixtures plus a multi-bank wave with a fold and a return, at 1440×1100, 390×844 and 320×700; no overlaps, clipping or body overflow; focus dims other links; Enter drill-down and Back focus; fold → route → Back → Back; privacy masking; no console errors, external requests or writes.
- Real data: read-only geometry metrics without screenshots or values, unchanged `/api/waves` readback, then private-stage health, served assets and restart.

## Acceptance

- **WAV-11:** The wave diagram follows W0–W10: one DOWN axis with declared returns only; class-sized account cards, chips and endpoint pills; transfers as chips on edges; ×N folding with V2 drill-down; measured geometry without overlap, clipping or overflow; a legend generated from the current view; and account marks on list rows. All WAV-01–10 financial, privacy and navigation invariants remain unchanged.
