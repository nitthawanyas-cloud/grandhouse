# Focused owner leftover cancellation release

Based on production v142 (bc233a236f1c2d135fe69481db84194b2b850125). Review candidates v143–147 remain saved and are intentionally excluded from this narrow release. No runtime flags or database schema changes.

Owner-only button previews current counts for fixed business date 2026-11-18. GET is read-only; POST requires explicit confirmation and exact main source version. A concurrent write rejects the request, so owner must review again. No changes on deployment/login. No automatic migration/reset.

On confirmation, active leftover items, legacy branch-made rows and production for this date are archived within each branch daily record with actor/time/reason, then removed from active analysis. Missing/cancelled does not mean confirmed zero. Other dates, orders, inventory, finance and formulas stay unchanged. Shared transaction creates a pre-change main snapshot before CAS update. Repeated cancellation of empty reports is inert. Ordinary saves cannot erase cancellation archives. Branch users only receive their own scoped daily history.

Validation: 158 tests passed (production baseline plus five targeted test cases); portal scripts compile. Uploaded backup sourceVersion5157 round-trip restored in isolated SQLite with exact equality and integrity_check ok. Rehearsal with that backup affected 53 leftover items, 2 branch-made rows, zero production entries in 5 branches; all other top-level data and dates remained equal. No actual production rows were changed by testing.

Limits: browser/device interaction QA unavailable; no claim of full cash/finance restoration (ordering export excludes them). Actual counts at confirmation may differ from uploaded snapshot; server requires new preview if any main data changed. This feature is cancellation with retained history, not permanent deletion. Earlier autosave/mobile and visual review releases remain pending.

Stale ordinary saves cannot resurrect byte-identical cancelled leftover or branch-made entries; corrected input remains allowed.
