# Phase 1 Security Hardening Report

Date: 21 December 2026

Branch: `refactor`

## Approved decisions

- Encrypt saved database credentials with versioned AES-256-GCM keys supplied through the
  environment.
- Store web sessions in the existing internal MySQL database.
- Lock a username and source IP for 15 minutes after five failed login attempts.
- Require certificate-verified TLS for every user-managed database connection.
- Encrypt existing plaintext credentials automatically during startup migration.

## Implemented controls

### Credential encryption and migration

- Database passwords use authenticated AES-256-GCM encryption with a random 96-bit IV.
- Stored envelopes include their key version, IV, authentication tag, and ciphertext.
- A dedicated credential-format column makes plaintext migration unambiguous.
- Startup detects plaintext or older-key records and reencrypts them with the current key.
- Older keys can remain in the key ring during a controlled rotation.
- Decryption fails closed if a key is unavailable or ciphertext authentication fails.
- Connection lists and edit pages no longer receive decrypted passwords.
- Leaving the password field empty while editing preserves the encrypted saved value.

### Persistent authentication state

- Express sessions are stored in the internal `app_sessions` MySQL table.
- Session cookies are HTTP-only, SameSite=Lax, rolling, and Secure in production.
- Session IDs are regenerated after registration and successful login.
- Logout is now a CSRF-protected POST request.

### Login abuse controls

- Failed logins are tracked persistently in `auth_lockouts` for both normalized username and IP.
- Five failures trigger a 15-minute lock with a `Retry-After` response.
- The same response behavior is used for existing and nonexistent usernames.
- Successful authentication clears the related failure state.

### Request and browser security

- State-changing requests require a session-bound synchronizer CSRF token.
- Traditional forms, multipart uploads, and same-origin Fetch requests carry the token.
- Helmet applies security headers and a content security policy compatible with the current UI.
- JSON, URL-encoded, and uploaded request bodies have configurable size limits.
- Express technology disclosure is disabled.

### Database transport security

- User-managed connections must explicitly use TLS.
- MySQL and PostgreSQL verify certificates through Node.js trusted certificate authorities.
- The original validated hostname is retained for TLS identity while the TCP connection stays
  pinned to the approved public IP.
- Automatic TLS-to-plaintext downgrade and untrusted-certificate acceptance were removed.
- Existing non-TLS connections stay blocked until their settings are updated.
- Internal MySQL TLS now verifies certificates and supports an optional PEM CA value.

## Environment additions

```env
SESSION_TTL_HOURS=24
CSRF_ENABLED=true
AUTH_MAX_FAILED_ATTEMPTS=5
AUTH_LOCKOUT_MINUTES=15
REQUEST_BODY_LIMIT=100kb
UPLOAD_LIMIT_BYTES=10485760

CREDENTIAL_ENCRYPTION_CURRENT_VERSION=v1
CREDENTIAL_ENCRYPTION_KEYS=v1:BASE64_32_BYTE_KEY
DATABASE_TLS_REQUIRED=true

INTERNAL_DB_SSL_CA=
```

Generate an encryption key with `openssl rand -base64 32`. Never reuse the development fallback
key in production, remove an old key before migration completes, or commit real keys to Git.

## Migration behavior

On the first Phase 1 startup, DB Manager:

1. creates the session and authentication lockout tables if needed;
2. encrypts every plaintext saved database password;
3. rotates credentials encrypted with an older configured key;
4. removes expired sessions and stale lockout rows;
5. refuses to start when the current encryption key is unavailable.

Back up the internal MySQL database and retain the configured encryption key ring before deploying
this migration. Losing all copies of an encryption key makes credentials encrypted by that key
unrecoverable.

## Verification coverage

- AES-256-GCM encryption, decryption, rotation, tamper detection, and invalid-key rejection.
- CSRF rejection and acceptance through form and header tokens.
- Persistent session serialization and restoration.
- Login lockout behavior after five failures.
- Strict TLS rejection for plaintext database connection attempts.
- Registration, verification gating, authentication, and cross-user connection isolation.
- Network-target policy, schema ordering, configuration validation, linting, dependency audit, and
  website production build.

## Final results

| Check                          | Result              |
| ------------------------------ | ------------------- |
| ESLint                         | Passed              |
| Prettier                       | Passed              |
| Node/Supertest security suite  | 31 passed, 0 failed |
| EJS template compilation       | Passed              |
| Root clean install             | Passed              |
| Root dependency audit          | 0 vulnerabilities   |
| Astro website production build | Passed              |
| `git diff --check`             | Passed              |
