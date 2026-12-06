# Branch leftover categories — review only

Changes: finished-goods categories Food/Dessert/Fruit/Salad from product metadata; phone category buttons and stacked inputs; per-item confirmation; historical save returns to today without deleting history. Existing local-production workflow retained. No schema or cost/stock formula changes.

Concurrent saves continue using existing server version CAS. Client three-way merge can combine newly created daily report objects and independent product records. Daily updatedAt merges by max; conflicting same-product quantities reject. 169 tests passed, including two-device first-day creation with distinct category items and same-product conflict. No real production data written. No real iPhone/Android/LINE-switch QA.

Requires current full business backup and isolated restore rehearsal before production rollout, per user's instructions. Earlier backup verification did not cover cash/finance. No claim of complete autosave or device validation. Cost correction v161 is excluded.

## Rollout authorization and protection
User explicitly requested proceeding. Verified existing commitOrderState stores full pre-write main document in state-version-backup inside the same atomic transaction as CAS update. Added isolated SQLite restore/integrity test for leftover changes: exact prior body/version preserved; live fixture remains new state. 170 tests pass. This is a simulated recovery rehearsal, not an export or full recovery of the production database. No production balances changed during preparation. Cash/finance are separate documents and this update does not write them. Proceed with the scoped branch leftover release; cost v161 stays excluded.
