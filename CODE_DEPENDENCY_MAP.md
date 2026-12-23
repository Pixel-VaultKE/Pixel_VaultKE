# CODE_DEPENDENCY_MAP
Audited commit `a77936a` + branch `pixel-hub-2027`. Tags: [S] static · [U] unit/mock · [B] browser(mock) · [E] emulator · [L] live. No [E]/[L] evidence exists.
```
Browser pages ──shared.js (Firebase init: elite-customs-os, auth, db, escapeHtml, safeUrl)
  customer.html ─fetch→ /api/createOrder ─(Admin SDK)→ orders, products(read), settings/loyaltyConfig(read), counters?
  customer.html ─fetch→ /api/trackOrder (loyalty count)        track.html ─fetch→ /api/trackOrder
  customer/worker/admin ─direct Firestore→ inventory, products, sales, expenses, movements, tasks, tips, quotes, settings, events, reviews, gallery, counters
  customer.html ─direct→ counters (client-side receipt number)    admin.html ─direct→ counters (quoteCounter)
  admin/applications/uploader ─httpsCallable→ index.js: reviewApplication, setUploaderStatus, submitPicture  (no deploy path in repo)
  communications/control ─fetch+ID token→ /api/comms ─→ lib/comms-service → commsContacts/Campaigns/Messages/Settings (Admin SDK only)
  Africa's Talking ─callback→ /api/comms-webhook (secret in URL)
index.js:createOrder (callable)  ←— NO CALLERS (dead duplicate of api/createOrder.js)
app (3).js → firebase-config.js (leyke-495c7)  ←— NO CONSUMERS
createBusiness.js / assignUserToBusiness.js → businesses/*, platformOperators/*  ←— NO PAGE USES THEM
```
**Duplicated business logic [S]:** order creation (api/createOrder.js vs index.js callable); phone normalisation (shared.js normalizePhone, lib/comms-core phoneKey, createOrder phoneKey, per-page copies); receipt numbering (client counter in customer.html, quote counter in admin.html); status/label maps repeated in admin/worker/track.
**Browser-side privileged operations [S]:** inventory create/update/delete, product writes, stock movements, sales and expense creation, task assignment, settings writes — all gated only by Firestore rules (no server validation, no audit trail beyond ownerLog/events).
**Secrets:** no private keys found in the repo [S]; Firebase web keys in shared.js/firebase-config.js are public by design.
