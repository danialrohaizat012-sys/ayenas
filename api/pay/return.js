// Billplz redirect selepas customer bayar (GET ?billplz[id]=..&billplz[paid]=..&billplz[x_signature]=..)
const P = require('../_lib/pay');
module.exports = async (req, res) => {
  const q = new URLSearchParams((req.url.split('?')[1]) || '');
  const id = q.get('billplz[id]');
  let orderId = '', status = 'fail';
  try {
    const params = {};
    for (const [k, v] of q) if (k.startsWith('billplz[') && k !== 'billplz[x_signature]') params[k.replace(/[\[\]]/g, '')] = v;
    const sigOk = P.verifySignature(params, q.get('billplz[x_signature]'));
    if (!sigOk) console.warn('return: tandatangan tidak sah (semakan terus ke Billplz tetap dibuat)');
    if (id && /^[A-Za-z0-9_-]{1,40}$/.test(id)) {
      const r = await P.settleBill(id); // sentiasa sahkan terus dengan Billplz
      orderId = r.orderId || '';
      status = r.paid ? 'ok' : 'fail';
    }
  } catch (e) { console.error('return', e); status = 'error'; }
  const base = P.origin(req);
  const to = orderId && P.validId(orderId) ? `${base}/?pay=${status}#/track/${orderId}` : `${base}/?pay=${status}#/orders`;
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = 302; res.setHeader('Location', to); res.end();
};
