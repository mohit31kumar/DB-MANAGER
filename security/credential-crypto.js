'use strict';

const crypto = require('node:crypto');

const PREFIX = 'enc';
const ALGORITHM = 'aes-256-gcm';

class CredentialEncryptionError extends Error {
  constructor(message, code = 'CREDENTIAL_ENCRYPTION_ERROR') {
    super(message);
    this.name = 'CredentialEncryptionError';
    this.code = code;
  }
}

function decodeKey(value, version) {
  const key = Buffer.from(String(value), 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== String(value).replace(/=+$/, '')) {
    throw new CredentialEncryptionError(
      `Credential encryption key ${version} must be a valid base64-encoded 32-byte key.`,
      'INVALID_CREDENTIAL_KEY'
    );
  }
  return key;
}

function parseKeyRing(serialized) {
  const keys = new Map();
  for (const entry of String(serialized || '').split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const separator = trimmed.indexOf(':');
    if (separator < 1) {
      throw new CredentialEncryptionError(
        'CREDENTIAL_ENCRYPTION_KEYS must use version:base64key entries.',
        'INVALID_CREDENTIAL_KEY_RING'
      );
    }
    const version = trimmed.slice(0, separator);
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(version) || keys.has(version)) {
      throw new CredentialEncryptionError('Credential key versions must be unique identifiers.');
    }
    keys.set(version, decodeKey(trimmed.slice(separator + 1), version));
  }
  return keys;
}

function createCredentialCrypto({ keyRing, currentVersion }) {
  const keys = parseKeyRing(keyRing);
  if (!keys.has(currentVersion)) {
    throw new CredentialEncryptionError(
      `Current credential key version ${currentVersion} is missing from the key ring.`,
      'MISSING_CURRENT_CREDENTIAL_KEY'
    );
  }

  function isEncrypted(value) {
    return typeof value === 'string' && value.startsWith(`${PREFIX}:`);
  }

  function encrypt(value) {
    const plaintext = String(value ?? '');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, keys.get(currentVersion), iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      PREFIX,
      currentVersion,
      iv.toString('base64url'),
      tag.toString('base64url'),
      ciphertext.toString('base64url')
    ].join(':');
  }

  function decrypt(value) {
    if (!isEncrypted(value)) return String(value ?? '');
    const parts = value.split(':');
    if (parts.length !== 5) {
      throw new CredentialEncryptionError('The stored database credential is malformed.');
    }
    const [, version, ivValue, tagValue, ciphertextValue] = parts;
    const key = keys.get(version);
    if (!key) {
      throw new CredentialEncryptionError(
        `Credential key version ${version} is not configured.`,
        'UNKNOWN_CREDENTIAL_KEY_VERSION'
      );
    }
    try {
      const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivValue, 'base64url'));
      decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
      return Buffer.concat([
        decipher.update(Buffer.from(ciphertextValue, 'base64url')),
        decipher.final()
      ]).toString('utf8');
    } catch {
      throw new CredentialEncryptionError(
        'The stored database credential could not be authenticated.',
        'CREDENTIAL_AUTHENTICATION_FAILED'
      );
    }
  }

  function needsRotation(value) {
    if (!isEncrypted(value)) return true;
    return value.split(':', 3)[1] !== currentVersion;
  }

  return { currentVersion, decrypt, encrypt, isEncrypted, needsRotation };
}

module.exports = { CredentialEncryptionError, createCredentialCrypto, parseKeyRing };
