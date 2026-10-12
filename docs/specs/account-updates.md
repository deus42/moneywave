# Manual account updates

Owner request: 2026-10-03. Extends ING-02/03, ACC, SEC-01/02/06/07 and OPS-02.

## AU-01 — One account status page

`/accounts` lists every recorded owned bank/cash account, unbound manual position series, captured wallet and broker account. Linked manual and bank representations appear once. Show native currency, source kind and the latest actual dated transaction/balance evidence across full history. Manual-only evidence retains month precision. Broker/wallet source observation dates stay distinct from market valuation dates. Never substitute upload time, account creation time, a report cutoff or today's date for missing evidence. Empty evidence is explicitly unavailable. The page is independent of the selected reporting period.

## AU-02 — Local statement archive

The owner chooses a file. The server detects its account and saves automatically; there is no account selector or date field. Legacy declared coverage remains receipt metadata only. A save accepts a bounded CSV/XLS/XLSX/PDF file (8 MiB maximum), preserves its exact bytes in host SQLCipher and duplicates them under `data/imports/uploads/`. Files use content-addressed server names, owner-only directories/files and no caller filesystem paths. Browser filenames are display metadata only. Dates supplied by the owner are labelled as declared coverage; they never advance the processed-data date.

A successful receipt requires verified readback of both hashes and lengths. The host creates a verified nonempty encrypted backup before the database write. Artifact and receipt commit together; ledger, balances, matching, categories and reporting overlay bytes stay unchanged. A repeat for the same account/file is idempotent, repairs a missing local duplicate and retains the original upload timestamp. A legacy incorrect archive association can be superseded only by unique server detection, with a verified backup and append-only before/after receipt. Imported financial evidence is never reassigned. Conflicting stored bytes or a linked/symlink target stop the write. Failed writes leave no accepted receipt and are safely retryable.

The encrypted append-only history holds `statementUpload` receipts and existing import artifacts hold bytes. No schema migration is required. Undo does not delete archived evidence. Archived-only artifacts are excluded from the ledger fingerprint. Operators may later import the preserved file through the established preview/binding path; import adopts the archived artifact without replacing its bytes. Uploads alone are clearly labelled `saved, awaiting processing`. Automatic ledger import/report refresh remains pending the owner's processing-scope choice and is not implied by archival success.

## AU-03 — Private transport and feedback

Account reads require the existing session. Upload POST requires exact Host, Origin, session and CSRF; binary content has a separate bounded body limit. Browser input and upload contents stay out of browser storage and logs. Container uploads travel only over the existing unlogged local attach pipe to a fixed host archival command; the host validates the account and metadata again and selects storage paths itself. Keep SQL write privileges unchanged. No key, external request, database mount, new service or public endpoint is introduced.

The Ukrainian page shows source date, latest upload time, declared coverage and saved/awaiting-processing state separately. Preserve selected input on recoverable failure; disable concurrent submissions; explain duplicate, oversized, unsupported, conflict and unavailable states. Verify desktop and mobile layout, keyboard-labelled form, persistent reload and navigation.

## Acceptance

- Synthetic bank, linked/unbound manual, cash, broker and wallet evidence produces exact independent dates and preserves unknown/month precision.
- Upload then repeat/reload: exact encrypted bytes and repo bytes match; there is one receipt; no ledger/overlay/source fingerprint change.
- Backup/database/copy failures, invalid account/date/name/type/size, hostile paths, symlinks and cross-account duplicate are rejected or safely recoverable without a success receipt.
- Missing session/Origin/CSRF reject before file/storage work. Stage command cannot accept SQL, paths or arbitrary method names.
- Full verification, rendered desktop/mobile upload flow and private stage/restart checks. Real financial writes are never used as acceptance fixtures.

## AU-04 — Automatic account detection

Owner request: 2026-10-03, corrected after rejected delivery. Choosing a file immediately uploads it to the native host, detects and archives it in one protected request. Caller account IDs are ignored. No manual matching, separate Save button or declared-date input is offered. Detection failure produces a concise reason and does not save an incorrectly assigned file.

Existing parser identities match recorded accounts/instruments by provider, currency and HMAC. Exact imported financial evidence may establish identity; an archival receipt alone never does. Existing explicitly bound Wise/Revolut manual series may identify identifier-free statements only if their linked account and stable HMAC both agree. A provider name or filename alone is insufficient. Multiple competing bindings remain ambiguous.

Revolut consolidated CSV is recognized by its summary and transaction sections, current-account details, consistent owned IBAN, currency headings and financial-institution metadata. Its original bytes are archived whole against the existing explicit Revolut binding. Currency sections are retained as receipt metadata, including currencies without a recorded account; this does not create accounts, import transactions or assert processed coverage for those currencies. A consolidated file with conflicting owner identities or bindings is rejected.

A stale manual receipt cannot override content. When new deterministic detection corrects an archival association, keep original evidence and history; append a superseding receipt with before/after metadata after backup and revision checks. Account read models use only the latest receipt for each artifact. Never reassign already imported ledger or balance evidence. Detection itself remains read-only.

Keep bounded local parsing, no formula evaluation, session/Origin/CSRF protection, native host key isolation and the existing fixed private pipe commands. No cloud requests, credentials in the container, schema changes or new services.

## AU-05 — Simple bank grouping

One compact “Додати виписку” action, automatic progress and concise result. No account selector, manual date, separate Save or per-account upload buttons. Bank headings group compact aligned account, currency and latest-source-date rows. AU-09 removes receipt disclosures from account rows. Unknown dates and month precision remain honest. Hide the irrelevant reporting period and market ticker on this full-history utility page only. Preserve keyboard access and responsive layout.

Owner follow-up, 2026-10-11: separate Privat ФОП and personal accounts into adjacent scoped bank sections, each with its own acquisition action. Show the last successful acquisition-check time under each provider action, independently of “Дані до”; persist it and retain it through failed/cancelled checks. See SYN-07 in [account integrations](account-integrations.md).

## AU-06 — Correction acceptance

- Wrong caller selection and a previous manual receipt cannot redirect a new upload.
- Automatic save verifies both stored copies; retry is idempotent; unsupported/ambiguous input makes no archive writes.
- Wise/Revolut use previously accepted bindings only; consolidated multi-currency metadata is preserved without inventing accounts or advancing dates.
- Legacy association correction is append-only, backup-gated, revision-guarded and leaves original bytes, ledger, balances and overlay unchanged.
- Browser verifies a dense synthetic account list at desktop/mobile sizes, file selection to automatic save, duplicate, failure/retry, reload, no selector/date fields and no horizontal overflow. Verify the user's reported file read-only locally and verify the deployed stage and restart.

## AU-07 — One statement covering multiple owned accounts

A supported statement may contain several explicit known card/account identities. If every applicable identity and native currency resolves uniquely, return all distinct owned account IDs; several cards on one account still collapse to one ID. Multiple distinct known accounts are a matched result, not an ambiguity. An identity mapping to conflicting accounts, partly unknown personal identities, formulas and unsupported content remain rejected. Existing FOP counterparty filtering remains unchanged.

Archive the entire original file once in SQLCipher and once in repo data. One append-only receipt references all detected accounts, and its upload status appears on each account row. `accountIds` is the canonical set when present; the legacy `accountId` is retained for compatibility. Older single-account receipts continue to read normally. Exact imported evidence may bind multiple accounts. Verify every detected target before writing and require all corresponding imported account evidence to agree. Duplicate detection compares account sets independent of order and preserves one artifact/receipt. Legacy narrower receipts may be superseded with backup and before/after audit, preserving original bytes.

No account selection, new mapping, split source file, extra copies, ledger import, balance changes or source-date advancement. Success feedback confirms the matched bank and that multiple accounts received the statement. Verify fully known multi-account workbooks, same-account multiple cards, partly unknown identity, conflicting mappings, duplicate/reload, both copies, per-account receipt display, unchanged ledger/overlay and real native detection of the reported file without exposing its contents.


## AU-08 — Compact sortable account table (withdrawn)

Owner correction: 2026-10-04. The owner prefers the preceding bank-grouped version. Restore AU-05 exactly, including its one automatic upload action; withdraw this table and its header sorting. Verify grouped desktop/mobile rendering, refresh, upload availability and unchanged financial state on the private stage. The following describes the rejected iteration, not current acceptance.

Original follow-up: 2026-10-04. Replace bank sections with one semantic table: Банк, Рахунок, Валюта, Дані до. Keep the single automatic upload action and secondary receipt disclosure. No extra sort toolbar, cards, counters or manual association controls. Default to bank name ascending, then account name and currency; repeat the bank in each row so other sorts remain unambiguous.

Column headers are keyboard-operable sort buttons. Text starts ascending; date starts newest first; another activation reverses the direction. Sort the whole table in memory without requests or financial writes. Expose the current direction visually and with aria-sort, and retain keyboard focus after sorting. Keep the selected sort through list refresh and successful upload within this page visit. Sorting must not change or clear the selected file or feedback.

Dates use the actual source precision: compare ISO year/month/day strings, truncating month-only evidence to YYYY-MM. Within the same month, month-only evidence sorts before dated evidence ascending (after it descending), without inventing an observed day. Missing dates are last in both date directions. Resolve ties deterministically by bank, name, currency and ID, without mutating the response array. Preserve receipt/source-date distinction, escaping and empty/error states.

Verify text and chronological ordering in both directions, missing/month-only dates, stable ties, non-mutating input, refresh/upload retention and keyboard focus. Render synthetic dense desktop and mobile tables without page overflow; retain automatic upload behavior. Deployment and actual-stage readback/restart must leave financial data unchanged.


## AU-09 — Process uploaded statements and refresh account dates

Owner request: 2026-10-04. Selecting a supported statement now archives both copies, then automatically imports its transaction evidence into the existing ledger through the established adapters/repository. This explicitly supersedes AU-02's archival-only UI scope for newly selected files. Reuse current unique identifier/account bindings, multi-account detection, overlap deduplication and immutable source bytes. Do not invent ownership, silently omit currency sections or create accounts. Existing archive-only files are processed when selected again; deployment itself never starts a backlog import.

Preflight, verified backup, transaction-row processing and verified readback are distinct phases. Show one compact progress bar next to upload feedback, with actual completed/total rows while importing and indeterminate progress for unmeasured phases. Completion requires committed source/evidence readback, preserved report/overlay bytes and an updated workspace revision. Refresh the accounts list after completion; source dates still come only from actual imported evidence. The stage host owns keys/parsing/writes on a separate native SQLCipher connection. Only fixed artifact-ID processing/status commands cross the private pipe; arbitrary SQL/path execution remains forbidden. Concurrent reads remain responsive and web mutations are serialized behind the current job.

One job at a time; repeat selection is idempotent. Keep safe encrypted job metadata in the existing audit journal so reload/restart can show success, failure or interruption honestly. Interrupted or failed jobs are retryable from the archived artifact. Transaction failures roll back ledger writes and keep both source copies. No migration, AI call, provider request, bulk historical reanalysis or replacement of the manually curated report projection. Account-date refresh is implemented independently of that report projection; do not claim reporting refresh when it did not run.

Remove all per-account upload disclosures, filenames, upload times, imported/pending summaries and storage notes, including Revolut. Rows show account, currency and source date only. Temporary processing/error/result feedback belongs once by the upload action. Preserve the approved bank grouping and mobile layout.

Acceptance: new and overlapping synthetic statements update all matched account dates once; repeated files never duplicate ledger entries. Partial/conflicting identity, unsupported processing, backup failure, readback mismatch and concurrent jobs fail safely. Verify real counted progress before commit, honest failure/interruption, retry/reload, read responsiveness, CSRF/session protection, native pipe parity, grouped desktop/mobile UI and private-stage restart. Use synthetic writes for acceptance; do not import a real backlog as deployment verification.

Monobank CSV exports in Ukrainian and English can omit account/card metadata. Parse exact supported headers as UTF-8. Resolve ownership only from existing imported evidence matching timestamp, signed native and operation amounts/currencies, resulting balance and MCC. All matching anchors must identify one existing account and instrument; no anchor or conflicting anchors is a rejection. Filename, provider/currency alone and previous manual choices never establish ownership. Reuse that proven identity for normalization; preserve every original byte. Verify both languages, same-currency accounts, absent/conflicting anchors, overlaps and new rows with synthetic fixtures, plus read-only detection of owner-supplied files.

Wise EUR CSV exports also accept `TransferWise ID` and `Total fees` as the documented alternatives to workbook `ID` and `Total Fees`. Parse bounded UTF-8 CSV as strings so day-first dates and quoted amounts/descriptions are not coerced by a spreadsheet reader. Accept optional three-digit fractional seconds while retaining the exact timestamp in source metadata and canonical second precision for compatibility with previously imported workbook evidence. Original bytes, row provenance, provider-reference deduplication and the existing explicit account binding remain required. Reject malformed CSV, duplicate canonical headers, invalid dates/currencies and missing required columns. Verify newest-first running balances, legacy workbook overlap, exact archival, duplicate retry and account balance readback; CSV support itself does not authorize broad report reanalysis.

Erste George CSV is a separate versioned format from the legacy Croatian balance-bearing export. Accept bounded UTF-8 or BOM-marked UTF-16 comma-delimited exports with explicit Own IBAN, Booking Date, signed Amount, Currency, Partner Name, Text and Reference columns. Bind every owned HR IBAN uniquely to an existing EUR Erste account; reject missing/mixed currency, malformed identities, duplicate/unknown headers and unsupported values. Normalize source-proven day dates, signed amounts, descriptions and references; retain original bytes and physical row provenance. Existing provider-reference conflict/deduplication remains authoritative. George exports do not contain balances: never infer a running/current balance or replace previous balance observations. Readback must prove all accepted rows, preserved report/overlay/balances and idempotent retry before reporting completion.

George `erste-george@2` accepts an empty Reference value when the bank supplies none; the column remains mandatory. Retain the absence instead of inventing a reference. Before importing a reference-free observation, reject competing same-account/date/amount/currency observations in the file or multiple existing canonical matches. Existing unique observation matching remains the fallback. A current explicitly selected export previously processed with `erste-george@1` may be processed once with v2 only if its sole rejected-row reason is `ERSTE_REFERENCE_REQUIRED`, it has no unresolved rows and every row now normalizes successfully. Preserve the original artifact bytes and prior batch/source/evidence, append the new batch and parser-upgrade audit, verify the backup and read back all rows. Successful previous imports and exact v2 retries remain no-ops; deployment never processes a backlog.

## AU-10 — Bank cards

Owner request: 2026-10-12 («нормальний дизайн»). The owner chose variant A of a mockup on invented data. This supersedes the AU-05 presentation and the SYN-05 sentence «Keep existing account layout». Grouping, order, Privat scopes, rows, dates, controls, states, texts and every data boundary stay as they are.

- **Title row:** «Виписки», the list refresh icon and the filled «Додати виписку» action. The «Рахунок визначиться автоматично» hint moves into the action's title and accessible description. Upload progress, result and retry take one full-width line under the title row, only while there is something to show.
- **Cards:** each bank group, including the adjacent «ПриватБанк» ФОП and Особисті sections, is a white hairline card (UIP-02 tokens: radius 12, no shadow). The heading holds the bank name with its scope tag in the `h2`. Under the name sits the provider status text (errors in red) and «Перевірено 11 жов 2090, 07:38», shown only when a successful check is recorded; «Перевірено: —» goes. The provider actions sit at the right of the heading. A thin progress bar runs under the heading while a provider job is active.
- **Rows:** account name on one line (ellipsis, full name in the title); a wallet address `0x` + 40 hex digits reads `0x1234…5678`, with the full address in the title. Currency and the source date keep their AU-05/AU-09 meaning and titles.
- **Removed:** the «Банк / рахунок · Дані до» column line. Nothing is added: no counters, summaries, badges or explanations.
- **Layout:** two balanced columns when the content is at least ≈840 px wide, one column below; a card never splits between columns. The page uses the standard canvas. Keyboard order follows the cards; actions keep their labels and focus rings.

Acceptance: synthetic desktop (1440, 1100) and phone (390) renders with every provider state (waiting, running with counted progress, failed with an earlier check, complete, never checked, file, connect) without page overflow or console errors; source tests for the shortened address, the conditional check line, the scope tag and the moved hint; the controller keeps one automatic upload, retry and refresh. Stage release with masked counts, restart and unchanged workspace revision.
