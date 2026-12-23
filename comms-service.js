'use strict';
// Pixel Hub — Communication Centre service layer. Dependencies are injected
// ({ db, inc, env, fetchImpl, now }) so the same code runs on Firebase Admin in production
// and on an in-memory store in tests/comms-service.test.js.
const core = require('./comms-core');

const COLL = { contacts: 'commsContacts', campaigns: 'commsCampaigns', messages: 'commsMessages', settings: 'commsSettings' };
const WA_URL = /^https:\/\/(chat\.whatsapp\.com\/[A-Za-z0-9]{10,}|wa\.me\/[A-Za-z0-9/_?=&%.+-]+|whatsapp\.com\/channel\/[A-Za-z0-9]{10,})$/;

function bad(msg) { const e = new Error(msg); e.code = 'invalid-argument'; return e; }
function isAlreadyExists(e) { return e && (e.code === 6 || e.code === 'already-exists' || /ALREADY_EXISTS/.test(String(e.message))); }

function makeService(ctx) {
  const { db, inc, env, fetchImpl, now } = ctx;
  const col = (n) => db.collection(n);

  async function getSettings() {
    const s = await col(COLL.settings).doc('config').get();
    const d = s.exists ? s.data() : {};
    return { websiteUrl: d.websiteUrl || core.SITE_DEFAULT, whatsappInviteUrl: d.whatsappInviteUrl || '' };
  }

  async function saveSettings(p) {
    const website = String(p.websiteUrl || '').trim();
    const wa = String(p.whatsappInviteUrl || '').trim();
    if (website && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(website)) throw bad('Website URL must start with https://');
    if (wa && !WA_URL.test(wa)) throw bad('WhatsApp link must be a chat.whatsapp.com invite, wa.me link or WhatsApp channel link');
    await col(COLL.settings).doc('config').set({ websiteUrl: website || core.SITE_DEFAULT, whatsappInviteUrl: wa, updatedAt: now() }, { merge: true });
    return getSettings();
  }

  async function status() {
    return {
      mode: core.smsMode(env), configured: core.smsConfigured(env), provider: 'africastalking',
      senderIdSet: !!env.AT_SENDER_ID, webhookSecretSet: !!env.COMMS_WEBHOOK_SECRET,
      settings: await getSettings()
    };
  }

  async function listContacts() {
    const snap = await col(COLL.contacts).limit(5000).get();
    const out = [];
    snap.forEach((d) => out.push(Object.assign({ id: d.id }, d.data())));
    return { contacts: out };
  }

  // Build/refresh contacts from real orders. Consent is NEVER touched for existing contacts and
  // is "unknown" (not eligible for promotions) for new ones.
  async function syncContacts() {
    const orders = await col('orders').limit(5000).get();
    const agg = {};
    orders.forEach((o) => {
      const d = o.data();
      const key = core.phoneKey(d.phoneKey || d.phone);
      if (!/^\d{9}$/.test(key)) return;
      const t = d.createdAt && typeof d.createdAt.toMillis === 'function' ? d.createdAt.toMillis() : 0;
      const a = agg[key] || (agg[key] = { name: '', phone: '', orderCount: 0, totalSpent: 0, lastOrderAt: 0, nameAt: -1 });
      a.orderCount += 1; a.totalSpent += Number(d.total || 0) || 0;
      if (t > a.lastOrderAt) a.lastOrderAt = t;
      if (d.customerName && t >= a.nameAt) { a.name = String(d.customerName).slice(0, 120); a.nameAt = t; }
      if (!a.phone && d.phone) a.phone = String(d.phone).slice(0, 30);
    });
    let added = 0, updated = 0;
    for (const key of Object.keys(agg)) {
      const a = agg[key];
      const ref = col(COLL.contacts).doc(key);
      const ex = await ref.get();
      const stats = { orderCount: a.orderCount, totalSpent: a.totalSpent, lastOrderAt: a.lastOrderAt, updatedAt: now() };
      if (ex.exists) { await ref.set(Object.assign({}, ex.data().name ? {} : { name: a.name }, stats), { merge: true }); updated++; }
      else {
        await ref.set(Object.assign({ name: a.name, phone: a.phone || ('0' + key), phoneKey: key, source: 'orders', createdAt: now(), consent: { status: 'unknown' } }, stats));
        added++;
      }
    }
    return { added, updated, ordersScanned: orders.size };
  }

  async function upsertContact(p) {
    const key = core.phoneKey(p.phone);
    if (!core.toE164(p.phone)) throw bad('Enter a valid Kenyan mobile number');
    const ref = col(COLL.contacts).doc(key);
    const ex = await ref.get();
    const name = String(p.name || '').trim().slice(0, 120);
    if (ex.exists) { await ref.set({ name: name || ex.data().name || '', updatedAt: now() }, { merge: true }); return { key, created: false }; }
    await ref.set({ name, phone: String(p.phone).trim().slice(0, 30), phoneKey: key, source: 'manual', createdAt: now(), updatedAt: now(), orderCount: 0, totalSpent: 0, lastOrderAt: 0, consent: { status: 'unknown' } });
    return { key, created: true };
  }

  async function setConsent(p, actor) {
    const keys = Array.isArray(p.keys) ? p.keys.slice(0, 1000) : [];
    if (!keys.length) throw bad('No contacts selected');
    if (!['opted_in', 'opted_out', 'unknown'].includes(p.status)) throw bad('Invalid consent status');
    const method = String(p.method || '').trim().slice(0, 120);
    if (p.status === 'opted_in' && method.length < 3) throw bad('Record how consent was given (e.g. "asked in shop", "signed form")');
    let changed = 0, blockedOptOut = 0, missing = 0;
    for (const key of keys) {
      const ref = col(COLL.contacts).doc(String(key));
      const ex = await ref.get();
      if (!ex.exists) { missing++; continue; }
      const cur = (ex.data().consent || {}).status || 'unknown';
      if (cur === 'opted_out' && p.status === 'opted_in' && !p.overrideOptOut) { blockedOptOut++; continue; }
      await ref.set({ consent: { status: p.status, at: now(), method: method || (p.status === 'opted_out' ? 'admin' : ''), note: String(p.note || '').slice(0, 200), by: actor || null }, updatedAt: now() }, { merge: true });
      changed++;
    }
    return { changed, blockedOptOut, missing };
  }

  async function importContacts(p, actor) {
    const rows = Array.isArray(p.rows) ? p.rows.slice(0, 2000) : [];
    const declared = p.consentDeclared === true;
    const seen = new Set();
    let added = 0, updated = 0, invalid = 0, duplicatesInFile = 0, consentApplied = 0, optOutKept = 0;
    for (const r of rows) {
      const key = core.phoneKey(r.phone);
      if (!core.toE164(r.phone)) { invalid++; continue; }
      if (seen.has(key)) { duplicatesInFile++; continue; }
      seen.add(key);
      const ref = col(COLL.contacts).doc(key);
      const ex = await ref.get();
      const wantsConsent = declared && /^(yes|y|true|1|opted_in)$/i.test(String(r.consent || '').trim());
      const name = String(r.name || '').trim().slice(0, 120);
      if (ex.exists) {
        const cur = (ex.data().consent || {}).status || 'unknown';
        const patch = { updatedAt: now() };
        if (!ex.data().name && name) patch.name = name;
        if (wantsConsent && cur === 'unknown') { patch.consent = { status: 'opted_in', at: now(), method: 'csv import (declared by admin)', by: actor || null }; consentApplied++; }
        if (wantsConsent && cur === 'opted_out') optOutKept++;
        await ref.set(patch, { merge: true }); updated++;
      } else {
        const consent = wantsConsent ? { status: 'opted_in', at: now(), method: 'csv import (declared by admin)', by: actor || null } : { status: 'unknown' };
        if (wantsConsent) consentApplied++;
        await ref.set({ name, phone: String(r.phone).trim().slice(0, 30), phoneKey: key, source: 'import', createdAt: now(), updatedAt: now(), orderCount: 0, totalSpent: 0, lastOrderAt: 0, consent });
        added++;
      }
    }
    return { added, updated, invalid, duplicatesInFile, consentApplied, optOutKept };
  }

  async function createCampaign(p, actor) {
    const name = String(p.name || '').trim().slice(0, 120);
    const body = String(p.body || '');
    const keys = Array.from(new Set(Array.isArray(p.keys) ? p.keys.map(String) : [])).slice(0, 5000);
    if (!name) throw bad('Give the campaign a name');
    if (!keys.length) throw bad('No recipients selected');
    const settings = await getSettings();
    const probe = core.renderMessage(body, { name: 'Test' }, settings);
    if (!probe.ok) throw bad('Message problem: ' + probe.error);
    const targetKeys = []; const ineligible = {};
    for (const k of keys) {
      const s = await col(COLL.contacts).doc(k).get();
      const e = core.eligibility(s.exists ? s.data() : null, 'promo');
      if (e.ok) targetKeys.push(k); else ineligible[e.reason] = (ineligible[e.reason] || 0) + 1;
    }
    if (!targetKeys.length) throw bad('None of the selected customers have recorded consent');
    const ref = col(COLL.campaigns).doc();
    await ref.set({ name, body, status: 'draft', mode: core.smsMode(env), targetKeys, createdBy: actor || null, createdAt: now(),
      counts: { targeted: targetKeys.length, sent: 0, delivered: 0, failed: 0, dry_run: 0, skipped: 0 } });
    return { campaignId: ref.id, eligible: targetKeys.length, ineligible };
  }

  async function deliver(cid, campaign, key, kind, bodyTpl, settings) {
    const msgRef = col(COLL.messages).doc(cid ? cid + '_' + key : 'one_' + now() + '_' + key);
    const cs = await col(COLL.contacts).doc(key).get();
    const contact = cs.exists ? cs.data() : null;
    const base = { campaignId: cid || null, contactKey: key, phone: contact ? contact.phone : null, kind, createdAt: now(), mode: core.smsMode(env) };
    const bump = async (field) => { if (cid) await col(COLL.campaigns).doc(cid).update({ ['counts.' + field]: inc(1) }); };
    const elig = core.eligibility(contact, kind);
    try { await msgRef.create(Object.assign({}, base, { status: 'queued' })); }
    catch (e) { if (isAlreadyExists(e)) return { key, status: 'duplicate_skipped' }; throw e; }
    if (!elig.ok) { await msgRef.update({ status: 'skipped', failureReason: elig.reason, updatedAt: now() }); await bump('skipped'); return { key, status: 'skipped', reason: elig.reason }; }
    const r = core.renderMessage(bodyTpl, contact, settings, { kind });
    if (!r.ok) { await msgRef.update({ status: 'skipped', failureReason: r.error, updatedAt: now() }); await bump('skipped'); return { key, status: 'skipped', reason: r.error }; }
    let res;
    try { res = await core.sendSms(env, fetchImpl, core.toE164(contact.phone || contact.phoneKey), r.text); }
    catch (e) { await msgRef.update({ status: 'failed', failureReason: 'sms_not_configured', updatedAt: now() }); await bump('failed'); return { key, status: 'failed', reason: 'sms_not_configured' }; }
    await msgRef.update({ body: r.text, status: res.status, providerMessageId: res.providerMessageId || null, failureReason: res.failureReason || null, cost: res.cost || null, updatedAt: now() });
    await bump(res.status === 'sent' ? 'sent' : res.status === 'dry_run' ? 'dry_run' : 'failed');
    return { key, status: res.status, reason: res.failureReason || null };
  }

  async function sendBatch(p) {
    const cid = String(p.campaignId || '');
    const cref = col(COLL.campaigns).doc(cid);
    const cs = await cref.get();
    if (!cs.exists) { const e = new Error('Campaign not found'); e.code = 'not-found'; throw e; }
    const camp = cs.data();
    const allowed = new Set(camp.targetKeys || []);
    const keys = (Array.isArray(p.keys) ? p.keys : []).map(String).filter((k) => allowed.has(k)).slice(0, 25);
    const settings = await getSettings();
    if (camp.status === 'draft') await cref.update({ status: 'sending', startedAt: now() });
    const results = [];
    for (let i = 0; i < keys.length; i += 5) {
      const part = await Promise.all(keys.slice(i, i + 5).map((k) => deliver(cid, camp, k, 'promo', camp.body, settings)));
      results.push(...part);
    }
    return { results };
  }

  async function closeCampaign(p) {
    await col(COLL.campaigns).doc(String(p.campaignId || '')).update({ status: 'completed', completedAt: now() });
    return { ok: true };
  }

  async function sendOne(p) {
    const key = core.phoneKey(p.phone || p.key);
    const kind = p.kind === 'service' ? 'service' : 'promo';
    if (!core.toE164(key)) throw bad('Enter a valid Kenyan mobile number');
    const ex = await col(COLL.contacts).doc(key).get();
    if (!ex.exists) throw bad('Add this customer to contacts first');
    const settings = await getSettings();
    const r = await deliver(null, null, key, kind, String(p.body || ''), settings);
    return r;
  }

  async function listCampaigns() {
    const snap = await col(COLL.campaigns).limit(100).get();
    const out = [];
    snap.forEach((d) => { const x = d.data(); out.push({ id: d.id, name: x.name, status: x.status, mode: x.mode, counts: x.counts, createdAt: x.createdAt }); });
    out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return { campaigns: out };
  }

  async function campaignDetail(p) {
    const cid = String(p.campaignId || '');
    const cs = await col(COLL.campaigns).doc(cid).get();
    if (!cs.exists) { const e = new Error('Campaign not found'); e.code = 'not-found'; throw e; }
    const c = cs.data(); delete c.targetKeys;
    const snap = await col(COLL.messages).where('campaignId', '==', cid).limit(5000).get();
    const messages = [];
    snap.forEach((d) => { const m = d.data(); messages.push({ id: d.id, contactKey: m.contactKey, phone: m.phone, status: m.status, failureReason: m.failureReason || null, updatedAt: m.updatedAt || m.createdAt }); });
    return { campaign: Object.assign({ id: cid }, c), messages };
  }

  // --- provider webhooks -------------------------------------------------
  async function handleDlr(p) {
    const pid = String(p.id || '');
    const next = core.mapDlrStatus(p.status);
    if (!pid || !next) return { updated: false };
    const snap = await col(COLL.messages).where('providerMessageId', '==', pid).limit(1).get();
    if (snap.empty) return { updated: false };
    let ref, prev, cid;
    snap.forEach((d) => { ref = col(COLL.messages).doc(d.id); prev = d.data().status; cid = d.data().campaignId; });
    if (prev === next) return { updated: false };
    await ref.update({ status: next, failureReason: next === 'failed' ? String(p.failureReason || p.status || 'failed').slice(0, 80) : null, updatedAt: now() });
    if (cid) {
      const upd = {};
      if (['sent', 'delivered', 'failed'].includes(prev)) upd['counts.' + prev] = inc(-1);
      upd['counts.' + next] = inc(1);
      await col(COLL.campaigns).doc(cid).update(upd);
    }
    return { updated: true, status: next };
  }

  async function handleInbound(p) {
    if (!core.isStopMessage(p.text)) return { optedOut: false };
    const key = core.phoneKey(p.from);
    if (!/^\d{9}$/.test(key)) return { optedOut: false };
    const ref = col(COLL.contacts).doc(key);
    const ex = await ref.get();
    const patch = { phoneKey: key, updatedAt: now(), consent: { status: 'opted_out', at: now(), method: 'sms reply STOP' } };
    if (!ex.exists) Object.assign(patch, { phone: '0' + key, source: 'inbound-stop', name: '', createdAt: now(), orderCount: 0, totalSpent: 0, lastOrderAt: 0 });
    await ref.set(patch, { merge: true });
    return { optedOut: true };
  }

  return { status, getSettings, saveSettings, listContacts, syncContacts, upsertContact, setConsent, importContacts,
    createCampaign, sendBatch, closeCampaign, sendOne, listCampaigns, campaignDetail, handleDlr, handleInbound };
}

module.exports = { makeService, COLL, WA_URL };
