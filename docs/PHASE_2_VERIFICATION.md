# Phase 2 Adapter and Data-Correctness Report

Date: 21 December 2026

Branch: `refactor`

## Approved direction

- Stabilize the JavaScript backend before beginning the TypeScript migration.
- Keep MySQL/MariaDB and PostgreSQL behind one explicit, versioned adapter contract.
- Correct database-selection, transaction, row-identity, DDL, and internal-migration behavior.
- Verify shared behavior against disposable MySQL and PostgreSQL services in CI.

## Implemented changes

### Versioned adapter contract

- The shared contract is now version 2 and publishes database-selection, transaction,
  composite-primary-key, storage-engine, and table-collation capabilities.
- Both adapters expose the same query, transaction, row-key, identifier-quoting, and value-escaping
  operations.
- PostgreSQL opens or reuses a pool for the database selected by the user instead of silently
  executing against the connection's original database.
- MySQL `USE`, query execution, imports, and transactions stay on one pinned connection.

### Row and table correctness

- Composite primary keys retain database key order and are encoded as URL-safe row identities.
- Binary, bigint, and date primary-key values retain their type during row-key round trips.
- Tables without primary keys remain browsable, while ambiguous edit and delete actions are
  disabled.
- Empty tables retain their column headers using driver field metadata.
- Pagination inputs are normalized to a positive page and at most 100 rows per page.
- PostgreSQL inserts preserve explicit `NULL` values.
- Multi-row deletion now builds complete composite-key predicates.

### PostgreSQL DDL corrections

- Column modifications use valid, separate `ALTER COLUMN` statements inside one transaction.
- PostgreSQL catalog types are normalized into the common editor types, including varchar length
  and numeric precision/scale.
- MySQL-only column modifiers, storage engines, collations, and column positioning are not shown in
  PostgreSQL forms.

### DDL safety

- Column types, type arguments, MySQL modifiers, storage engines, and collations are validated
  before SQL is assembled.
- Identifier quoting is provided by each adapter and used by SQL exports.
- MySQL timestamp defaults support the validated `CURRENT_TIMESTAMP` expression without turning it
  into a string literal.

### Versioned internal migrations

- Startup obtains a MySQL advisory lock before checking or applying internal schema migrations.
- Applied migration IDs are stored in `internal_schema_migrations`.
- The existing Phase 1 schema upgrade is recorded as the baseline and no longer repeats its DDL on
  every startup.

## Verification coverage

- Contract version and capability declarations.
- Composite and typed row-key round trips and invalid-key rejection.
- DDL allowlists and injection-shaped input rejection.
- Pinned MySQL database selection and transactions.
- PostgreSQL selected-database routing and valid column-alter statements.
- Ordered, one-time internal migrations and advisory-lock failure.
- Shared live MySQL/PostgreSQL contract for empty-table metadata, composite keys, explicit nulls,
  CRUD operations, rollback, selected database, and DDL changes.

## Local results

| Check                          | Result                         |
| ------------------------------ | ------------------------------ |
| ESLint                         | Passed                         |
| Prettier                       | Passed                         |
| Node/Supertest suite           | 38 passed, 0 failed, 2 CI-only |
| EJS template compilation       | Passed                         |
| Dependency audit               | 0 vulnerabilities              |
| Astro website production build | Passed                         |
| `git diff --check`             | Passed                         |

The two locally skipped tests require live MySQL 8.4 and PostgreSQL 17 services. The
`adapter-integration` GitHub Actions job supplies both databases and executes those tests on every
push to `refactor`.

## Deferred to later phases

- TypeScript migration.
- A SQL-aware dump parser for procedures, triggers, delimiter directives, and complex import files.
- Expanded schema-object support such as foreign-key editing, routines, events, and advanced index
  management.
