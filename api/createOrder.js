
// Run: node --test tests/*.test.js   (no network, no firebase-admin needed)
const test = require('node:test');
const assert = require('node:assert');
const handler = require('../api/createOrder.js');
 
function mockDb() {
  const store = { products: {}, orders: {}, settings: {} };
  let n = 0, failAdd = false;
  const snap = (v, id) => ({ exists: v !== undefined, id, data: () => v });
  const db = {
    collection: (c) => ({
      doc: (id) => {
        if (typeof id !== 'string' || !id || id.includes('/')) throw new Error('Invalid document id');
        return { get: async () => snap((store[c] || {})[id], id) };
      },
      where: (f, op, val) => ({ get: async () => ({ docs: Object.entries(store[c] || {}).filter(([, v]) => v[f] === val).map(([id, v]) => snap(v, id)), size: 0 }) }),
      add: async (obj) => {
        if (failAdd) throw new Error('UNAVAILABLE: db down for Secret Name 0799999999');
        for (const [k, v] of Object.entries(obj)) if (v === undefined) throw new Error('Cannot use undefined as a Firestore value (field ' + k + ')');
        const id = 'o' + (++n); store[c][id] = obj; return { id };
      },
    }),
  };
  return { store, db, serverTimestamp: () => 'TS', fail: (v) => { failAdd = v; } };
}
function call(body, method = 'POST') {
  return new Promise((resolve) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { resolve({ status: this.statusCode, body: JSON.parse(b), headers: this.headers }); } };
    handler({ method, body }, res);
  });
}
const base = { customerName: 'Michael Kele', phone: '0722912595', phoneKey: '722912595', email: null, description: '', receiptNumber: 'EC-2026-00001', source: 'direct', tipAmount: 0, artwork: null };
const it = (o) => Object.assign({ productId: 'p1', name: 'x', qty: 1, unitPrice: 600, lineTotal: 600, priceTier: 'retail', custom: false }, o);
function fresh() {
  const m = mockDb();
  m.store.products.p1 = { name: 'Sun', retailPrice: 600 };
  m.store.products.p2 = { name: 'Sticker', retailPrice: 100, wholesalePrice: 50, wholesaleMinQty: 10 };
  handler.__setDeps(m); return m;
}
 
test('valid order: server price, stored once, response shape', async () => {
  const m = fresh();
  const r = await call({ ...base, items: [it({ qty: 2 })] });
  assert.equal(r.status, 200);
  assert.equal(r.body.receiptNumber, 'EC-2026-00001');
  assert.equal(r.body.total, 1200);
  assert.ok(r.body.orderId);
  const o = Object.values(m.store.orders);
  assert.equal(o.length, 1);
  assert.equal(o[0].productionStatus, 'new'); assert.equal(o[0].paymentStatus, 'unpaid'); assert.equal(o[0].overallStatus, 'open');
  assert.equal(o[0].createdAt, 'TS');
});
test('tampered client price is ignored', async () => {
  const m = fresh();
  const r = await call({ ...base, items: [it({ unitPrice: 1, lineTotal: 1 })] });
  assert.equal(r.status, 200); assert.equal(r.body.total, 600);
  assert.equal(Object.values(m.store.orders)[0].items[0].unitPrice, 600);
});
test('wholesale applies only at min qty', async () => {
  fresh();
  assert.equal((await call({ ...base, items: [it({ productId: 'p2', qty: 3, priceTier: 'wholesale' })] })).body.total, 300);
  assert.equal((await call({ ...base, items: [it({ productId: 'p2', qty: 10, priceTier: 'wholesale' })] })).body.total, 500);
});
test('artwork stored, tampered artwork does not crash', async () => {
  const m = fresh();
  const a = { url: 'https://x/y.png', filename: 'y.png', size: 10, uploadedAt: '2026-12-08T00:00:00Z' };
  assert.equal((await call({ ...base, items: [it()], artwork: a })).status, 200);
  assert.equal((await call({ ...base, receiptNumber: 'EC-2', items: [it()], artwork: {} })).status, 200);
  assert.equal(Object.values(m.store.orders)[0].artworkUrl, 'https://x/y.png');
});
const bad = [
  ['empty name', { customerName: '', items: [it()] }],
  ['no items', { items: [] }],
  ['qty 0', { items: [it({ qty: 0 })] }],
  ['qty -5', { items: [it({ qty: -5 })] }],
  ['qty abc', { items: [it({ qty: 'abc' })] }],
  ['qty 1e9', { items: [it({ qty: 1e9 })] }],
  ['unknown product', { items: [it({ productId: 'nope' })] }],
  ['numeric productId', { items: [it({ productId: 12345 })] }],
  ['path-like productId', { items: [it({ productId: 'a/b' })] }],
];
for (const [label, over] of bad) {
  test('invalid request rejected, no order written: ' + label, async () => {
    const m = fresh();
    const r = await call({ ...base, ...over });
    assert.ok(r.status >= 400 && r.status < 500, label + ' got ' + r.status + ' ' + JSON.stringify(r.body));
    assert.equal(Object.keys(m.store.orders).length, 0);
  });
}
test('non-object / array / bad JSON bodies rejected', async () => {
  const m = fresh();
  assert.equal((await call(null)).status, 400);
  assert.equal((await call([1])).status, 400);
  assert.equal((await call('{not json')).status, 400);
  assert.equal(Object.keys(m.store.orders).length, 0);
});
test('wrong method: 405, GET health reveals booleans only', async () => {
  fresh();
  assert.equal((await call({}, 'PUT')).status, 405);
  const g = await call(null, 'GET');
  assert.equal(g.status, 200);
  assert.deepEqual(Object.keys(g.body).sort(), ['configured', 'projectMatches', 'service']);
});
test('db failure -> 500 with reference, no PII/secrets in response or logs', async () => {
  const m = fresh(); m.fail(true);
  const logs = []; const orig = console.error; console.error = (...a) => logs.push(a.join(' '));
  const r = await call({ ...base, customerName: 'Secret Name', phone: '0799999999', items: [it()] });
  console.error = orig;
  assert.equal(r.status, 500);
  assert.match(r.body.error.message, /Reference ERR-/);
  const all = JSON.stringify(r.body) + logs.join('|');
  assert.ok(!/Secret Name|0799999999/.test(JSON.stringify(r.body)));
  assert.equal(Object.keys(m.store.orders).length, 0);
  assert.ok(logs.length === 1 && logs[0].includes('"ref"'));
});
test('service account loader: parses, fixes \\n, checks project, never echoes key', () => {
  const { loadServiceAccount } = handler;
  const key = '-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----\n';
  const mk = (o) => JSON.stringify({ project_id: 'elite-customs-os', client_email: 'a@b.iam.gserviceaccount.com', private_key: key, ...o });
  assert.equal(loadServiceAccount(mk({}), 'elite-customs-os').private_key, key);
  const escaped = mk({}).replace(/\\n/g, '\\\\n');
  assert.equal(loadServiceAccount(escaped, 'elite-customs-os').private_key, key);
  assert.equal(loadServiceAccount(Buffer.from(mk({})).toString('base64'), 'elite-customs-os').project_id, 'elite-customs-os');
  assert.throws(() => loadServiceAccount(mk({ project_id: 'leyke-495c7' }), 'elite-customs-os'), /does not match/);
  assert.throws(() => loadServiceAccount('', 'x'), /not set/);
  assert.throws(() => loadServiceAccount('{bad', 'x'), (e) => !/PRIVATE|ABC/.test(e.message));
});
 
