# Pixel Hub 2027

Static HTML/CSS/JS storefront and business system on Vercel, backed by Firebase Auth + Firestore.
Public brand: **Pixel Hub** · domain/infrastructure home: **leyke.co.ke**.

## Pages
| File | Purpose | Audience |
|---|---|---|
| `index.html` | Homepage | Public |
| `customer.html` | Shop, cart, custom orders, checkout | Public |
| `track.html` | Order tracking | Public |
| `worker.html` | Worker portal (sales, stock, tasks) | Staff |
| `admin.html` | Admin control centre | Owner/admin |
| `communications.html` | Customer Communication Centre (SMS, consent, WhatsApp) | Owner/admin |
| `control.html` | Control Centre: billed/collected/expenses, outstanding balances, top products, order status, system health | Owner/admin |
| `receipt.html?r=NUMBER` | Printable / save-as-PDF receipt | Public (by receipt number) |
| `product.html?id=ID` | Product detail with shop and custom-order actions | Public |
| `customers.html` | Customer list | Owner/admin |
| `apply.html`, `uploader.html`, `applications.html` | Upload-team application, uploads, review | Public / uploader / admin |
| `batch2-pricing-tool.html`, `order-qr-counter-card.html` | Internal pricing tool, printable QR card | Staff |

## Design system (shared by every page)
`css/tokens.css` (colours, type, spacing) · `css/components.css` · `css/icons.css` (one icon library: Boxicons subset, no emoji) ·
`css/skin-admin.css` (app skin) · `css/ph-app.css` (public layer) · `css/ph-shell.css` (worker shell) · `js/ph-ui.js`, `js/worker-nav.js`.
Fonts: Bebas Neue + Inter, loaded from Google Fonts via `<link>` (not self-hosted).

## Server (Vercel functions)
- `api/createOrder.js` — order creation (unchanged).
- `api/comms.js` — Communication Centre API (owner/admin, verified server-side).
- `api/comms-webhook.js` — Africa's Talking delivery reports + STOP replies (secret-protected).
- `lib/comms-core.js`, `lib/comms-service.js`, `lib/comms-admin.js` — logic, tested.

## Tests
`npm run test:api` (37 unit/mock tests). Emulator rules tests: `tests/rules/` (written, need firebase-tools; see `DEPLOYMENT.md` §5). Evidence: `TEST_EVIDENCE.txt`, `ATTACK_REPORT.md`, `TASKS.md`.
`node tools/check-ids.js <old.html> <new.html>` verifies no element id / JS hook was lost in a redesign.

## Deploy
See `DEPLOYMENT.md` and `ENVIRONMENT.md`.
