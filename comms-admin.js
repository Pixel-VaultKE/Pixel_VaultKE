'use strict';
// Firebase Admin bootstrap for the Communication Centre endpoints. Credentials come ONLY from
// the FIREBASE_SERVICE_ACCOUNT env var (raw JSON or base64 JSON) and are never logged or returned.
let cached = null;
function loadServiceAccount(raw, expectedProject) {
  if (!raw || typeof raw !== 'string') throw new Error('FIREBASE_SERVICE_ACCOUNT is not set');
  let text = raw.trim();
  if (text[0] !== '{') { try { text = Buffer.from(text, 'base64').toString('utf8'); } catch (e) { /* fall through */ } }
  let sa; try { sa = JSON.parse(text); } catch (e) { throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON'); }
  if (!sa || !sa.client_email || !sa.private_key || !sa.project_id) throw new Error('FIREBASE_SERVICE_ACCOUNT is missing fields');
  sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  if (sa.project_id !== expectedProject) throw new Error('service account project does not match expected project');
  return sa;
}
function getAdmin(env) {
  if (cached) return cached;
  const admin = require('firebase-admin');
  const project = env.FIREBASE_PROJECT_ID || 'elite-customs-os';
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(loadServiceAccount(env.FIREBASE_SERVICE_ACCOUNT, project)) });
  cached = { admin, db: admin.firestore(), auth: admin.auth(), inc: (n) => admin.firestore.FieldValue.increment(n) };
  return cached;
}
module.exports = { getAdmin, loadServiceAccount };
