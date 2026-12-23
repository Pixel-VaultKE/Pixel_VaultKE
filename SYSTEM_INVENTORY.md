# SYSTEM_INVENTORY
Audited commit: `a77936a` (main) plus working branch `pixel-hub-2027` (2b09bde). Evidence tags: **[S]** static/code reading · **[U]** unit/mock test · **[B]** browser test, mocked backend · **[E]** emulator · **[L]** live. **No [E] or [L] evidence exists for anything below.**

## Pages (client, static, Firebase compat SDK via `shared.js`, project **elite-customs-os**)
| File | Lines | Status | Decision |
|---|---|---|---|
| admin.html | 5970 | ACTIVE, monolith: orders, money, inventory, team, customers, quotes, settings; most privileged browser writes | REFACTOR (split by section, move privileged writes server-side) |
| worker.html | 2124 | ACTIVE: sales, stock, tasks, expenses | REFACTOR |
| customer.html | 1272 | ACTIVE: shop, cart, checkout via `/api/createOrder` | MAINTAIN (client counters + loyalty hooks need server move) |
| index, track, receipt, product, control, communications, customers, apply, applications, uploader | 16-355 | ACTIVE (index/track/customer public) | MAINTAIN |
| batch2-pricing-tool, order-qr-counter-card | 46-147 | ACTIVE internal tools; QR URLs must not change | PRESERVE |
| index (2).html | – | DUPLICATE upload artefact | REMOVE (not referenced) |

## Server
| File | Purpose | Status |
|---|---|---|
| api/createOrder.js | Order creation, server-side pricing + loyalty, Admin SDK | ACTIVE, PRESERVE; add idempotency + server receipt numbers (needs sign-off) |
| api/trackOrder.js | Public order lookup, allow-listed (new) | ACTIVE |
| api/comms.js, api/comms-webhook.js, lib/comms-* | Communications Centre (new) | ACTIVE |
| index.js | 5 Firebase callable functions: createOrder, reviewApplication, setUploaderStatus, reviewSubmission, submitPicture | PARTIAL: `createOrder` callable has **no caller** (dead duplicate of api/createOrder.js); no `functions/` dir, no functions block in firebase.json, `firebase-functions` not in package.json → **no deploy path in repo** |
| createBusiness.js, assignUserToBusiness.js, tenant-boundary.test.js | Mother Engine tenant tooling | UNUSED by any page; PRESERVE untouched |
| shared.js, ids.js | Firebase init + helpers; ids | ACTIVE |
| app (3).js, firebase-config.js | ES-module Firebase init for **leyke-495c7**; firebase-config.js imported only by app (3).js | ABANDONED; REMOVE both (only after owner confirms nothing deploys them) |
| speed-insights.js | Vercel Speed Insights loader | ACTIVE (fixed) |

## Config
firebase.json + .firebaserc → **leyke-495c7** (deploy target) · shared.js → **elite-customs-os** (what pages use) · vercel.json (new correct name) · firestore.indexes.json (was empty).
## Dependencies
dependencies: firebase-admin ^12.7.0 (USED), @vercel/speed-insights ^2.1.1 (**UNUSED** now; it was the cause of the module-specifier error). devDependencies: @firebase/rules-unit-testing, jest (tests actually use node:test; jest UNUSED). `firebase-functions` required by index.js but undeclared. engines node "26.x" **unverified on Vercel**.
## External integrations found
Firebase Auth/Firestore, Cloudinary (unsigned uploads, client-side), Vercel, WhatsApp links, M-PESA till (manual; **no Daraja/API integration exists**), Africa's Talking (new, dry-run only).
## Tests
tenant-boundary.test.js (emulator, rules; never run here), tests/* (37 unit/mock). `test:api` previously pointed at a non-existent file.
