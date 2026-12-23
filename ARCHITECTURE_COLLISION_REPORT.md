# ARCHITECTURE_COLLISION_REPORT
Audited commit `a77936a` + branch `pixel-hub-2027`. Tags: [S] static · [U] unit/mock · [B] browser(mock) · [E] emulator · [L] live. No [E]/[L] evidence exists.
**Does the repo enforce tenant isolation? No — it documents an intended pattern.** Evidence:
1. Tenant-scoped rules exist for exactly three paths: `businesses/{id}`, `businesses/{id}/workers`, `businesses/{id}/products` (rules 49-115), plus `platformOperators`. [S]
2. Every money/customer collection (orders, inventory, sales, expenses, movements, tasks, quotes, tips, settings, reviews…) is **root-level and single-tenant**, and rules 112+ are labelled "EXISTING SINGLE-TENANT COLLECTIONS". A staff member of *any* business would pass `isStaff()` on all of them. [S]
3. **No page, API or function reads or writes `businesses/*`** (grep: 0 references in client code). Only createBusiness.js/assignUserToBusiness.js and tenant-boundary.test.js touch it. [S]
4. Identity is split three ways: `workers/{uid}` role (Pixel Hub), custom claims via `hasBusinessClaim` (Mother Engine), `uploaders`/`uploadApplications` (a separate account type). Customers have **no identity at all** (phone number only). [S]
5. Firebase project collision: pages use **elite-customs-os**; `.firebaserc`/firebase.json/firebase-config.js point to **leyke-495c7**. `firebase deploy` with defaults would publish rules/indexes to the **wrong project**. api/createOrder.js already guards the service-account project; deploy config does not. [S]
**Verdict:** Mother Engine tenancy is **premature**. Safe to leave dormant and untouched; unsafe to market as multi-tenant. Not tested at [E] (tenant-boundary.test.js has not been run here).
