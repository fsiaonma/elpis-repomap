const config = require('./config');

function requireToken(req, res, next) {
  if (req.get('x-admin-token') !== config.adminToken) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }
  next();
}

module.exports = { requireToken };
