# First-upload & deployment guide

**Two projects exist — don't mix them.** The web pages use Firebase project `elite-customs-os` (`shared.js`). `.firebaserc` in this repo says `leyke-495c7`. Always pass `--project elite-customs-os` for Firestore deploys (below) until you decide which is canonical.

## 1. Get the files into GitHub
GitHub's web uploader cannot unzip. Use Termux (or any computer):
```
pkg install git unzip         # Termux
unzip pixel-hub-2027.zip && cd pixel-hub-2027
git init -b main && git remote add origin https://github.com/Pixel-VaultKE/Pixel_VaultKE.git
git fetch origin && git checkout -b pixel-hub-2027
git add -A && git commit -m "Pixel Hub 2027"
git push -u origin pixel-hub-2027       # branch first; merge to main only after you verify the Preview
```
Vercel builds a Preview URL for the branch (framework preset **Other**, no build command, output `.`). Merge to `main` only after the checks below.

## 2. Vercel settings
- Environment variables: see `ENVIRONMENT.md`.
- **Speed Insights**: Project → Speed Insights → Enable. (The code uses the static-HTML method; no npm import.) Until enabled, `/_vercel/speed-insights/script.js` returns 404.
- `vercel.json` (cleanUrls + security headers) must be named exactly `vercel.json`; the old copy was `vercel (1).json` and was ignored.
- Domain: add `leyke.co.ke` to the project (Settings → Domains) before changing canonical/og URLs in `index.html` (they still point to `elite-customs-web.vercel.app`).

## 3. Firestore indexes (fixes the worker 7-day chart error)
Required composite index for the chart: collection `sales`, fields `workerId` ASC + `createdAt` ASC. Full set is in `firestore.indexes.json`:
```
npm i -g firebase-tools && firebase login
firebase deploy --only firestore:indexes --project elite-customs-os
```
Or create them by hand in Firebase Console → Firestore → Indexes. Building takes a few minutes. **Do not deploy `firestore.rules` from this repo without review** (see security notes in `RECON_REPORT.md`).

## 4. Verify after deploy
1. Console clean on `/`, `/customer`, `/track` (no "Failed to resolve module specifier").
2. Place a test order with fake data only → it appears in admin and in `/track`.
3. Worker login → 7-day chart loads.
4. Admin → Communications: banner shows SMS mode. With `dry_run`, send a campaign to one opted-in test contact: result must say "NOT sent".
5. Sandbox/live: send to your own number first; check Campaigns → delivery report arrives.

## Not included / manual
Firebase data, Auth users, DNS records, SMS credentials and customer records are account assets: they stay where they are and are **not** in this package.

## 5. Safe deployment order for the security fixes
1. Deploy the branch to a **Vercel Preview** (includes `api/trackOrder.js`; works under the current rules).
2. Verify on the Preview: track by phone and by receipt number, the loyalty banner on `customer.html`, one fake test order.
3. Firebase Console → Firestore → Rules → **copy the current rules somewhere safe first** (this is the rollback).
4. Test `firestore.rules.proposed` in the emulator: `RULES=firestore.rules.proposed npx firebase emulators:exec --only firestore --project demo-pixelhub "node --test tests/rules/"` (needs `@firebase/rules-unit-testing`). Run once with `RULES=firestore.rules` too: the ATTACK tests must fail there.
5. Only then publish the proposed rules (replace `firestore.rules`, `firebase deploy --only firestore:rules --project elite-customs-os`) and re-run step 2 on production.

## 6. Rollback
- **Rules:** re-publish the saved copy from step 3 (Console → Rules → paste → Publish), or `git checkout main -- firestore.rules` and deploy.
- **Site/API:** Vercel → Deployments → previous deployment → "Promote to Production" (instant). Or `git revert` the merge.
- **Indexes:** safe to leave; extra indexes are harmless. Delete in Console if unwanted.
- **Data:** this release writes only new collections (`comms*`); nothing existing is migrated or deleted. Rolling back leaves `comms*` data in place, unused.

## 7. Firebase project target (owner decision, Dec 23)
Production project is **elite-customs-os**. `.firebaserc` now points there (it previously said leyke-495c7). Changing this file deploys nothing.
Before ANY `firebase deploy`, run and read the output:
1. `firebase projects:list` (confirm elite-customs-os is visible to your login)
2. `firebase use` (must print elite-customs-os)
3. Console check: existing Firestore rules, indexes, and collections match `docs/audit/LIVE_FIRESTORE_AUDIT.md` (read-only inventory script included). NOT yet done: needs owner credentials.
4. Back up first (Firestore export) and keep the current rules text for rollback (section 6).
`firebase-config.js` (leyke-495c7 web config) is only imported by the duplicate `app (3).js`; no live page uses it. Left unchanged, marked REMOVE-candidate.
