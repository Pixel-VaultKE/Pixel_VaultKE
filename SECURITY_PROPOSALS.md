# Security proposals — NOT APPLIED (need separate approval)

## 1. Stored XSS via artwork URL (HIGH)
`api/createOrder.js` `cleanArtwork()` (line 47) accepts any `https://` string, including `"`, `'`, `<`, `>`, spaces.
`admin.html` (3958, 3959, 4764, 4765) and `track.html` (196) put `o.artworkUrl` straight into `href`/`src`.
Proposed fix (two parts, ship together):
- Server: in `cleanArtwork`, require `/^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9._~:\/?#@!$&()*+,;=%-]+$/` (adjust host to the real upload host) and reject any `"'<>` or whitespace.
- Client: wrap every interpolation with `escapeHtml(o.artworkUrl)` (already provided by shared.js) at the five lines above.
Test: Preview order with artwork `https://x.test/a"onerror="alert(1)` must be rejected (400) and render inert.

## 2. Public order reads (HIGH, privacy)
`firestore.rules` `orders`: `get: if true`, `list` allowed when `limit <= 20`. Anyone can read customer names, phones, items, payments; receipts are sequential.
Proposed fix:
- Add `api/trackOrder.js` (Admin SDK): input receipt/phone/orderId, return only status fields + items + payment totals, require phone to match for receipt lookups, rate-limited.
- Change `track.html` `doSearch()` to call `/api/trackOrder` instead of querying Firestore.
- Then change rules to `allow get, list: if isStaff();`.
Order matters: deploy API + `track.html` to Preview and verify tracking BEFORE tightening rules, or tracking breaks.

## 3. Others (documented earlier, not applied)
`counters` writable without auth; workers can lift own `archived/active/trialAdmin`; `.firebaserc` points at `leyke-495c7`; no rate limiting on `/api/createOrder`.
