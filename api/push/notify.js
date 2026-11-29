// POST /api/push/notify  { orderId }  — dipanggil oleh crew console selepas tukar status pesanan.
const { pushConfig, staffFromToken, canSee, notifyOrder } = require('../_lib/push');
const { getDoc, origin, validId } = require('../_lib/pay');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST sahaja' });
  if (!pushConfig().enabled) return res.status(200).json({ sent: 0, reason: 'disabled' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const orderId = body.orderId;
    if (!validId(orderId)) return res.status(400).json({ error: 'orderId tidak sah' });
    const staff = await staffFromToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    if (!staff) return res.status(401).json({ error: 'Tidak dibenarkan' });
    const order = await getDoc('orders', orderId);
    if (!order) return res.status(404).json({ error: 'Pesanan tidak dijumpai' });
    if (!canSee(staff, order)) return res.status(403).json({ error: 'Outlet lain' });
    res.status(200).json(await notifyOrder(orderId, origin(req)));
  } catch (e) {
    console.error('notify', e);
    res.status(500).json({ error: 'Gagal hantar notifikasi' });
  }
};
