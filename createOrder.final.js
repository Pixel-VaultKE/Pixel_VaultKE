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

// Reads the Firebase service account from an environment value.
// Accepts: raw JSON, base64(JSON), a value wrapped in quotes (plain or
// JSON-string-encoded), a leading BOM / surrounding whitespace, and an accidental
// "FIREBASE_SERVICE_ACCOUNT=" prefix. Repairs (a) "\\n" text in private_key and
// (b) RAW line breaks inside the private_key string only - never the rest of the
// credential. Errors carry a reason code and non-secret shape facts (lengths and
// booleans), never any part of the value.
class ServiceAccountError extends Error {
  constructor(reason, message, diag) { super(message); this.name = 'ServiceAccountError'; this.reason = reason; this.diag = diag || null; }
}

function shapeOf(raw) {
  const t = String(raw).replace(/^\uFEFF/, '').trim();
  return {
    length: String(raw).length,
    hadBom: String(raw).charCodeAt(0) === 0xFEFF,
    firstChar: t[0] === '{' ? 'brace' : t[0] === '"' ? 'dquote' : t[0] === "'" ? 'squote' : /[A-Za-z0-9+/=_-]/.test(t[0] || '') ? 'alnum' : 'other',
    hasRawNewline: /[\r\n]/.test(t),
    hasEscapedNewline: t.indexOf('\\n') !== -1,
    looksBase64: t.length > 0 && /^[A-Za-z0-9+/=_\s-]+$/.test(t),
  };
}

function repairRawNewlinesInPrivateKey(text) {
  // Only the value of the "private_key" JSON string; other fields untouched.
  return text.replace(/("private_key"\s*:\s*")((?:[^"\\]|\\[\s\S])*)(")/, (m, open, body, close) =>
    open + body.replace(/\r\n|\r|\n/g, '\\n') + close);
}

function loadServiceAccount(raw, expectedProject) {
  if (!raw || typeof raw !== 'string' || !raw.trim()) throw new ServiceAccountError('empty', 'FIREBASE_SERVICE_ACCOUNT is not set');
  const diag = shapeOf(raw);
  let text = raw.replace(/^\uFEFF/, '').trim();
  text = text.replace(/^FIREBASE_SERVICE_ACCOUNT\s*=\s*/, '');
  // Wrapped in quotes: a JSON-encoded string, or plain quotes around the JSON.
  if (text[0] === '"' || text[0] === "'") {
    let unwrapped = null;
    if (text[0] === '"') { try { const v = JSON.parse(text); if (typeof v === 'string') unwrapped = v; } catch (e) { /* not a JSON string */ } }
    if (unwrapped === null && text.length > 1 && text[text.length - 1] === text[0]) unwrapped = text.slice(1, -1);
    if (unwrapped !== null) text = unwrapped.replace(/^\uFEFF/, '').trim();
  }
  if (text[0] !== '{') {
    if (!/^[A-Za-z0-9+/=_\s-]+$/.test(text)) throw new ServiceAccountError('not_json', 'FIREBASE_SERVICE_ACCOUNT is not valid JSON (reason: not_json)', diag);
    let decoded;
    try { decoded = Buffer.from(text.replace(/\s+/g, ''), 'base64').toString('utf8').replace(/^\uFEFF/, '').trim(); }
    catch (e) { throw new ServiceAccountError('base64_invalid', 'FIREBASE_SERVICE_ACCOUNT is not valid JSON (reason: base64_invalid)', diag); }
    if (decoded[0] !== '{') throw new ServiceAccountError('base64_invalid', 'FIREBASE_SERVICE_ACCOUNT is not valid JSON (reason: base64_invalid)', diag);
    text = decoded;
  }
  let sa;
  try { sa = JSON.parse(text); }
  catch (e1) {
    try { sa = JSON.parse(repairRawNewlinesInPrivateKey(text)); }
    catch (e2) { throw new ServiceAccountError('parse_failed', 'FIREBASE_SERVICE_ACCOUNT is not valid JSON (reason: parse_failed)', diag); }
  }
  if (!sa || typeof sa !== 'object' || typeof sa.client_email !== 'string' || typeof sa.private_key !== 'string' || typeof sa.project_id !== 'string') {
    throw new ServiceAccountError('missing_fields', 'FIREBASE_SERVICE_ACCOUNT is missing project_id, client_email or private_key', diag);
  }
  sa.private_key = sa.private_key.replace(/\\n/g, '\n').replace(/\r/g, '');
  if (sa.project_id !== expectedProject) {
    throw new ServiceAccountError('project_mismatch', 'service account project_id "' + sa.project_id + '" does not match expected "' + expectedProject + '"', diag);
  }
  return sa;
}

let deps = null;
function getDeps() {
  if (deps) return deps;
  const sa = loadServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT, EXPECTED_PROJECT);
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(sa) });
  deps = { db: admin.firestore(), serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp() };
  return deps;
}

function newErrorRef() { return 'ERR-' + Math.random().toString(36).slice(2, 8).toUpperCase(); }

function cleanArtwork(a) {
  if (!a || typeof a !== 'object') return null;
  if (typeof a.url !== 'string' || a.url.length === 0 || a.url.length > 500 || a.url.indexOf('https://') !== 0) return null;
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
  const phoneKey = typeof data.phoneKey === 'string' ? data.phoneKey.trim().slice(0, 20) : '';
  const email = typeof data.email === 'string' && data.email.trim() ? data.email.trim().slice(0, 150) : null;
  const description = typeof data.description === 'string' ? data.description.slice(0, 2000) : '';
  const receiptNumber = typeof data.receiptNumber === 'string' ? data.receiptNumber : null;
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
  if (!receiptNumber) {
    throw new HttpsError('invalid-argument', 'Missing receipt number.');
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

  const orderRef = await d.db.collection('orders').add({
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
    receiptNumber: receiptNumber,
    source: source,
    artworkUrl: artwork ? artwork.url : null,
    artworkFilename: artwork ? artwork.filename : null,
    artworkSize: artwork ? artwork.size : null,
    artworkUploadedAt: artwork ? artwork.uploadedAt : null,
    createdAt: d.serverTimestamp()
  });

  return { orderId: orderRef.id, receiptNumber: receiptNumber, total: total };
}

function send(res, status, body) { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); }

async function handler(req, res) {
  if (req.method === 'GET') {
    // Health probe: reveals only booleans, never values.
    let configured = false, projectMatches = false, reason = null;
    try { loadServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT, EXPECTED_PROJECT); configured = true; projectMatches = true; }
    catch (e) { configured = !!process.env.FIREBASE_SERVICE_ACCOUNT; reason = (e && e.reason) || 'unknown'; }
    const out = { service: 'createOrder', configured: configured, projectMatches: projectMatches };
    if (reason) out.reason = reason;
    return send(res, 200, out);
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
    console.error(JSON.stringify({ at: 'createOrder', ref: ref, errorName: e && e.name, errorMessage: e && e.message, errorCode: e && e.code, reason: e && e.reason, saShape: e && e.diag, itemCount: Array.isArray(body.items) ? body.items.length : null, receiptNumber: typeof body.receiptNumber === 'string' ? body.receiptNumber.slice(0, 40) : null }));
    return send(res, 500, { error: { code: 'internal', message: 'We could not save your order. Reference ' + ref + '.', ref: ref } });
  }
}

module.exports = handler;
module.exports.createOrderImpl = createOrderImpl;
module.exports.loadServiceAccount = loadServiceAccount;
module.exports.ServiceAccountError = ServiceAccountError;
module.exports.HttpsError = HttpsError;
module.exports.__setDeps = (d) => { deps = d; };
