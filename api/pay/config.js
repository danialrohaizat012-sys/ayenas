const { config } = require('../_lib/pay');
module.exports = (req, res) => {
  const c = config();
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ enabled: c.enabled, sandbox: c.sandbox });
};
