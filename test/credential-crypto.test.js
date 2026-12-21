'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { CredentialEncryptionError, createCredentialCrypto } = require('../security/credential-crypto');

const KEY_ONE = Buffer.alloc(32, 1).toString('base64');
const KEY_TWO = Buffer.alloc(32, 2).toString('base64');

test('encrypts and authenticates database credentials', () => {
  const crypto = createCredentialCrypto({ keyRing: `v1:${KEY_ONE}`, currentVersion: 'v1' });
  const encrypted = crypto.encrypt('database-secret');

  assert.match(encrypted, /^enc:v1:/);
  assert.equal(crypto.decrypt(encrypted), 'database-secret');
  assert.notEqual(encrypted, 'database-secret');
  assert.equal(crypto.needsRotation(encrypted), false);
});

test('supports key rotation while retaining old decrypt keys', () => {
  const oldCrypto = createCredentialCrypto({ keyRing: `v1:${KEY_ONE}`, currentVersion: 'v1' });
  const encrypted = oldCrypto.encrypt('rotate-me');
  const rotatedCrypto = createCredentialCrypto({
    keyRing: `v2:${KEY_TWO},v1:${KEY_ONE}`,
    currentVersion: 'v2'
  });

  assert.equal(rotatedCrypto.decrypt(encrypted), 'rotate-me');
  assert.equal(rotatedCrypto.needsRotation(encrypted), true);
  assert.match(rotatedCrypto.encrypt(rotatedCrypto.decrypt(encrypted)), /^enc:v2:/);
});

test('detects tampered ciphertext and invalid keys', () => {
  const crypto = createCredentialCrypto({ keyRing: `v1:${KEY_ONE}`, currentVersion: 'v1' });
  const encrypted = crypto.encrypt('secret');
  const tampered = `${encrypted.slice(0, -1)}${encrypted.endsWith('A') ? 'B' : 'A'}`;

  assert.throws(() => crypto.decrypt(tampered), CredentialEncryptionError);
  assert.throws(
    () => createCredentialCrypto({ keyRing: 'v1:not-a-key', currentVersion: 'v1' }),
    /32-byte key/
  );
});
