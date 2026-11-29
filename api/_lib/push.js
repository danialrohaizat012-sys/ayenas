// Ayenas — notifikasi status pesanan (Firebase Cloud Messaging HTTP v1).
const { PROJECT, googleToken, getDoc, patchDoc } = require('./pay');

const API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyAQdk3ZfMnIGyr7k2UD1HDc3UQWWbxSFFw'; // kunci awam web Firebase
const STAFF = ['owner', 'admin', 'manager', 'crew'];

function pushConfig() {
  const vapidKey = (process.env.FIREBASE_VAPID_KEY || '').trim();
  return { enabled: !!(vapidKey && process.env.FIREBASE_SERVICE_ACCOUNT), vapidKey: vapidKey || null };
}

// Sahkan ID token Firebase crew melalui Identity Toolkit, kemudian semak peranan dalam users/{uid}
async function staffFromToken(idToken) {
  if (!idToken || idToken.length > 4096) return null;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken })
  });
  if (!r.ok) return null;
  const uid = (await r.json()).users?.[0]?.localId;
  if (!uid) return null;
  const u = await getDoc('users', uid);
  if (!u || u.active !== true || !STAFF.includes(u.role)) return null;
  return { uid, ...u };
}
const canSee = (staff, order) => staff.role === 'owner' || staff.outletId === 'all' || staff.outletId === order.outletId;

const NO = o => o.shortNo || o.id || '';
function message(order) {
  const pickup = (order.orderType || order.mode) !== 'delivery';
  const s = order.status;
  if (s === 'preparing') return { title: `Pesanan ${NO(order)} sedang disediakan`, body: 'Dapur Ayenas sedang menyediakan pesanan anda.' };
  if (s === 'ready') return pickup
    ? { title: `Pesanan ${NO(order)} SIAP diambil!`, body: 'Sila datang ke kaunter untuk ambil pesanan anda.' }
    : { title: `Pesanan ${NO(order)} siap`, body: 'Pesanan anda akan dihantar sebentar lagi.' };
  if (s === 'on-the-way') return { title: `Pesanan ${NO(order)} dalam perjalanan`, body: 'Rider sedang menghantar pesanan anda. Sediakan tunai jika COD.' };
  if (s === 'cancelled') return { title: `Pesanan ${NO(order)} dibatalkan`, body: order.cancelReason ? `Sebab: ${order.cancelReason}` : 'Hubungi outlet untuk maklumat lanjut.' };
  return null;
}

async function sendTo(token, data) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`, {
    method: 'POST', headers: { Authorization: `Bearer ${await googleToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { token, data, webpush: { headers: { Urgency: 'high', TTL: '3600' } } } })
  });
  if (r.ok) return 'ok';
  const d = await r.json().catch(() => ({}));
  const code = d.error?.details?.find(x => x.errorCode)?.errorCode || d.error?.status;
  return r.status === 404 || code === 'UNREGISTERED' || code === 'INVALID_ARGUMENT' ? 'gone' : 'error';
}

// Hantar notifikasi untuk status semasa pesanan. Setiap status dihantar sekali sahaja.
async function notifyOrder(orderId, origin) {
  const order = await getDoc('orders', orderId);
  if (!order) return { sent: 0, reason: 'order-not-found' };
  const msg = message(order);
  if (!msg) return { sent: 0, reason: 'status-not-notified' };
  const sentFor = Array.isArray(order.pushSent) ? order.pushSent : [];
  if (sentFor.includes(order.status)) return { sent: 0, reason: 'already-sent' };
  const cust = order.customerUid ? await getDoc('customers', order.customerUid) : null;
  const tokens = [...new Set(Array.isArray(cust?.pushTokens) ? cust.pushTokens : [])].slice(-10);
  if (!tokens.length) return { sent: 0, reason: 'no-tokens' };
  const data = { ...msg, url: `${origin}/#/track/${orderId}`, tag: `ay-${orderId}`, status: String(order.status) };
  const res = await Promise.all(tokens.map(t => sendTo(t, data)));
  const gone = tokens.filter((_, i) => res[i] === 'gone');
  if (gone.length) await patchDoc('customers', order.customerUid, { pushTokens: tokens.filter(t => !gone.includes(t)) }).catch(() => {});
  const sent = res.filter(x => x === 'ok').length;
  if (sent) await patchDoc('orders', orderId, { pushSent: [...sentFor, order.status] }).catch(() => {});
  return { sent, removed: gone.length };
}

module.exports = { pushConfig, staffFromToken, canSee, message, notifyOrder };
