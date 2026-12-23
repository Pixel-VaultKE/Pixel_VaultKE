'use strict';
// Pixel Hub — Customer Communication Centre: pure logic (no Firebase, no network of its own).
// Everything here is unit-tested in tests/comms-core.test.js. The provider is Africa's Talking
// (api.africastalking.com/version1/messaging, `apiKey` header, form-encoded body).

const SITE_DEFAULT = 'https://leyke.co.ke';
const STOP_FOOTER = 'To stop promotional messages, reply STOP.';
const STOP_WORDS = ['STOP', 'STOP ALL', 'STOPALL', 'UNSUBSCRIBE', 'END', 'QUIT', 'CANCEL', 'OPT OUT', 'OPTOUT'];

// Same rule the shop already uses for orders (shared.js normalizePhone): last 9 digits.
function phoneKey(raw) {
  return String(raw == null ? '' : raw).replace(/\D/g, '').slice(-9);
}

// Kenyan mobile numbers only: 7XXXXXXXX or 1XXXXXXXX after the country/trunk prefix.
function toE164(raw) {
  const k = phoneKey(raw);
  return /^[17]\d{8}$/.test(k) ? '+254' + k : null;
}

function firstName(name) {
  const n = String(name || '').trim().split(/\s+/)[0];
  return n || 'there';
}

// Placeholders: [Customer Name] and {{name}} / {{firstName}} / {{website}} / {{whatsapp}}.
function renderMessage(template, contact, settings, opts) {
  opts = opts || {};
  settings = settings || {};
  let t = String(template || '');
  const website = settings.websiteUrl || SITE_DEFAULT;
  const wa = settings.whatsappInviteUrl || '';
  if (/\{\{\s*whatsapp\s*\}\}/i.test(t) && !wa) return { ok: false, error: 'missing_whatsapp_url' };
  const name = String(contact && contact.name ? contact.name : '').trim() || 'there';
  t = t.replace(/\[\s*Customer Name\s*\]/gi, name)
       .replace(/\{\{\s*name\s*\}\}/gi, name)
       .replace(/\{\{\s*firstName\s*\}\}/gi, firstName(name))
       .replace(/\{\{\s*website\s*\}\}/gi, website)
       .replace(/\{\{\s*whatsapp\s*\}\}/gi, wa);
  if (/\{\{[^}]*\}\}|\[\s*CONFIGURABLE[^\]]*\]/i.test(t)) return { ok: false, error: 'unresolved_placeholder' };
  if (opts.kind !== 'service' && !/reply\s+stop/i.test(t)) t = t.replace(/\s+$/, '') + '\n' + STOP_FOOTER;
  t = t.trim();
  if (!t) return { ok: false, error: 'empty_message' };
  if (t.length > 640) return { ok: false, error: 'too_long' };
  return { ok: true, text: t };
}

// GSM-7 vs UCS-2 estimate (billing segments). Extended GSM chars count double; good enough for a preview.
const GSM = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;
function smsSegments(text) {
  const s = String(text || '');
  if (!s) return { segments: 0, length: 0, encoding: 'GSM-7' };
  const gsm = GSM.test(s);
  const single = gsm ? 160 : 70, multi = gsm ? 153 : 67;
  const segments = s.length <= single ? 1 : Math.ceil(s.length / multi);
  return { segments, length: s.length, encoding: gsm ? 'GSM-7' : 'UCS-2' };
}

// Who may receive what. Promotional messages need an explicit, recorded opt-in. Nothing is
// ever sent to an opted-out number, and imported/derived contacts default to "unknown" (not eligible).
function eligibility(contact, kind) {
  if (!contact || !toE164(contact.phone || contact.phoneKey)) return { ok: false, reason: 'invalid_phone' };
  const status = contact.consent && contact.consent.status ? contact.consent.status : 'unknown';
  if (status === 'opted_out') return { ok: false, reason: 'opted_out' };
  if (kind !== 'service' && status !== 'opted_in') return { ok: false, reason: 'no_consent' };
  return { ok: true };
}

function isStopMessage(text) {
  const t = String(text || '').trim().toUpperCase().replace(/[^A-Z ]/g, '').replace(/\s+/g, ' ');
  return STOP_WORDS.includes(t);
}

function smsMode(env) {
  const m = String((env && env.SMS_MODE) || 'dry_run').toLowerCase();
  return ['live', 'sandbox', 'dry_run'].includes(m) ? m : 'dry_run';
}

function smsConfigured(env) {
  return !!(env && env.AT_API_KEY && env.AT_USERNAME);
}

// Sends ONE message. Never reports success it did not get from the provider:
//   dry_run  -> { status:'dry_run' }           (nothing leaves the server)
//   live     -> 'sent' only on a provider acceptance code, otherwise 'failed' with the reason
//   missing credentials in live/sandbox -> throws Error('sms_not_configured')
async function sendSms(env, fetchImpl, to, message) {
  const mode = smsMode(env);
  if (mode === 'dry_run') return { status: 'dry_run', mode };
  if (!smsConfigured(env)) throw new Error('sms_not_configured');
  const host = mode === 'sandbox' ? 'https://api.sandbox.africastalking.com' : 'https://api.africastalking.com';
  const form = new URLSearchParams({ username: env.AT_USERNAME, to, message });
  if (env.AT_SENDER_ID) form.set('from', env.AT_SENDER_ID);
  let res, body;
  try {
    res = await fetchImpl(host + '/version1/messaging', {
      method: 'POST',
      headers: { apiKey: env.AT_API_KEY, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString()
    });
    const raw = await res.text();
    try { body = JSON.parse(raw); } catch (e) { body = null; }
  } catch (e) {
    return { status: 'failed', mode, failureReason: 'network_error' };
  }
  if (!res.ok) return { status: 'failed', mode, failureReason: res.status === 401 ? 'provider_auth_failed' : 'provider_http_' + res.status };
  const r = body && body.SMSMessageData && Array.isArray(body.SMSMessageData.Recipients) ? body.SMSMessageData.Recipients[0] : null;
  if (!r) return { status: 'failed', mode, failureReason: 'provider_no_recipient_result' };
  // Africa's Talking: 100 Processed, 101 Sent, 102 Queued = accepted; anything else = rejected.
  if ([100, 101, 102].includes(Number(r.statusCode))) {
    return { status: 'sent', mode, providerMessageId: r.messageId || null, cost: r.cost || null };
  }
  return { status: 'failed', mode, failureReason: String(r.status || 'provider_rejected').slice(0, 80) };
}

// Delivery-report callback -> our status.
function mapDlrStatus(s) {
  const v = String(s || '').toLowerCase();
  if (v === 'success' || v === 'delivered') return 'delivered';
  if (v === 'sent' || v === 'submitted' || v === 'buffered' || v === 'queued') return 'sent';
  if (v) return 'failed';
  return null;
}

// Segments used by the UI and by the server when a filter is applied (kept here so both agree).
function segmentOf(c, nowMs) {
  const orders = Number(c.orderCount || 0), spent = Number(c.totalSpent || 0);
  const last = Number(c.lastOrderAt || 0);
  const out = [];
  if (orders === 0) out.push('no_orders');
  if (orders === 1) out.push('new');
  if (orders >= 2) out.push('repeat');
  if (spent >= 5000) out.push('vip');
  if (last && nowMs - last > 90 * 86400000) out.push('lapsed');
  return out;
}

module.exports = {
  SITE_DEFAULT, STOP_FOOTER, phoneKey, toE164, firstName, renderMessage, smsSegments,
  eligibility, isStopMessage, smsMode, smsConfigured, sendSms, mapDlrStatus, segmentOf
};
