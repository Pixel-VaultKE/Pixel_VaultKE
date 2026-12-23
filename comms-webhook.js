// Africa's Talking callbacks (configure in their dashboard):
//   Delivery reports:  https://<your-domain>/api/comms-webhook?type=dlr&secret=<COMMS_WEBHOOK_SECRET>
//   Incoming messages: https://<your-domain>/api/comms-webhook?type=inbound&secret=<COMMS_WEBHOOK_SECRET>
// The shared secret in the URL is the only authentication these callbacks have, so keep it long and private.
const crypto = require('crypto');
const { makeService } = require('../lib/comms-service');
const { getAdmin } = require('../lib/comms-admin');

function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).send('POST only');
  const secret = process.env.COMMS_WEBHOOK_SECRET;
  if (!secret) return res.status(503).send('webhook not configured');
  if (!safeEqual(req.query && req.query.secret, secret)) return res.status(401).send('unauthorized');
  try {
    const { db, inc } = getAdmin(process.env);
    const svc = makeService({ db, inc, env: process.env, fetchImpl: fetch, now: () => Date.now() });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    if (req.query.type === 'dlr') await svc.handleDlr(b);
    else if (req.query.type === 'inbound') await svc.handleInbound({ from: b.from, text: b.text });
    else return res.status(400).send('unknown type');
    return res.status(200).send('ok');
  } catch (e) {
    console.error('comms-webhook error:', e && e.message);
    return res.status(500).send('error');
  }
};
