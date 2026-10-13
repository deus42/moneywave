# Citizenship research

Status: CIT-01–10 implemented and verified on the private stage, 2026-10-11.
CIT-11–15 (matrix redesign and personal recommendations) approved by the owner on
2026-10-12 after a mockup («роби»); they supersede the CIT-07 layout and extend
CIT-08/09 as stated below. CIT-16–18 (same day, direct owner instructions)
supersede the scenario card, the inline profile and the shared block.
Research uncertainty remains explicit per fact.

## Outcome

One private, read-only «Громадянство» chapter compares all 27 EU member states,
the United Kingdom and the United States for a Ukrainian professional considering
durable residence and naturalisation. Prioritise a viable entry route and stable
status, then retention of Ukrainian nationality, taxes, career and everyday life.
The former monthly-investment target is explicitly out of scope.

## CIT requirements

- **CIT-01 — Coverage.** Exactly 29 unique ISO country records: AT, BE, BG, HR,
  CY, CZ, DK, EE, FI, FR, DE, GR, HU, IE, IT, LV, LT, LU, MT, NL, PL, PT, RO,
  SK, SI, ES, SE, GB and US. Ireland is not duplicated. UK immigration is national;
  tax/lifestyle examples use England. Countries remain visible even when unsuitable.
- **CIT-02 — Residence.** Country profiles cover work/sponsorship, self-employment,
  business/talent and study/nomad routes where available. State admission conditions,
  work rights, renewal, sponsor dependence and transitions. Distinguish temporary
  permission, national permanent residence, EU long-term residence, ILR/Green Card
  and citizenship. Identify the start of every statutory clock, education/temporary
  protection credit, absences and status loss. Unknown processing time is not zero.
  A right available only after another status is not an independent entry route
  and must not match the entry-route filter. EU LTR rules do not apply to IE/DK/GB/US.
- **CIT-03 — Nationality.** Ordinary and relevant accelerated naturalisation,
  prior-permanent-status requirement, language/exams, means, fees, processing and
  residence are separate facts. Explain host-country renunciation and Ukrainian
  law separately; exceptions are conditional, never assumed personally applicable.
- **CIT-04 — Tax.** Cover tax residence, foreign clients/Ukrainian FOP, employment
  and local self-employment, mandatory social/health contributions and administration,
  relief eligibility and duration. Marginal income tax is not total effective burden;
  employer contributions are distinct from employee deductions. Cover ETF/dividends,
  crypto disposals/swaps/staking, deemed gains/wealth taxes, investment wrappers and
  relocation consequences. No personal tax calculation, ledger reading or mutation.
- **CIT-05 — Life.** Comparable country notes cover housing, healthcare access and
  waits, English education and everyday English, safety, transport, climate,
  administrative requirements, Europe connectivity and the IT/career/economic context.
  Capital-city profiles plus Milan, Limassol, Barcelona, Munich and Manchester;
  US profiles for New York, San Francisco, Seattle and Austin. Housing observations
  retain source/date/unit and are not represented as the owner's budget.
- **CIT-06 — Evidence.** Every substantive fact references source IDs with publisher,
  URL and checked date. Legal/tax claims use official sources. Economic/health data
  use OECD/Eurostat/national sources; housing may use dated market sources. Clearly
  distinguish current, enacted-future, proposal and needs-verification status.
  Country-specific reforms remain scoped to that country. Statistical observations
  preserve the observation year and denominator; review date is not observation date.
  Editorial conclusions are labelled as an assessment. Unresolved points explain
  precisely what is missing instead of inventing a number. Source text is paraphrased.
- **CIT-07 — Views.** `/citizenship` defaults to an overview and 29-country table.
  A comparison view selects two to four countries (initial IE/NL/GB/HR). A country
  view has a complete selector and Legal, Taxes/investments, Life and Sources tabs.
  Country assessments state fit, tradeoff and next prerequisite. No unrelated KPIs.
- **CIT-08 — Navigation.** Search/filter by region, route, sponsor, statutory
  naturalisation term and host dual-nationality rule. A years filter explains its
  statutory-clock basis; it must not imply that US visa arrival starts citizenship.
  Restore public country/view/tab/comparison/filter enums from copied URLs and
  reloads, including inactive country/comparison selections when switching views.
  Free text stays in memory. Back/Forward restore view and focus. The
  financial period selector is hidden; country facts do not change with period.
- **CIT-09 — Transport.** Session/Host/Origin-protected `GET /api/citizenship`
  returns a versioned typed public catalog, independent of financial records.
  Reuse the native HTTP transport, UI modules and navigation. No new database,
  migration, secret, provider, website egress, telemetry or automatic refresh.
- **CIT-10 — Delivery.** Scoped specs/code, tests and review precede the authorized
  immutable private-stage deployment. Verify actual browser flows, asset identity,
  restart recovery and unchanged financial-store acceptance. Preserve unrelated work;
  no Git staging, commits or pushes.

## Interfaces and invariants

`CitizenshipCatalog` contains version, as-of date, shared sourced context and typed
`CountryResearch` records. Each record has route summaries, statutory-clock/filter
metadata, sourced facts, city profiles and a qualitative assessment. `ResearchSource`
and `ResearchFact` carry provenance/status. Rendering does not turn conditional
eligibility into a grant, and changing filters has no financial effect (INV-03/05,
API-01, SEC-02/03/06/07).

Only allowlisted country/view/tab/filter values enter URLs. Financial period and
transaction parameters are excluded from citizenship URLs; returning to finance
retains the in-memory financial context. External source links open only on a user
click with no opener/referrer. Country data is authored public research, not copied
personal/Vault material. Research dates are explicit; no automatic freshness claim.

## Acceptance

1. Validate country set, required research coverage, route/source references, status,
   dates and city coverage. Verify authoritative sources for contentious legal rules.
2. Test unknown/conditional terms, filter combinations, dual-nationality distinctions,
   US clock wording, proposal isolation, and absence of financial/personal payload.
3. Test unauthenticated/cross-origin denial, authenticated catalog response and
   unchanged workspace revision after reads. No external fetch during rendering.
4. Test deep links, malformed parameters, all tabs, two-to-four comparison selection,
   copied-link/reload, Back/Forward, in-memory search and existing finance navigation.
5. Inspect desktop/mobile with real browser interactions, keyboard focus, readable
   table overflow, empty/error/retry states and the normal default screen.
6. Run relevant tests and `pnpm verify`; deploy and verify private stage and restart.
   Do not report researched/verified/deployed work beyond its observed evidence.

## 2026-10-12 redesign: matrix, comparison and recommendations

The owner judged the CIT-07 layout a wall of text (about eight screens of prose,
the same paragraph repeated for every country in comparison) and approved a
mockup. The catalog content stays; its presentation changes.

- **CIT-11 — Matrix overview.** `/citizenship` opens one table of the 29 countries
  with short values grouped as Громадянство (passport years, dual nationality,
  language), Вхід (independent talent/self-employment/nomad routes without an
  employer sponsor), Податки (top income-tax rate, ETF, crypto) and Життя
  (everyday English). Cells hold one short value; the full fact is the hover
  title. Unknown values show «?», never an inferred number. `*` marks a
  conditional value; «щороку» marks tax due without a sale. Columns sort; search,
  region and the Кандидати (catalog conclusions), «Без відмови від громадянства»
  and «Без роботодавця» filters narrow the rows. Facts identical for all 29
  countries appear once in a collapsed «Спільне для всіх країн». The three
  overview essays, the prose table and the separate country view are removed.
- **CIT-12 — Inline country profile.** Activating a country expands it under its
  row (no side panel): fit, tradeoff and first step; permanent-status, processing
  and rent values; then section tabs Маршрути, Громадянство, Статус і відлік,
  Податки, Життя and, when present, Майбутні зміни with every fact, status and
  source. One country is open at a time; a second activation or Escape closes it.
- **CIT-13 — Comparison.** Two to four countries (default IE/NL/GB/HR, or the
  2–4 rows ticked in the matrix) show short-value rows grouped as Оцінка, Вхід,
  Громадянство, Податки and Життя. Activating a row reveals each country's fact
  text, status and sources. Identical values merge into one cell; «Лише
  відмінності» hides them. Remaining prose facts sit in a collapsed «Інші факти»
  group with the same merge/hide rules.
- **CIT-14 — Structured summary.** Each `CountryResearch` has `summary` values
  for `language`, `processing`, `permanent`, `incomeTax`, `funds`, `crypto` and
  `english`: `{value|null, note?, conditional?, yearly?, status, sources}`.
  A value derived from catalog prose reuses that fact's sources (and the named
  second fact where a rate comes from it). A newly researched value carries its
  own official sources and a paraphrased `detail`. `null` renders «?».
- **CIT-15 — Personal recommendations.** On the owner's explicit request the
  chapter shows scenario tabs above the matrix. Each scenario names a pick, up to
  two alternatives, the matrix columns it relies on, up to four reasons, the main
  risk and the first step; the pick and alternatives are pinned to the top of the
  matrix and highlighted with those columns. A collapsed «Враховано про тебе»
  lists the profile facts used, each with its source note. The advice is an
  editorial assessment, not legal or tax advice, and every country claim must
  match the catalog.

### Personal advice boundary (CIT-15, MW-053)

The profile and scenarios live only in the ignored local file
`data/runtime/citizenship-advice.json` (owner-only permissions), authored on
explicit request from Vault-Tec notes and imported ChatGPT conversations. It holds
qualitative facts only: no amounts, balances, account or document identifiers,
credentials, addresses or third-party personal details. It is never part of the
public catalog, Git, test fixtures, the container image or Vault-Tec.

`GET /api/citizenship/advice` uses the same session/host/origin boundary and
returns `{advice:null}` when the file is missing or invalid. The source preview
reads the file natively; the stage container obtains it only through the fixed
parameter-free host command `citizenshipAdviceRead` over the existing unlogged
attach pipe. Validation bounds sizes, scenario count, country codes, matrix
column keys and profile references; markup is limited to `**highlight**` and
`!!risk!!`, rendered after HTML escaping. No automatic refresh, external call,
database access or financial mutation.

### Navigation (extends CIT-08)

URLs carry `view` (`overview`/`compare`), `scenario`, `country` (expanded row),
`section`, `compare`, `region`, `cand`, `dual`, `free`, `sort`, `dir` and `diff`.
Search, ticked rows and opened comparison rows stay in memory and in the history
snapshot. View, scenario, expanded country and comparison changes create history
entries; sorting, filters, sections and row toggles replace the current one.
Legacy `view=country&tab=…` links open that country expanded in the matrix.

### Acceptance (CIT-11–15)

1. Every country has all seven summary keys; non-null values have resolvable
   sources; researched values cite official sources; «?» counts are reported.
2. Matrix: 29 rows, sorting, every filter, empty state, picks limited to four,
   inline expansion with every section, Escape, no horizontal page scroll at
   1440 and 390 px, the fit at 1440 px without horizontal table scroll.
3. Comparison: merge, «Лише відмінності», row expansion with sources, «Інші
   факти», add/remove/select countries, 2–4 bounds.
4. Advice: validation rejects oversized, malformed or unknown references; missing
   file hides the block; HTML is escaped; the endpoint requires the session;
   the host command accepts no parameters; scenario pick/alternatives pin and
   highlight correctly.
5. URL restore, legacy links, Back/Forward, keyboard tabs, finance round trip;
   `pnpm verify`; private-stage release with masked browser and restart checks.

## 2026-10-12 (2): one table, country pages

Owner instructions after the first release: self-employment tax was missing next
to salary tax; the scenario tabs must become part of one table with a rating per
criterion; the «Спільне для всіх країн» text blocks go; a click on a country
opens its own page with everything relevant to the owner.

- **CIT-16 — One table.** The scenario tabs and recommendation card are removed.
  Each private criterion becomes a rating column (1–10) in the matrix, grouped as
  «Рейтинг» before the factual groups; the cell title gives the one-line reason,
  the header title the criterion basis, and an ⓘ lists the profile facts used.
  The highest score of each criterion is highlighted. Without advice the factual
  table stays. Rating columns sort best first; nothing is pinned to the top. «Спільне для всіх країн» and the
  catalog footer are removed; every fact keeps its own dated sources.
- **CIT-17 — Country page.** Activating a country opens `view=country`: a
  personal verdict, the five ratings with reasons, key short values, «Твій шлях»
  (entry routes without and with an employer, permanent status, passport and
  Ukrainian nationality), «Твої податки» (self-employment, salary, ETF, crypto and
  staking), city cards (dated rent, character, local taxes), life facts and the
  first step, with sources behind each fact. «← Усі країни» and Back return to
  the table. It supersedes CIT-12; legacy `tab` links open the page.
- **CIT-18 — Self-employment.** `summary.selfEmployment` gives the regime a
  resident IT consultant with foreign B2B clients would typically use (flat or
  forfait rate and base where usable, otherwise progressive tax plus the main
  contribution), with official sources. It is a matrix, comparison and page value.

- **CIT-19 — Overall rating and Ukraine.** «Загалом» is the weighted sum of the
  criteria (weights in the advice file, summing to 1, shown in the header title)
  and the default order, best first (years without advice). Ukraine is a separate
  unrated `reference` row at the end of the table for comparison only: its own
  salary, self-employment (FOP), ETF, crypto and English values with official
  sources; no page, comparison slot or rating.

### Private advice v2 (supersedes the CIT-15 scenario schema)

`citizenship-advice.json` version 2 holds `profile` facts, up to eight
`criteria` (`id`, `title`, `short`, `basis`, `weight`, `uses`), a `scores` entry for every
catalog country and criterion (`score` 1–10, `why` ≤160 characters) and an
optional per-country `note` (the page verdict, ≤200 characters). Validation
rejects unknown codes or criteria, missing countries, out-of-range scores, markup
characters and oversized files; the boundary of MW-053 is unchanged.

### Acceptance (CIT-16–18)

1. Every country has a sourced `selfEmployment` value or an explicit gap.
2. One table: rating columns, highlighted best per criterion, sorting best first,
   factual columns, filters and picks; no scenario tabs, card or shared block.
3. Country page for every country and every section without advice and with
   advice; Back/«Усі країни», legacy links, no horizontal page scroll at 390 px.
4. Comparison shows ratings and self-employment rows.
5. Overall rating equals the weighted sum; default sort by it without pinning;
   English sorts by level, then EF score; Ukraine stays an unrated last row.

## 2026-10-12 (3): comparison and rating review corrections

Owner request: fix the reviewed comparison, tax presentation and overlapping
rating criteria. The table/page design and the owner's criterion weights remain.

- **CIT-20 — Preserve material differences.** Comparison may merge or hide a row
  only when both its short value and its expanded facts (including conditions,
  status, researched detail and sources) match. Equal headline years or rates
  never suppress country-specific facts. Expanded Ireland/Netherlands passport
  rows retain both clocks in ordinary and differences-only views.
- **CIT-21 — Comparable tax presentation.** Every known self-employment summary
  has typed `taxBasis` and `contributions` strings, supported by its cited facts.
  The headline identifies the income-tax regime/rate. In the matrix every tax
  cell is one line (owner, 2026-10-13): the headline and a short base (omitted
  when it is plain profit); an overlong base or note ends in «…». The full base,
  contributions and conditions stay in the cell explanation and remain visible
  on the country page and in comparison, including the Ukraine reference.
  Unknown components stay explicit.
  Self-employment, ETF and crypto columns have no numerical ordering until a
  comparable scenario/base exists. Legacy `sort=self/etf/crypto` links normalize
  to the default order. Salary sorting remains explicitly the top income-tax
  rate without contributions. No personal tax calculator or financial input.
- **CIT-22 — Separate preference from entry conditions.** Private passport
  scores concern naturalisation after a qualifying residence status, including
  language and nationality conditions. The residence-transition criterion
  concerns entry, work, renewal and settlement; lifestyle and nationality
  preferences do not penalize it a second time. Preserve weights and unrelated
  preferences. An optional complete per-country `entry` map in advice v2 holds
  `{status: 'offer'|'conditions'|'unconfirmed', why}`; absence means unconfirmed,
  not eligible. Show its concise label next to the country and its reason on
  the country page/comparison. It does not certify an application or pin scores.
  Revisions to private advice require an owner-only verified backup, atomic
  replacement and schema/readback checks; no private facts enter tracked files.
- **CIT-23 — Accessible supporting evidence.** Criterion basis/weights and
  profile explanations are operable on touch and keyboard. Country city cards
  retain housing sources alongside local-tax sources. Ukraine reference values
  expose their dated evidence in place, without becoming a destination/page.

### Acceptance (CIT-20–23)

1. Regression cases cover equal short labels with different facts, rule status,
   summary conditions and sources; genuinely identical complete rows still merge.
2. All 29 self-employment values and Ukraine show base/contributions on the
   page and in comparison, and one-line matrix cells with the full components
   in their explanation. France's
   social contribution rate is never presented alone as income tax; Slovenia's
   reduced base remains explicit. Non-comparable tax headers are not sort controls.
3. Private entry assessments reject incomplete/unknown maps and unsafe strings;
   weighted arithmetic, public-only fallback and escaping remain intact.
4. Real browser: touch/keyboard evidence, copied links, Reload, Back/Forward,
   comparison, desktop/mobile layout and offline requests. `pnpm verify`, diff
   review, private stage asset verification and container restart acceptance.
5. No financial-store changes, new external calls, Git commit or push.
