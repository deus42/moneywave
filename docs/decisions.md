# Decisions

## MW-039: Public indices in a top market ticker

- **Date/authorization:** 2026-09-25; owner requested top scrolling rates plus S&P and popular indices.
- **Architecture/privacy review:** admit Yahoo Finance public chart reads for six fixed index symbols on the macOS host. No credentials, private payloads, browser embeds, telemetry, container egress or SQL changes. Use a bounded public-only atomic cache, validate identity and timestamps, retain prior evidence on partial failures and expose delayed/as-of status. The previous image remains the rollback path.
- **Presentation:** ticker across chapters above the header, hover/focus pause, keyboard/manual scrolling and reduced-motion/print treatment. Owner update 2026-10-05 removes the visible “Ринки” label, standalone date and pause button; refresh remains the only action. Retrieval remains owner-triggered; motion does not imply automatic fetch. See [OVR-04 acceptance](specs/market-ticker.md). Supersedes MW-038 placement and no-new-provider boundary only.

## MW-038: Public FX and NEAR on the overview

- **Date/authorization:** 2026-09-25; owner requested today's FX and NEAR beside the home calculations.
- **Decision:** add informational NBU USD/UAH and EUR/UAH plus EUR/USD derived from those same-date NBU rates, the existing Binance NEAR/EUR cross-rate and direct NEAR/USDT. Reuse MW-010's public NBU flow and MW-036's explicit refresh pattern: fixed host-side requests, offline GETs, public-only atomic cache, no credentials/private payloads or container egress. Independent provider failures preserve their respective caches and remain visible.
- **Boundary:** no new provider, SQL writes, historical-rate replacement, import, wallet quantity change or automatic refresh. Dates distinguish today's context from earlier captured evidence. See OVR-04 / AC-25.

## MW-037: Restore Waves with complete credits and labelled hypotheses

- **Date:** 2026-09-22
- **Authorization:** requester explicitly asked to see account linkage, all incoming transactions and possible cash/third-party paths using the supplied monthly cash history.
- **Decision:** add Waves beside the report workspace, reading canonical ledger/movement evidence and imported monthly cash facts. Existing groups retain their authority; bounded local heuristic candidates are visibly separate and do not alter financial records. Monthly cash residuals retain interval precision and may suggest possible sources without inventing a dated movement or asserting gross income.
- **Boundary:** no external AI, Google acquisition, imports, schema changes or automatic confirmation. Native exact amounts, unknown rates, source conflicts and alternative explanations remain visible. See [Waves specification](specs/waves-account-linkage.md).

Current presentation scope is defined by MW-030, MW-031, MW-032 and MW-037. MW-029 records the earlier website removal; retained processing and privacy boundaries still apply.

## MW-001: Local-only by default

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** MoneyWave is a single-user local product. No financial data or application telemetry leaves the machine without explicit authorization for a specific data flow.
- **Consequence:** cloud hosting, synchronization, provider APIs, and remote AI processing require a separate decision and security review.

## MW-002: Vault-Tec stores metadata only

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Vault-Tec may store MoneyWave project metadata, architecture decisions, and navigation links, but no accounts, balances, transactions, documents, credentials, or derived financial totals.
- **Consequence:** detailed operational work and all financial artifacts remain inside ignored MoneyWave-local paths.

## MW-003: Full-hub vision, phased delivery

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Accounts, transactions, budgets, investments, debts, subscriptions, goals, net worth, and reporting form the product boundary, but implementation proceeds through small independently verifiable phases.
- **Consequence:** the first application task must choose one concrete workflow instead of scaffolding every domain.

## MW-004: Defer stack and schema selection

- **Status:** superseded by MW-006 through MW-010
- **Date:** 2026-09-03
- **Decision:** The foundation does not select an application framework, persistence engine, schema, import format, encryption method, API, or UI.
- **Consequence:** no application directories or placeholder technical abstractions are created until the first workflow establishes real requirements.

## MW-005: Financial artifacts are excluded from Git

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Real and derived financial data, statements, imports, exports, backups, databases, logs, and local worklogs are ignored by default.
- **Consequence:** only documentation and deliberately synthetic fixtures may be tracked; fixtures must not be derived from personal records.

## MW-006: PrivatBank FOP-to-personal is the first vertical slice

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Start with observed sole-proprietor USD income and trace only confirmed movements through taxes, currency sale, UAH proceeds, owner draws, personal cards, and terminal spending.
- **Consequence:** internal transfers and owner draws do not duplicate consolidated income or spending; pooled funds receive no invented FIFO or weighted lineage.

## MW-007: TypeScript local web application with encrypted SQLite

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Use Next.js and TypeScript on Node 24 with pnpm, SQLCipher persistence, parameterized SQL, and signed 64-bit minor-unit money values.
- **Consequence:** the application binds only to loopback, exposes no public API, and keeps native dependency compatibility pinned and tested.

## MW-008: Keychain, recovery key, and verified encrypted backups

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Store database and provider secrets in non-synchronizing macOS Keychain items, issue a one-time confirmed recovery key, and create integrity-checked encrypted backups before migrations and after successful imports.
- **Consequence:** no secret may appear in environment variables, command arguments, logs, fixtures, documentation, or Vault-Tec.

## MW-009: Immutable evidence and deterministic movement costs

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Keep source records immutable, allow multiple observations to support one canonical ledger entry, and distinguish confirmed movements from candidates. Calculate explicit fees, confirmed transfer gaps, and benchmarked FX spread through deterministic formulas only.
- **Consequence:** AI cannot infer ownership, create links, or calculate costs; unexplained gaps remain visibly unresolved.

## MW-010: Narrow external data-flow authorization

- **Status:** accepted; the local-model clause is superseded by MW-012
- **Date:** 2026-09-03
- **Decision:** Permit manual read-only synchronization with explicitly configured Privat24 Business, monobank, and capability-checked Wise endpoints, and permit ECB/NBU public FX retrieval without transaction payloads. The original AI clause is withdrawn and replaced by MW-012.
- **Consequence:** Revolut Personal and Erste/George begin file-only, and all other hosts or data flows remain denied until separately approved.

## MW-011: PrivatBank journal is movement evidence, not balance evidence

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Treat the local PrivatBank business payment journal as the primary FOP movement source while recording that it does not independently prove opening or closing balances.
- **Consequence:** MoneyWave may calculate journal net movement and evidence-backed chains, but shows an absolute FOP balance only when a separate balance snapshot, API response, or manual evidence supports it.

## MW-012: Use the authenticated Codex subscription instead of a local model

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Do not use Ollama or another local model. The user has authorized expense categorization through the pinned Codex CLI and the user's existing ChatGPT sign-in. MoneyWave sends only bounded sanitized merchant labels plus allowed category codes, runs each call ephemerally in an empty read-only sandbox, disables web search and all optional tools/integrations, and never reads or stores the authentication token.
- **Consequence:** eligible uncategorized expenses are processed automatically. AI remains excluded from ownership, movement linking, fees, FX, totals, and reconciliation; failure stays pending and retryable without blocking import. Direct OpenAI API usage and separate API billing are not required by this path.

## MW-013: Recovery-stable identifier HMAC

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Keep the database/recovery key in a non-synchronizing Keychain item and derive the account-identifier HMAC key through domain-separated HKDF instead of creating an independent unrecoverable secret.
- **Consequence:** restoring an encrypted backup with the recovery key preserves deterministic matching of future statements to existing masked accounts without storing raw identifiers.

## MW-014: Missing dates remain first-class unresolved evidence

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Preserve the owned-account legs of a posted FOP row that lacks a conducted date outside the canonical ledger. Promote the whole row only when one exact personal-statement match supplies an unambiguous date.
- **Consequence:** MoneyWave never substitutes creation/value dates or guesses a ledger timestamp; ambiguous rows remain a technical evidence limitation in Data rather than a mandatory user task.

## MW-015: Cost provenance determines the label

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Use `explicit_statement_fee` only for provider/statement evidence and `manual_cost` for a user-confirmed withholding. Both reduce the residual exactly once before a transfer gap or FX spread is calculated.
- **Consequence:** a manually entered value cannot be presented as a bank fact, and unexplained residuals block reconciled status.

## MW-016: Private transaction text stays out of URLs

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Search free-form transaction descriptions through a same-origin, CSRF-protected POST with parameterized SQL and bounded server pagination. Do not encode search text in GET parameters or navigation state that reaches access logs.
- **Consequence:** the transaction screen can search the complete local ledger while private descriptions stay out of URLs, browser history, analytics, and standard request logs.
- **Navigation clarification — 2026-09-22:** at the requester's explicit direction, operation clicks put the existing record ID in `transaction` so a copied URL or reload reopens the detail. This permits the record reference in browser URL history, not private descriptions, amounts, category filters or drafts. Existing owner-only access and no-referrer behavior remain required.
- **Category navigation clarification — 2026-10-10:** the owner authorized restoring category drill-down after direct opening, reload and copied links. Operations URLs may carry `category` as its exact existing identity and `type` as an allowlisted operation-type filter. This narrowly supersedes the earlier category-filter exclusion; display aliases, search, account/source filters, amounts and drafts remain private. Browser history state still contains only opaque stamps. The protected category-insight read keeps its POST body; no financial endpoint moves private fields into a query string.

## MW-017: A ledger entry belongs to at most one movement group

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** Enforce unique movement-leg ownership at the database layer. A statement fee represented by its own debit entry may become an explicit fee leg of one confirmed same-currency movement only.
- **Consequence:** conservation includes that source-side debit exactly once, while the explicit fee component explains it exactly once; pending candidates or prior group ownership block attachment.

## MW-018: Autonomous analysis replaces the manual-review product loop

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** After each import, run undated evidence recovery, movement discovery, global one-to-one reconciliation, deterministic cost analysis, entry classification, and personal categorization automatically. The primary UI has no Review queue.
- **Consequence:** hard or uniquely supported movement evidence is applied without user work; ambiguous or weak evidence is rejected from totals and reported only as an audit limitation. The pipeline being complete does not imply that an individual unexplained gap is reconciled.

## MW-019: Provider-described FX may stop at a source pool

- **Status:** accepted
- **Date:** 2026-09-03
- **Decision:** When a PrivatBank journal description proves the sold-currency amount and stated execution rate and the row amount proves the received proceeds, create a one-sided FX movement group without inventing a missing source account or debit. Validate the statement equation and benchmark the execution rate through the deterministic FX service.
- **Consequence:** Money Flow can show the confirmed currency sale from an aggregate FOP source pool to the evidenced destination account. The group keeps its provider provenance, remains distinct from a fully paired transfer, and is not considered fully reconciled when a residual gap remains.

## MW-020: Monobank files join the canonical ledger

- **Status:** accepted
- **Date:** 2026-09-04
- **Decision:** Import the authorized Monobank personal XLS statements through a provider-specific adapter while retaining the same canonical accounts, ledger, movement, cost, and category contracts used by PrivatBank.
- **Consequence:** same-bank and cross-provider movements are matched in one global pass; Monobank fees remain provider evidence and do not become a second debit when already included in settlement amounts.

## MW-021: Report currencies convert rather than filter

- **Status:** accepted
- **Date:** 2026-09-04
- **Decision:** Preserve every native amount and materialize reproducible daily UAH, EUR, and USD reporting values from official ECB/NBU evidence using decimal arithmetic. The report-currency selector converts the complete eligible ledger; native-currency filtering is a separate transaction concern.
- **Consequence:** missing rates are surfaced and excluded from converted totals, never replaced by a 1:1 fallback. The rolling two-year window is anchored to the current date rather than stale statement recency.

## MW-022: Cash is an evidence-backed account domain

- **Status:** accepted
- **Date:** 2026-09-04
- **Decision:** Represent cash as separate currency accounts with an explicit zero opening position at the accepted two-year boundary. Only proven withdrawals, deposits, exchanges, or future explicit manual entries may change it.
- **Consequence:** a cash withdrawal is an internal movement rather than terminal spending, and absent counterpart evidence remains visible instead of becoming invented cash consumption or deposit lineage.

## MW-023: Daily workspace separates stock, flow and planning evidence

- **Status:** accepted
- **Date:** 2026-09-04
- **Decision:** Implement the accepted revised UI first using read-only bank-backed projections. Capital has a separate as-of date and a partial known-position subtotal; monthly Insights have their own comparison window, independently of the two-year history explorer.
- **Consequence:** the app does not label incomplete assets/debts complete Net Worth, invent journal balances, or call period income minus spending a capital change. Cached stock valuations disclose publication dates and staleness. Statement fees, derived gaps, FX estimates and unexplained residuals remain separate and drillable. Manual workbook position migration precedes persisted plans and goals; no demo data enters the working store.

## MW-024: Monthly manual positions supplement the canonical bank ledger

- **Status:** accepted implementation of the approved workbook follow-on phase
- **Date:** 2026-09-07
- **Decision:** Import direct monthly position cells as immutable, lineage-stable observations with exhaustive source-cell dispositions and encrypted original bytes. Link proven account/cash identities once; preserve distinct manual bank positions without inventing transfer counterparts. Keep month precision and use month-end only as an explicit eligibility boundary. Same-month bank evidence has precedence; conflicting manual values stay unresolved.
- **Consequence:** Capital gains historical positions and source/reconciliation inspectors without changing bank transactions, categories, movements or fee calculations. Formulas, totals, planning rows and goals do not create assets or ledger entries. Existing local exports need no new Google integration; their bytes remain unchanged and source permissions are restricted. Budget/goal migration and full estate/debt coverage remain separate work.

## MW-025: Money Waves replaces the home screen with one account map

- **Status:** accepted
- **Date:** 2026-09-07
- **Decision:** Start the approved UI replacement with a read-only account-flow map. Preserve each account identity and existing financial evidence; aggregate direct confirmed links without assigning pooled-fund lineage. Multi-leg movements use junctions, provider-only FX uses a labelled source pool, and absent counterparts remain dashed boundaries. Retain the left navigation and separate transaction workspace.
- **Consequence:** Amounts and cost evidence appear inline, while the latest eligible balances carry their own dates. Existing fees, derived gaps, FX estimates and unexplained residuals are never merged into one fee claim. No financial writes, migration, rematching, event/vacation grouping or category editing is authorized by this presentation change. The production Host/Origin/CSRF boundary remains unchanged; browser tests may use an explicitly isolated synthetic development port.

## MW-026: Rebuilt financial workspace supersedes the map-first interface

- **Status:** rejected by the requester; presentation superseded by MW-027
- **Date:** 2026-09-08
- **Decision:** Replace the primary page system with live account/cash balances, dated history, inline transaction and movement journals, expense analysis and a separate cost center. Preserve the encrypted financial engine, exact minor-unit amounts and source precedence. No default side inspector, standalone prototype or vacation/event grouping.
- **Interaction:** Existing private search supports Ukrainian letter case and literal punctuation. Unassigned expenses and missing valuations remain visible. Manual category selection and atomic custom-category creation use the existing protected categorization endpoint; no new public API or schema. User actions affect only the selected expense and maintain auditable provenance. The rebuild itself does not apply private audit proposals or alter financial records.
- **Verification boundary:** Real-store readback is read-only and compared against source/database digests. Category writes are tested only in isolated synthetic storage. Product builds exclude ignored financial data and local audit/task scripts. All original source material and prior audit results remain local and unchanged.

## MW-027: Delete the rejected UI; replace it with a financial workbook

- **Status:** implementation under the explicit from-scratch request; not a claim of usability acceptance
- **Date:** 2026-09-08
- **Decision:** Delete the prior visual layer without archiving it. Build new presentation code under `src/ui`, preserving the financial domain, encrypted store, security transport and read models. Use a balance sheet as home, horizontal chapter navigation, inline sent/received/cost movement rows, a category-month spending matrix and a dense editable-category transaction journal.
- **Boundary:** No database writes during real-data verification, no audit-correction application, imports, rematching, migrations, new APIs, external dependencies or Git mutations. Setup/import/category interactions are tested only on isolated synthetic data. Financial backups and source documents are unrelated to the rejected UI and remain protected.

## MW-028: Compact account list and one shared calendar month

- **Status:** implemented following explicit feedback; visual acceptance remains with the requester
- **Date:** 2026-09-09
- **Decision:** Replace the default account matrix, graph, banners and decorative chrome with a plain grouped account list showing one reporting-currency balance per row. Dates, native amounts, evidence and history expand on request. One shared month picker and previous/next arrows govern every financial chapter; no rolling-day or page-specific date selectors remain in the UI.
- **Boundary:** Calendar reads use inclusive month-start and exclusive next-month-start before aggregation and pagination. Accounts use month-end capped at today. Legacy rolling periods remain internal compatibility inputs. No financial record, schema, source, audit correction or matching rule changes. Read-only integrity checks and browser verification are required.

## MW-029: Remove the website; retain data and processing

- **Status:** accepted by explicit requester instruction
- **Date:** 2026-09-09
- **Decision:** Remove the website, HTTP endpoints, Next/React runtime, web-only tests/configuration and generated site output. Stop the local site server; do not archive the rejected UI or create a replacement page. Retain the TypeScript processing core, CLI operators, encrypted storage, Keychain/recovery, imports, matching, categories, cash, costs, valuations and read models.
- **Boundary:** Preserve source files, database, financial backups, private reports and audit work. No financial corrections, imports, derivation runs, migrations, external calls or Git mutations as part of removal. Synthetic processing tests and data-integrity checks replace website acceptance.
- **Requirements:** [High-level product requirements](requirements.md) describe the intended financial outcome without inheriting a rejected design. A new interface needs a separate explicit request. This supersedes the web-runtime portion of MW-007 and the presentation/HTTP decisions; financial rules, privacy and calendar-month reporting remain intact.


## MW-030: Approved report-style local workspace

- **Status:** explicitly requested after design approval
- **Date:** 2026-09-10
- **Decision:** Add a local, framework-independent website over the retained processing core. Share one month/year selector across overview, budgets, trips/events, purchases and expense corrections. Use the approved report layout and EUR reporting. This supersedes MW-029's website removal boundary for this interface.
- **Persistence:** SQLCipher holds an immutable, provenance-linked verified report projection and a separate revisioned workspace overlay. Budgets have an effective month. Collections annotate existing payments; their totals never become additional ledger expenses. Exact category edits and exclusions remain reversible and scoped. Bank/source records remain unchanged.
- **Read boundary:** Capital is read from the canonical financial core with its existing evidence precedence. Expense history is the dated, corrected report snapshot, identified separately from capital. A ledger fingerprint detects a changed source at startup; restarting or editing plans does not silently rerun imports or infer new matches. A new report import is an explicit operator action, never a page-read side effect.
- **Transport:** Native Node HTTP on loopback only, exact Host and Origin checks, random HttpOnly SameSite session, CSRF checks for writes, restricted static files, no external assets or telemetry, and no financial browser persistence. Printing uses the same current report state as the website.
- **Verification:** Synthetic calculation, persistence and protected HTTP tests; real-store source fingerprints and a verified encrypted backup before migration/import; browser acceptance on real reads and isolated synthetic writes. No external publication or Git mutations authorized.
## MW-031 — Captured public wallet NAV in the local workspace

The requester explicitly authorized reading their supplied NEAR Pikespeak and Ethereum Etherscan pages and adding these wallets to Net Worth. Wallet identities and observations stay in encrypted storage and ignored evidence files. This scope permits reading those public wallet pages, not wallet signing, private keys, account discovery or sharing bank data.

One timestamped provider NAV per wallet contributes once. Token/staking breakdowns explain that NAV and are not additional assets. Immutable observations preserve source URLs and evidence hashes; explicit local import verifies evidence and a recoverable backup. Page reads have no external calls or implicit price refresh. USD values use dated cached official USD/EUR rates; missing rates remain unvalued. Current capital and period-end capital are separate selections, and observations never backfill earlier months. The displayed bank/cash history remains labelled as excluding crypto until historical crypto observations are available.

## MW-032: Private stable hosting on ExMachina

- **Date:** 2026-09-10
- **Authorization:** the requester explicitly asked to host a stable version on ExMachina for their mobile browser.
- **Boundary:** the code and SQLCipher store remain on ExMachina. Tailscale Serve provides private HTTPS to the owner's devices; no public Funnel, third-party hosting, telemetry or financial API integration is authorized.
- **Transport:** the stable Node 24 service still binds only to loopback. Explicit paired `MONEYWAVE_TAILSCALE_ORIGIN` and `MONEYWAVE_TAILSCALE_LOGIN` settings enable one exact HTTPS origin and owner login. This mode rejects local Host bypasses, requires Serve's owner identity on every request and retains Origin/session/CSRF checks with a Secure `__Host-` cookie. Forwarded host/protocol headers are not authority. The default unconfigured CLI remains localhost-only.
- **Operation:** a launchd user service runs a versioned local code/dependency snapshot using the existing encrypted data directory. Workspace edits take effect only after an explicit stable release update. Login/unlocked Keychain and an awake, online Mac are operational prerequisites. Stop only this Serve port and launchd label to roll back; other apps remain untouched.

### Container stage update — 2026-09-12

The requester authorized a stable Exmachina container, ongoing stage updates after completed application changes, and shared data with the local website. This supersedes the native-release operation above. The Node 24 application runs in an immutable local Docker image on Colima, with loopback publishing and the existing owner-only Tailscale origin. The database stays outside the image and is neither copied over nor migrated during deployment. A synthetic check demonstrated that direct macOS/Linux file sharing does not preserve SQLite locks. The database therefore remains open only through native macOS connections; the container uses an unlogged Docker attach query channel to a host broker. The key never enters the container. Synthetic channel/transaction checks, a verified encrypted backup, compatible schema and unchanged real-data checks gate cutover. The host launchd supervisor reconnects the channel after container restart. The old native job is disabled and retained for recovery. See [the staging runbook](staging.md); no public access, registry push or financial-data rewrite is authorized.

## MW-033: Confirmed categories survive reprocessing

- **Date:** 2026-09-11
- **Authorization:** the requester asked to persist every agreed category rule and report the verification result.
- **Decision:** One versioned [category policy](category-rules.md) governs deterministic merchant rules, canonical category consolidation and explicit report refresh. Existing encrypted `categorization_rules` stores exact confirmed entry decisions; the optional workspace adapter synchronizes current decisions before processing. No schema migration or new service boundary is needed.
- **Preservation:** manual assignments, workspace corrections, budget versions, aliases and trip membership survive. Confirmed FX exclusions are identity-specific and create no matching leg or balance. No amount-only inference is permitted. Source evidence remains immutable and previous derived assignments remain auditable.
- **Verification:** synthetic regressions and isolated encrypted preparation/classification replay with AI disabled, followed by a verified-backup rule installation and readback. Full imports, movement discovery, external calls and a stable release update are separate operations.


## MW-034: Capital follows the shared period with explicit monthly crypto evidence

- **Date:** 2026-09-12
- **Authorization:** the requester asked for period-specific capital, comparison to their monthly Savings source, Ethereum ownership from a specified month, and first-of-month NEAR prices in USDT and EUR.
- **Decision:** supersede MW-031's presentation separation: capital and details use the selected cutoff. Saved explorer NAV remains immutable. Historical reconstruction uses separately confirmed constant quantities and captured first-of-month Binance public quotes, including EUR/USDT. Unpriced components and unavailable source history remain explicit.
- **Boundary:** operator capture only, public symbols/date bounds only, no credentials or wallet/bank data sent to price providers. Store evidence in ignored local files and the encrypted report. No automatic synchronization, trading integration or new database schema is authorized. Release follows the separate repository staging policy.

## MW-035: Savings compared with the income remainder
- **Status:** requested 2026-09-12
- **Decision:** The overview shows taxes, bank costs and the FX estimate as one amount, and the income remainder is shown after that FX estimate so the displayed lines add up. A read-only savings projection compares balances of the workspace savings accounts (foreign personal accounts and cash; not PrivatBank, monobank or FOP) on the day before the period and at each month end. Each account change is split into money that stayed and EUR revaluation; unknown balances stay unknown, never zero.
- **Explanation:** remainder after FX − change on the excluded accounts − transfers without an established purpose = expected savings. Actual savings and the unexplained difference are shown separately and are never labelled as spending or fees. Crypto is excluded until historical balances exist.
- **Boundary:** no schema, import, matching or correction changes; page reads use only the existing capital read model.

## MW-036: Owner-triggered public crypto price refresh

- **Date/authorization:** 2026-09-22; requester asked for a small manual crypto price refresh control.
- **Decision:** extend MW-034 with an explicit protected POST for fixed public Binance quotes. The macOS host fetches market data via fixed operations on the private attach channel; container networking and SQL write permissions remain unchanged. A bounded local public-only cache retains quote evidence/time without touching SQLCipher, wallet captures, reports or manual decisions.
- **Valuation:** apply current-day quotes to explicitly identified captured quantities; USDT converts through quoted EUR/USDT, never assumed USD parity. Unsupported components retain labelled captured valuations when available; missing values remain missing. Historical cutoffs/monthly evidence are preserved.
- **Verification:** public-only targets/payload, cache validation/failure/coalescing, decimal/current-only projection, protected HTTP, broker/restart, UI desktop/mobile and unchanged financial evidence.
- **Owner correction, 2026-10-12:** CRY-04 / AC-24 supersedes the file-only/current-day valuation limit. Successful explicit refresh appends validated quote evidence to the existing SQLCipher workspace journal after a verified backup and atomic readback. Offline valuations use the latest saved quote on/before their cutoff, with the actual quote time carried across sessions, restart and subsequent days. Source NAV/quantities, report and overlay bytes stay immutable; public ticker caching and fixed host requests remain separate. No migration or expanded generic SQL permissions. Save failures retain the last persisted valuation.

## MW-040: IBKR observations and combined historical net worth

- **Date:** 2026-09-25
- **Context:** The owner requested IBKR historical statistics, a dated current broker cash balance and combined net worth using all existing asset data.
- **Decision:** Import exact PortfolioAnalyst monthly USD NAV and source statistics locally, retain encrypted source bytes, and add an independently dated owner cash confirmation. Include all recorded owned accounts (including operating personal and sole-proprietor accounts), cash, IBKR and crypto in Net Worth. Preserve all available years and explicit partial/stale coverage. Savings decomposition keeps its separate scope.
- **Boundary:** No broker API, order execution, lot accounting, synthetic transactions, inferred transfers, schema migration or public exposure. [BRK-01–05](specs/brokerage-net-worth.md) defines acceptance.

## MW-041: Explicit local NEAR evidence import

- **Authorization:** 2026-09-25; owner requested the supplied NEAR account's complete public history, transaction-date market prices and local ledger import.
- **Boundary:** read-only public explorer/RPC queries contain only the explicitly supplied public account and its returned transaction identifiers. Public epoch history reads from near-staking.com are included; archive pool calls verify its timestamp and balance convention. Public price queries contain no financial information. No keys, signing, account discovery, trading, paid service or background refresh. Preserve evidence locally in SQLCipher; no bank data leaves the machine.
- **Design:** append an optional versioned crypto subledger to the immutable encrypted report, preserving fiat ledger precision and avoiding a schema migration. [Acceptance](specs/near-ledger.md) controls duplicate handling, price provenance, conservation and partial historical coverage.

## MW-042: Waves follow adopted diagram-building laws

- **Date/authorization:** 2026-09-25; the owner asked to bring the BATS Catalog diagram-building laws from the Vault-Tec library into this repository and rebuild Waves as a clean visual under them.
- **Decision:** adopt a MoneyWave adaptation, [WAV-11](specs/waves-diagram-laws.md): one DOWN axis with declared returns, class-sized account cards, transfer chips on edges, endpoint pills, ×N folding with a member list, measured amount-independent geometry and a legend generated from the current view. Supersedes WAV-08/09 orientation, per-transfer boxes and one-button-per-route.
- **Boundary:** presentation only; no read-model, API, grouping, matching, persistence or financial change. Only the Vault reference note is used — no source-system files, data or export rules. No new dependency or external request.

## MW-043: Capital charts use Apache ECharts

- **Date/authorization:** 2026-09-25; the owner asked for a chart framework with standard chart interactions (clickable show/hide lines), a highlighted ATH and a professional look. The earlier hand-built SVG renderer was rejected.
- **Decision:** render both overview capital charts with Apache ECharts 6.1.0 (exact pin, Apache-2.0, lockfile integrity). Serve the package's prebuilt `echarts.min.js` at the fixed same-origin `/vendor/echarts.min.js`, resolved from the installed package rather than copied into the repository. Use the canvas renderer and HTML legend buttons that drive the framework's legend actions. [Chart acceptance](specs/brokerage-net-worth.md) lists the behaviour; stage deployment verifies the served bundle bytes.
- **Boundary:** presentation only. Nothing changes in the read model, API or data, and the code makes no network request, telemetry call or CDN load. The CSP is unchanged: scripts stay `'self'` and styles are only applied through CSSOM. Supersedes the "no chart framework or dependency" clauses of the earlier chart polish.
- **Update 2026-09-27:** on the owner's request the composition chart merges bank accounts and physical cash into one cash line (the existing combined bank/cash subtotal), so it shows IBKR, crypto and cash.
- **Update 2026-09-27 (loading):** the owner asked for a loader and caching because the charts appeared about 25 s after the page. Capital history stays an exact read projection, but the server now keeps its last result in process memory under a key of the day, workspace revision/report digest, `data_version` (commits from other connections), `total_changes()` (this connection) and the crypto quote capture, and computes it once when it starts listening. A failed computation is not cached. The overview shows a chart skeleton with one status line until the points arrive and a retry after a failed first load. Browser storage is deliberately not used: it would keep financial history unencrypted outside SQLCipher.
- **Update 2026-09-27 (stage channel):** the stage's host query deadline is 120 s instead of 15 s. The host broker answers queries strictly in order, so under heavy machine load a live host exceeded 15 s during the capital-history computation and the container exited (`HOST_DATABASE_TIMEOUT`). The 5 s heartbeat still detects a dead host within the deadline.
- **Update 2026-09-27 (period):** on the owner's request the overview history charts follow the period selected at the top; the separate «Уся історія / Період» switch is removed. The whole timeline remains the full-history period; record labels read `ATH` only when the range starts at the first observation, otherwise `Макс`.
- **Update 2026-09-27 (one chart):** on the owner's request the overview shows one history chart with a Net Worth / Склад switch instead of two charts; the view lasts for the page session and the component legend appears with the composition. Styling: EUR scale left of the plot, light dashed grid, an area only for single-series charts, tinted ATH/Макс pills and a halo on the latest point.
- **Update 2026-09-27 (current point, owner):** the latest observation is highlighted: a ring on a soft halo for every visible line, and in the Net Worth view a dashed current-value line plus a value tag right of the plot on wide charts (narrow charts keep the full plot width; the summary states the amount).
- **Update 2026-09-27 (header, owner):** chapter titles are removed from every page (kept for screen readers and focus), the period calendar moves compactly into the app header on every chapter, and the current chapter is highlighted as a filled pill (mobile: a highlighted tab kept in view).

## MW-044: Full-history salary roots and quantitative Sankey

- **Status:** accepted by the requester, 2026-09-26.
- **Decision:** implement [WAV-12–16](specs/waves-fifo-sankey.md): audited complete-history mapping, one salary per root, account FIFO before calendar filtering, and Хвилі/Маршрути in the existing shared calendar. Persist explicit owner evidence in SQLCipher source metadata. Use installed ECharts with share-based highlighting and amount-independent masked geometry. The owner clarified that each bank must occupy one location and clicks must expand the graph in place. The owner rejected the later graph-renderer substitution on 2026-09-27: restore the previously deployed native Sankey bars and filled ribbons, reconnect returns to the same institution, and keep exact account/currency identities in FIFO and the expanded account view.
- **Update 2026-09-27 (owner):** one Хвилі view in every period; the Маршрути view is removed as unrequested. The page shows three route Sankeys that are never mixed (WAV-23): funding into crypto, proceeds out of crypto and Приват. Each has its own figures and explicit fees, native currency beside EUR, in-place expansion of a bank or payer with zoom and a compact detail panel. Only the current scope is shown. There are no source chips, history switch, unmapped audit, coverage disclosure, transferred figure, P2P, «Джерело» or «Розподіл» nodes.
- **Update 2026-09-27 (owner, later):** Хвилі is no longer a chapter. The three route Sankeys form the last card of the overview, under the history chart ([OVR-05](specification.md)); legacy `/waves` links open the overview. The card reads Waves after the history chart. Because every overview visit now asks for Waves, the HTTP layer keeps the two latest results per period, day and store change stamp. Reads stay local and read-only; the FIFO and allocations are unchanged.
- **Update 2026-09-28 (owner):** a fourth Sankey, «Витрати за категоріями», closes the card ([WAV-27](specs/waves-fifo-sankey.md#wav-27-spending-by-category)): every spending source (banks, cash, collection payments) → our categories. It reuses the budget's period rows and total, is drawn in the browser without FIFO or a Waves read, and therefore also appears while the route Sankeys load or fail. Owner correction the same day: sources show gross payments. Refunds and recoveries, which may reach another bank than the purchase, are a separate figure. Sources face the categories they pay.
- **Supersedes:** MW-006's earlier no-FIFO scope, MW-037's no-import/no-confirmation limit for the explicitly authorized historical mapping operator, and the presentation-only restrictions of the former WAV-11. Read-only HTTP, privacy, immutable sources, explicit uncertainty and backup/readback requirements remain.
- **Runtime:** serve the existing full `echarts.min.js` bundle at the same local vendor path so capital charts and Waves share one installed library.
- **Boundary:** no new external integration, inferred dates for undated rows, duplicate investment-layer flows or guessed fees. Missing counterparts and balance residuals stay visible. Original statement facts and owner-confirmed projections remain distinguishable.

## MW-045: Investment portfolio and private journal

- **Date/authorization:** 2026-09-26; the owner requested a dedicated Investments page containing existing investment results, personal theses and future allocation intent.
- **Decision:** implement [IPF-01–08](specs/investments.md) using the existing capital projections and ECharts renderer. Keep a bounded optional journal, owner staking intent, month-precision reserve goals and source-bound broker attribution inside the encrypted versioned report. A protected local operator installs it with backup, revision guard and unchanged-ledger readback. Goal targets have no funding allocation or accounting effect.
- **Boundary:** source facts, owner beliefs, analytical observations and plans remain distinct. No hardcoded personal finance or narrative in application source, new provider, trade execution, invented allocation, migration or public data. Reads are offline; report refresh retains the journal.

## MW-046: Estimated NEAR investment result

- **Date/authorization:** 2026-09-28; the owner requested NEAR purchase cost by receipt-day average, staking growth, purchase markers, break-even and separate profit. The owner explicitly confirmed daily market estimates for all outbound transfers and exchanges as well.
- **Decision:** [IPF-09](specs/near-performance.md) uses stored Binance daily volume-weighted prices and accepted funding evidence. Distinguish gross purchases from net value allocated to native/staked/wrapped NEAR; result is position value minus net allocation. Epoch rewards have their own native growth curve and are not added twice to profit. Crossing intervals do not assert an exact intraday timestamp.
- **Boundary:** estimate only, with source dates and existing reconciliation/coverage limits. No executed-price, realized-cash, tax-basis or whole-wallet-profit claim; no data mutation, new provider, migration, automatic refresh or change to Net Worth.

## MW-047: Cash, inflation and investment alternatives

- **Authorization:** owner requests of 2026-09-28 and EUR/euro-area inflation selection. [IPF-10–12](specs/investment-comparisons.md) supersedes the previous investment cash exclusion and exclusive chart modes.
- **Architecture/privacy:** fixed host-only CSPX.L adjusted-close history (existing Yahoo public provider), official ECB USD/EUR and Eurostat EA21 all-items HICP are admitted as public-only cached references. No private data in requests, credentials, container egress, automatic refresh or financial-store changes. A parameter-free cache read extends the existing attach channel; explicit local refresh preserves the previous valid cache on failure.
- **IBKR PDF:** a separate parameter-free host read checks the stored source hash, extracts the existing PDF through stdin to the installed local pdftotext, and returns bounded cumulative trade summaries through the existing private channel. No arbitrary command, filename or payload is accepted. Summaries are memory-cached by source hash; dates of executions remain unavailable.

## MW-048: UI v2 — five chapters and laconic pages

- **Authorization:** the owner asked on 2026-09-27 to optimize the pages and the menu, noting that trips and purchases are sub-sections of the budget. On 2026-09-29 they approved the v2 mockup («роби»).
- **Decision:** implement [UIV-01–04](specs/ui-v2.md) step by step: five header chapters with Категорії/Поїздки/Покупки as tabs of Бюджет and an icon bottom bar on phones; then a detail panel, Cash, and trips/purchases in the overview's card grammar. This merge supersedes the seven-chapter list of MW-030 and the 2026-09-27 mobile-tab wording under MW-043; `/events` and `/purchases` stay canonical paths.
- **Boundary:** presentation only. It keeps every function, route, calculation, privacy rule and data boundary; no new provider, API, migration or financial mutation. Steps that need new read projections (Cash markers) specify them before implementation.

## MW-049: MoneyWave Next — a bolder bright visual language

- **Authorization:** after the 2026-09-30 site-wide design audit the owner accepted its proposals («це все добре») and asked for the whole design «некст левел»; on the same day they approved the clickable «MoneyWave Next» prototype on invented data («давай зроби так все класно»).
- **Decision:** implement [UIN-01–08](specs/ui-next.md) in releases: one token set in `theme.css`, a sticky translucent header with chapter pills and a floating phone capsule, category colour/icon identity, Net Worth with its history as one block and the Waves diagrams behind a switch, Budget and Operations layouts that never reflow, the remaining pages, reports and forms in the same grammar, and waiting states (no re-read on chapter switches, skeletons, faster savings).
- **Boundary:** presentation and read-path reuse only. Every chapter, element, chart detail, route, calculation, privacy rule and data boundary stays; the theme stays bright; no new provider, external request, migration or financial mutation. OVR-01's row-alignment rule and OVR-05's diagram order are amended by UIN-04 when it ships.

## MW-050: Manual account status and local statement archive

- **Authorization:** 2026-10-03; the owner requested one account update page, new statement uploads, secure storage and a duplicate under repo data.
- **Decision:** [AU-01–03](specs/account-updates.md) reuses host SQLCipher import artifacts and append-only encrypted history for upload receipts, without a schema migration. Both exact copies must pass readback; backups precede writes. Archived-only artifacts do not change financial fingerprints. The established preview/import path may later adopt the artifact bytes.
- **Boundary:** source dates, upload times and declared statement dates remain separate. Ledger import/report-refresh scope is pending the owner choice; archival alone leaves all financial state unchanged. No cloud, new provider, public route or container filesystem access.
- **Follow-up 2026-10-03:** AU-04–06 groups accounts compactly by bank and automatically archives on file selection. Server detection uses imported evidence, parser identities or existing explicit Wise/Revolut bindings, including consolidated Revolut format metadata. Prior archival receipts and caller selections never determine identity. Ambiguity blocks saving; no manual matching UI. Legacy archive corrections append before/after receipts after backup; financial evidence remains unchanged. Detection is read-only. Existing adapter code is bundled locally into the immutable native host release; no key, identifier hashes or parser service enters the container.

- **MW-050 follow-up, AU-07:** a single statement with several uniquely recognized owned accounts is archived once with an account set and shown beside every affected account. Conflicting or missing personal identities still stop automatic archival. No source splitting, new ownership or financial import.

- **MW-050 follow-up, AU-08 (2026-10-04):** replace bank sections with one compact table. Bank, account, currency and source date sort from their headers; default bank order keeps related rows together, other sorts apply globally. Preserve automatic upload, source precision, pending receipt disclosure and all archival/data boundaries.

- **MW-050 correction (2026-10-04):** the owner prefers the preceding version. Withdraw AU-08 and restore the AU-05 bank-grouped layout and controls. Automatic detection, multi-account archival and every data boundary remain unchanged.

- **MW-050 follow-up, AU-09 (2026-10-04):** the owner requests transaction processing after upload, real progress and automatic account-date refresh, and removes all receipt clutter from account rows. Reuse deterministic imports with existing bindings, verified backup and atomic readback. Fixed native host processing/status commands use a separate native connection; encrypted audit metadata records outcomes. No real backlog processing on deploy, external categorization, schema change or report replacement.

- **MW-050 follow-up, AU-10 (2026-10-12):** the owner chose bank cards in two columns for the statements page («нормальний дизайн», variant A of an invented-data mockup). Presentation only: grouping, rows, controls, states and data boundaries are unchanged; the upload hint moves into a title, the column line and «Перевірено: —» go.

- **MW-050 follow-up, RRF-01–06 (2026-10-13):** the owner asked to recalculate the report after statement imports left October empty. [Report refresh](specs/report-refresh.md) appends new ledger operations to the curated report after the established derived-state analysis (Codex categorization off), scoped ECB/NBU valuations and a verified backup; existing rows and untouched months stay unchanged, owner edits and deleted collections are preserved. Income and tax use the ledger definitions that reproduce the curated months; transfer gaps, embedded provider fees and FX for new periods are not re-estimated.

## MW-052: Local account acquisition

- **Authorization:** owner request, 2026-10-10, to implement all discussed integrations.
- **Architecture/privacy review:** [SYN-01–05](specs/account-integrations.md). Fixed monobank/Privat24 Business statement endpoints and IBKR Flex reports run on macOS. Owner correction, 2026-10-10: personal-bank exports reuse the existing Brave session; a protected loopback file-selection form accepts only explicitly selected exports. Do not launch separate Chrome profiles, inspect browser sessions or monitor Downloads. ZEN remains file-assisted until personal web export is verified. Authentication remains human-controlled and configured access is not live acceptance.
- **Boundary:** Keychain secrets and browser execution never enter the container; no payment/trading API, arbitrary host/URL/path, cloud browser, raw banking data sent to AI, scheduled acquisition or financial import during deployment. Preserve immutable originals, known ownership, backup/readback and curated report corrections. Main website GETs remain offline.
- **Concurrency correction:** acquisitions are independent per provider and may run concurrently. Waiting in one bank leaves all other controls available. Only archive/import writes serialize, with cancellation checked before queued writes and existing host-transaction exclusion retained. Native form sessions must coexist in the same Brave cookie jar.
- **Automation correction:** owner requires assistance only for login. [SYN-06](specs/account-integrations.md) supersedes file-assisted completion with a bank-scoped local Brave extension and capability-protected loopback transport, beginning with Erste. Prepare/review code locally; the owner separately confirmed installation and the four named bank-page permissions on 2026-10-10. No session copying, profile inspection, broad browser/file access, cloud processing or automatic acquisition on startup. A changed/unverified provider flow fails explicitly rather than requesting manual export as the normal completion path.
- **Personal Privat delivery correction (2026-10-11):** the current authenticated bank UI offers XLS delivery to email. The owner approved this route after disclosure. Use only the existing authenticated owner mailbox with matching canonical local identity, download only the explicitly requested bank statement, then validate/archive/import locally. No general mailbox ingestion, forwarding or mail credentials. A recipe that adds persistent mailbox-origin extension access requires separate confirmation at activation. See the bounded email continuation in [account integrations](specs/account-integrations.md).
- **ZEN web discovery (2026-10-12):** the authenticated individual portal exposes EUR CSV generation with explicit dates and a bank-stated 15–30 minute wait. [SYN-09](specs/account-integrations.md#syn-09--zen-personal-web-statements) scopes the prepared browser recipe and pre-import guard. The owner explicitly granted persistent access only to the personal portal. The initial source rejection was caused by comparing parser timestamps with calendar days; corrected preflight passes exact period, known overlap, identity and totals while preserving original bytes and canonical timestamps. Replacement-tab recovery and automatic opening of the observed login action are installed. The bank may immediately reuse a READY document for the same interval; acquisition therefore binds to the current bounded generation response and its exact visible-row URI, rather than requiring a new UUID. The installed unattended authenticated cycle, protected source/import/readback, exact replay and successful-check persistence through restart are accepted. Existing records and the curated report are preserved. Authenticated replacement-tab and genuinely delayed-document continuation remain unverified. This adds no payment rights or mailbox access.

## MW-051: Cash ledger outside the budget

- **Authorization:** owner request of 2026-10-05 («Готівка: треба переробити нормально») and answers the same day: cash stays outside the budget, the gym is a regular cash expense, month-end balances are entered in MoneyWave.
- **Decision:** [CSH-01–06](specs/cash-ledger.md). The month-end balance (workbook month or owner entry) anchors cash. A month's change splits into recorded movements, recorded spending and a neutral «без запису» remainder. One-off and regular cash expenses reduce cash only and are `cash_only` rows outside the budget, spending totals and the spending Sankey. This supersedes the budget contribution of CASH-04 and the UIV-03 unexplained projection.
- **Boundary:** encrypted revisioned overlay only. No migration, import, provider, workbook rewrite or inferred movement. Regular expenses are EUR-only. Workbook months stay immutable and read-only in the balance form.

## MW-052: MoneyWave Pro — calm, professional presentation

- **Authorization:** on 2026-10-06 the owner asked to improve composition and usability, drop AI-sounding text and make the site look professional rather than home-made; after the analysis and the mockup on invented data they approved it («роби, 1–3 так»): «Капітал» for Net Worth, «Гроші» for the bank-and-cash total, and clean operation names with the bank text kept in the record panel.
- **Decision:** implement [UIP-01–07](specs/ui-pro.md) in steps: words and glossary; neutral tokens, hairline cards and a standard header and phone tab bar; Overview and Budget composition; one-line Operations rows with clean names; Cash, reports and forms; Investments after the NEAR card work. It supersedes the decorative parts of MW-049 (aurora, glass, shadows, pills, capsule, motion).
- **Boundary:** presentation only. Every chapter, element, chart detail, route, calculation, privacy rule and data boundary stays; explanations move into tooltips or «Деталі». Clean names are derived in the browser from the stored bank text; stored descriptions, overrides, search, categorization, matching and exports are unchanged, and an unedited «Назва» records no rename. No new provider, external request, migration or financial mutation.

## MW-053: Personal citizenship recommendations stay local

- **Authorization:** on 2026-10-12 the owner rejected the text-heavy citizenship layout, approved the matrix/comparison mockup and asked for highlighted per-scenario recommendations with reasons based on everything known about them (Vault-Tec, ChatGPT history), then approved the implementation («роби»).
- **Decision:** implement [CIT-11–15](specs/citizenship.md#2026-10-12-redesign-matrix-comparison-and-recommendations). The public catalog gains structured short values with provenance; recommendations come from a private local profile.
- **Boundary:** the profile and scenarios live only in ignored `data/runtime/citizenship-advice.json`, qualitative facts only, never in Git, fixtures, the catalog, the container image or Vault-Tec. The stage reads it through the fixed parameter-free host command `citizenshipAdviceRead`; a missing or invalid file hides the block. No external transmission, database access or financial mutation; recommendations are editorial assessments that must match catalog facts.
- **2026-10-22 extension:** the authorized CIT-32–36 budget calculator accepts
  monetary assumptions only in volatile browser memory. It does not extend the
  advice file with finance, access the ledger or persist/transmit inputs. Reload
  clears scenarios; ordinary in-app navigation retains them in memory. Published
  rent snapshots are explicit optional inputs with city/date/currency provenance.
- **2026-10-23 extension (CIT-41):** the owner explicitly requested a personal
  self-employment percentage based on known FOP income. A read-only local operator
  may aggregate classified receipts for a verified period into the ignored advice
  scenario. This narrowly supersedes the qualitative-only restriction for that
  bounded annual amount and its provenance. The existing protected host channel
  may return it; financial records, logging, external transmission, imports and
  ledger writes remain excluded. Country tax models use public rules and disclose
  assumptions and gaps; no page-load financial query or remote tax calculator.

## MW-054: Daily close backfill and incremental capital history after a refresh

- **Authorization:** on 2026-10-23 the owner asked why capital history had a gap that refreshes did not fill and then approved both proposed fixes: «зроби обидва, дозаповни і прискор».
- **Decision:** an explicit owner refresh also saves public Binance daily closes ([CRY-04 refresh days](specs/market-ticker.md)).
  - The closes cover the complete UTC days after the last daily price up to yesterday. The last daily price is the NEAR ledger's, or else the first saved refresh.
  - Capital history then has a point on every such day, valued at that day's close. NEAR quantities carry from the NEAR ledger, as for today's point; banks and cash carry from their latest observation.
  - The server keeps the bank base of capital history. When a refresh transaction saved only quotes or closes (store stamps around it), history revalues from the first affected day instead of rebuilding.
- **Privacy and architecture review:**
  - The macOS host makes three fixed, parameter-free requests: `api/v3/klines` with `interval=1d`, for NEARUSDT, ETHUSDT and EURUSDT, on the MW-036 host `data-api.binance.vision`.
  - They go through one new allow-listed attach-channel operation (`cryptoClosesRefresh`) with no SQL or parameters. They are sent without credentials, redirects, wallet, quantity, account or financial data, and only when a day is missing, never on a read.
  - Responses are size- and time-bounded and strictly validated; only complete days present for all three pairs are kept.
  - The used days are appended to the existing SQLCipher journal as `crypto_daily_close` evidence (source URLs and hashes), in the refresh's verified backup and transaction, with readback.
  - The evidence cannot be undone. No migration, generic SQL permission, container egress or new provider is added.
- **Boundary:**
  - Closes value capital history days only. Current capital, details, the ticker and the NEAR result (IPF-09) keep their sources.
  - A failed close request leaves the refresh successful and those days dashed. A later NEAR ledger import supersedes closes for the days it covers. No backfill without an owner refresh.

## MW-055: One click brings the NEAR ledger up to date

- **Authorization:** on 2026-10-30 the owner rejected manual CSV downloads and asked that the refresh button do everything: «по кліку оновити треба все піти оновити і перечитати… по кліку на 1 кнопку і все». This is the owner's explicit approval of this data flow and of its ledger write on each click.
- **Decision:** the existing refresh buttons also update the NEAR ledger ([acceptance](specs/near-ledger.md)). It extends MW-041, whose "no background refresh" boundary still holds: the owner's click is the only trigger. The MW-041 CSV path remains as an operator tool for a full rebuild.
- **Privacy and architecture review:**
  - The macOS host makes the requests. The container stays without egress and asks through one allow-listed attach-channel operation (`nearLedgerRefresh`) with no SQL or parameters; the account comes from the encrypted report.
  - Requests go to `api.nearblocks.io`, `archival-rpc.mainnet.fastnear.com`, `archival-rpc.mainnet.near.org` and `data-api.binance.vision`. They contain only the public account, the hashes and block heights the chain returned, a pool account and fixed market pairs, sent without credentials or redirects. The public API sees the host's address with that account, as MW-041 accepted. No bank, balance or valuation data leaves the machine. `fastnear.com` is new to MW-041's list and has the same public role.
  - Responses are size- and time-bounded and treated as data. A residual move above 0.05 NEAR rejects the whole result.
- **Boundary:** no keys, signing, trading, account discovery, paid service, schedule or schema migration. Bank ledger, workspace state, curated report rows and `ledgerDigest` are unchanged. Fiat paid and exchange fees remain outside this evidence.

## MW-056: The owner recalculates the report with one button

- **Authorization:** on 2026-11-03 the owner saw «Імпортовано. Звіт потребує перерахунку.» with no control, chose an automatic refresh, then corrected it to «а краще кнопкою». This is the owner's explicit approval of the RRF-01–05 ledger and report writes on each click.
- **Decision:** a «Перерахувати звіт» button on the Виписки page runs the existing report refresh ([RRF-07](specs/report-refresh.md)): rehearsal on a verified backup copy, then a verified backup and the live run with readback. It changes OPS-02 only in who may start the refresh; imports, page reads, schedules and deploys still never start it. The operator command uses the same job.
- **Architecture:** the macOS host runs the job on its own connection; the container asks through one allow-listed attach-channel operation (`reportRefresh`) without SQL or parameters, and the key never enters it. The only external requests are the public ECB/NBU rates RRF-02 already uses; Codex categorization stays off. Exclusive with uploads, provider jobs, the NEAR refresh and workspace writes. Success clears the stale state in place, so no container restart is needed.
- **Boundary:** no schema migration, schedule, new provider or new data flow. Existing report rows, untouched months and owner edits stay as RRF-04/05 require.

## MW-057: Recorded cash expenses count in the budget

- **Authorization:** owner correction of 2026-11-03: «треба включити витрати готівкою в бюждет … коли є витрата і я вношу мануально то треба враховувати в бюджеті».
- **Decision:** [CSH-07](specs/cash-ledger.md#csh-07--recorded-cash-in-the-budget). One-off cash expenses and regular cash occurrences are ordinary budget rows in their category and month: summary, income remainder, comparisons, budget years, unusual expenses, category evidence and the spending Sankey count them. This supersedes the budget exclusion of MW-051/CSH-01. The cash balance still carries each expense once.
- **Boundary:** a read-time projection of existing overlay facts. No migration, stored-row rewrite, import or provider. The «без запису» remainder, withdrawals, deposits and balance entries never become spending.

## MW-058: Bank balances are rolled forward and the Erste balance is compared with George

- **Authorization:** owner report of 2026-11-03: the Erste balance was wrong after an update and refresh. The owner chose «do both calculate and compare».
- **Decision:** [CAP-07–08](specs/bank-balance-roll-forward.md):
  - an observed bank balance older than the imported operations is rolled forward by exactly those operations;
  - the automatic Erste update reads the balance George displays, stores it as the bank's own observation after a verified import, and compares it with the calculation;
  - a difference is shown and never resolved silently.
- **Boundary:** no migration, new provider, external request, inferred operation or report change. The extension reads one visible amount on the approved George origin. Available and overdraft figures are excluded, and anything ambiguous records nothing.

## MW-059: No side panels, sheets or accordions; one control language

- **Authorization:** the owner's interface rule of 2026-11-17 («завжди МІНІМАЛЬНИЙ дизайн»; never a panel that slides in from a side, no bottom sheets, nothing behind expand controls, inline ⓘ help), recorded in the shared Vault interface preference and applied in the 2026-11-28 site audit (wave 3).
- **Decision:** [UIP-08](specs/ui-pro.md#uip-08--no-side-panels-sheets-or-accordions-one-control-language). Records open in a centered modal on every width over an inert page that keeps its layout; every `<details>` accordion becomes flat content or an ⓘ; ⓘ marks are buttons with a viewport-clamped popover; the Waves and Cash switchers are tab lists; Поїздки and Покупки share one filter control; «Громадянство» keeps its desktop chapter tab and mobile header icon (confirmed 2026-11-28); the Виписки icon marks a stale report; the save toast carries the existing undo; cash categories come from a select. This supersedes the UIV-02/UIN-06 side panel and phone sheet and the collapsed disclosures of IPF-09 (NEAR «Деталі»), the investments dashboard, BCI phone blocks, Waves detail and Громадянство where they differ.
- **Boundary:** presentation only. No calculation, API, schema, stored value, import or financial mutation changes; the toast undo is the existing change-route undo and the stale mark reads the existing `GET /api/report-refresh`.

## MW-060: A balanced overview, one mounted wave and no repeated Investments tiles

- **Authorization:** the 2026-11-28 site audit (wave 4) under the owner's minimal-design rule of 2026-11-17 (no repeated figures, the fewest elements that do the job).
- **Decision:** [UIP-09](specs/ui-pro.md#uip-09--balanced-overview-and-one-mounted-wave). The overview puts Капітал and Дохід side by side at equal height, Рахунки across the row below with multi-column holdings, and Хвилі last; the accounts page drops its legacy line chart. The Waves card renders and mounts only the shown diagram behind five tabs (Витрати, Зарплата, Готівка, Банки, Крипто), Банки and Крипто with an inline second tab list and a remembered choice; a switch disposes the previous diagram. Інвестиції drop the tile strip that repeated the component figures; each component header scrolls to its card. This amends UIN-04, UIP-03 and the [investments dashboard](specs/investments-dashboard.md#simplification-2026-11-28).
- **Boundary:** presentation only. No calculation, API, schema, stored value, import or financial mutation changes.

## MW-061: Frontend modules and one design-token layer

- **Authorization:** the 2026-11-28 «Road to 10/10» upgrade (Wave A) under the owner's minimal-design rule of 2026-11-17 and the 2026-10-07 UI restraint rule (nothing visible is added).
- **Decision:** [UIP-10](specs/ui-pro.md#uip-10--frontend-modules-and-one-design-token-layer). The DOM patching, the record-modal shell with the ⓘ popover runtime and the period picker leave `app.js` for the native ES modules `dom-patch.js`, `modal.js` and `period-picker.js`, which receive their state and are unit-tested directly; every module is served and stage-checked. `style.css` drops the declarations that later identical selectors always override (verified neutral in computed styles) and uses theme tokens for near-duplicate colours; `theme.css` adds one spacing, control, type and focus scale and applies it to modals, forms, tables, rows, switches and the toast.
- **Boundary:** presentation and code structure only. Strict CSP, no bundler and no new dependency; no calculation, API, schema, stored value, import or financial mutation changes.

## MW-062: Inline category, atomic bulk edit and quick search

- **Authorization:** the 2026-11-28 «Road to 10/10» upgrade (Wave B) under the owner's minimal-design rule of 2026-11-17 and the 2026-10-07 UI restraint rule (nothing visible is added at rest).
- **Decision:** [UIP-11](specs/ui-pro.md#uip-11--power-tools-without-visible-clutter-inline-category-bulk-edit-and-quick-search). A bank expense's category changes from a small list beside it with the single-row change, keeping the stored name, note, type and trip link. Operations can be chosen through checkboxes hidden over their icons; a bottom bar appears only while something is chosen and submits a new `bulkRow` mutation that runs the existing `row` rules for up to 200 operations on one working copy, so any invalid row aborts everything and one history entry makes one undo revert it. ⌘K/Ctrl+K and one header icon open a centered quick search over the loaded state (chapters, actions, categories, trips and purchases, operations with private amounts, loaded countries) without requests.
- **Boundary:** no calculation, schema, migration, import, external request or dependency change; the new action only composes validated single-row corrections, which stay auditable in the workspace history. Strict CSP and native ES modules; both new modules are served and stage-checked.

## MW-063: Quiet action inbox and financial clarity figures

- **Authorization:** the 2026-11-28 «Road to 10/10» upgrade (Wave C) under the owner's minimal-design rule of 2026-11-17 and the 2026-10-07 UI restraint rule (nothing visible is added when nothing needs attention).
- **Decision:** [UIP-12](specs/ui-pro.md#uip-12--financial-clarity-without-clutter-action-inbox-period-change-monthly-chart-cash-run-rate-and-waves-drill-down). A header inbox icon exists only while deterministic facts need attention (stale report, operations without an assignment, missing month-end cash balances, purchases or Amazon payments to reconcile) and opens a centered list of jumps; it also leads the quick search. Огляд shows the exact Капітал change over the period beside its amount (never a return), «За місяцями» adds an ECharts income/outflow chart with the unspent share where income is positive, Готівка shows the exact monthly run-rate of the active regular cash expenses, and a concrete category in the Waves spending details jumps to Операції.
- **Boundary:** presentation only. Every figure is read from the loaded page state with exact BigInt arithmetic; missing values stay absent rather than zero. No calculation of record, API, schema, stored value, import, financial mutation, external request or dependency changes; both new modules are served and stage-checked.


## MW-064: Permanent synthetic browser verification

- **Date:** 2026-11-28
- **Decision:** [UIP-13](specs/ui-pro.md#uip-13--permanent-synthetic-browser-verification). Run `pnpm verify:ui` as a separate acceptance gate for the seven chapters at desktop and narrow phone widths. Use the existing Playwright dependency, the real workspace server and a temporary synthetic SQLCipher database.
- **Consequence:** Actual browser behavior, layout, privacy, CSP and write/undo flows have a repeatable local verification command. The gate requires installed Chrome or Playwright Chromium and exits nonzero on failure.
