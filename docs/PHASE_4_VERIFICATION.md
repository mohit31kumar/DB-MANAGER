# Phase 4 — Code organization and maintainability

## Starting point

Phase 3.2's TLS certificate handling was reviewed against commit
`223799dce009e49d0f4424ce1b498073c9b96677`; its Application CI succeeded.
The baseline local check passed 62 tests with five live-adapter tests skipped.

## Architecture

- `app.js` composes the Express app; `server.js` still owns process startup.
- Seven feature directories contain router factories and named controllers.
  Session handling, connection persistence, bounded query execution and table
  browsing/field mapping have separate reusable feature services.
- Shared request context, adapter guard and final error middleware are separate.
  Expected CSRF and certificate errors remain actionable; unexpected errors no
  longer render the login page or echo arbitrary exception messages.
- Strict TypeScript checks cover the native `.mts` adapter contract, database
  option validation and common input validators. Existing CommonJS entry points
  remain compatible. The JS driver implementations are not statically checked
  yet; their behavior is covered by adapter contract tests.
- No runtime dependencies were added. TypeScript and Node typings are dev-only.
- Existing EJS templates, route URLs, security policies, database schemas and
  environment settings are unchanged. Malformed connection IDs and non-string
  input are rejected earlier.

## Verification

Run `npm run check` for ESLint, TypeScript, and the test suite.
The new feature-service suite checks target validation and user scoping, query caps,
timeout propagation, foreign-key restoration on failure, composite row identity
and input shape validation. CI also runs the actual MySQL and PostgreSQL adapter
integration suite with database containers.

The migration is incremental: subsequent modules can be moved to strict
TypeScript while retaining the current runtime and tests. Full driver/controller
migration and Phase 5 deployment operations are not part of this change.
