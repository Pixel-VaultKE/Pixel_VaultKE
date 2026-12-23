# COLLECTION_SCHEMA_CATALOGUE
Audited commit: `a77936a` (main) plus working branch `pixel-hub-2027` (2b09bde). Evidence tags: **[S]** static/code reading · **[U]** unit/mock test · **[B]** browser test, mocked backend · **[E]** emulator · **[L]** live. **No [E] or [L] evidence exists for anything below.**
**LIVE_FIRESTORE_AUDIT is not possible: no read-only credentials were provided or available.** This catalogue is reconstructed from code and rules. Existence, counts, ID patterns and legacy shapes are **UNKNOWN [L]**. Run the read-only script described in LIVE_FIRESTORE_AUDIT.md to fill them in. No customer data appears here.

| Collection | Declared in rules | Code refs | Written by (browser unless noted) | Public read? | Notes |
|---|---|---|---|---|---|
| orders | yes | 35 | server api/createOrder; staff pages update | **yes (get; list ≤20)** | fields incl. customerName, phone, phoneKey, items[], total, amountPaid, receiptNumber, productionStatus, artworkUrl, createdAt |
| products | yes | 23 | admin/worker (staff) | yes | retailPrice, wholesalePrice, category, imageUrl |
| inventory | yes | 22 | admin/worker/customer pages | **yes** | public stock levels |
| movements | yes | 4 | staff, create-only (update/delete false) | no | good: append-only |
| sales | yes | 8 | worker/admin | no | POS-style worker sales |
| expenses | yes | 6 | worker/admin | no | |
| workers | yes | 17 | admin/owner; self-update | self/admin | role, archived, active, trialAdmin |
| settings | yes | 14 | admin | loyaltyConfig, customOptionsConfig only | |
| counters | yes | 4 | **anonymous client** | **yes** | orderCounter_YYYY, quoteCounter_YYYY, legacy orderCounter |
| tasks, tips, quotes, events, gallery, reviews, issueReports, dailyReports, pendingNotes, ownerLog | yes | 3-7 | staff/admin; reviews public-create | reviews approved only | ownerLog+events are the only audit trail |
| uploadApplications, uploaders, submissions | yes | 5-7 | applicants / callable functions | no | |
| earningsLedger | **no rule** | 1 | – | – | referenced but undeclared → denied to clients |
| businesses/{id}, /workers, /products, platformOperators | yes | **0 in any page** | createBusiness.js scripts only | – | Mother Engine; not wired to the product |
| comms* (new) | none (deny-by-default) | api only | Admin SDK | no | commsContacts/Campaigns/Messages/Settings |

**Missing entirely [S]:** payments ledger (money is a number field `amountPaid` on the order), idempotencyKeys, customers collection (customers are derived from orders), receipts collection (receiptNumber is a string from a client-incremented counter), full audit log.
