'use strict';

function requireAdapter(req, res, next) {
  if (!req.adapter) return res.redirect('/');
  next();
}

module.exports = { requireAdapter };
