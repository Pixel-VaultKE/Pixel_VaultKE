# IMPLEMENTATION_ROADMAP (ordered by severity × business impact; each step ends with evidence)
| # | Step | Gate / evidence | Needs |
|---|---|---|---|
| 0 | Run read-only live audit script; export deployed rules + indexes; Firestore backup | LIVE_FIRESTORE_AUDIT filled | you (credentials/console) |
| 1 | Emulator run of tests/rules against current rules (expect attacks to succeed) then proposed rules (expect fail) | [E] output saved | laptop/Termux + Java |
| 2 | Deploy to Vercel Preview: trackOrder, XSS fixes, comms (dry-run) | Preview checks | Preview URL |
| 3 | Publish rules fixes #1-#3 (orders, workers self-update, counters) | [E] green, then production smoke | your approval |
| 4 | createOrder: derive phoneKey from phone; idempotency key; server receipt numbers; tests | [U]+[E]+Preview | your approval (payment path) |
| 5 | `.firebaserc` aliases + deploy guard | deploy dry-run | approval |
| 6 | Add `payments` + `auditLogs` + `idempotencyKeys`; move stock/payment/role writes to /api | [E] + Preview | approval |
| 7 | Signed Cloudinary uploads | Preview upload test | Cloudinary access |
| 8 | Decide Cloud Functions (deploy or port) | callable smoke | owner decision |
| 9 | Split admin.html; real admin sections | browser tests in repo | after 4-6 |
| 10 | M-PESA Daraja callback + reconciliation | staging with sandbox | Safaricom credentials |
| 11 | Mother Engine wiring only after 0-9 stable | tenant tests [E] | later |
