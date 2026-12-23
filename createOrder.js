// Vercel serverless route: POST /api/createOrder
// Replaces the Firebase callable of the same name (which required Cloud
// Functions / the Blaze plan). Same server-side rules: prices, wholesale tier,
// loyalty discount and totals are recomputed here from the live products
// collection; the browser only says WHICH products and how many.
// Writes use the Firebase Admin SDK, so Firestore rules for /orders stay closed
// to customers. Credentials come only from the FIREBASE_SERVICE_ACCOUNT env var
// and are never logged or returned.

class HttpsError extends Error {
  constructor(code, message, details) { super(message); this.name = 'HttpsError'; this.code = code; this.details = details; }
}

const STATUS = { 'invalid-argument': 400, 'failed-precondition': 422, 'resource-exhausted': 429, 'internal': 500 };
const EXPECTED_PROJECT = process.env.FIREBASE_PROJECT_ID || 'elite-customs-os';

// Accepts raw JSON or base64(JSON). Repairs the common "\\n instead of newline"
// paste problem in private_key. Error messages never include key material.
function loadServiceAccount(raw, expectedProject) {
  if (!raw || typeof raw !== 'string') throw new Error('FIREBASE_SERVICE_ACCOUNT is not set');
  let text = raw.trim();
  if (text[0] !== '{') { try { text = Buffer.from(text, 'base64').toString('utf8'); } catch (e) { /* fall through */ } }
  let sa;
  try { sa = JSON.parse(text); } catch (e) { throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON'); }
  if (!sa || typeof sa.client_email !== 'string' || typeof sa.private_key !== 'string' || typeof sa.project_id !== 'string') {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is missing project_id, client_email or private_key');
  }
  sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  if (sa.project_id !== expectedProject) {
    throw new Error('service account project_id "' + sa.project_id + '" does not match expected "' + expectedProject + '"');
  }
  return sa;
}

let deps = null;
function getDeps() {
  if (deps) return deps;
  const admin = require('firebase-admin');
  const sa = loadServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT, EXPECTED_PROJECT);
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(sa) });
  deps = { db: admin.firestore(), serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp() };
  return deps;
}

function newErrorRef() { return 'ERR-' + Math.random().toString(36).slice(2, 8).toUpperCase(); }

function cleanArtwork(a) {
  if (!a || typeof a !== 'object') return null;
  if (typeof a.url !== 'string' || a.url.length === 0 || a.url.length > 500 || a.url.indexOf('https://') !== 0 || /[\s"'<>`\\]/.test(a.url)) return null;
  return {
    url: a.url,
    filename: typeof a.filename === 'string' ? a.filename.slice(0, 200) : null,
    size: typeof a.size === 'number' && isFinite(a.size) ? a.size : null,
    uploadedAt: typeof a.uploadedAt === 'string' ? a.uploadedAt.slice(0, 40) : null
  };
}

async function createOrderImpl(data) {
  const d = getDeps();
  data = data && typeof data === 'object' ? data : {};
  const customerName = typeof data.customerName === 'string' ? data.customerName.trim() : '';
  const phone = typeof data.phone === 'string' ? data.phone.trim() : '';
  // SECURITY: never trust a browser-supplied loyalty key. Derived from the phone number itself (last 9 digits,
  // the same rule shared.js normalizePhone uses) so one customer cannot claim another's order history.
  const phoneKey = (String(data.phone || '').replace(/\D/g, '').slice(-9).length === 9) ? String(data.phone).replace(/\D/g, '').slice(-9) : '';
  const email = typeof data.email === 'string' && data.email.trim() ? data.email.trim().slice(0, 150) : null;
  const description = typeof data.description === 'string' ? data.description.slice(0, 2000) : '';
  // Same sanitiser customer.html already applies, repeated here because the
  // server must not trust the browser. Valid existing QR/marketing values pass
  // through unchanged, so attribution is preserved.
  const source = typeof data.source === 'string'
    ? (data.source.trim().toLowerCase().replace(/[^a-z0-9 _-]/g, '').slice(0, 40) || 'direct')
    : 'website';
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const artwork = cleanArtwork(data.artwork);

  // Same shape limits the old Firestore rule enforced on customerName/phone —
  // kept here since this function bypasses those rules entirely (Admin SDK
  // writes are not subject to security rules).
  if (!customerName || customerName.length >= 200) {
    throw new HttpsError('invalid-argument', 'Enter a valid name.');
  }
  if (!phone || phone.length >= 30) {
    throw new HttpsError('invalid-argument', 'Enter a valid phone number.');
  }
  if (rawItems.length === 0 || rawItems.length > 50) {
    throw new HttpsError('invalid-argument', 'An order needs 1–50 items.');
  }

  // This is the actual fix: every catalog item's real name and price come
  // from the live products collection, looked up by productId — never
  // from whatever the browser claims. A "custom item" (bespoke request,
  // no catalog product — customer.html's addCustomItem()) is the one
  // legitimate exception: it always carries unitPrice 0 and gets priced
  // by staff afterward, so there's no catalog price to validate it
  // against and no fraud risk in leaving it at 0.
  const catalogItems = rawItems.filter((it) => it && it.productId);
  const customItems = rawItems.filter((it) => !it || !it.productId);
  if (customItems.some((it) => !it || typeof it.name !== 'string' || !it.name.trim())) {
    throw new HttpsError('invalid-argument', 'Every custom item needs a description.');
  }
  // A non-string or path-like productId would make d.db.collection().doc() throw
  // a raw error (client saw "internal"). Reject it as an invalid request.
  if (catalogItems.some((it) => typeof it.productId !== 'string' || it.productId.length > 128 || it.productId.indexOf('/') !== -1)) {
    throw new HttpsError('invalid-argument', 'One of the items in your cart is invalid — please refresh and try again.');
  }

  const productSnaps = await Promise.all(catalogItems.map((it) => d.db.collection('products').doc(it.productId).get()));

  const builtItems = [];
  let subtotal = 0;
  for (let i = 0; i < catalogItems.length; i++) {
    const requested = catalogItems[i];
    const snap = productSnaps[i];
    if (!snap.exists) {
      throw new HttpsError('failed-precondition', 'One of the items in your cart is no longer available — please refresh and try again.');
    }
    const product = snap.data();
    // Previously 0, negatives and text were silently turned into 1 (the
    // "must be at least 1" check below it could never fire). Reject instead.
    const qty = Number(requested.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
      throw new HttpsError('invalid-argument', 'Item quantity must be a whole number from 1 to 1000.');
    }

    // Wholesale pricing only applies if the product actually has it
    // configured AND the requested quantity genuinely meets the minimum —
    // never because the client's cart says "priceTier: wholesale".
    const wantsWholesale = requested.priceTier === 'wholesale';
    const wholesaleEligible = wantsWholesale
      && typeof product.wholesalePrice === 'number' && product.wholesalePrice > 0
      && typeof product.wholesaleMinQty === 'number' && product.wholesaleMinQty > 0
      && qty >= product.wholesaleMinQty;
    // Always store a real number. A catalog price saved as text (e.g. from a
    // CSV import) used to be written to the order as a string.
    const unitPrice = Number(wholesaleEligible ? product.wholesalePrice : (product.retailPrice || 0));
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new HttpsError('failed-precondition', 'One of the items in your cart cannot be ordered online right now — please message us on WhatsApp.');
    }
    const lineTotal = qty * unitPrice;
    subtotal += lineTotal;

    // customOptions are purely descriptive (Finish: Glossy, Size: A5) —
    // never priced, so they're trusted from the client same as a note
    // would be, just structured instead of free text. Still sanitized to
    // plain short strings so this can't be used to smuggle unexpected
    // data types into the order document.
    const customOptions = {};
    if (requested.customOptions && typeof requested.customOptions === 'object') {
      Object.keys(requested.customOptions).slice(0, 10).forEach((key) => {
        const val = requested.customOptions[key];
        if (typeof key === 'string' && typeof val === 'string' && key.length < 100 && val.length < 200) {
          customOptions[key.slice(0, 100)] = val.slice(0, 200);
        }
      });
    }

    builtItems.push({
      productId: snap.id,
      name: product.name || 'Item',
      qty: qty,
      unitPrice: unitPrice,
      lineTotal: lineTotal,
      priceTier: wholesaleEligible ? 'wholesale' : 'retail',
      customOptions: customOptions
    });
  }

  // Custom items pass through as staff-priced-later, always at 0 — the
  // description is the only thing trusted from the client, capped to a
  // sane length, same as the order description field above.
  for (const requested of customItems) {
    const qty = Math.max(1, Math.min(1000, Math.floor(Number(requested.qty) || 1)));
    builtItems.push({
      productId: null,
      name: requested.name.trim().slice(0, 300),
      qty: qty,
      unitPrice: 0,
      lineTotal: 0,
      custom: true
    });
  }

  // Loyalty discount, computed the same way checkLoyaltyStatus() does in
  // customer.html — replicated here rather than trusted from the client,
  // since a discount percentage is also a price field.
  let loyaltyDiscountApplied = false;
  let loyaltyDiscountPercent = 0;
  let loyaltyDiscountAmount = 0;
  if (phoneKey) {
    try {
      const loyaltyDoc = await d.db.collection('settings').doc('loyaltyConfig').get();
      const loyaltyConfig = loyaltyDoc.exists ? loyaltyDoc.data() : null;
      if (loyaltyConfig && loyaltyConfig.enabled && phoneKey.length >= 9) {
        const threshold = loyaltyConfig.visitThreshold || 5;
        const priorOrders = await d.db.collection('orders').where('phoneKey', '==', phoneKey).get();
        if (priorOrders.size >= threshold) {
          loyaltyDiscountApplied = true;
          loyaltyDiscountPercent = loyaltyConfig.discountPercent || 0;
          loyaltyDiscountAmount = Math.round(subtotal * (loyaltyDiscountPercent / 100));
        }
      }
    } catch (e) {
      // Fails safe, same as the client's own catch block — no discount,
      // order still goes through.
      loyaltyDiscountApplied = false; loyaltyDiscountPercent = 0; loyaltyDiscountAmount = 0;
    }
  }

  // Tip is the customer's own goodwill amount, not a catalog price — still
  // clamped to a sane range so it can't be used to smuggle an absurd
  // number into the order total.
  const tipAmount = Math.max(0, Math.min(1000000, Math.round(Number(data.tipAmount) || 0)));
  const total = Math.max(0, subtotal - loyaltyDiscountAmount) + tipAmount;

  const orderData = {
    customerName: customerName,
    phone: phone,
    phoneKey: phoneKey || null,
    email: email,
    items: builtItems,
    subtotalBeforeDiscount: subtotal,
    loyaltyDiscountApplied: loyaltyDiscountApplied,
    loyaltyDiscountPercent: loyaltyDiscountApplied ? loyaltyDiscountPercent : 0,
    loyaltyDiscountAmount: loyaltyDiscountAmount,
    total: total,
    tipAmount: tipAmount,
    tipAssigned: false,
    inventoryDeducted: false,
    amountPaid: 0,
    balance: total,
    paymentStatus: 'unpaid',
    productionStatus: 'new',
    overallStatus: 'open',
    description: description,
    source: source,
    artworkUrl: artwork ? artwork.url : null,
    artworkFilename: artwork ? artwork.filename : null,
    artworkSize: artwork ? artwork.size : null,
    artworkUploadedAt: artwork ? artwork.uploadedAt : null,
    createdAt: d.serverTimestamp()
  };


  // Duplicate-submission protection: an explicit client key (stable across retries of one checkout) or,
  // failing that, a content fingerprint valid for a 2-minute window.
  const crypto = require('crypto');
  const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
  const clientKey = typeof data.idempotencyKey === 'string' && /^[A-Za-z0-9_-]{16,80}$/.test(data.idempotencyKey) ? data.idempotencyKey : null;
  const fingerprint = [phoneKey || phone, rawItems.map((it) => (it && it.productId ? it.productId + ':' + Number(it.qty || it.quantity || 1) : 'c:' + String(it && it.name || ''))).sort().join(','), description, artwork ? artwork.url : '', Math.floor(Date.now() / 120000)].join('|');
  const idemId = clientKey ? 'k_' + sha(clientKey) : 'f_' + sha(fingerprint);
  const year = new Date().getFullYear();

  // Receipt numbers are assigned HERE, inside one transaction with the order write: no browser-controlled
  // counter, no collisions. Format and legacy-counter continuity are identical to the old customer.html logic.
  const out = await d.db.runTransaction(async (tx) => {
    const idemRef = d.db.collection('idempotencyKeys').doc(idemId);
    const counterRef = d.db.collection('counters').doc('orderCounter_' + year);
    const legacyRef = d.db.collection('counters').doc('orderCounter');
    const idem = await tx.get(idemRef);
    if (idem.exists) return Object.assign({ duplicate: true }, idem.data().result);
    const cdoc = await tx.get(counterRef);
    let next = 1, migrateLegacy = false;
    if (cdoc.exists) next = (cdoc.data().count || 0) + 1;
    else {
      const legacyDoc = await tx.get(legacyRef);
      if (legacyDoc.exists && !legacyDoc.data().migrated) { next = (legacyDoc.data().count || 0) + 1; migrateLegacy = true; }
    }
    const receiptNumber = 'EC-' + year + '-' + String(next).padStart(5, '0');   // historical receipt prefix preserved on purpose
    const orderRef = d.db.collection('orders').doc();
    tx.set(counterRef, { count: next }, { merge: true });
    if (migrateLegacy) tx.set(legacyRef, { migrated: true }, { merge: true });
    tx.set(orderRef, Object.assign({}, orderData, { receiptNumber: receiptNumber }));
    const result = { orderId: orderRef.id, receiptNumber: receiptNumber, total: total };
    tx.set(idemRef, { result: result, createdAt: d.serverTimestamp(), expiresAtMs: Date.now() + 7 * 86400000 });
    return result;
  });
  return { orderId: out.orderId, receiptNumber: out.receiptNumber, total: out.total, duplicate: out.duplicate === true };
}

function send(res, status, body) { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); }

async function handler(req, res) {
  if (req.method === 'GET') {
    // Health probe: reveals only booleans, never values.
    let configured = false, projectMatches = false;
    try { loadServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT, EXPECTED_PROJECT); configured = true; projectMatches = true; }
    catch (e) { configured = !!process.env.FIREBASE_SERVICE_ACCOUNT; }
    return send(res, 200, { service: 'createOrder', configured: configured, projectMatches: projectMatches });
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: { code: 'method-not-allowed', message: 'Use POST.' } }); }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { return send(res, 400, { error: { code: 'invalid-argument', message: 'Request body must be JSON.' } }); } }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: { code: 'invalid-argument', message: 'Request body must be a JSON object.' } });
  if (JSON.stringify(body).length > 100000) return send(res, 413, { error: { code: 'invalid-argument', message: 'Request is too large.' } });
  try {
    const result = await createOrderImpl(body);
    return send(res, 200, result);
  } catch (e) {
    if (e instanceof HttpsError) return send(res, STATUS[e.code] || 400, { error: { code: e.code, message: e.message } });
    const ref = newErrorRef();
    // No name/phone/email/key material: only what is needed to find the cause.
    console.error(JSON.stringify({ at: 'createOrder', ref: ref, errorName: e && e.name, errorMessage: e && e.message, errorCode: e && e.code, itemCount: Array.isArray(body.items) ? body.items.length : null, receiptNumber: typeof body.receiptNumber === 'string' ? body.receiptNumber.slice(0, 40) : null }));
    return send(res, 500, { error: { code: 'internal', message: 'We could not save your order. Reference ' + ref + '.', ref: ref } });
  }
}

module.exports = handler;
module.exports.createOrderImpl = createOrderImpl;
module.exports.loadServiceAccount = loadServiceAccount;
module.exports.HttpsError = HttpsError;
module.exports.__setDeps = (d) => { deps = d; };
