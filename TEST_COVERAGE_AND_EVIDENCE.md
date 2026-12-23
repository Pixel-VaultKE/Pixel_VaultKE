# TEST_COVERAGE_AND_EVIDENCE
| Layer | Exists | Executed here | Result |
|---|---|---|---|
| Static | node --check, tools/check-ids.js (11 pages vs main) | yes | pass |
| Unit/mock | tests/comms.test.js (17), comms-api-attack (14), track-api (6) = **37** | yes | 37/37 pass |
| Browser (mocked backend) | ad-hoc Playwright scripts for index, customer journey, track, worker nav, communications, control, receipt, product | yes, scripts in sandbox `/tmp` (**not in repo**) | pass; scripts must be committed to `tests/browser/` |
| Emulator | tests/rules/firestore-rules.test.js (12), tenant-boundary.test.js (260 lines) | **NO** | unknown |
| API integration vs real Firebase | none | no | – |
| Migration dry-run, backup restore | none | no | – |
| Performance, accessibility | none | no | – |
| Staging / production | none | no | – |
**Coverage gaps (by risk):** createOrder (no tests at all), payments, stock changes, worker/admin rule matrix, tenant isolation, idempotency.
**Ground truth on mocks:** the 37 tests prove logic and HTTP-layer authorization with a stubbed Firebase. They do **not** prove Firestore rules or real Firebase behaviour.
