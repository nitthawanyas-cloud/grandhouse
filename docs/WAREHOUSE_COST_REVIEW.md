# Warehouse priority correction — review only

The authoritative product department/warehouse now overrides procurement source in both browser and server itemWarehouse. Central warehouse items sourced from Grands are cost-bearing and stock-controlled; Grands warehouse items remain quantity-only. Market procurement keeps its existing stock exemption. Missing-department legacy records keep their fallback until reviewed.

167 tests pass, including browser/server warehouse matrix and new shipment deduction of 3 from 10 to 7 for central stock sourced from Grands. Existing shipment records are immutable and are not replayed or repriced. No schema change or production data write performed.

High risk: newly shipped central items previously treated as Grands may now require a stock link/count and reduce stock. Existing incorrectly excluded shipment unit costs are not reconstructed. Daily request reports use current assignment and may regroup items without altering stored quantities. No production impact totals calculated.

Do not deploy until a complete current business backup and restoration rehearsal, plus branch-level impact comparison, are available. Prior tested backup did not cover cash/finance. Saved for review only under the user's production safety requirements.
