'use strict';
// Red-team tests of the HTTP layer. Firebase Admin is replaced by a stub (mock-level evidence only).
const test = require('node:test'); const assert = require('node:assert/strict'); const path = require('path');
let role = 'owner', verifyOk = true, revokedFlag = null;
const adminPath = require.resolve('../lib/comms-admin');
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { getAdmin: () => ({
  inc: (n) => n,
  auth: { verifyIdToken: async (t, rev) => { revokedFlag = rev; if (!verifyOk || t !== 'good') throw new Error('bad'); return { uid: 'u1' }; } },
  db: { collection: (n) => ({ doc: () => ({ get: async () => ({ exists: role !== null, data: () => ({ role, trialAdmin: role === 'trial' }) }) }), limit: () => ({ get: async () => ({ empty: true, size: 0, forEach() {} }) }) }) } }) } };
const comms = require('../api/comms'), hook = require('../api/comms-webhook');
const mkRes = () => { const r = { code: 200, headers: {}, setHeader(k, v) { r.headers[k] = v; }, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, send(b) { r.body = b; return r; } }; return r; };
const call = async (h, req) => { const res = mkRes(); await h(Object.assign({ method: 'POST', headers: {}, body: {}, query: {} }, req), res); return res; };
const auth = (t) => ({ authorization: 'Bearer ' + t });

test('GET rejected', async () => assert.equal((await call(comms, { method: 'GET' })).code, 405));
test('no token -> 401', async () => assert.equal((await call(comms, { body: { action: 'status' } })).code, 401));
test('forged/expired token -> 401', async () => assert.equal((await call(comms, { headers: auth('forged'), body: { action: 'status' } })).code, 401));
test('token revocation is checked', async () => { await call(comms, { headers: auth('good'), body: { action: 'status' } }); assert.equal(revokedFlag, true); });
for (const r of ['worker', 'customer', 'trial', null]) test('role ' + r + ' -> 403', async () => { role = r; assert.equal((await call(comms, { headers: auth('good'), body: { action: 'listContacts' } })).code, 403); role = 'owner'; });
test('unknown / prototype actions -> 400', async () => { for (const a of ['nope', '__proto__', 'constructor', undefined]) assert.equal((await call(comms, { headers: auth('good'), body: { action: a } })).code, 400); });
test('malformed body does not crash', async () => assert.equal((await call(comms, { headers: auth('good'), body: 'junk' })).code, 400));
test('rate limit kicks in after 60 calls/min', async () => { let last; for (let i = 0; i < 70; i++) last = await call(comms, { headers: auth('good'), body: { action: 'nope' } }); assert.equal(last.code, 429); });
test('webhook: unconfigured -> 503, wrong secret -> 401, wrong method -> 405', async () => {
  delete process.env.COMMS_WEBHOOK_SECRET; assert.equal((await call(hook, { query: { secret: 'x', type: 'dlr' } })).code, 503);
  process.env.COMMS_WEBHOOK_SECRET = 'sekret-value'; assert.equal((await call(hook, { query: { secret: 'wrong', type: 'dlr' } })).code, 401);
  assert.equal((await call(hook, { query: {}, })).code, 401); assert.equal((await call(hook, { method: 'GET', query: { secret: 'sekret-value' } })).code, 405);
});
test('webhook: right secret, unknown type -> 400', async () => assert.equal((await call(hook, { query: { secret: 'sekret-value', type: 'zzz' } })).code, 400));

test('artworkUrl attribute-breakout payloads are neutralised (server + render helper)', () => {
  const vm = require('vm'); const src = require('fs').readFileSync(path.join(__dirname, '../shared.js'), 'utf8');
  const m = /function escapeHtml[\s\S]*?\n}\n/.exec(src)[0] + /function safeUrl[\s\S]*?\n}\n/.exec(src)[0]; const ctx = {}; vm.runInNewContext(m + ';this.safeUrl=safeUrl', ctx);
  for (const bad of ['https://x" onmouseover="alert(1)', 'https://x onerror=alert(1)', 'javascript:alert(1)', 'https://a/<script>', "https://a'b", 'http://plain']) assert.equal(ctx.safeUrl(bad), '#', bad);
  assert.equal(ctx.safeUrl('https://res.cloudinary.com/x/y.png?a=1&b=2'), 'https://res.cloudinary.com/x/y.png?a=1&amp;b=2');
});
