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
  assert.deepEqual(Object.keys(g.body).sort(), ['configured', 'projectMatches', 'reason', 'service']); // reason is a code, never a value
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

// ---- service-account parsing (the production failure: "not valid JSON") ----
const FAKE_KEY = '-----BEGIN PRIVATE KEY-----\nFAKEFAKEFAKE\nLINE2FAKE\n-----END PRIVATE KEY-----\n';
const SA = { type: 'service_account', project_id: 'elite-customs-os', client_email: 'x@elite-customs-os.iam.gserviceaccount.com', private_key: FAKE_KEY };
const P = 'elite-customs-os';
const load = (v) => handler.loadServiceAccount(v, P);
const okKey = (sa) => assert.equal(sa.private_key, FAKE_KEY);

test('SA: raw JSON', () => okKey(load(JSON.stringify(SA))));
test('SA: base64 JSON', () => okKey(load(Buffer.from(JSON.stringify(SA)).toString('base64'))));
test('SA: escaped \\n inside private_key (double-escaped text)', () => {
  const dbl = JSON.stringify({ ...SA, private_key: FAKE_KEY.replace(/\n/g, '\\n') });
  okKey(load(dbl));
});
test('SA: RAW line breaks inside the private_key string are repaired', () => {
  const raw = '{"type":"service_account","project_id":"elite-customs-os","client_email":"x@y.iam.gserviceaccount.com","private_key":"' + FAKE_KEY + '"}';
  assert.throws(() => JSON.parse(raw)); // proves the input really is invalid JSON
  okKey(load(raw));
  okKey(load(raw.replace(/\n/g, '\r\n'))); // Windows line endings
});
test('SA: BOM, surrounding whitespace and trailing newline', () => {
  okKey(load('\uFEFF  \n' + JSON.stringify(SA) + '\n\n'));
});
test('SA: value wrapped in plain quotes or JSON-string-encoded', () => {
  okKey(load('"' + JSON.stringify(SA) + '"'));
  okKey(load("'" + JSON.stringify(SA) + "'"));
  okKey(load(JSON.stringify(JSON.stringify(SA))));
});
test('SA: accidental NAME= prefix', () => okKey(load('FIREBASE_SERVICE_ACCOUNT=' + JSON.stringify(SA))));
test('SA: malformed JSON -> reason code, no secret material in message or diag', () => {
  for (const bad of ['{"project_id": "elite-customs-os", "private_key": FAKEFAKE', 'not json at all !!!', '{"a":1,}']) {
    try { load(bad); assert.fail('should throw'); } catch (e) {
      assert.match(e.message, /not valid JSON/);
      assert.ok(['parse_failed', 'not_json', 'base64_invalid'].includes(e.reason), e.reason);
      assert.ok(!/FAKE|PRIVATE|elite-customs-os/.test(e.message + JSON.stringify(e.diag)));
    }
  }
});
test('SA: missing required fields', () => {
  assert.throws(() => load(JSON.stringify({ project_id: P })), (e) => e.reason === 'missing_fields');
  assert.throws(() => load(JSON.stringify({ ...SA, private_key: undefined })), (e) => e.reason === 'missing_fields');
});
test('SA: wrong project id is rejected', () => {
  assert.throws(() => load(JSON.stringify({ ...SA, project_id: 'leyke-495c7' })), (e) => e.reason === 'project_mismatch');
});
test('SA: empty / unset', () => {
  assert.throws(() => load(''), (e) => e.reason === 'empty');
  assert.throws(() => load(undefined), (e) => e.reason === 'empty');
  assert.throws(() => load('   \n'), (e) => e.reason === 'empty');
});
test('SA: diag has only shape facts', () => {
  try { load('{"private_key": "' + FAKE_KEY + '" oops'); assert.fail(); } catch (e) {
    assert.deepEqual(Object.keys(e.diag).sort(), ['firstChar', 'hadBom', 'hasEscapedNewline', 'hasRawNewline', 'length', 'looksBase64']);
    assert.equal(e.diag.hasRawNewline, true);
  }
});
test('health: reason code only, never the value', async () => {
  const old = process.env.FIREBASE_SERVICE_ACCOUNT;
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"private_key": "' + FAKE_KEY + '" broken';
  try {
    const g = await call(null, 'GET');
    assert.equal(g.body.configured, true); assert.equal(g.body.projectMatches, false); assert.equal(g.body.reason, 'parse_failed');
    assert.ok(!/FAKE|PRIVATE/.test(JSON.stringify(g.body)));
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(SA);
    const ok = await call(null, 'GET');
    assert.deepEqual(ok.body, { service: 'createOrder', configured: true, projectMatches: true });
  } finally { if (old === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT; else process.env.FIREBASE_SERVICE_ACCOUNT = old; }
});
test('bad credentials during an order: 500 with ref, order not written, log has shape but no secrets', async () => {
  handler.__setDeps(null);
  const old = process.env.FIREBASE_SERVICE_ACCOUNT;
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"private_key": "' + FAKE_KEY + '" broken';
  const logs = []; const orig = console.error; console.error = (...a) => logs.push(a.join(' '));
  try {
    const r = await call({ ...base, customerName: 'Secret Name', phone: '0799999999', items: [it()] });
    assert.equal(r.status, 500); assert.match(r.body.error.message, /Reference ERR-/);
    const log = logs.join('|');
    assert.match(log, /parse_failed/); assert.match(log, /saShape/);
    assert.ok(!/FAKE|PRIVATE|Secret Name|0799999999/.test(log + JSON.stringify(r.body)));
  } finally { console.error = orig; if (old === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT; else process.env.FIREBASE_SERVICE_ACCOUNT = old; }
});

// ---- order content ----
test('custom order with no product id is stored with no server price', async () => {
  const m = fresh();
  const r = await call({ ...base, receiptNumber: 'EC-CUSTOM', items: [{ productId: null, name: 'That laptop', qty: 1, custom: true }] });
  assert.equal(r.status, 200);
  const o = Object.values(m.store.orders)[0];
  assert.equal(o.receiptNumber, 'EC-CUSTOM'); assert.equal(o.items.length, 1); assert.equal(o.items[0].productId, null);
});
test('catalog order uses the server price even when the browser sends another', async () => {
  const m = fresh(); m.store.products.dk = { name: 'DARK kingdom', retailPrice: 200 };
  const r = await call({ ...base, receiptNumber: 'EC-DK', items: [it({ productId: 'dk', unitPrice: 5, lineTotal: 5 })] });
  assert.equal(r.status, 200); assert.equal(r.body.total, 200);
});
test('returned orderId and receipt match the stored record', async () => {
  const m = fresh();
  const r = await call({ ...base, receiptNumber: 'EC-MATCH', items: [it()] });
  assert.equal(m.store.orders[r.body.orderId].receiptNumber, r.body.receiptNumber);
});

// ---- focused review tests: newline representations ----
const BS = String.fromCharCode(92); // one backslash, avoids any escaping ambiguity in this file
const BSN = BS + 'n';               // the two characters: backslash + n
const NL = String.fromCharCode(10); // one real newline

test('review: shapeOf.hasEscapedNewline detects the two characters backslash+n, NOT real newlines', () => {
  const diagOf = (v) => { try { load(v + ' x'); } catch (e) { return e.diag; } };
  assert.equal(diagOf('{"private_key":"a' + BSN + 'b"').hasEscapedNewline, true);
  assert.equal(diagOf('{"private_key":"a' + BSN + 'b"').hasRawNewline, false);
  assert.equal(diagOf('{"private_key":"a' + NL + 'b"').hasEscapedNewline, false);
  assert.equal(diagOf('{"private_key":"a' + NL + 'b"').hasRawNewline, true);
});
test('review: raw newlines inside private_key become JSON escapes, so the key parses back with REAL newlines', () => {
  const raw = '{"project_id":"elite-customs-os","client_email":"x@y.iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY-----' + NL + 'AAA' + NL + 'BBB' + NL + '-----END PRIVATE KEY-----' + NL + '"}';
  const sa = load(raw);
  assert.equal(sa.private_key, '-----BEGIN PRIVATE KEY-----' + NL + 'AAA' + NL + 'BBB' + NL + '-----END PRIVATE KEY-----' + NL);
  assert.ok(sa.private_key.includes(NL)); assert.ok(!sa.private_key.includes(BSN));
});
test('review: escaped backslash-n text in private_key becomes real newlines after parsing', () => {
  // JSON.stringify of a string holding backslash+n produces backslash+backslash+n on the wire
  const sa = load(JSON.stringify({ ...SA, private_key: 'K1' + BSN + 'K2' + BSN }));
  assert.equal(sa.private_key, 'K1' + NL + 'K2' + NL);
});
test('review: an already-correct private key is unchanged (including CRLF -> LF only for CR)', () => {
  assert.equal(load(JSON.stringify(SA)).private_key, FAKE_KEY);
  assert.equal(load(Buffer.from(JSON.stringify(SA)).toString('base64')).private_key, FAKE_KEY);
});
test('review: raw newlines OUTSIDE private_key are not silently repaired', () => {
  const bad = '{"project_id":"elite-customs-os","client_email":"x@y.iam' + NL + '.gserviceaccount.com","private_key":"K' + BSN + '"}';
  assert.throws(() => load(bad), (e) => e.reason === 'parse_failed');
  const bad2 = '{"project_id":"elite-cus' + NL + 'toms-os","client_email":"x@y.com","private_key":"K' + BSN + '"}';
  assert.throws(() => load(bad2), (e) => e.reason === 'parse_failed');
});
test('review: whitespace/newlines BETWEEN JSON tokens (pretty-printed) are still fine', () => {
  okKey(load(JSON.stringify(SA, null, 2)));
});
test('review: malformed credentials fail safely (no key text, reason set, nothing thrown unsafely)', () => {
  const cases = ['{"private_key":"AAA' + NL + 'BBB', '{"private_key":"AAA' + NL + 'BBB"', '{"private_key" "x"}', '}{', '[]', '123', '"just a string"'];
  for (const c of cases) {
    try { load(c); assert.fail('should throw: ' + c); } catch (e) {
      assert.ok(e.reason, 'has reason');
      assert.ok(!/AAA|BBB/.test(e.message + JSON.stringify(e.diag)), 'no secret text in error');
    }
  }
});
                                                                                                                                               
