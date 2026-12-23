# REMOVE_REPLACE_REFACTOR_PRESERVE
Audited commit `a77936a` + branch `pixel-hub-2027`. Tags: [S] static · [U] unit/mock · [B] browser(mock) · [E] emulator · [L] live. No [E]/[L] evidence exists.
## A. REMOVE (files only; never data) — after owner confirmation
| Item | Why safe | Depends on it |
|---|---|---|
| `index (2).html`, `app (3).js`, `README (1).md`, `vercel (1).json`, ` (1).gitignore` | upload-name duplicates; contents carried into index.html / vercel.json / .gitignore | nothing |
| `firebase-config.js` | only imported by `app (3).js`; points at the wrong project | nothing |
| `@vercel/speed-insights`, `jest` in package.json | unused (static snippet; tests use node:test). **Requires regenerating package-lock.json** | nothing found [S] |
| `index.js` callable `createOrder` | no caller; a second, divergent order path | none |
## B. REPLACE
| Component | Replacement | Cutover |
|---|---|---|
| Browser-incremented receipt/order counters (customer.html:1085, rules 240-248) | server-assigned receipt numbers inside api/createOrder (transaction) | ship server numbering, accept legacy format, then deny client counter writes |
| Public reads of `orders` | api/trackOrder (done) then staff-only rules | deploy order in DEPLOYMENT.md §5 |
| Unsigned Cloudinary uploads | signed uploads via a small api/uploadSign | create signed preset, then disable unsigned |
| Cloud Functions with no deploy config | either add `functions/` + firebase.json block, or port the 4 live callables to /api | owner decision: are they deployed somewhere? |
## C. REFACTOR
admin.html (5970 lines) and worker.html: extract shared JS (status maps, phone normaliser, money formatters), move privileged writes (stock, payments, role changes) behind /api with audit logging. createOrder.js: add idempotency key, derive phoneKey from phone, server receipt number. Rules: worker self-update deny-list → allow-list.
## D. PRESERVE (never modify or migrate without a plan)
Every Firestore collection and document; orders, receiptNumbers, artwork URLs, payment fields (`amountPaid`), settings/loyaltyConfig, QR URLs (`customer.html?source=…`), `/track.html`, ids in HTML that JS depends on, createBusiness.js, assignUserToBusiness.js, tenant-boundary.test.js, mother-engine.zip.
## E. MAINTAIN
api/createOrder.js pricing logic, movements/events append-only rules, shared.js, ownerLog, the Communications Centre (dry-run default), vercel.json, firestore.indexes.json.
