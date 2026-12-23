# TARGET_ARCHITECTURE
**Principle: modular monolith on what exists. No new services, no new database.**
```
LEYKE (domain leyke.co.ke, Vercel) ─ one Vercel project, one Firebase project per app via explicit config
  └ Pixel Hub app (this repo) → Firebase elite-customs-os
       Browser (static HTML) ──read-mostly──> Firestore (rules deny-by-default, staff-gated)
       Browser ──every mutation that touches money/stock/roles/customers──> /api/* (Admin SDK)
       /api/*  → lib/ (auth, permissions, pricing, validation, audit, idempotency) → Firestore
  └ Mother Engine (businesses/*, platformOperators) → dormant until Pixel Hub is stable
```
## Decisions that differ from your sketch (with reasons)
1. **Keep the flat folder layout.** Moving to `public/ admin/ worker/ customer/` changes URLs: QR codes print `customer.html?source=…`, `track.html` is shared with customers, admin bookmarks. If you want folders later, add `vercel.json` rewrites; don't move files now. [S]
2. **Do not add a `customer/` account area yet.** Customers have no identity; tracking by phone/receipt works. Accounts need an auth decision (phone OTP) and cost (SMS). Not evidence-driven today.
3. **`api/` grouped modules (`payments/ inventory/ …`) only when they exist.** Today: createOrder, trackOrder, comms. Vercel Hobby caps functions (12); group actions behind few endpoints like `/api/comms`.
4. **Explicit project config:** add aliases in `.firebaserc` `{ "pixelhub": "elite-customs-os", "leyke": "leyke-495c7" }`, default `pixelhub`; CI refuses deploy if alias ≠ expected. (Config change: needs your approval.)
## Interfaces
Auth: Firebase ID tokens verified server-side with revocation check. AuthZ: role from `workers/{uid}` read server-side (`lib/permissions.js`, to extract from api/comms). DB: Admin SDK only for server paths; client rules for staff reads. Payments: manual today; Daraja callback endpoint + `payments` ledger when approved. Messaging: Africa's Talking behind `lib/comms-core.sendSms`. Background: Vercel Cron → /api endpoints (e.g. nightly reconciliation). Audit: `lib/audit.js` appends to `auditLogs` inside the same transaction as the change.
## Pipeline (as you specified)
branch → static checks (`node --check`, `tools/check-ids.js`) → `npm run test:api` → **emulator** rules tests → Vercel Preview → integration checks → owner approval → production → health checks (`/control.html` system health, Vercel logs).
