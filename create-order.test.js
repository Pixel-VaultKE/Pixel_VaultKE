'use strict';
// LEVEL 2 (unit/mock): createOrderImpl against an in-memory Firestore double that supports runTransaction.
// Proves business logic (pricing, loyalty key, idempotency, receipt numbering). Does NOT prove Firestore behaviour.
const test = require('node:test'); const assert = require('node:assert/strict');
function fake(seed) {
  const st = JSON.parse(JSON.stringify(seed || {})); let id = 0;
  const col = (n) => st[n] || (st[n] = {});
  const ref = (n, i) => ({ n, id: i, get: async () => ({ exists: col(n)[i] !== undefined, id: i, data: () => col(n)[i] }) });
  const db = { st, collection: (n) => ({ doc: (i) => ref(n, i || 'auto' + (++id)), where: (k, _o, v) => ({ get: async () => { const r = Object.entries(col(n)).filter(([, d]) => d[k] === v); return { size: r.length, forEach: (f) => r.forEach(([i, d]) => f({ id: i, data: () => d })) }; } }) }),
    runTransaction: async (fn) => { const w = [], tx = { get: (r) => r.get(), set: (r, d, o) => w.push([r, d, o]) }; const out = await fn(tx);
      w.forEach(([r, d, o]) => { col(r.n)[r.id] = o && o.merge && col(r.n)[r.id] ? Object.assign(col(r.n)[r.id], d) : Object.assign({}, d); }); return out; } };
  return db;
}
const co = require('../api/createOrder');
const SEED = { products: { p1: { name: 'Naruto Pack', retailPrice: 750, wholesalePrice: 600 } }, settings: { loyaltyConfig: { enabled: true, visitThreshold: 2, discountPercent: 10 } },
  orders: { old1: { phoneKey: '711000111' }, old2: { phoneKey: '711000111' } } };
const setup = (seed) => { const db = fake(seed || SEED); co.__setDeps({ db, serverTimestamp: () => 0 }); return db; };
const base = (o) => Object.assign({ customerName: 'A', phone: '0722912595', items: [{ productId: 'p1', qty: 1 }] }, o || {});
const year = new Date().getFullYear();

test('prices come from the product catalogue, never the browser', async () => {
  const db = setup(); const r = await co.createOrderImpl(base({ items: [{ productId: 'p1', qty: 2, unitPrice: 1, lineTotal: 1 }], total: 1 }));
  assert.equal(r.total, 1500); assert.equal(Object.values(db.st.orders).pop().total, 1500);
});
test('ATTACK: spoofed phoneKey cannot borrow another customer\'s loyalty history', async () => {
  setup(); const r = await co.createOrderImpl(base({ phone: '0722912595', phoneKey: '711000111' }));
  assert.equal(r.total, 750, 'no 10% discount: the key is derived from the real phone, which has no history');
});
test('loyalty still applies to a genuine returning customer', async () => {
  setup(); const r = await co.createOrderImpl(base({ phone: '0711 000 111' })); assert.equal(r.total, 675);
});
test('receipt numbers are server-assigned, sequential, and ignore a client-supplied one', async () => {
  const db = setup(); const a = await co.createOrderImpl(base({ receiptNumber: 'EC-FORGED-1', idempotencyKey: 'k'.repeat(20) }));
  const b = await co.createOrderImpl(base({ idempotencyKey: 'j'.repeat(20) }));
  assert.equal(a.receiptNumber, 'EC-' + year + '-00001'); assert.equal(b.receiptNumber, 'EC-' + year + '-00002'); assert.equal(db.st.counters['orderCounter_' + year].count, 2);
});
test('legacy counter continuity: seeds from old orderCounter once, then marks it migrated', async () => {
  const db = setup(Object.assign({}, SEED, { counters: { orderCounter: { count: 41 } } })); const a = await co.createOrderImpl(base({ idempotencyKey: 'a'.repeat(20) }));
  assert.equal(a.receiptNumber, 'EC-' + year + '-00042'); assert.equal(db.st.counters.orderCounter.migrated, true);
});
test('ATTACK: duplicate submission with the same idempotency key creates ONE order', async () => {
  const db = setup(); const k = 'z'.repeat(24); const a = await co.createOrderImpl(base({ idempotencyKey: k })); const b = await co.createOrderImpl(base({ idempotencyKey: k }));
  assert.equal(b.duplicate, true); assert.equal(b.orderId, a.orderId); assert.equal(b.receiptNumber, a.receiptNumber); assert.equal(Object.keys(db.st.orders).length, 3);
});
test('ATTACK: double-tap without a key is caught by the content fingerprint', async () => {
  const db = setup(); const a = await co.createOrderImpl(base()); const b = await co.createOrderImpl(base());
  assert.equal(b.duplicate, true); assert.equal(Object.keys(db.st.orders).length, 3);
});
test('different carts are not mistaken for duplicates', async () => {
  const db = setup(); await co.createOrderImpl(base()); await co.createOrderImpl(base({ items: [{ productId: 'p1', qty: 3 }] })); assert.equal(Object.keys(db.st.orders).length, 4);
});
test('malformed idempotency keys are ignored (fall back to fingerprint)', async () => {
  const db = setup(); await co.createOrderImpl(base({ idempotencyKey: 'x/../' })); assert.ok(Object.keys(db.st.idempotencyKeys)[0].startsWith('f_'));
});
test('validation still rejects bad input', async () => {
  setup(); for (const bad of [{ customerName: '' }, { phone: '' }, { items: [] }, { items: [{ productId: 'a/b', qty: 1 }] }]) await assert.rejects(() => co.createOrderImpl(base(bad)));
});
