'use strict';

function sessionUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email || null,
    emailVerified: Boolean(user.email_verified_at)
  };
}

function regenerateSession(req) {
  const csrfToken = req.session.csrfToken;
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      if (csrfToken) req.session.csrfToken = csrfToken;
      return resolve();
    });
  });
}

module.exports = { sessionUser, regenerateSession };
