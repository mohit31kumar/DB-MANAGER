'use strict';

const { rateLimit } = require('express-rate-limit');

const { normalizeEmail, isValidEmail, isNonEmptyString } = require('../../shared/validation.mts');

const { sessionUser, regenerateSession } = require('./service');

function createAuthController({ store, emailVerification, config }) {
  const registrationLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: 'Too many registration attempts. Please try again later.'
  });
  const verificationEmailLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: 'Too many verification email requests. Please try again later.'
  });

  const showLogin = (req, res) => {
    if (req.session?.user) {
      if (req.session.user.emailVerified) return res.redirect('/');
      return res.redirect(req.session.user.email ? '/verify-email/pending' : '/verify-email/setup');
    }
    res.render('login', {
      error: req.query.error || null,
      success: req.query.verified === '1' ? 'Email verified. You can now sign in.' : null,
      username: ''
    });
  };

  const login = async (req, res) => {
    const { username, password } = req.body;
    if (!isNonEmptyString(username) || !isNonEmptyString(password)) {
      return res.status(400).render('login', {
        error: 'Username and password are required.',
        success: null,
        username
      });
    }

    const ip = req.ip;
    const lockout = await store.getLoginLockout(username, ip);
    if (lockout.locked) {
      res.set('Retry-After', String(lockout.retryAfter));
      return res.status(429).render('login', {
        error: `Too many failed attempts. Try again in ${Math.ceil(lockout.retryAfter / 60)} minute(s).`,
        success: null,
        username
      });
    }

    const user = await store.getUser(username);
    if (!user || !store.verifyPassword(password, user.password_hash)) {
      const result = await store.recordLoginFailure(
        username,
        ip,
        config.auth.maxFailedAttempts,
        config.auth.lockoutMinutes
      );
      if (result.locked) res.set('Retry-After', String(result.retryAfter));
      return res.status(result.locked ? 429 : 401).render('login', {
        error: result.locked
          ? `Too many failed attempts. Try again in ${Math.ceil(result.retryAfter / 60)} minute(s).`
          : 'Invalid username or password.',
        success: null,
        username
      });
    }

    await store.clearLoginFailures(username, ip);
    await regenerateSession(req);
    req.session.user = sessionUser(user);
    if (!user.email) return res.redirect('/verify-email/setup');
    if (!user.email_verified_at) return res.redirect('/verify-email/pending');
    return res.redirect('/');
  };

  const showRegister = async (req, res) => {
    if (!config.registrationEnabled) {
      return res.status(404).render('login', {
        error: 'Public registration is currently disabled.',
        success: null,
        username: ''
      });
    }
    if (req.session?.user) {
      if (req.session.user.emailVerified) return res.redirect('/');
      return res.redirect(req.session.user.email ? '/verify-email/pending' : '/verify-email/setup');
    }
    const hasUsers = (await store.getUserCount()) > 0;
    res.render('register', { error: null, username: '', email: '', hasUsers });
  };

  const register = async (req, res) => {
    if (!config.registrationEnabled) {
      return res.status(404).render('login', {
        error: 'Public registration is currently disabled.',
        success: null,
        username: ''
      });
    }
    if (req.session?.user) {
      if (req.session.user.emailVerified) return res.redirect('/');
      return res.redirect(req.session.user.email ? '/verify-email/pending' : '/verify-email/setup');
    }

    const { username, password, confirm_password } = req.body;
    const email = normalizeEmail(req.body.email);
    const hasUsers = (await store.getUserCount()) > 0;
    const renderError = (status, error) =>
      res.status(status).render('register', { error, username, email, hasUsers });

    if (![username, email, password, confirm_password].every(isNonEmptyString)) {
      return renderError(400, 'All fields are required.');
    }
    if (username.length < 3 || username.length > 30) {
      return renderError(400, 'Username must be 3-30 characters.');
    }
    if (!/^[a-zA-Z0-9_]+$/.test(username)) {
      return renderError(400, 'Username can only contain letters, numbers, and underscores.');
    }
    if (!isValidEmail(email)) {
      return renderError(400, 'Enter a valid email address.');
    }
    if (password.length < 8) {
      return renderError(400, 'Password must be at least 8 characters.');
    }
    if (password !== confirm_password) {
      return renderError(400, 'Passwords do not match.');
    }

    const [existingUsername, existingEmail] = await Promise.all([
      store.getUser(username),
      store.getUserByEmail(email)
    ]);
    if (existingUsername || existingEmail) {
      return renderError(409, 'That username or email is already registered.');
    }

    try {
      const userId = await store.createUser(username, email, password);
      const user = await store.getUserById(userId);
      await regenerateSession(req);
      req.session.user = sessionUser(user);
      try {
        await emailVerification.send(user);
      } catch {
        return res.status(502).render('verify-email', {
          mode: 'pending',
          user,
          email: user.email,
          error: 'Your account was created, but the verification email could not be sent. Please try again.',
          success: null,
          retryAfter: 0
        });
      }
      return res.redirect('/verify-email/pending?sent=1');
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return renderError(409, 'That username or email is already registered.');
      }
      throw err;
    }
  };

  const showEmailSetup = async (req, res) => {
    if (!req.session?.user) return res.redirect('/login');
    const user = await store.getUserById(req.session.user.id);
    if (!user) return req.session.destroy(() => res.redirect('/login'));
    if (user.email_verified_at) return res.redirect('/');

    res.render('verify-email', {
      mode: 'setup',
      user,
      email: user.email || '',
      error: null,
      success: null,
      retryAfter: 0
    });
  };

  const setupEmail = async (req, res) => {
    if (!req.session?.user) return res.redirect('/login');
    const email = normalizeEmail(req.body.email);
    const user = await store.getUserById(req.session.user.id);
    if (!user) return req.session.destroy(() => res.redirect('/login'));

    if (!isValidEmail(email)) {
      return res.status(400).render('verify-email', {
        mode: 'setup',
        user,
        email,
        error: 'Enter a valid email address.',
        success: null,
        retryAfter: 0
      });
    }
    const existing = await store.getUserByEmail(email);
    if (existing && existing.id !== user.id) {
      return res.status(409).render('verify-email', {
        mode: 'setup',
        user,
        email,
        error: 'That email is already registered.',
        success: null,
        retryAfter: 0
      });
    }

    let updatedUser;
    try {
      updatedUser = await store.setUserEmail(user.id, email);
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).render('verify-email', {
          mode: 'setup',
          user,
          email,
          error: 'That email is already registered.',
          success: null,
          retryAfter: 0
        });
      }
      throw err;
    }
    req.session.user = sessionUser(updatedUser);
    try {
      await emailVerification.send(updatedUser);
    } catch {
      return res.status(502).render('verify-email', {
        mode: 'pending',
        user: updatedUser,
        email: updatedUser.email,
        error: 'The verification email could not be sent. Please try again.',
        success: null,
        retryAfter: 0
      });
    }
    return res.redirect('/verify-email/pending?sent=1');
  };

  const showPending = async (req, res) => {
    if (!req.session?.user) return res.redirect('/login');
    const user = await store.getUserById(req.session.user.id);
    if (!user) return req.session.destroy(() => res.redirect('/login'));
    if (user.email_verified_at) return res.redirect('/');
    if (!user.email) return res.redirect('/verify-email/setup');

    const retryAfter = await store.getEmailVerificationRetryAfter(
      user.id,
      config.email.resendCooldownSeconds
    );
    res.render('verify-email', {
      mode: 'pending',
      user,
      email: user.email,
      error: null,
      success: req.query.sent === '1' ? 'Verification email sent.' : null,
      retryAfter
    });
  };

  const resendVerification = async (req, res) => {
    if (!req.session?.user) return res.redirect('/login');
    const user = await store.getUserById(req.session.user.id);
    if (!user) return req.session.destroy(() => res.redirect('/login'));
    if (user.email_verified_at) return res.redirect('/');
    if (!user.email) return res.redirect('/verify-email/setup');

    try {
      await emailVerification.send(user);
      return res.redirect('/verify-email/pending?sent=1');
    } catch (err) {
      const retryAfter = err.retryAfter || 0;
      return res.status(err.code === 'VERIFICATION_COOLDOWN' ? 429 : 500).render('verify-email', {
        mode: 'pending',
        user,
        email: user.email,
        error:
          err.code === 'VERIFICATION_COOLDOWN'
            ? err.message
            : 'The verification email could not be sent. Please try again.',
        success: null,
        retryAfter
      });
    }
  };

  const confirmVerification = async (req, res) => {
    try {
      const user = await emailVerification.confirm(req.query.token);
      if (req.session?.user?.id === user.id) {
        req.session.user = sessionUser(user);
      }
      return res.render('verify-email', {
        mode: 'confirmed',
        user: req.session?.user?.id === user.id ? user : null,
        email: user.email,
        error: null,
        success: 'Email verified successfully.',
        retryAfter: 0
      });
    } catch (err) {
      return res.status(400).render('verify-email', {
        mode: 'invalid',
        user: null,
        email: '',
        error: err.message,
        success: null,
        retryAfter: 0
      });
    }
  };

  const logout = (req, res) => {
    req.session.destroy(() => {
      res.clearCookie('dbm.sid', {
        httpOnly: true,
        secure: config.isProduction,
        sameSite: 'lax',
        path: '/'
      });
      res.redirect('/login');
    });
  };

  return {
    showLogin,
    login,
    showRegister,
    register,
    showEmailSetup,
    setupEmail,
    showPending,
    resendVerification,
    confirmVerification,
    logout,
    registrationLimiter,
    verificationEmailLimiter
  };
}

module.exports = { createAuthController };
