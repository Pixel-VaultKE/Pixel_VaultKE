# Source handover status (honest)
**Verified locally:** every local src/href/url()/require/import and every `/api/*` call resolves (tools/check-completeness.js, 169 refs) EXCEPT 5, all explained:
- `createBusiness.js`, `assignUserToBusiness.js` need `./lib/firebaseAdmin`, `./lib/ids`; these exist only inside `mother-engine.zip` at `mother-engine/scripts/lib/`. They are Mother Engine CLI scripts, not part of the website runtime. Not moved (preserve-untouched rule).
- `index (2).html` loads `app.js` that does not exist (the upload copy is `app (3).js`). Duplicate, classified REMOVE.
**External (not included):** Google Fonts, Firebase CDN SDK, Cloudinary, Africa's Talking, Vercel Speed Insights.
**Not done / blocked:** `npm ci` + production build (sandbox has no network; the site has no build step: static HTML + Vercel functions); live Firestore audit; Firebase emulator run of `tests/rules/`; Vercel Preview; real SMS; signed uploads not wired into customer.html (needs Cloudinary preset change = live config); payments ledger and M-PESA verification not built; Cloud Functions decision open; package-lock not regenerated (unused deps left in place on purpose).
**Not authorized and not done:** deploy, rules change, push, data change.
