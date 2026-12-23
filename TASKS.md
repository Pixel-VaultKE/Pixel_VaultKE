# Executive task register (22 Dec 2026)
Status flow: OPEN → IN PROGRESS → TESTING → VERIFIED → CLOSED. "Verified" names the evidence level:
**M** = mocks/unit · **E** = Firebase emulator · **F** = real Firebase · **P** = real provider · **D** = production.
No task below has reached E, F, P or D: no emulator, credentials or deploy access exist in this environment.

| # | Pri | Issue → root cause | Fix | Test / result | Status |
|---|---|---|---|---|---|
| 1 | CRITICAL | Stored XSS: `artworkUrl` injected raw into `href/src` in admin/track/worker; server only checked `startsWith('https://')` so `https://x" onmouseover="…` passed | Server rejects whitespace/quotes/`<>`/backticks (`api/createOrder.js`); every render site uses new `safeUrl()` (`shared.js`) | Real `cleanArtwork` rejects 5/5 payloads, accepts a Cloudinary URL; `safeUrl` unit-tested; 3 pages pass id check | VERIFIED (M) |
| 2 | HIGH | Comms API accepted revoked-but-unexpired tokens; no rate limit | `verifyIdToken(token,true)`; 60 req/min/user (per-instance, best effort) | `tests/comms-api-attack.test.js`: 401 forged, 403 worker/customer/trial/no-profile, 400 unknown & `__proto__` actions, 429 after 60 | VERIFIED (M) |
| 3 | HIGH | Comms: duplicate sends, consent bypass, opt-out override | Deterministic message IDs, send-time consent re-check, opt-out override needs explicit flag | `tests/comms.test.js` 17 tests | VERIFIED (M) |
| 4 | HIGH | Speed Insights bare module import | Static-HTML method | Static check; console confirmation needs Vercel | TESTING (needs D) |
| 5 | HIGH | Missing composite indexes (worker 7-day chart + 6 others) | `firestore.indexes.json` | JSON valid; creation needs F | TESTING (needs F) |
| 6 | LOW | `npm run test:api` pointed at a missing file; `createOrder.js` has no tests | Script now runs the 31 tests present | 31/31 pass | CLOSED (M) |
| 7 | CRITICAL | Anonymous paging of all orders (`firestore.rules:175-189`: `get: if true`, `list: limit<=20`) | `api/trackOrder.js` + `track.html`/`customer.html` rewired (live-safe); rules fix in `firestore.rules.proposed` (NOT deployed) | L2 6 tests; L3 tracking page 0 direct reads; L4 test written, not run | TESTING — blocker: emulator + your approval to publish rules |
| 8 | HIGH | Anonymous counter creation/bumps (`firestore.rules:240-248`) | Proposed: name allow-list + cap; residual receipt-number burning until numbering moves server-side | L4 test written, not run | TESTING — same blocker |
| 9 | CRITICAL | Worker self-escalation (`firestore.rules:158-166`: self-update may change `trialAdmin/archived/active`) | Proposed rule (deny-list) | L4 test written, not run | TESTING — same blocker |
| 10 | HIGH | Unsigned Cloudinary uploads | Needs Cloudinary dashboard: signed preset + server signature endpoint | — | BLOCKED — Cloudinary credentials |
| 11 | HIGH | Cloud Functions called by admin/applications/uploader (`index.js`) have no deploy config (no `functions/`, no `firebase-functions`) | Not changed: need to know if they are deployed elsewhere | — | BLOCKED — decision/owner input |
| 12 | HIGH | 2FA / recovery: none exists in the code | Firebase Auth MFA requires Identity Platform upgrade (billing) + enrolment UI | — | BLOCKED — billing/plan decision |
| 13 | HIGH | Duplicate order submissions (no idempotency key in `createOrder`) | Not changed (protected payment path; needs design sign-off) | — | OPEN |
| 14 | MEDIUM | Admin is old page + skin; no payment-recording, inventory, worker-performance screens in Control Centre | `control.html` covers billed/collected/expenses/outstanding/top products/status/health | Mock browser test | OPEN (partial) — needs inventory/movements field names |
| 15 | MEDIUM | "service" SMS kind bypasses promo opt-in (admin-trusted) | Documented; add content check later | — | OPEN |
| 16 | MEDIUM | Webhook auth is a URL secret (provider can't sign); appears in access logs | Long random secret, rotate if leaked | Attack tests | OPEN — accepted risk |
| 17 | MEDIUM | Email + WhatsApp template set; "Print receipt" button on orders | — | — | OPEN |
| 18 | LOW | Canonical/OG/sitemap still `elite-customs-web.vercel.app` | Change once `leyke.co.ke` serves this project | — | BLOCKED — DNS/domain |
| 19 | LOW | `.firebaserc` → `leyke-495c7` vs app `elite-customs-os` | Documented `--project` flag | — | OPEN — owner decision |
| 20 | MEDIUM | Real-environment testing | — | — | BLOCKED — Firebase/AT/Vercel access |

## Test levels reached
1. Mocks: **37 pass** (`npm run test:api`) (comms logic, API attack tests, XSS helpers), plus browser tests with mocked Firebase.
2. Emulators: **none run.** 3. Real Firebase: **none.** 4. Real providers: **none.** 5. Production: **none.**

| DEP-1 | HIGH | .firebaserc pointed at wrong project | Changed to elite-customs-os in working copy; live resource verification still OPEN (needs credentials); nothing deployed | IN PROGRESS |
