// POST /api/trackOrder  { q: "<phone | receipt number | order id>" }            -> { orders: [...] }
//                       { q: "<phone>", loyalty: true }                          -> { count }
// Replaces the browser's direct reads of `orders`, which firestore.rules allowed to anyone (see ATTACK_REPORT.md #1).
// Same lookup semantics as the old track.html; returns an allow-listed, PII-minimised shape only.
const { getAdmin } = require('../lib/comms-admin');
const { phoneKey } = require('../lib/comms-core');

const hits = new Map();   // best-effort per-instance limiter: 20 lookups/min/IP
function limited(ip) { const n = Date.now(), a = (hits.get(ip) || []).filter((t) => n - t < 60000); a.push(n); hits.set(ip, a); return a.length > 20; }
const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);
function mask(p) { const s = String(p || '').replace(/\D/g, ''); return s.length > 4 ? s.slice(0, 2) + '•'.repeat(s.length - 5) + s.slice(-3) : ''; }
function shape(id, o) {
  const total = Number(o.total || 0), paid = Number(o.amountPaid || 0);
  return { id, receiptNumber: o.receiptNumber || null, customerName: o.customerName || '', phone: mask(o.phone),
    items: Array.isArray(o.items) ? o.items.slice(0, 50).map((i) => ({ name: String(i.name || '').slice(0, 200), qty: Number(i.qty || 1), unitPrice: Number(i.unitPrice || 0), lineTotal: Number(i.lineTotal || 0) })) : [],
    description: typeof o.description === 'string' ? o.description.slice(0, 2000) : '', productionStatus: o.productionStatus || 'received',
    total, amountPaid: paid, balance: Math.max(0, total - paid), createdAt: ms(o.createdAt), updatedAt: ms(o.updatedAt),
    artworkUrl: typeof o.artworkUrl === 'string' && /^https:\/\/[^\s"'<>`\\]+$/.test(o.artworkUrl) ? o.artworkUrl : null,
    artworkFilename: o.artworkFilename ? String(o.artworkFilename).slice(0, 200) : null, reviewSubmitted: o.reviewSubmitted === true };
}
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const ip = String(req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
  if (limited(ip)) return res.status(429).json({ error: 'Too many searches. Wait a minute and try again.' });
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const raw = typeof b.q === 'string' ? b.q.trim().slice(0, 60) : '';
  if (raw.length < 3) return res.status(400).json({ error: 'Enter a phone number or receipt number' });
  try {
    const { db } = getAdmin(process.env);
    const orders = db.collection('orders');
    const isPhone = /^[0-9+\s-]{6,}$/.test(raw);
    if (b.loyalty === true) {
      if (!isPhone) return res.status(400).json({ error: 'Phone number required' });
      const s = await orders.where('phoneKey', '==', phoneKey(raw)).limit(20).get();
      return res.status(200).json({ count: s.size });
    }
    let docs = [];
    if (isPhone) {
      let s = await orders.where('phoneKey', '==', phoneKey(raw)).orderBy('createdAt', 'desc').limit(10).get();
      if (s.empty) s = await orders.where('phone', '==', raw).orderBy('createdAt', 'desc').limit(10).get();
      s.forEach((d) => docs.push(d));
    } else {
      const s = await orders.where('receiptNumber', '==', raw.toUpperCase()).limit(5).get();
      s.forEach((d) => docs.push(d));
      if (!docs.length && /^[A-Za-z0-9_-]{6,40}$/.test(raw)) { const d = await orders.doc(raw).get(); if (d.exists) docs.push(d); }
    }
    return res.status(200).json({ orders: docs.map((d) => shape(d.id, d.data())) });
  } catch (e) {
    const ref = 'ERR-' + Math.random().toString(36).slice(2, 8).toUpperCase();
    console.error(ref, e && e.message);
    return res.status(500).json({ error: 'Something went wrong (' + ref + ')' });
  }
};
