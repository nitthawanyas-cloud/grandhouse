# Grand House structured storage

The existing D1 `DB` binding remains the single source of truth. Migration 0002 adds indexed entity tables; it contains no backfill and does not change financial records or business formulas.

## Data layout

- Branches and products have separate rows.
- Orders, order items, shipments, shipment items and order logs have separate rows.
- Stock items, product-to-stock links and stock movements have separate rows.
- Leftover reports and their item quantities have separate rows.
- Branch transfers, office returns and special requests have separate rows.
- Other root fields retain their original JSON in individual state-field rows.

The main document becomes a manifest containing an active epoch and collection layout. Original property ordering, optional fields, unknown data, historical costs, soft-deleted orders and original business identifiers are preserved. Typed columns expose branch, date, product, stock, quantity and historical unit cost for further reporting. Per-record JSON retains fields that have no dedicated column.

`structuredDatabase` is the compatibility boundary: all existing authorization and business rules receive the same full state shape. The default report reads still reconstruct the full state; this release does not claim paginated reads. Main writes update only changed entity rows, their parent layouts when necessary, and the manifest in one CAS-protected transaction. The existing daily checkpoint and change journal remain atomic. A journal failure rolls back entity changes too.

New clients upload versioned deltas. Stale clients can still upload full state. A version conflict fetches the new state, performs the existing three-way merge, and recomputes the delta. Server-side authorization and business validation run after applying the delta. A successful response still includes canonical state, preserving existing client reconciliation and draft recovery.

## Activation and recovery

An authorized administrator uses Settings → storage → structure, or the owner-only Site tool `normalize_main_structure`. The owner maintenance tool `compact_verified_backups` also verifies and initializes the relational structure before compacting legacy snapshots; its response includes the normalization receipt. Read-only tools never migrate data.

1. Read the latest main state and version.
2. Create a gzip/SHA-256 verified full checkpoint in the same database; decode and recheck the stored copy.
3. Test an exact split/join roundtrip before writing entities.
4. Stage an isolated epoch, with writes conditional on the original main version.
5. Read staged rows and verify the full reconstructed state SHA-256.
6. Activate with a main-document compare-and-swap. A concurrent live save cancels activation; staged entity rows are removed, while the verified checkpoint stays available.
7. Save a migration receipt and actor audit. Retain the original checkpoint.

Do not overwrite a live database from a checkpoint without reconciling newer writes. Isolated restore checks cover exact JSON, SQLite integrity, costs, stock and leftovers before any activation. This operation never purges orders or sends LINE messages.

Normalization reduces write size and enables indexed reporting. Extra rows and indexes consume storage; it does not promise that the physical database file shrinks. The storage page distinguishes logical state bytes from stored main-manifest bytes and reports provider-measured database bytes.

## Verification, 6 December 2026

274 automated tests passed, including migration, concurrent-write cancellation, rollback, stale CAS, atomic journaling, guarded monthly archive, restore, verified purge, deltas and malicious path rejection.

An actual backup was restored into an isolated SQLite database: 145 orders, 833 products, 59 marked-deleted orders, 6,531 order items and 4,303 shipment items. Exact JSON roundtrip and SHA-256 matched; costs, inventory and leftovers stayed identical. A note-only delta was 100 bytes versus a 5,297,279-byte full state request. These are isolated measurements, not claims of production migration completion.

## Production activation

Published version 311 and activated on 6 December 2026. The verified pre-migration source version was 8611 and the activated version was 8612. All 154 requisitions and 834 products were retained. Reconstructed logical state remained exactly 5,555,785 bytes; the stored main manifest was 10,381 bytes. The 59 marked-deleted requisitions and their report dependencies, plus monthly counts, matched before and after. The complete checkpoint remains in the original database. No business data was purged.

Normalization itself increased allocated database bytes from 9,680,195,584 to 9,691,557,888 due to entity rows and indexes. Verified compression of three older snapshots then reduced allocated bytes to 9,685,360,640. These values describe this migration operation and are not a claim that normalization increases the provider quota.

## Browser draft storage

Pending and form drafts use `grand-house-local-delta-v1`. Root arrays with unique IDs persist only changed entities, plus ordering IDs; other changed root fields keep before/after values. Recovery reconstructs base and local views against the current server state, then uses the existing three-way merge. New remote records and conflicts remain protected. This is separate from API deltas and server storage.

Legacy pending, recovery and form copies are compacted in place only after an exact roundtrip; failed replacements retain the original. The implementation never clears unrelated browser storage and never acknowledges a failed server save as successful. Existing raw legacy recovery files remain readable. A real 145-order backup draft used 15,815,394 UTF-16 bytes before compaction versus 60,480 bytes after, with exact restore. Production records were not modified by that test.
