// Ayenas — Billplz + Firestore helpers (Vercel Serverless, Node 18+).
// Rahsia dibaca dari Environment Variables Vercel, tidak pernah dari klien.
const crypto = require('crypto');

const PROJECT = process.env.FIREBASE_PROJECT_ID || 'ayenas-1dcd9';
const SANDBOX = String(process.env.BILLPLZ_SANDBOX || 'true').toLowerCase() !== 'false';
const BILLPLZ_BASE = SANDBOX ? 'https://www.billplz-sandbox.com' : 'https://www.billplz.com';
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

function config() {
  const missing = ['BILLPLZ_API_KEY', 'BILLPLZ_COLLECTION_ID', 'BILLPLZ_X_SIGNATURE', 'FIREBASE_SERVICE_ACCOUNT']
    .filter(k => !process.env[k]);
  return { enabled: missing.length === 0, missing, sandbox: SANDBOX };
}

/* ---------------- Google service-account token ---------------- */
let cachedToken = null;
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || '';
  const sa = JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  if (!sa.client_email || !sa.private_key) throw new Error('FIREBASE_SERVICE_ACCOUNT tidak sah');
  sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  return sa;
}
async function googleToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60000) return cachedToken.token;
  const sa = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(sa.private_key);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64u(sig)}` })
  });
  const d = await r.json();
  if (!r.ok || !d.access_token) throw new Error('Google token gagal: ' + (d.error_description || d.error || r.status));
  cachedToken = { token: d.access_token, exp: Date.now() + (d.expires_in || 3600) * 1000 };
  return cachedToken.token;
}

/* ---------------- Firestore REST ---------------- */
function decode(v) {
  if (!v) return null;
  const [k, x] = Object.entries(v)[0];
  if (k === 'mapValue') return Object.fromEntries(Object.entries(x.fields || {}).map(([a, b]) => [a, decode(b)]));
  if (k === 'arrayValue') return (x.values || []).map(decode);
  if (k === 'integerValue') return Number(x);
  if (k === 'doubleValue') return Number(x);
  if (k === 'nullValue') return null;
  return x;
}
function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  return { stringValue: String(v) };
}
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{6,128}$/.test(id);
async function getDoc(coll, id) {
  if (!validId(id)) return null;
  const r = await fetch(`${FS_BASE}/${coll}/${id}`, { headers: { Authorization: `Bearer ${await googleToken()}` } });
  if (r.status === 404) return null;
  const d = await r.json();
  if (!r.ok) throw new Error('Firestore baca gagal: ' + (d.error?.message || r.status));
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, decode(v)]));
}
async function patchDoc(coll, id, data) {
  const keys = Object.keys(data);
  const qs = keys.map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&') + '&currentDocument.exists=true';
  const r = await fetch(`${FS_BASE}/${coll}/${id}?${qs}`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${await googleToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: Object.fromEntries(keys.map(k => [k, encode(data[k])])) })
  });
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error('Firestore tulis gagal: ' + (d.error?.message || r.status)); }
}
const getOrder = id => getDoc('orders', id);
const patchOrder = (id, data) => patchDoc('orders', id, data);

/* ---------------- Billplz ---------------- */
const billplzAuth = () => 'Basic ' + Buffer.from(`${process.env.BILLPLZ_API_KEY}:`).toString('base64');
async function billplz(path, opts = {}) {
  const r = await fetch(`${BILLPLZ_BASE}/api/v3${path}`, { ...opts, headers: { Authorization: billplzAuth(), ...(opts.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Billplz ' + r.status + ': ' + JSON.stringify(d.error || d));
  return d;
}
const getBill = id => billplz(`/bills/${encodeURIComponent(id)}`);
async function createBill(order, orderId, origin) {
  const digits = String(order.phone || '').replace(/\D/g, '');
  const mobile = digits.startsWith('60') ? digits : '6' + digits;
  const form = new URLSearchParams({
    collection_id: process.env.BILLPLZ_COLLECTION_ID,
    name: String(order.name || 'Pelanggan Ayenas').slice(0, 80),
    amount: String(Math.round(Number(order.total) * 100)),
    callback_url: `${origin}/api/pay/callback`,
    redirect_url: `${origin}/api/pay/return`,
    description: `Pesanan Ayenas ${order.shortNo || order.id || orderId}`.slice(0, 200),
    reference_1_label: 'Order',
    reference_1: orderId,
    reference_2_label: 'No',
    reference_2: String(order.shortNo || order.id || '').slice(0, 20)
  });
  if (/^601\d{7,9}$/.test(mobile)) form.set('mobile', mobile);
  if (order.customerEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(order.customerEmail)) form.set('email', order.customerEmail);
  if (!form.get('mobile') && !form.get('email')) form.set('email', 'pelanggan@ayenas.my');
  return billplz('/bills', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
}

/* X-Signature: kunci+nilai, susun menaik (tidak peka huruf), gabung dengan "|", HMAC-SHA256 */
function signatureSource(params) {
  return Object.keys(params).filter(k => k !== 'x_signature')
    .map(k => `${k}${params[k] ?? ''}`)
    .sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0)
    .join('|');
}
function verifySignature(params, given) {
  if (!given || !process.env.BILLPLZ_X_SIGNATURE) return false;
  const exp = crypto.createHmac('sha256', process.env.BILLPLZ_X_SIGNATURE).update(signatureSource(params)).digest('hex');
  const a = Buffer.from(exp), b = Buffer.from(String(given));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* Sumber kebenaran: tanya Billplz terus, kemudian kemas kini order jika sah */
async function settleBill(billId) {
  const bill = await getBill(billId);
  const orderId = bill.reference_1;
  if (!validId(orderId)) return { ok: false, reason: 'no-order' };
  const order = await getOrder(orderId);
  if (!order) return { ok: false, reason: 'order-missing', orderId };
  if (!bill.paid) return { ok: true, paid: false, orderId };
  if (order.paymentStatus === 'paid') return { ok: true, paid: true, orderId, already: true };
  if (bill.collection_id !== process.env.BILLPLZ_COLLECTION_ID) return { ok: false, reason: 'collection', orderId };
  const expected = Math.round(Number(order.total) * 100);
  const paidAmt = Number(bill.paid_amount ?? bill.amount);
  if (paidAmt !== expected) {
    await patchOrder(orderId, { paymentNote: `Jumlah dibayar RM${(paidAmt / 100).toFixed(2)} tidak sama dengan jumlah pesanan`, billId: bill.id, updatedAt: new Date() });
    return { ok: false, reason: 'amount', orderId };
  }
  const next = order.status === 'awaiting_payment' ? 'new' : order.status;
  await patchOrder(orderId, {
    paymentStatus: 'paid', paidAt: new Date(bill.paid_at || Date.now()), paidAmount: paidAmt / 100,
    billId: bill.id, status: next, orderStatus: next, updatedAt: new Date()
  });
  return { ok: true, paid: true, orderId };
}

function origin(req) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || 'https';
  return `${proto}://${host}`;
}
async function readForm(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const raw = typeof req.body === 'string' ? req.body : await new Promise((ok, no) => { let s = ''; req.on('data', c => s += c); req.on('end', () => ok(s)); req.on('error', no); });
  return Object.fromEntries(new URLSearchParams(raw));
}

module.exports = { config, PROJECT, googleToken, getDoc, patchDoc, getOrder, patchOrder, getBill, createBill, settleBill, verifySignature, signatureSource, origin, readForm, validId };
