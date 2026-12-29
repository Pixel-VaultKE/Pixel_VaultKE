# Attack report — Pixel Hub (23 Dec 2026)

Evidence levels: **L1** static analysis · **L2** unit/mock · **L3** browser (mocked backend) · **L4** Firebase emulator · **L5** staging · **L6** production.
Reached here: L1, L2, L3. **L4–L6 were not run** (no firebase-tools, no credentials, no deploy access). Raw output: `TEST_EVIDENCE.txt`.

## 1. CRITICAL — anonymous read of every order (PII leak)
- **Location:** `firestore.rules:175-189` — `allow get: if true;` and `allow list: if isStaff() || request.query.limit <= 20;`
- **Attack:** no login → `db.collection('orders').limit(20).get()` then repeat with `startAfter(lastDoc)` → names, phones, items, totals of all customers. The only constraint is page size.
- **Proof level:** L1 only (rule text). L4 proof not run — `tests/rules/firestore-rules.test.js` "ATTACK 1/1b" fails on the current rules and passes on the proposal when you run it.
- **Fix (two parts, independent):**
  1. **Live-safe, in this delivery:** new `api/trackOrder.js` (Admin SDK, allow-listed fields, masked phone, 20/min/IP). `track.html` and the loyalty lookup in `customer.html` now call it instead of reading `orders`. Works under old or new rules.
  2. **Needs your approval:** `firestore.rules.proposed` — `orders` get/list staff-only. **Production `firestore.rules` is unchanged.**
- **After-fix evidence:** L2 `tests/track-api.test.js` (6 tests: no email/internal fields, masked phone, count-only loyalty, validation, 429). L3: tracking page returns the same result as before with **0 direct `orders` reads** (`TEST_EVIDENCE.txt`).
- **Unverified:** real rules behaviour (L4), real Firestore queries and the `phoneKey+createdAt` index (L5).
- **Residual:** anyone who knows a phone number or receipt number can still see that customer's orders — same as before, by product design. Rate limit is per server instance. Recommend requiring receipt **and** last 3 phone digits (UX decision).

## 2. CRITICAL — privilege self-escalation via worker document
- **Location:** `firestore.rules:158-166` — self-update allowed when only `role` is unchanged.
- **Attack:** trial admin runs `workers/<own uid>.update({trialAdmin:false})` → full admin (`isTrialAdmin()` reads that field, rules line ~141). Archived/inactive worker runs `update({archived:false})` → reactivated.
- **Fix:** `firestore.rules.proposed` — self-update may not touch `role, archived, active, trialAdmin, businessId` (deny-list; switch to an allow-list once the full set of worker fields is known).
- **Evidence:** L1 only. L4 tests written (ATTACK 2/2b/2c + "still allowed" tests), **not executed**.

## 3. HIGH — unauthenticated counter writes
- **Location:** `firestore.rules:240-248`. Anyone can create arbitrary `counters/*` docs and bump any counter.
- **Fix:** proposal restricts to `orderCounter|quoteCounter(_YYYY)` and `count < 1000000`. **Residual:** anonymous +1 bumps still burn receipt numbers because `customer.html` increments client-side. Real fix: assign receipt numbers inside `api/createOrder.js` (payment path — not changed without your sign-off).
- **Evidence:** L1; L4 tests written, not executed.

## 4. CRITICAL — stored XSS via `artworkUrl` (fixed, L2)
- **Locations:** server `api/createOrder.js` `cleanArtwork` (only checked `https://` prefix); sinks `admin.html` (3 places), `track.html`, `worker.html` (raw string into `href`/`src`).
- **Before-fix attack (real output, `TEST_EVIDENCE.txt`):** `https://x" onmouseover="alert(document.cookie)` → **ACCEPTED** by `main`'s code.
- **Fix:** server rejects whitespace/quotes/`<>`/backticks; render sites use `safeUrl()` (`shared.js`); `trackOrder` re-validates.
- **After-fix:** same payloads **rejected**; valid Cloudinary URL still accepted; `safeUrl` test returns `#` for 6 payloads.
- **Unverified:** an end-to-end order through the real API into a real admin browser (L5).

## 5. HIGH — Communications API (L2 attack tests, 14)
Forged/expired token 401 · revoked tokens refused (`verifyIdToken(t,true)`) · worker/customer/trial-admin/no-profile 403 · unknown and `__proto__` actions 400 · malformed body 400 · 61st call/min 429 · webhook: unconfigured 503, wrong secret 401, wrong method 405 · consent re-checked at send time · retry never double-sends · opt-out cannot be overridden silently.
**Unverified:** real Firebase token verification, real Africa's Talking responses/callback payloads (field names are from the provider's public docs, not observed).

## Not attacked / not testable here
Payment (M-PESA) reconciliation, `createOrder` pricing and duplicate-submission handling, Cloud Functions, Cloudinary unsigned uploads, Firebase Auth settings. See `TASKS.md`.
