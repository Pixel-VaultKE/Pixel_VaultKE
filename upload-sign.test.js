'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('crypto');
const u = require('../api/uploadSign'); const env = { CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 'sekret' };
test('fails closed (503) when credentials are missing', () => assert.equal(u.signImpl({}, '1.1.1.1', 1e12).status, 503));
test('signature matches Cloudinary scheme and never leaks the secret', () => {
  const r = u.signImpl(env, '2.2.2.2', 1e12); assert.equal(r.status, 200);
  const exp = crypto.createHash('sha1').update('allowed_formats=jpg,jpeg,png,webp,pdf&folder=pixelhub/customer-artwork&timestamp=' + Math.floor(1e12 / 1000) + 'sekret').digest('hex');
  assert.equal(r.body.signature, exp); assert.ok(!JSON.stringify(r.body).includes('sekret'));
});
test('client cannot choose folder or formats: params are fixed server-side', () => { const r = u.signImpl(env, '3.3.3.3', 1e12); assert.equal(r.body.params.folder, 'pixelhub/customer-artwork'); });
test('rate limit: 21st request in a minute is refused', () => { let r; for (let i = 0; i < 21; i++) r = u.signImpl(env, '4.4.4.4', 1e12 + i); assert.equal(r.status, 429); });
