# Phase 0 Verification Report

Date: 21 December 2026

Branch: `refactor`

## Approved product decisions

- DB Manager is being prepared as a public, multi-user service.
- New users register publicly and verify their email before accessing database features.
- Users sign in with their username after verifying the email attached to their account.
- Verification links are sent through SMTP using Nodemailer.
- Public database hosts are allowed; private, loopback, link-local, reserved, and metadata
  destinations are blocked.
- The backend remains JavaScript during stabilization. TypeScript migration is deferred.

## Delivered baseline

### Application structure

- Extracted a testable Express application factory into `app.js`.
- Reduced `server.js` to configuration, dependency initialization, and process startup.
- Centralized environment parsing and production checks in `config.js`.
- Added ESLint, Prettier, Node's test runner, Supertest, and GitHub Actions CI.
- Pinned the project to Node.js 26 LTS through `engines`, `.nvmrc`, and CI.

### Registration and email verification

- Added email to registration with normalization and uniqueness checks.
- Added support for legacy accounts that do not yet have an email address.
- Added expiring, one-time verification tokens stored only as SHA-256 hashes.
- Added resend cooldowns and IP-based request limits for registration and verification email
  requests.
- Added SMTP delivery and a development-only log delivery mode.
- Blocked all protected application routes until the current account is verified.

### Multi-user isolation

- Reloads the authenticated user from the internal database on each request.
- Checks connection ownership before viewing, editing, activating, or deleting a connection.
- Keeps database adapter pools isolated by both user ID and connection ID.
- Added integration tests for protected routes, owned connections, and cross-user deletion.

### Outbound database safety

- Validates database ports and normalizes hostnames.
- Resolves hostnames before connecting and rejects the target if any returned address is not
  public.
- Pins the outbound connection to a validated public address to prevent a second DNS lookup from
  bypassing the network policy.
- Rejects localhost, private IPs, loopback IPs, link-local IPs, reserved IPs, metadata endpoints,
  IPv6 unique-local addresses, and local/internal hostname suffixes.
- Revalidates the destination immediately before creating an adapter pool.
- Applies the same policy when adding, editing, or testing a connection.

### Database and dependency baseline

- Fixed the bootstrap schema so the `users` table exists before foreign-key tables.
- Added the email, verification status, verification token, and database type fields.
- Kept runtime schema upgrades idempotent for existing installations.
- Removed unused runtime dependencies and moved development-only tools to `devDependencies`.
- Updated dependencies and resolved all currently reported npm vulnerabilities.

## Verification results

| Check                          | Result              |
| ------------------------------ | ------------------- |
| ESLint                         | Passed              |
| Node/Supertest suite           | 19 passed, 0 failed |
| `git diff --check`             | Passed              |
| Root dependency audit          | 0 vulnerabilities   |
| Astro website production build | Passed              |

## Production configuration requirements

Before starting with `NODE_ENV=production`, configure:

- an HTTPS `APP_BASE_URL`;
- a random `SESSION_SECRET` containing at least 32 characters;
- `EMAIL_DELIVERY_MODE=smtp`;
- valid `SMTP_HOST` and `SMTP_FROM` values;
- matching `SMTP_USER` and `SMTP_PASSWORD` values when authentication is required;
- a reachable internal MySQL database for DB Manager's own data.

## Explicit Phase 1 blockers

Phase 0 establishes a safer, testable foundation, but it is not yet approved for public production
deployment. Phase 1 must address:

1. Encrypt saved database credentials at rest with a versioned key strategy.
2. Replace the in-memory Express session store with a persistent shared store.
3. Add CSRF protection to state-changing browser requests.
4. Add login rate limiting and a broader account-abuse strategy.
5. Require strict certificate verification for TLS database connections and remove automatic
   encrypted-to-plaintext fallback.
6. Add security headers, request-size limits, structured logging, and production observability.
7. Expand adapter and database-operation tests against disposable MySQL and PostgreSQL services.

TypeScript migration remains deferred until the JavaScript behavior is stable and covered by the
expanded test suite.
