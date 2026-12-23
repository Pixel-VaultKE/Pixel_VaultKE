# SECURITY_RED_TEAM_REPORT
Audited commit `a77936a` + branch `pixel-hub-2027`. Tags: [S] static · [U] unit/mock · [B] browser(mock) · [E] emulator · [L] live. No [E]/[L] evidence exists.
Rules reviewed are the **repository copy**; the **deployed rules were not inspected** (no access) and may differ.

| # | Vector | Result | Evidence | Severity |
|---|---|---|---|---|
| 1,2,3,4 | Anonymous order read / enumeration / receipt enumeration / identity disclosure | **VULNERABLE** firestore.rules:175-189 (`get: if true`, `list: limit<=20`). Mitigated client-side by api/trackOrder.js (live-safe); rule fix proposed, not deployed | [S] + [U][B] for new endpoint; test written for [E], not run | CRITICAL |
| 5 | Loyalty manipulation | **VULNERABLE (likely)** createOrder.js:67 takes `phoneKey` from the browser instead of deriving it from `phone`; discount is computed from that key's order count → submit a loyal customer's key | [S] only | HIGH |
| 6 | Client-side price manipulation | **Resisted**: prices recomputed from products server-side (createOrder.js:113-165) | [S] | – |
| 7 | Forged payment confirmation | **No payment verification exists**: payments are manual; `amountPaid` set by staff. No Daraja/callback code to forge, and no ledger to audit | [S] | HIGH (missing control) |
| 8 | Duplicate order submissions | **VULNERABLE**: no idempotency key anywhere in createOrder | [S] grep | HIGH |
| 9 | Receipt-number collisions | **VULNERABLE**: number comes from an anonymous client-incremented counter; server accepts the client string | [S] createOrder.js:66,85; rules 240-248 | HIGH |
| 10,11,12 | Worker / trial-admin escalation, role change | **VULNERABLE** self-update may change trialAdmin/archived/active (rules 158-166). Role itself is locked | [S]; test written, not run | CRITICAL |
| 13 | Cross-tenant | Not applicable: no tenant data path is used by any page (see ARCHITECTURE_COLLISION_REPORT) | [S] | – |
| 14,15 | Stock / sales / expense tampering | Constrained by rules (staff or admin; movements append-only) but **no server validation, negative quantities and arbitrary amounts not checked here** | [S] partial | MEDIUM |
| 16,17 | Stored XSS, unsafe artwork URLs | **Was VULNERABLE** (createOrder.js `https://` prefix only; raw attribute injection in 4 pages). **Fixed**; before/after run on real code | [U] TEST_EVIDENCE.txt | CRITICAL → fixed |
| 18 | Malicious uploads | Cloudinary **unsigned** client uploads: any file type/size the preset allows, anyone can upload | [S] | HIGH |
| 19,20 | API auth bypass / validation | api/comms: 14 attack tests pass. createOrder: validated fields, but untested | [U] | – |
| 21 | Rate-limit bypass | Limiters are per serverless instance (best-effort); createOrder has **none** | [S][U] | MEDIUM |
| 22 | Replay | Orders replayable (see 8); comms webhooks replayable (delivery-report idempotent by status; STOP idempotent) | [S] | MEDIUM |
| 23 | Unverified provider callbacks | Secret-in-URL only; provider cannot sign | [U] | MEDIUM (accepted) |
| 24 | Secret exposure | None in repo | [S] | – |
| 25 | Unauthorised admin actions | Browser-gated by rules only; no immutable audit log | [S] | MEDIUM |
Also: `inventory` and `products` are **publicly readable**; if inventory docs hold cost/supplier fields they leak [S, unknown fields].
