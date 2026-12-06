# Optional allocation cancellation reason

Single and batch finance cancellation now accept missing, blank or whitespace-only reason and store an empty string. UI labels reason optional and removes required. Maximum 500 characters remains enforced. Actor, cancellation timestamp, original uses/recipients, source references, status, finance pre-edit snapshots and API audit/CAS controls unchanged. Repeated single cancellation remains rejected; repeated batch request remains idempotent. No existing monetary data was mutated during development.

Validation: 164 tests passed, including two targeted cases for exact refund amount, immutable source ledger, audit retention, permissions/locks, length limit and no double refund. Build and diff checks passed. No actual cancellation performed or device interaction certified.
