# Captured cross-chain transfer evidence

This increment extends CRY-01 and the existing WAV-23 graph partition. It imports explicitly authorized, captured public evidence; page reads remain offline and read-only.

## Behavior and invariants

- CTF-01: Preserve exact successful Ethereum token debit and NEAR native receipt observations with chain, account, native integer quantity, decimals, timestamp, block, transaction/receipt identity and SHA-256 source references. A captured owner-confirmed route connects observations; it is not a guessed exchange execution.
- CTF-02: An existing NEAR receipt is reused by receipt identity. When settlement arrives at a transit address before forwarding, capture that receipt too; its real remainder stays in its native FIFO queue, and a later forwarding can carry shares of several swaps. Forwarding debit and credit reference the same successful receipt; transaction gas is consumed once. Exact RPC precision supersedes rounded export precision in the transfer projection, while the original exported event remains unchanged. Receipt and transaction layers never create duplicate principal. Staking, wrapped and native NEAR remain one position.
- CTF-03: Transfer evidence is independent of wallet NAV snapshots. Do not add holdings, salaries or synthetic deposits. A successful debit from an existing crypto position establishes spendable principal for that operation only; prior acquisition remains outside captured coverage and is not new income or an unexplained FIFO deficit.
- CTF-04: Use the existing date-specific NEAR/USDT and EUR/USDT market evidence for analytical EUR values. Keep exact native units. A missing quote remains null. Differences between analytical valuations do not establish realized fees or loss. Retain observed network fee evidence separately.
- CTF-05: Imports preview first, verify source hashes and identity, create and restore-check a nonempty encrypted backup, guard the workspace revision, persist source bytes and observations in SQLCipher, read every affected observation back, and produce an empty idempotent rerun. Preserve source exports, bank records, saved NAV and workspace edits. Report refresh and reconciliation retain captured crypto transfers when the replacement report omits that optional field; omission must not erase imported evidence.
- CTF-06: The existing funding graph receives the linked Ethereum-to-NEAR route, optionally through its named intermediary. Reads leave database bytes unchanged. No frontend change, network-on-read, signing, transaction submission or additional integration is authorized by this specification.

## Known-bank counterpart without a source statement

WAV-27: An exact-ID owner/statement-confirmed receipt may name an existing counterparty account or an evidenced provider and business/personal scope. When the specific account is unavailable, use a scoped presentation boundary with no balance or invented ledger row. Its visible edge starts at that account rather than a generic opening root. Validate that account identity; do not create an absent debit, missing salary, amount, or date. Preserve the original FIFO opening-origin classification and document gap. This distinguishes known origin from unavailable evidence and avoids confusing business and personal accounts at one bank.

## Verification

Synthetic tests cover chain status and identity, source precision, duplicate observations, mismatched paired sides, existing receipt reuse, staking exclusion, absent prices, unchanged NAV, bounded existing-position principal, one route per swap and known scoped bank origin. Encrypted persistence tests verify that report refresh and reconciliation preserve captured transfers and owner edits, leave bank evidence unchanged, and are idempotent. Protected real acceptance includes source hashing, itemized preview/readback, conservation, idempotence, read-only API and stage funding-graph verification.

## Display ownership

The visual session owns Sankey implementation. Preserve the three modern graphs, page exclusions, merged institution nodes and existing layout. Coordinate release windows and do not edit the checkout during another deployment.
