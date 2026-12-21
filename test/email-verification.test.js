'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  VerificationError,
  createVerificationService,
  hashVerificationToken
} = require('../services/email-verification');

function testConfig() {
  return {
    appBaseUrl: 'https://db.example.com',
    email: { verificationTtlMinutes: 30, resendCooldownSeconds: 60 }
  };
}

test('stores only a token hash and emails the raw verification link', async () => {
  let saved;
  let message;
  const store = {
    async getEmailVerificationRetryAfter() {
      return 0;
    },
    async createEmailVerificationToken(userId, email, tokenHash, expiresAt) {
      saved = { userId, email, tokenHash, expiresAt };
    }
  };
  const emailService = {
    async sendVerificationEmail(payload) {
      message = payload;
    }
  };
  const now = new Date('2026-12-20T00:00:00.000Z');
  const service = createVerificationService({
    store,
    emailService,
    config: testConfig(),
    now: () => now
  });

  await service.send({ id: 7, username: 'mohit', email: 'mohit@example.com' });
  const token = new URL(message.verificationUrl).searchParams.get('token');

  assert.equal(saved.userId, 7);
  assert.equal(saved.email, 'mohit@example.com');
  assert.equal(saved.tokenHash, hashVerificationToken(token));
  assert.notEqual(saved.tokenHash, token);
  assert.equal(saved.expiresAt.toISOString(), '2026-12-20T00:30:00.000Z');
});

test('enforces resend cooldown', async () => {
  const service = createVerificationService({
    store: {
      async getEmailVerificationRetryAfter() {
        return 42;
      }
    },
    emailService: {},
    config: testConfig()
  });

  await assert.rejects(
    service.send({ id: 1, username: 'user', email: 'user@example.com' }),
    (err) => err instanceof VerificationError && err.code === 'VERIFICATION_COOLDOWN' && err.retryAfter === 42
  );
});

test('consumes a valid token once through the store', async () => {
  let receivedHash;
  const expectedUser = { id: 1, email: 'user@example.com' };
  const service = createVerificationService({
    store: {
      async consumeEmailVerificationToken(tokenHash) {
        receivedHash = tokenHash;
        return expectedUser;
      }
    },
    emailService: {},
    config: testConfig()
  });

  assert.equal(await service.confirm('raw-token'), expectedUser);
  assert.equal(receivedHash, hashVerificationToken('raw-token'));
});

test('invalidates a token when email delivery fails', async () => {
  let invalidatedUserId = null;
  const service = createVerificationService({
    store: {
      async getEmailVerificationRetryAfter() {
        return 0;
      },
      async createEmailVerificationToken() {},
      async invalidateEmailVerificationTokens(userId) {
        invalidatedUserId = userId;
      }
    },
    emailService: {
      async sendVerificationEmail() {
        throw new Error('SMTP unavailable');
      }
    },
    config: testConfig()
  });

  await assert.rejects(
    service.send({ id: 3, username: 'user', email: 'user@example.com' }),
    /SMTP unavailable/
  );
  assert.equal(invalidatedUserId, 3);
});

test('rejects expired, reused, or otherwise unknown tokens', async () => {
  const service = createVerificationService({
    store: {
      async consumeEmailVerificationToken() {
        return null;
      }
    },
    emailService: {},
    config: testConfig()
  });

  await assert.rejects(
    service.confirm('expired-token'),
    (err) => err instanceof VerificationError && err.code === 'INVALID_VERIFICATION_TOKEN'
  );
});
