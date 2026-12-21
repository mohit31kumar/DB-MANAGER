'use strict';

const crypto = require('node:crypto');

class VerificationError extends Error {
  constructor(message, code, retryAfter = 0) {
    super(message);
    this.name = 'VerificationError';
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

function hashVerificationToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function createVerificationService({ store, emailService, config, now = () => new Date() }) {
  async function send(user) {
    if (!user.email) {
      throw new VerificationError('Add an email address before requesting verification.', 'EMAIL_REQUIRED');
    }

    const retryAfter = await store.getEmailVerificationRetryAfter(
      user.id,
      config.email.resendCooldownSeconds
    );
    if (retryAfter > 0) {
      throw new VerificationError(
        `Please wait ${retryAfter} second(s) before requesting another email.`,
        'VERIFICATION_COOLDOWN',
        retryAfter
      );
    }

    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashVerificationToken(token);
    const expiresAt = new Date(now().getTime() + config.email.verificationTtlMinutes * 60 * 1000);

    await store.createEmailVerificationToken(user.id, user.email, tokenHash, expiresAt);

    const url = new URL('/verify-email/confirm', config.appBaseUrl);
    url.searchParams.set('token', token);
    try {
      await emailService.sendVerificationEmail({
        email: user.email,
        username: user.username,
        verificationUrl: url.toString()
      });
    } catch (err) {
      await store.invalidateEmailVerificationTokens(user.id);
      throw err;
    }

    return { expiresAt };
  }

  async function confirm(token) {
    if (!token || typeof token !== 'string' || token.length > 256) {
      throw new VerificationError('This verification link is invalid.', 'INVALID_VERIFICATION_TOKEN');
    }

    const user = await store.consumeEmailVerificationToken(hashVerificationToken(token));
    if (!user) {
      throw new VerificationError(
        'This verification link is invalid, expired, or has already been used.',
        'INVALID_VERIFICATION_TOKEN'
      );
    }
    return user;
  }

  return { send, confirm };
}

module.exports = { VerificationError, createVerificationService, hashVerificationToken };
