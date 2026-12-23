// POST /api/comms  { action, ...params }   Authorization: Bearer <Firebase ID token>
// Owner/admin only (workers/{uid}.role). All Communication Centre data lives in collections that
// are NOT exposed to browsers by firestore.rules — they are reachable only through this endpoint.
const { makeService } = require('../lib/comms-service');
const { getAdmin } = require('../lib/comms-admin');

// Best-effort per-instance limiter (serverless instances are not shared): 60 calls/min/user.
const hits = new Map();
function limited(uid) { const now = Date.now(), a = (hits.get(uid) || []).filter((t) => now - t < 60000); a.push(now); hits.set(uid, a); return a.length > 60; }
const HTTP = { 'invalid-argument': 400, unauthenticated: 401, 'permission-denied': 403, 'not-found': 404, 'failed-precondition': 422 };
const ACTIONS = ['status', 'getSettings', 'saveSettings', 'listContacts', 'syncContacts', 'upsertContact', 'setConsent',
  'importContacts', 'createCampaign', 'sendBatch', 'closeCampaign', 'sendOne', 'listCampaigns', 'campaignDetail'];

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return res.status(401).json({ error: 'Sign in required' });
    const { db, auth, inc } = getAdmin(process.env);
    let decoded;
    try { decoded = await auth.verifyIdToken(m[1], true); } catch (e) { return res.status(401).json({ error: 'Session expired — sign in again' }); }
    const w = await db.collection('workers').doc(decoded.uid).get();
    const role = w.exists ? w.data().role : null;
    if (!(role === 'owner' || role === 'admin') || (role === 'admin' && w.data().trialAdmin === true)) {
      return res.status(403).json({ error: 'Owner or admin account required' });
    }
    if (limited(decoded.uid)) return res.status(429).json({ error: 'Too many requests — wait a minute' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (!ACTIONS.includes(body.action)) return res.status(400).json({ error: 'Unknown action' });
    const svc = makeService({ db, inc, env: process.env, fetchImpl: fetch, now: () => Date.now() });
    const needsActor = ['setConsent', 'importContacts', 'createCampaign'].includes(body.action);
    const out = needsActor ? await svc[body.action](body, decoded.uid) : await svc[body.action](body);
    return res.status(200).json(out);
  } catch (e) {
    if (e && HTTP[e.code]) return res.status(HTTP[e.code]).json({ error: e.message });
    const ref = 'ERR-' + Math.random().toString(36).slice(2, 8).toUpperCase();
    console.error(ref, e && e.message);           // message only — never credentials or request bodies
    return res.status(500).json({ error: 'Something went wrong (' + ref + ')' });
  }
};
