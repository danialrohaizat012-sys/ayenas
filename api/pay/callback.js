// Billplz server-to-server callback (POST, form-encoded).
const P = require('../_lib/pay');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).send('Method not allowed');
  try {
    const params = await P.readForm(req);
    if (!P.verifySignature(params, params.x_signature)) { console.warn('callback: tandatangan tidak sah'); return res.status(401).send('Invalid signature'); }
    const r = await P.settleBill(params.id);
    console.log('callback', params.id, r);
    return res.status(200).send('OK');
  } catch (e) {
    console.error('callback', e);
    return res.status(500).send('Error');
  }
};
