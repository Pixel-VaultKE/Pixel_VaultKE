'use strict';
// Signed Cloudinary upload parameters. The browser may only upload with a server-issued signature:
// folder, timestamp and allowed formats are fixed here, never chosen by the client.
// Needs env: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET. Without them -> 503 (fail closed).
// NOT wired into customer.html yet: switching requires disabling the unsigned preset in Cloudinary (live config, owner decision).
const crypto = require('crypto');
const hits = new Map();
function limited(ip, now) { const w = (hits.get(ip) || []).filter((t) => now - t < 60000); w.push(now); hits.set(ip, w); return w.length > 20; }
function buildSignature(params, secret) {
  const s = Object.keys(params).sort().map((k) => k + '=' + params[k]).join('&');
  return crypto.createHash('sha1').update(s + secret).digest('hex');
}
function signImpl(env, ip, now) {
  const cloud = env.CLOUDINARY_CLOUD_NAME, key = env.CLOUDINARY_API_KEY, secret = env.CLOUDINARY_API_SECRET;
  if (!cloud || !key || !secret) return { status: 503, body: { error: 'Uploads not configured' } };
  if (limited(ip || 'x', now)) return { status: 429, body: { error: 'Too many requests' } };
  const params = { allowed_formats: 'jpg,jpeg,png,webp,pdf', folder: 'pixelhub/customer-artwork', timestamp: Math.floor(now / 1000) };
  return { status: 200, body: { cloudName: cloud, apiKey: key, signature: buildSignature(params, secret), params, maxBytes: 10 * 1024 * 1024 } };
}
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const ip = String((req.headers['x-forwarded-for'] || '')).split(',')[0].trim();
  const r = signImpl(process.env, ip, Date.now()); return res.status(r.status).json(r.body);
};
module.exports.signImpl = signImpl; module.exports.buildSignature = buildSignature;
