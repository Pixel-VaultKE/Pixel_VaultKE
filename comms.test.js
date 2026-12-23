'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../lib/comms-core');
const { makeService } = require('../lib/comms-service');

// ---- in-memory Firestore double (only what the service uses) ----
function fakeDb() {
  const store = {};
  const c = (n) => store[n] || (store[n] = {});
  const setPath = (o, path, v) => { const p = path.split('.'); let t = o; while (p.length > 1) { const k = p.shift(); t = t[k] = t[k] || {}; } const l = p[0]; t[l] = (v && v.__inc !== undefined) ? (t[l] || 0) + v.__inc : v; };
  const mkSnap = (id, d) => ({ id, exists: d !== undefined, data: () => d && JSON.parse(JSON.stringify(d), (k, v) => v) });
  let auto = 0;
  const doc = (n, id) => ({ id,
    get: async () => mkSnap(id, c(n)[id]),
    set: async (d, o) => { if (o && o.merge && c(n)[id]) { for (const k of Object.keys(d)) { if (d[k] && typeof d[k] === 'object' && !d[k].__inc && c(n)[id][k] && typeof c(n)[id][k] === 'object') Object.assign(c(n)[id][k], d[k]); else c(n)[id][k] = d[k]; } } else c(n)[id] = Object.assign({}, d); },
    create: async (d) => { if (c(n)[id]) { const e = new Error('ALREADY_EXISTS'); e.code = 6; throw e; } c(n)[id] = Object.assign({}, d); },
    update: async (d) => { if (!c(n)[id]) throw new Error('NOT_FOUND'); for (const k of Object.keys(d)) setPath(c(n)[id], k, d[k]); } });
  const query = (n, f) => ({ where: (k, _o, v) => query(n, (x) => f(x) && x[k] === v), limit: () => query(n, f),
    get: async () => { const ds = Object.entries(c(n)).filter(([, d]) => f(d)).map(([id, d]) => mkSnap(id, d)); return { empty: !ds.length, size: ds.length, forEach: (fn) => ds.forEach(fn) }; } });
  return { store, collection: (n) => Object.assign(query(n, () => true), { doc: (id) => doc(n, id || 'auto' + (++auto)) }) };
}
function setup(envOver, fetchImpl) {
  const db = fakeDb(); let t = 1000;
  const env = Object.assign({ SMS_MODE: 'dry_run' }, envOver || {});
  const svc = makeService({ db, inc: (n) => ({ __inc: n }), env, fetchImpl: fetchImpl || (async () => { throw new Error('network must not be used'); }), now: () => ++t });
  return { db, svc, env };
}
const seedContact = (db, key, name, status) => { db.store.commsContacts = db.store.commsContacts || {}; db.store.commsContacts[key] = { name, phone: '0' + key, phoneKey: key, consent: { status: status || 'unknown' }, orderCount: 1, totalSpent: 100, lastOrderAt: 1 }; };

test('phone normalisation and validation', () => {
  assert.equal(core.phoneKey('+254 722 912 595'), '722912595');
  assert.equal(core.toE164('0722912595'), '+254722912595');
  assert.equal(core.toE164('0110123456'), '+254110123456');
  assert.equal(core.toE164('12345'), null);
});

test('campaign example message renders, includes STOP footer once', () => {
  const tpl = 'Hello [Customer Name],\n\nPixel Hub is entering 2027 with fresh designs and customization services!\n\nExplore our website:\n{{website}}\n\nJoin our WhatsApp community:\n{{whatsapp}}';
  const r = core.renderMessage(tpl, { name: 'Wanjiru' }, { whatsappInviteUrl: 'https://chat.whatsapp.com/ABCDEFGHIJ12' });
  assert.ok(r.ok); assert.match(r.text, /^Hello Wanjiru,/); assert.match(r.text, /https:\/\/leyke\.co\.ke/);
  assert.match(r.text, /chat\.whatsapp\.com\/ABCDEFGHIJ12/); assert.equal((r.text.match(/reply STOP/gi) || []).length, 1);
});
test('missing WhatsApp URL refuses to render rather than send a broken placeholder', () => {
  assert.deepEqual(core.renderMessage('Join {{whatsapp}}', { name: 'A' }, {}), { ok: false, error: 'missing_whatsapp_url' });
  assert.equal(core.renderMessage('Hi [CONFIGURABLE GROUP INVITATION]', { name: 'A' }, {}).ok, false);
});
test('eligibility: promo needs opt-in; opted-out blocks everything', () => {
  assert.equal(core.eligibility({ phone: '0722912595', consent: { status: 'unknown' } }, 'promo').reason, 'no_consent');
  assert.equal(core.eligibility({ phone: '0722912595', consent: { status: 'opted_in' } }, 'promo').ok, true);
  assert.equal(core.eligibility({ phone: '0722912595', consent: { status: 'opted_out' } }, 'service').reason, 'opted_out');
  assert.equal(core.eligibility({ phone: '0722912595' }, 'service').ok, true);
});
test('STOP detection', () => { for (const s of ['STOP', ' stop ', 'Stop.', 'unsubscribe']) assert.ok(core.isStopMessage(s)); assert.ok(!core.isStopMessage('please stop by tomorrow')); });

test('dry_run never touches the network and is never reported as sent', async () => {
  const { db, svc } = setup();
  seedContact(db, '722912595', 'Wanjiru', 'opted_in');
  const c = await svc.createCampaign({ name: 'T', body: 'Hi {{firstName}}', keys: ['722912595'] }, 'uid1');
  const r = await svc.sendBatch({ campaignId: c.campaignId, keys: ['722912595'] });
  assert.equal(r.results[0].status, 'dry_run');
  const d = await svc.campaignDetail({ campaignId: c.campaignId });
  assert.equal(d.campaign.counts.dry_run, 1); assert.equal(d.campaign.counts.sent, 0);
});
test('live mode without credentials fails loudly, nothing marked sent', async () => {
  const { db, svc } = setup({ SMS_MODE: 'live' });
  seedContact(db, '722912595', 'W', 'opted_in');
  const c = await svc.createCampaign({ name: 'T', body: 'Hi', keys: ['722912595'] });
  const r = await svc.sendBatch({ campaignId: c.campaignId, keys: ['722912595'] });
  assert.equal(r.results[0].status, 'failed'); assert.equal(r.results[0].reason, 'sms_not_configured');
});
test('live send: provider accept -> sent, reject -> failed, correct request shape', async () => {
  const calls = [];
  const f = async (url, opt) => { calls.push({ url, opt }); const num = new URLSearchParams(opt.body).get('to');
    const ok = num === '+254722912595';
    return { ok: true, status: 201, text: async () => JSON.stringify({ SMSMessageData: { Recipients: [ ok ? { statusCode: 101, status: 'Success', messageId: 'ATXid_1', cost: 'KES 0.8000', number: num } : { statusCode: 403, status: 'InvalidPhoneNumber' } ] } }) }; };
  const { db, svc } = setup({ SMS_MODE: 'live', AT_API_KEY: 'k', AT_USERNAME: 'pixelhub', AT_SENDER_ID: 'PIXELHUB' }, f);
  seedContact(db, '722912595', 'A', 'opted_in'); seedContact(db, '711000000', 'B', 'opted_in');
  const c = await svc.createCampaign({ name: 'T', body: 'Hi {{firstName}}', keys: ['722912595', '711000000'] });
  const r = await svc.sendBatch({ campaignId: c.campaignId, keys: ['722912595', '711000000'] });
  assert.deepEqual(r.results.map((x) => x.status).sort(), ['failed', 'sent']);
  assert.equal(calls[0].url, 'https://api.africastalking.com/version1/messaging');
  assert.equal(calls[0].opt.headers.apiKey, 'k'); const p = new URLSearchParams(calls[0].opt.body);
  assert.equal(p.get('username'), 'pixelhub'); assert.equal(p.get('from'), 'PIXELHUB'); assert.match(p.get('message'), /reply STOP/);
});
test('non-consenting and opted-out customers are never messaged', async () => {
  const { db, svc } = setup();
  seedContact(db, '722912595', 'A', 'unknown'); seedContact(db, '711000000', 'B', 'opted_out'); seedContact(db, '733000000', 'C', 'opted_in');
  const c = await svc.createCampaign({ name: 'T', body: 'Hi', keys: ['722912595', '711000000', '733000000'] });
  assert.equal(c.eligible, 1); assert.equal(c.ineligible.no_consent, 1); assert.equal(c.ineligible.opted_out, 1);
  const r = await svc.sendBatch({ campaignId: c.campaignId, keys: ['722912595', '711000000', '733000000'] });
  assert.equal(r.results.length, 1);
});
test('consent revoked after campaign creation is re-checked at send time', async () => {
  const { db, svc } = setup(); seedContact(db, '722912595', 'A', 'opted_in');
  const c = await svc.createCampaign({ name: 'T', body: 'Hi', keys: ['722912595'] });
  await svc.setConsent({ keys: ['722912595'], status: 'opted_out' });
  const r = await svc.sendBatch({ campaignId: c.campaignId, keys: ['722912595'] });
  assert.equal(r.results[0].status, 'skipped'); assert.equal(r.results[0].reason, 'opted_out');
});
test('retrying a batch never double-sends', async () => {
  const { db, svc } = setup(); seedContact(db, '722912595', 'A', 'opted_in');
  const c = await svc.createCampaign({ name: 'T', body: 'Hi', keys: ['722912595'] });
  await svc.sendBatch({ campaignId: c.campaignId, keys: ['722912595'] });
  const r2 = await svc.sendBatch({ campaignId: c.campaignId, keys: ['722912595'] });
  assert.equal(r2.results[0].status, 'duplicate_skipped');
  assert.equal(Object.keys(db.store.commsMessages).length, 1);
});
test('opt-in requires a recorded method; opt-out cannot be silently reversed', async () => {
  const { db, svc } = setup(); seedContact(db, '722912595', 'A', 'opted_out');
  await assert.rejects(() => svc.setConsent({ keys: ['722912595'], status: 'opted_in' }), /how consent/);
  const r = await svc.setConsent({ keys: ['722912595'], status: 'opted_in', method: 'asked in shop' });
  assert.equal(r.blockedOptOut, 1); assert.equal(db.store.commsContacts['722912595'].consent.status, 'opted_out');
});
test('CSV import: dedupes, rejects invalid, consent only when admin declares it, keeps opt-outs', async () => {
  const { db, svc } = setup(); seedContact(db, '711000000', 'Old', 'opted_out');
  const rows = [{ name: 'A', phone: '0722912595', consent: 'yes' }, { name: 'A dup', phone: '+254722912595' }, { name: 'bad', phone: '123' }, { name: 'B', phone: '0711000000', consent: 'yes' }];
  const r = await svc.importContacts({ rows, consentDeclared: true }, 'u');
  assert.equal(r.added, 1); assert.equal(r.duplicatesInFile, 1); assert.equal(r.invalid, 1); assert.equal(r.optOutKept, 1);
  assert.equal(db.store.commsContacts['711000000'].consent.status, 'opted_out');
  const { db: db2, svc: s2 } = setup(); await s2.importContacts({ rows: [{ name: 'A', phone: '0722912595', consent: 'yes' }] }, 'u');
  assert.equal(db2.store.commsContacts['722912595'].consent.status, 'unknown');
});
test('sync from orders creates unknown-consent contacts and never alters existing consent', async () => {
  const { db, svc } = setup(); seedContact(db, '722912595', 'A', 'opted_in');
  db.store.orders = { o1: { customerName: 'A', phone: '0722912595', total: 500, createdAt: { toMillis: () => 5 } }, o2: { customerName: 'N', phone: '0700111222', total: 200, createdAt: { toMillis: () => 9 } } };
  const r = await svc.syncContacts();
  assert.equal(r.added, 1); assert.equal(db.store.commsContacts['722912595'].consent.status, 'opted_in'); assert.equal(db.store.commsContacts['700111222'].consent.status, 'unknown');
  assert.equal(db.store.commsContacts['722912595'].totalSpent, 500);
});
test('delivery report updates message and campaign counters; failed report carries reason', async () => {
  const f = async () => ({ ok: true, status: 201, text: async () => JSON.stringify({ SMSMessageData: { Recipients: [{ statusCode: 101, messageId: 'ATXid_9', status: 'Success' }] } }) });
  const { db, svc } = setup({ SMS_MODE: 'live', AT_API_KEY: 'k', AT_USERNAME: 'u' }, f); seedContact(db, '722912595', 'A', 'opted_in');
  const c = await svc.createCampaign({ name: 'T', body: 'Hi', keys: ['722912595'] }); await svc.sendBatch({ campaignId: c.campaignId, keys: ['722912595'] });
  await svc.handleDlr({ id: 'ATXid_9', status: 'Failed', failureReason: 'AbsentSubscriber' });
  const d = await svc.campaignDetail({ campaignId: c.campaignId });
  assert.equal(d.campaign.counts.sent, 0); assert.equal(d.campaign.counts.failed, 1); assert.equal(d.messages[0].failureReason, 'AbsentSubscriber');
});
test('inbound STOP opts the customer out (and creates the record if unknown)', async () => {
  const { db, svc } = setup(); seedContact(db, '722912595', 'A', 'opted_in');
  assert.equal((await svc.handleInbound({ from: '+254722912595', text: 'STOP' })).optedOut, true);
  assert.equal(db.store.commsContacts['722912595'].consent.status, 'opted_out'); assert.equal(db.store.commsContacts['722912595'].name, 'A');
  await svc.handleInbound({ from: '+254799999999', text: 'stop' }); assert.equal(db.store.commsContacts['799999999'].consent.status, 'opted_out');
  assert.equal((await svc.handleInbound({ from: '+254722912595', text: 'hello' })).optedOut, false);
});
test('settings validation: only genuine WhatsApp links and https website', async () => {
  const { svc } = setup();
  await assert.rejects(() => svc.saveSettings({ whatsappInviteUrl: 'https://evil.example/x' }), /WhatsApp link/);
  await assert.rejects(() => svc.saveSettings({ websiteUrl: 'http://leyke.co.ke' }), /https/);
  const s = await svc.saveSettings({ whatsappInviteUrl: 'https://chat.whatsapp.com/ABCDEFGHIJ12', websiteUrl: 'https://leyke.co.ke' });
  assert.equal(s.whatsappInviteUrl, 'https://chat.whatsapp.com/ABCDEFGHIJ12');
});
