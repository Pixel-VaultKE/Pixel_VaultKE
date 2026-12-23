# EXECUTIVE_DECISION_REPORT
## Your final question, answered
**Is the foundation salvageable? Yes.** Order pricing and loyalty are recomputed server-side, stock movements and events are append-only, the rules already separate staff/admin/owner, and the Admin-SDK order endpoint guards its Firebase project. That is a sound spine.

**Remove (files, not data):** the five upload-name duplicates, `firebase-config.js` + `app (3).js`, the dead `createOrder` callable in `index.js`, unused `@vercel/speed-insights` and `jest` packages.
**Rebuild:** client-side receipt/order counters; public order reads; unsigned uploads; the four Cloud Functions' deployment; admin.html's browser-side privileged writes (in stages, never a blind rewrite).
**Maintain:** `api/createOrder.js` pricing, movements/events rules, `shared.js`, `ownerLog`, vercel.json, indexes, the new tracking and comms endpoints.
**Never touch without a plan:** any Firestore document, order/receipt numbers, `amountPaid`, QR URLs, `createBusiness.js`, `assignUserToBusiness.js`, `tenant-boundary.test.js`, `mother-engine.zip`.

## Where your assumptions don't survive the evidence
1. **"Mother Engine tenant structure"** — real only in rules and scripts; **zero pages use it**. It is premature. Don't build on it yet, don't call it multi-tenant.
2. **The 17-collection model** — 11 collections already exist under working names. Rename/migrate = risk without benefit. Add only `payments`, `auditLogs`, `idempotencyKeys`.
3. **The folder tree** — breaks printed QR codes and shared links. Keep flat; add rewrites if wanted.
4. **"Payment processing and reconciliation"** — there is **no payment system** to reconcile: M-PESA is manual, `amountPaid` is a typed number. That is the biggest operational gap, bigger than any UI.
5. **Project identity** — `firebase deploy` currently targets leyke-495c7 while the app lives in elite-customs-os. One careless deploy writes rules/indexes to the wrong project.

## Top risks today (all [S] unless stated)
CRITICAL: public order reads · worker/trial-admin self-escalation. HIGH: loyalty spoof via client `phoneKey` · no idempotency · client-assigned receipt numbers · unsigned uploads · no payment ledger. XSS: fixed [U].

## Not established
Anything about live data, deployed rules, indexes, real traffic, real counts, whether the Cloud Functions are deployed elsewhere. **Stage 2 is blocked on credentials.** Per your instruction I stopped here and made no structural changes.
