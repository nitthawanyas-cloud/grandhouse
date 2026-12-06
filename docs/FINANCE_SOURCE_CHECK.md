# Allocation discrepancy inspection

Read-only reconciliation assistance on allocation cards. Shows exact overage in satang, source lots (including imported references), existing active allocation usage and remaining balance. Dialog fetches authenticated cash ledger GET for selected branch/month and compares approved records for the selected 1–10/11–20/21–end round. Pending days are identified; imported scope warning explains that closing edits do not overwrite imported lots. A validated central-only deep link opens the appropriate branch/month ledger in a new tab so the allocation form remains intact.

No amount overrides, adjustments, new ledger movements, or database writes. Existing limits and authorization remain. 162 tests passed including inline script compilation; diff check passed. No assertion that screenshot balance has been reconciled or corrected in production; actual records require review. Browser/device interaction not certified.
