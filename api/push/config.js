const { pushConfig } = require('../_lib/push');
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(pushConfig());
};
