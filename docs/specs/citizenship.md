# Citizenship research

Status: CIT-01–10 implemented and verified on the private stage, 2026-10-11.
CIT-11–15 (matrix redesign and personal recommendations) approved by the owner on
2026-10-12 after a mockup («роби»); they supersede the CIT-07 layout and extend
CIT-08/09 as stated below. CIT-16–18 (same day, direct owner instructions)
supersede the scenario card, the inline profile and the shared block.
Research uncertainty remains explicit per fact.
CIT-24–27 implemented and verified on the private stage, 2026-10-19. Individual
pension amounts and sickness/disability eligibility remain explicitly unconfirmed.

## Outcome

One private, read-only «Громадянство» chapter compares all 27 EU member states,
the United Kingdom, United States, Switzerland, Norway, Canada, Australia and
New Zealand for a Ukrainian professional considering
durable residence and naturalisation. Prioritise a viable entry route and stable
status, then retention of Ukrainian nationality, taxes, career and everyday life.
The former monthly-investment target is explicitly out of scope.

## 2026-11-14: five additional destinations (CIT-50)

Owner approved the proposed 29 → 34 expansion («роби»). Add CH, NO, CA, AU and
NZ to the same offline catalog, overview, country pages and legacy comparison.
Iceland remains deferred. Preserve CIT-49's compact default view and existing
private ratings, weights, financial scenario and data boundaries.

- Each new record has country-specific migration/settlement/citizenship clocks,
  host and Ukrainian nationality treatment, tax bases and contribution caveats,
  family benefits and a named city: Zurich, Oslo, Toronto, Sydney or Auckland.
  Facts carry dated official evidence; editorial city assessments are labelled.
  Unknown rents, processing estimates, costs and personal eligibility stay unknown.
- All five have `eu:false`. No EU LTR, EU tuition, EU statistics, UK/US fallback
  rules or blanket Ukrainian country-list assertion may leak into them.
- Canadian presence credit requires PR and includes bounded half-credit before
  PR; NZ's five-year clock starts with resident status. Neither number certifies
  a deadline from first arrival. Swiss permit C is a separate condition; Norway's
  income-based shorter clock is conditional; Australia's final PR year and
  absence limits remain explicit. Mark conditional clocks in table/details.
- Accept existing complete 29-country private advice unchanged. New destinations
  may be absent from that file; render unknown scores and exclude incomplete
  rows from total ranking, without zero scores, copying another country's scores
  or redistributing criterion weights. If an additional row is authored, all its
  criteria/components must validate. Personal all-in tax models for the five
  new jurisdictions remain unknown until separately verified; show researched
  public tax facts in their existing disclosures, never an invented percentage.
- No runtime external request, new endpoint, database/schema change, ledger read
  or private-advice rewrite. All existing country codes and URLs remain valid.

Acceptance: 34 unique destinations, exactly 27 EU flags; all new facts and summary
sources resolve with their actual research date; no misapplied EU/UK/US defaults;
old advice validates and remains visible, malformed new rows fail closed; all
five country/compare URLs survive Reload/Back. Test clock markers and gates,
unknown rent/tax/ratings, and all 34 rows with old advice. Run focused checks,
`pnpm verify`, diff review, authorized stage deployment, asset/API/browser readback
at desktop/mobile sizes and container restart recovery. No Git commit or push.

### Owner correction: populated comparison, not empty destinations (CIT-51)

The owner rejected the unscored five-country delivery on 2026-11-14. The earlier
decision to defer all scores and personal tax models did not satisfy the request.
CIT-51 supersedes that deferral: complete CH/NO/CA/AU/NZ in the existing comparison.

- Research the thirteen existing dimensions and populate all five private score
  rows using the current editorial anchors, weights and component formulae.
  Keep every original country score/profile/scenario unchanged. Explain each new
  score; do not present editorial scores as measured statistics or legal approval.
- Add deterministic 2026 national/selected-city sole-trader models, using the
  existing private annual-income scenario without new ledger reads. Include PIT
  and applicable mandatory social/medical costs; publish jurisdiction, fiscal
  period, FX snapshot, deductions, coverage assumptions and any supported range.
  Standardized single-adult modelling is comparative, not a personal tax return.
  Do not substitute a top marginal rate or a copied country model for effective
  deductions. Keep the existing tax-score formula and all old model outputs.
- Use Zurich, Oslo, Toronto/Ontario, Sydney and Auckland as explicit city anchors.
  Fill the public headline PIT facts where verified; retain factual exceptions
  and local conditions in disclosures. Individual entry approval is never inferred.
- Update private advice only through an owner-only, verified non-empty backup,
  atomic replacement, schema validation and readback. Prove all original profile,
  weights, scores, notes and monetary scenario fields remain unchanged. No public
  financial data, API transmission, DB mutation, migration, Git commit or push.

Acceptance: all 65 criterion cells, all five totals/ranks and five FOP cells are
populated on the real private stage with explanations and source evidence.
Independent synthetic cases test each tax band, deductions/contributions and
relevant caps/thresholds; previous 29 model results remain unchanged. Verify
component means/weights, private-file preservation, data-flow boundaries, the
actual default table and each disclosure at desktop/mobile sizes, full checks,
immutable source/image equality and restart recovery. Row count alone, hidden
blank cards or a passing transport test are insufficient completion evidence.

CIT-51 implemented model bounds (reviewed 2026-11-14): calendar 2026 for Zurich,
Oslo and Ontario; fiscal 2026/27 for Sydney/Auckland. All use the existing common
ECB 2026-10-12 observation. Zurich includes SVA contributions and an explicitly
modelled regional adult OKP premium; no church/wealth tax or optional pillar2/3a.
Ontario includes both CPP parts, applicable deductions/credits, surtax and Health
Premium. Sydney assumes Medicare eligibility and no private hospital policy,
includes MLS and LITO, and stops below AUD 40k until the new low-income Medicare
thresholds are verified. Auckland assumes ongoing full-time computer consultancy
CU 78340 with steady deductible ACC expense, statutory earning bounds and GST
registration at its threshold. Household relief, actual medical use, investment
income, relocation fees and individual permission are outside these sole-trader
models. Correct only the private tax-basis catalog-count text 29→34; all existing
numeric weights, ratings, profile facts, notes and monetary inputs are preserved.
Country cards format component means to one decimal, retaining raw precision for
calculation; passport/career explanations include their public evidence.

## 2026-10-22: decision model (CIT-32–36)

Authorized by the owner: mandatory filters, purchasing power after tax and housing,
explicit score scales, ranking robustness, implementation and private-stage update.

- **CIT-32 — Requirements before ranking.** A compact «Модель» view edits hard
  requirements: maximum statutory citizenship clock, route, sponsor, host-country
  renunciation policy and minimum city/safety/health/education scores. A failed
  requirement cannot be compensated by a high weighted score. Evaluate all 29
  destinations as pass / fail / needs confirmation, with reasons. Missing or
  uncertain evidence is not a pass. Host dual-nationality permission does not
  certify Ukrainian retention; route availability does not certify personal
  eligibility. US years measured only after Green Card cannot certify a total
  relocation-to-citizenship deadline. Show these boundaries beside the controls.
  No requirement is silently enabled. Active requirements, selected status and
  model view restore through URL, Reload and Back/Forward; all countries remain
  inspectable. Ranking and sensitivity use passing destinations, independently
  of cosmetic search/region/shortlist filters.
- **CIT-33 — Comparable household scenario.** A browser-only calculator works
  for every country, anchored to its researched city. Inputs are monthly EUR:
  known household net OR gross receipts less business expenses, income tax and
  all mandatory social/medical contributions; housing (rent plus utilities)
  and a comparable non-housing household basket. All deduction fields in gross
  mode must be explicit, including deliberate zero. Empty/invalid inputs never
  become zero. Show net, residual after housing, residual after the basket,
  effective deductions / profit, housing burden and basket coverage. Coverage
  is (net − housing) / basket; it is a scenario measure, not an official PPP index.
  Dated one-bedroom central-city market rent can be copied explicitly; it never
  substitutes for a family budget or a different city's rent. Non-EUR market
  observations require an explicit EUR-per-unit exchange rate. No top marginal
  tax rate is used as an effective rate. Known-net mode must already include
  every deduction. Scenario input assumptions are visibly separate from research.
- **CIT-34 — Anchors and weights.** Publish fixed, criterion-specific 1/3/5/7/9
  anchors, interpolation and missing-evidence rules. Existing qualitative scores
  remain editorial assessments; attaching a scale does not certify calibration
  or turn them into measured statistics. Investment subweights remain hierarchical.
  Purchasing power uses fixed continuous anchors: coverage 0/0.5/1/1.5/2/3 maps
  to 1/3/5/7/9/10, bounded at 1–10. A distinct optional budget ranking gives
  this dimension 15% and scales the existing quality weights by 85%; the weight
  is adjustable from 0 to 30%. Missing finance yields no budget total, rather
  than redistribution of its weight. Quality totals and budget totals have
  different labels in every view. Sort unrounded totals; display one decimal.
- **CIT-35 — Deterministic robustness.** Report baseline tied ranks and observed
  best/worst tied ranks under named one-at-a-time stress tests: each parent weight
  ±20% with all weights renormalized; each destination's qualitative parent score
  ±1 bounded at 1–10 (including competitors); budget mode also net −10% and
  housing +10% together for each destination. Do not perturb investment children
  again. No simulation probabilities, statistical confidence or guaranteed future
  outcomes. Separate weight and score/budget ranges, show excluded counts and
  reasons, and call a top-three result stable only if its worst rank, including
  the end of a tie, remains ≤3 in every tested scenario with at least four ranked
  candidates (otherwise top-three stability is vacuous). Requirements stay fixed
  during weight/score stress; changing uncertain requirements is a separate run.
- **CIT-36 — Privacy and delivery.** Monetary scenario inputs/results live in the
  current page's JS memory only (including in-memory navigation snapshots), not
  URLs, browser history payloads, storage, server requests, logs, catalog, advice,
  DB, exports or tracked fixtures. Navigation retains them within the loaded app;
  Reload deliberately clears them and the UI states this. A reset clears the
  chosen scenario. No ledger read, finance mutation, new API or external request.
  Add only scoped static modules to the existing protected asset delivery. This
  supersedes CIT-21's exclusion of a personal calculator, not its tax safeguards.

### Acceptance (CIT-32–36)

1. Synthetic cases cover every gate, contradictory/missing/uncertain evidence,
   sponsor on the same route, US clock and host-vs-Ukraine distinction. Failed
   gates cannot win; search and regional filtering do not change robustness.
2. Net/gross and explicit-zero cases verify all deductions, negative residual,
   missing/invalid inputs, FX direction, dated rent provenance, fixed interpolation
   and absent finance. No monetary state enters URL/history/storage/network.
3. Rank ties use unrounded arithmetic; synthetic close alternatives actually swap
   under competitor perturbations, strong leaders remain stable, weights sum to
   one, missing advice is supported, and incomplete budgets remain unranked.
4. Real browser verifies all model parts, calculator, filtering, comparison and
   country consistency, keyboard, mobile containment, URL/Reload/Back/Forward,
   brief load failure and zero new external requests. Review spec and diff, run
   focused tests and `pnpm verify`, deploy authorized stage, verify assets and
   interactions, restart container and verify recovery. No Git commit or push.

## 2026-10-19: long-term family return (CIT-24–27)

- **CIT-24 — Durable ranking.** Remove the temporary-protection transition criterion
  from private ratings in every view. Entry, work and settlement conditions remain
  factual gates. The owner approved weights: family benefit 30%, passport 25%,
  career 20%, city/climate 15%, investment taxes 10%. Preserve unrelated scores;
  a legacy removed-criterion sort falls back to the overall rating. This supersedes
  CIT-22's requirement to preserve the former transition criterion and weights.
- **CIT-25 — Family return.** Add a sourced family-benefit profile for all 29
  countries: pension eligibility/payout age; rights after twenty insured years;
  healthcare access and extra costs; public education and higher-education limits;
  family, sickness, disability and unemployment protection. Short comparison rows
  expand to country-specific conditions, evidence and research date. The country
  page exposes the same facts; the overview remains one compact table with a family
  rating and accessible evidence. A high tax rate is not proof of good benefits.
- **CIT-26 — Pension honesty.** Twenty years of contributions is an accrual horizon,
  not a promise to retire at sixty. Distinguish current statutory age, enacted
  changes and unconfirmed future age; no exact forecast without a birth date and
  individual insurance history. Explain minimum qualifying periods and proportional
  accrual where supported. Percentages of a full state pension are not salary
  replacement rates. Occupational plans, self-employment gaps and private investment
  remain separate. Foreign periods count only under applicable coordination/treaty
  rules; residence or temporary protection alone never proves contribution history.
  No personal pension amount, investment return or net tax-benefit ratio is invented.
- **CIT-27 — Historical factors and current-city baseline.** Use the old location
  sheet only to recover decision factors, not current scores, prices or law. Keep
  personal factors and current-location context in the existing private advice file.
  Add Opatija to Croatia's public city coverage with sourced local context; absent
  comparable housing evidence renders unknown, never a copied Zagreb/Dubrovnik rent.

### Acceptance (CIT-24–27)

1. All 29 records have sourced family fields; legal entitlement sources are official.
   Editorial ratings are labelled and explain the pension/health/education/protection
   basis. Unconfirmed future ages and individual entitlement remain conditional.
2. Twenty-year examples distinguish NL AOW insurance accrual, IE contribution-based
   accrual, GB post-2016 NI accrual and Croatia's qualifying period from payout age.
   No future euro amount or guaranteed full pension is implied.
3. The removed rating disappears from overview, country, comparison and weight
   explanations. New weights sum to one; total scores and sort are recalculated.
   Private advice replacement has a verified owner-only backup and schema/readback.
4. Comparison preserves distinct full facts even when short labels match; source
   expansion and rating explanations work with keyboard/touch. No new summary
   panels or helper prose on the default matrix. Opatija has no invented rent.
5. Existing protected offline endpoints, absence of financial access, responsive
   views, URL/reload/Back, tests, review, stage assets and restart pass CIT-10.

## 2026-10-22: independent criteria, investment breakdown and stable matrix (CIT-28–31)

- **CIT-28 — Independent long-term dimensions.** Separate sea/environment from
  big-city life, and healthcare and education from family protection. Family now
  rates pension rights, family benefits and income protection only. Safety is a
  ninth criterion. Keep entry conditions outside the weighted rating. Preserve
  the private profile and unrelated passport/career assessments. Weights total
  100%; these are editorial preferences, not statistically optimal coefficients.
  Supersedes CIT-24's five-criterion weights and CIT-17's fixed five-card count.
- **CIT-29 — Investment hierarchy.** One parent criterion «Інвестиції» has ETF
  and NEAR/crypto components. Component weights sum to one within the parent;
  they never add a second contribution to the overall score. Private advice v2
  allows up to ten parent criteria and optional bounded components per criterion.
  Titles remain bounded to 40 characters, short labels to 24; each parent may
  have two to four uniquely named components, with no recursive nesting.
  Leaf scores remain integers 1–10; a composite score is the weighted component
  mean, validated against its stored value without intermediate rounding. Show
  component scores, reasons and shares in accessible detail in all three views.
  Missing components, mismatched totals, non-finite weights and unsafe text fail
  closed. Existing advice without components remains valid.
- **CIT-30 — Place and evidence.** Sea/environment and city ratings use the same
  explicitly named city, avoiding a capital's career/lifestyle combined with an
  unrelated resort's coastline. Air evidence retains observation period, pollutant
  and geographic boundary; absence of city data stays unknown. Coastline is not
  proof of clean air. Healthcare separates access, waits, coverage and extra costs;
  education separates school language/access from university choices and fees.
  Safety shows crime and neighbourhood differences. Its migration/integration
  subcategory concerns language, inclusion, segregation and housing/school access;
  foreign-born share, nationality or ethnicity are not proxies for crime.
  Country integration evidence is not a neighbourhood risk measurement, and gaps
  never become an invented numerical penalty. London/Paris statements use dated
  official local evidence with denominators and comparability limits.
- **CIT-31 — Stable headers.** Use predictable column widths, aligned header
  controls, deliberate wrapping and a reserved sort-icon slot. Sorting/filtering
  must not move column boundaries or grow headers. Added rating columns scroll
  inside the labelled table region when necessary; no horizontal page overflow.
  This supersedes CIT-11–15's requirement to fit every column without table scroll
  at 1440 px. Keep the sticky country column, keyboard/touch controls and existing
  compact design; no new default summary/helper panels.
  Screenshot correction (2026-10-22): the overview uses the available wide-screen
  workspace rather than a 1280 px content cap. Rating columns remain compact:
  all columns must fit at 1818 CSS px without horizontal table scroll in the
  default quality-of-life ranking. At smaller widths, contained scroll remains
  available. Header labels and score chips share column centres; sort indicators
  reserve space without forcing large empty rating columns. No facts are hidden.

### Acceptance (CIT-28–31)

1. All 29 countries have each of the nine criteria. No combined sea/city or
   health/education/family score remains; investment components count once.
2. Synthetic tests cover nine criteria, nested weighting, invalid/missing
   components, finite weights, escaping, legacy advice and removed sort keys.
3. Source-backed place/safety context is available in overview details, country
   and comparison; sources resolve, missing air data stays unknown, observation
   dates do not become review dates. No private ratings/profile in tracked files.
4. At desktop, narrow desktop, mobile and enlarged text: common header alignment,
   stable widths across sorts/search, readable labels, contained scrolling,
   working score disclosures and investment breakdown, nine country cards plus
   total, URL/Reload/Back/Forward, no new network destinations.
5. Review specification and diff; focused tests and `pnpm verify`; verified
   owner-only advice backup, atomic write/readback; private-stage catalog/assets,
   real browser and restart acceptance. No financial mutations or Git operations.

## Base CIT requirements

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

## 2026-10-22: overview table design

Owner request: a clearly better-looking overview table. Presentation only; no
criterion, weight, score, fact, filter or column changes (extends CIT-31).

- Criterion scores are heatmap tiles without per-cell rings (one hue at first;
  the diverging scale of CIT-38 supersedes it); «Загалом» leads with a larger number and a 0–10
  scale bar, the best eligible total keeps a small accent dot.
- Each row shows its position in the current order; the comparison checkbox
  replaces the number on hover, focus or when picked (always visible on touch).
  Entry status and nationality rules read as coloured dot plus word.
- Header: a quiet band, small-capital group labels, the active sort underlined in
  the accent. On desktop the table fits the viewport and scrolls inside with
  the two header rows and the country column sticky; phones keep page scrolling
  with contained horizontal table scrolling.
- Acceptance: unchanged sorting, score popovers, picks, country links and
  comparison; sticky header offsets match the group row; no CSP inline styles;
  focused tests and stage browser checks at 1818, 1440 and 390 px.

## 2026-10-22 (2): one toolbar, pages instead of tabs (CIT-37–38)

Owner request: remove the tab strips and the separate rating/requirements/
stability row, make the chapter «нормально», and stop the all-green heatmap.
Presentation and navigation only; no criterion, weight, score, fact, gate or
budget-formula change. Supersedes the «Модель» view placement in CIT-32 and the
overview/comparison/model tab strip.

- **CIT-37 — No tabs.** The overview table is the chapter's home. One toolbar:
  search, region, «Фільтри · n», then «Налаштування рейтингу» and «Порівняти».
  «Фільтри» expands an inline panel under the toolbar (no slide-in panel) with
  the plain filters (candidates, no renunciation, no employer) and the CIT-32
  requirements (maximum clock, route, minimum city/safety/health/education,
  shown status); its count is the number of active constraints, and one action
  resets them. With requirements active, each row shows a one-glyph status
  (✓ pass, ? confirm, × fail) whose popover lists the reasons; a failed gate
  stays non-compensable. The CIT-32 boundaries (Ukrainian retention, personal
  eligibility, US years after the Green Card) are carried by those reasons
  instead of a paragraph beside the controls. Comparison and rating settings are pages with
  «← Усі країни», like a country page, and no tab strip. «Порівняти» compares
  the 2–4 picked countries, reopens the last comparison when nothing is picked,
  and is disabled with exactly one pick. The settings page holds the ranking
  mode and budget weight, then stacked sections: budget scenario, score scales,
  ranking stability. Back returns focus to the control that opened the page.
  The open filter panel is page memory only. Legacy `view=model&modelPart=
  requirements` links open the overview with the filter panel; other legacy
  model parts open the settings page.
- **CIT-38 — Diverging score colours.** Criterion scores use one muted diverging
  scale in the table and the comparison: brick (1–2), amber (3–4), sand (5),
  yellow-green (6), greens (7–9) and the brand green (10), each with dark text
  except 10; the overall score bar follows the same direction by tier.
- **Width (owner, 2026-10-23).** Columns sit at their content width (no clipped
  header word or score tile, the same text truncation as before) and the table
  no longer stretches to the window: toolbar and table form one centred block
  as wide as the table, with contained scrolling where the window is narrower.
- Acceptance: no `role=tab`, tab strip or `data-cit-view` in any citizenship
  view; filter panel toggles, counts, resets and restores requirements; gate
  popovers; compare/settings pages open and return with focus; legacy link;
  no horizontal page scroll at 1440 and 390 px; focused tests, preview and
  stage browser checks, container restart.

## 2026-10-23: market ticker on the chapter (CIT-39)

Owner request: the top market ticker must always be visible on «Громадянство».

- **CIT-39 — Ticker without the ledger.** The chapter shows the same public
  market ticker as the finance pages, also on a direct load or Reload. It reads
  `GET /api/market-rates` (session-protected, same host/origin rules), which
  returns only the saved public FX, crypto and index quotes; it never reads the
  financial store, report periods or capital. A quote failure hides the ticker
  and never blocks the chapter. When the finance view is already loaded its
  quotes are reused. The chapter has no quote-refresh control, because refresh
  reloads finance views; refresh stays on the finance pages. The period
  selector, amount privacy toggle and history stay hidden on the chapter.
- Acceptance: a server test serves the quotes with financial reads forbidden
  and requires the session; the ticker renders on the chapter without the
  refresh control; stage check on direct load and after SPA navigation.

## 2026-10-23: personal tax rate, tax/culture scores and climate (CIT-40–42)

- **CIT-40 — Tax and culture priorities.** The private model supports eleven
  criteria. Taxes weigh 25%, culture 5%; existing weights are scaled to a combined
  70%. Tax scores concern earned business income and mandatory contributions;
  investment taxes remain separate. Culture concerns the selected city's museums,
  live performance and year-round events, separately from city size/transport.
  Scores remain explainable 1–10 assessments. Display fractional weight percentages
  without rounding them to whole percentages.
- **CIT-41 — Personal self-employment estimate.** Owner-authorized local read-only
  aggregation may supply a bounded annual FOP-income scenario in private advice.
  Use a fully covered observed period, show its dates and snapshot date in details,
  and distinguish observation from annualisation. Exclude own transfers, owner
  draws, FX legs and non-business receipts; missing valuation is an error. No
  financial records or amounts enter the public catalog, code, fixtures, logs,
  Vault, URLs, browser storage or external requests. Existing authenticated,
  parameter-free advice transport carries the private scenario; ledger reads do
  not occur on page load. No source/ledger mutation or import.
  The table, comparison and country page share a numeric effective-rate estimate
  wherever a verified calculation is implemented. The detail identifies tax year,
  currency conversion, regime, allowances, business-cost assumption and social/
  health contributions; missing components never become zero or a complete total.
  Eligibility and residence remain conditions. Do not show a top marginal rate as
  the effective rate, silently apply a turnover-limited regime above its ceiling,
  or imply a household tax assessment from one person's business receipts.
  Unsupported calculations retain their sourced regime and explicit missing
  calculation status, rather than a fabricated percentage.
- **CIT-42 — Climate.** Replace «Море й екологія» with «Клімат», preserving its
  weight and stable criterion ID. Assess warmth, winter length/daylight, summers
  and heat risk, coastal access and measured air quality for the selected city.
  Northern cold/dark seasons and southern heat are explicit tradeoffs. Existing
  sea and air evidence remains in details; culture is not counted in city scale.

Acceptance: eleven complete criterion maps, valid weights and bounded private
scenario; synthetic tests for bracket boundaries, credits, contribution caps,
regime ceilings and missing inputs; consistent tax displays in all three views;
climate/culture disclosures; desktop/mobile geometry, no unsolicited summary
panels; full verification and private-stage assets/browser/restart readback.

## 2026-10-23: finish all-country FOP percentages (CIT-43)

- All 29 catalog jurisdictions must calculate an effective annual sole-activity
  burden from the existing private income scenario. Do not stop at the four
  comparison selections or retain textual regime names in FOP cells.
- Cells contain only an approximate percentage (or a bounded percentage range
  where explicitly modelled alternatives affect mandatory burden). Regime names,
  tax/contribution breakdown, dated public rules, FX, eligibility, assumptions
  and evidence stay behind hover/focus/click disclosure. No layout redesign.
- Use ongoing full-year local activity, one taxpayer, no actual business costs or
  discretionary investments unless the regime explicitly provides deemed costs.
  Preserve income provenance; no new ledger reads/mutations or external private
  data flow. A range must come from named, sourced scenarios, never an arbitrary
  confidence interval. Publicly priced insurance assumptions are labelled.
- Derive tax scores consistently from the calculated burden for every country;
  for a range use its conservative upper endpoint and disclose that choice.
- Verify all 29 finite results, marginal bands, contribution caps/minima,
  deductions, regime ceilings and currency conversions with synthetic inputs.
  Check percentage-only cells and disclosure accessibility in overview,
  comparison and country pages, then full stage/browser/restart acceptance.

## 2026-10-23: compact tax columns (CIT-44)

The overview tax cells show only their rate/range or essential regime label when
no comparable numeric rate exists. Remove inline footnote marks, timing, tax-base
and wrapper qualifiers (including ISA); preserve them in existing hover and
country/comparison details. FOP is 96px, ETF/crypto 88px at the unscaled desktop
table. Personal FOP ranges must fit without clipping. Verify actual cell geometry
and visible text, not just the stylesheet, and retain all-country calculations
in the deployed image. No tax-rule changes.

## 2026-10-24: language, mobility and balanced priorities (CIT-45–47)

- **CIT-45 — English.** Show everyday English as a 1–10 rating criterion,
  with a sortable numeric cell and the existing fact/source in its disclosure.
  Remove the rightmost textual English column from the overview. Preserve full
  prose on country/comparison pages; legacy `sort=en` resolves to `r-english`.
  Native 10, official 9, very high 8, high 7, work-only 5 are editorial anchors
  derived from the dated catalog categories, not a population measurement or a
  language requirement for naturalisation. Unknown evidence stays unknown.
- **CIT-46 — Mobility.** Rate travel from the selected city to continental
  Europe: 70% practical overland access, 30% alternative travel connections.
  Dependence on flights/ferries lowers the first component; a large airport
  cannot erase it. UK tunnel access is better than an unconnected island;
  Copenhagen's fixed links are not treated as island isolation. Opatija's road
  access is assessed separately from its smaller rail/air choice. Existing and
  dated public evidence stays behind the score. Future infrastructure, live fares,
  timetables and personal border permissions are not assumed.
- **CIT-47 — Balanced formula.** Use an explicit 100% allocation: tax 25%;
  family services 30% (pension/social protection 12%, health 10%, education 8%);
  passport 10%; career 8%; investments 5%; English 5%; mobility 5%; climate 4%;
  safety 4%; city scale 2%; culture 2%. No extra parent family score is added.
  Work tax excludes investments; English covers everyday communication, education
  covers access/quality/cost, and mobility covers intercity/international travel
  rather than awarding city size twice. Existing scores are not tuned to promote
  a preferred country. Keep absolute 1–10 anchors, full precision until display,
  hard eligibility gates and ±20% weights/±1 score sensitivity.

Acceptance: thirteen complete criteria for all 29 countries; exact 100% weights,
family subtotal 30%, no duplicate overview English column; correct English and
mobility sorts, native click/keyboard disclosures, country/comparison consistency,
bounded influence and stress tests including island/fixed-link cases. Verify the
actual desktop/mobile geometry, deployed assets, advice readback and restart.
Private scenario/ledger remain unchanged; no new financial access or transmission.

## 2026-10-24: even overview gutters (CIT-48)

Keep content-sized columns, but give every rating cell the same 6px horizontal
inset. Heatmap blocks fill that available width, producing a consistent 12px
gap between adjacent criteria instead of gaps determined by a fixed block cap.
Reserve enough width for English/mobility headings to stay inside their cells.
Keep compact tax columns, scores, sorting and disclosures unchanged. Verify
actual block gaps and heading bounds at 1818/1440/390px, then stage/restart
readback; no financial data or model changes.

## 2026-10-30: equal score blocks, no filters or compare entry (CIT-49)

Owner, on the overview table: «чому кнопки різного розміру вирівняй і також
прибери зверху фільтра і кнопки порівняння». Presentation only; no criterion,
weight, score, fact or tax change. Supersedes the block rule of CIT-48 and the
toolbar, filter panel and picks of CIT-37.

- Score blocks were different sizes because CIT-48 stretched them to columns
  sized by their headings. Every rating column now has one width (72px) and
  every block one size (56px wide, centred), so gaps stay equal too.
  «Мобільність» may wrap at a soft hyphen so it stays inside its column.
- The toolbar above the table holds only «Налаштування рейтингу». Search,
  region, «Фільтри» with its requirements panel, and «Порівняти» are removed.
  Rows lose the compare checkbox and always show their rank.
- The table always lists every country. Filter or requirement values in an old
  link are ignored on every page: they hide nothing and fail no gate, because
  no control is left to clear them.
- The comparison page stays reachable only by an old `view=compare` link.
- Verify one block size and equal rating columns, headings inside their cells
  and no card overflow at 1818/1440/390px, an old filtered link, then
  stage/restart readback.

## 2026-11-14: remove the overview settings entry (CIT-52)

Remove the standalone «Налаштування рейтингу» button and its empty toolbar from
the overview. The table starts directly in its existing card; add no replacement
control or explanatory block. Keep the rating-method disclosure, populated rows,
weights and calculations. Existing model/comparison links still open; their Back
action focuses the country-sort header instead of the removed button. Verify the
existing renderer/navigation checks and actual desktop/mobile stage after restart.

## 2026-11-28: global balance, Tax ROI indicator and coastal city options (CIT-53)

Owner-requested relocation update preserving the minimal overview table (CIT-49/52):
no new toolbar, summary banners, side panels or explanatory prose blocks above the
table.

- **Rebalanced global-balance weights (private advice).** Accept geography outside
  Europe and prioritize career + sea/climate + family balance over pure tax
  minimization while preserving the 30% family-services subtotal: tax 14%;
  career 13%; climate/sea 13%; pension/social protection 12%; health 10%;
  passport 9%; education 8%; everyday English 6%; investments 5%; safety 4%;
  European overland mobility 2%; city scale 2%; culture 2% (sum 100%). Replace
  placeholder notes for `CH`, `NO`, `CA`, `AU`, `NZ` and refine `ES`/`PT` verdicts
  in local ignored `data/runtime/citizenship-advice.json`. Existing financial/privacy
  boundaries remain intact.
- **Derived Tax ROI / public-service return (`Віддача`).** Compute a pure,
  non-double-counted derived indicator `taxReturnValue(code, advice, taxEstimate)`
  when `advice.taxScenario`, all four public-service criteria (`health`, `family`,
  `education`, `safety`), and a finite nonnegative effective tax rate are present;
  missing or invalid inputs yield `null` (never zero). Valid high-burden scenarios
  with effective rate `>= 100%` (for example fixed-contribution floors at low
  income) clamp cleanly to the minimum score `1` through the existing anchors.
  - Public-service composite (`service`, 1–10): `health 35% + family 30% + education 20% + safety 15%`.
  - Efficiency base: `raw = service * (1 - taxRate / 100)`, using the conservative
    upper effective annual burden `%` from `selfTaxEstimate`.
  - Fixed linear anchors onto `1–10`: `[[2,1],[3,3],[4,5],[5,7],[6,9],[7,10]]`,
    clamped `[1, 10]`, unrounded internally and formatted to one decimal for display.
  - Never enters `overallScore` / `Загалом` and never claims an actuarial Euro-return
    guarantee.
  - **Overview:** one sortable column `taxRoi` («Віддача», `72px` wide) inside the
    `Податки` group immediately after `ФОП`, using a distinct `.cit-roi` chip so the
    13 primary `.cit-score` rating blocks remain unchanged. Missing/baseline rows
    render `—` and sort last. Native click/keyboard popover (`cit-tax_roi-<code>`,
    underscore-namespaced so it cannot collide with valid criterion IDs) shows score,
    service composite vs effective tax rate, the 4 service components, the
    non-double-count caveat, and existing sourced public healthcare/catastrophic-
    illness, social-protection and safety evidence. Desktop scaling compares
    container width against `0.7 * (natural - roiWidth)` when `.cit-col-taxRoi` is
    present so the overview still fits at 1366 px without horizontal scroll while
    retaining mobile/tablet scroll fallback.
  - **Country page:** one compact `Віддача податків` card inside `Твої податки`
    showing the score, service composite vs effective tax burden, 4 components,
    serious-illness/insurance caveat and disclosure popover (`cit-country-tax_roi-<code>`);
    `.cit-ratings` retains only the primary criteria.
  - **Comparison page:** one expandable `Віддача податків` row inside `Податки`.
  - **Navigation:** `sort=taxRoi` round-trips in `navigationUrl` / `readNavigationUrl`.
- **Coastal and family city options (public catalog).** Add five non-fabricated
  city entries (`rent: null` where no dated market observation exists, sourced with
  dated public links checked `2026-11-28`, preserving anchor cities at index 0):
  `AU` (`Мельбурн`, `Брисбен`), `ES` (`Валенсія`, plus Barcelona-only coastal suburb
  context for Castelldefels, Gavà / Gavà Mar and Sitges via Rodalies R2 Sud and
  Gavabús, never shown on `Мадрид`), `PT` (`Кашкайш / Оейраш`), and `US` (`Сан-Дієго`
  with California FTB and City of San Diego Business Tax FAQ context).

Acceptance: exact 100% rebalanced local advice passing `validAdvice` (backed up
before update); deterministic synthetic unit tests for `taxReturnValue` anchors,
missing inputs, sorting, URL round-trip, zero double-counting into `overallScore`,
and overview/country/comparison disclosures; catalog integrity tests for all 48
cities and dated sources; `CIT-49/52` equal block geometry preserved without inline
styles or horizontal overflow on desktop; full `pnpm verify`, `pnpm stage:deploy`
and live stage readback/restart check.

## CIT — UIP-08 flat sections (2026-11-28)

Owner rule of 2026-11-17 ([UIP-08](ui-pro.md#uip-08--no-side-panels-sheets-or-accordions-one-control-language)):
no `<details>` accordions. The evidence line (status · джерела: N with its source
links), the route follow-ups («Робота, продовження, постійний статус», other
routes, absences, naturalisation conditions, remaining tax facts) and the model
sections (rent from research, formula and tax conditions, each criterion's scale,
purchasing power, methodology, sensitivity checks, excluded countries) render as
flat titled sections, always visible. Wording, facts, sources, scores, sorting,
the inline country profile, comparison rows and popovers are unchanged; desktop keeps the «Громадянство» chapter tab while phones use the header icon.
