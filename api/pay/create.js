// POST { orderId } -> { url } : cipta (atau guna semula) bil Billplz untuk pesanan "Bayar online".
const P = require('../_lib/pay');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!P.config().enabled) return res.status(503).json({ error: 'Bayaran online belum diaktifkan.' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const orderId = body.orderId;
    if (!P.validId(orderId)) return res.status(400).json({ error: 'Pesanan tidak sah.' });
    const order = await P.getOrder(orderId);
    if (!order) return res.status(404).json({ error: 'Pesanan tidak dijumpai.' });
    if (order.paymentMethod !== 'online') return res.status(400).json({ error: 'Pesanan ini bukan bayaran online.' });
    if (order.paymentStatus === 'paid') return res.status(200).json({ paid: true });
    if (order.status !== 'awaiting_payment') return res.status(409).json({ error: 'Pesanan ini tidak lagi menunggu bayaran.' });
    const total = Number(order.total);
    if (!Number.isFinite(total) || total < 1 || total > 3000) return res.status(400).json({ error: 'Jumlah pesanan tidak sah.' });
    if (order.billId) {
      try {
        const bill = await P.getBill(order.billId);
        if (bill.paid) { await P.settleBill(bill.id); return res.status(200).json({ paid: true }); }
        if (bill.state === 'due' && Number(bill.amount) === Math.round(total * 100)) return res.status(200).json({ url: bill.url });
      } catch (e) { /* bil lama tidak sah — cipta baharu */ }
    }
    const bill = await P.createBill(order, orderId, P.origin(req));
    await P.patchOrder(orderId, { billId: bill.id, billUrl: bill.url, updatedAt: new Date() });
    return res.status(200).json({ url: bill.url });
  } catch (e) {
    console.error('create bill', e);
    return res.status(500).json({ error: 'Tidak dapat membuka halaman bayaran. Sila cuba lagi.' });
  }
};
