'use strict';
// LEVEL 2 (unit/mock): Admin SDK stubbed. Proves response shaping, validation and rate limiting only.
const test = require('node:test'); const assert = require('node:assert/strict');
const adminPath = require.resolve('../lib/comms-admin');
const ORD = [{ id: 'o1', d: { receiptNumber: 'EC-2026-00001', customerName: 'Wanjiru', phone: '0722912595', phoneKey: '722912595', email: 'secret@x.com', internalNote: 'cash only', total: 1500, amountPaid: 900, items: [{ name: 'Pack', qty: 2, lineTotal: 1500 }], createdAt: { toMillis: () => 5 }, artworkUrl: 'https://x/a.png" onerror="alert(1)' } }];
const snap = (a) => ({ empty: !a.length, size: a.length, forEach: (f) => a.forEach((x) => f({ id: x.id, exists: true, data: () => x.d })) });
const q = (a) => { const o = { where: (k, _o, v) => q(a.filter((x) => String(x.d[k]) === String(v))), orderBy: () => o, limit: () => o, get: async () => snap(a) }; return o; };
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { getAdmin: () => ({ db: { collection: () => Object.assign(q(ORD), { doc: (id) => ({ get: async () => ({ exists: id === 'o1', id, data: () => ORD[0].d }) }) }) } }) } };
const h = require('../api/trackOrder');
const call = async (req) => { const r = { code: 200, setHeader() {}, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; await h(Object.assign({ method: 'POST', headers: { 'x-forwarded-for': '1.1.1.' + Math.floor(Math.random() * 250) }, body: {} }, req), r); return r; };

test('phone lookup returns allow-listed fields only, phone masked', async () => {
  const r = await call({ body: { q: '+254 722 912 595' } }); assert.equal(r.code, 200); const o = r.body.orders[0];
  assert.equal(o.receiptNumber, 'EC-2026-00001'); assert.equal(o.balance, 600); assert.match(o.phone, /^07•+595$/);
  for (const k of ['email', 'phoneKey', 'internalNote']) assert.equal(k in o, false, k);
  assert.equal(JSON.stringify(r.body).includes('secret@x.com'), false);
});
test('malicious artworkUrl is dropped server-side', async () => assert.equal((await call({ body: { q: 'EC-2026-00001' } })).body.orders[0].artworkUrl, null));
test('loyalty returns a count only, no personal data', async () => { const r = await call({ body: { q: '0722912595', loyalty: true } }); assert.deepEqual(r.body, { count: 1 }); });
test('validation: GET 405, short query 400, loyalty needs a phone', async () => {
  assert.equal((await call({ method: 'GET' })).code, 405); assert.equal((await call({ body: { q: 'ab' } })).code, 400);
  assert.equal((await call({ body: { q: 'EC-2026-00001', loyalty: true } })).code, 400);
});
test('no enumeration: unfiltered/other-type queries return nothing', async () => { const r = await call({ body: { q: { $ne: '' } } }); assert.equal(r.code, 400); });
test('rate limit: 21st lookup from one IP in a minute -> 429', async () => {
  let last; for (let i = 0; i < 22; i++) last = await call({ headers: { 'x-forwarded-for': '9.9.9.9' }, body: { q: '0722912595' } }); assert.equal(last.code, 429);
});
