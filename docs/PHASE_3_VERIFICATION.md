# Phase 3 Data-Transfer Reliability Report

Date: 22 December 2026

Branch: `refactor`

## Approved direction

- Keep the JavaScript backend stable before the later TypeScript migration.
- Make large imports and exports incremental instead of buffering entire files or databases.
- Support real MySQL and PostgreSQL dump syntax through dialect-aware parsing.
- Bound public-service resource usage and keep each multi-step operation on its selected database.

## Implemented changes

### Streaming imports

- Multer stores accepted SQL and CSV uploads in a private temporary directory rather than memory.
- SQL input is parsed incrementally and supports quoted semicolons, comments, MySQL `DELIMITER`
  directives, and PostgreSQL dollar-quoted bodies.
- CSV input is parsed incrementally across chunk boundaries, including escaped quotes, CRLF, and
  multiline fields.
- Imports run on one pinned connection and offer atomic rollback or continue-on-error policies.
- MySQL foreign-key checks and PostgreSQL statement timeouts are restored after success or failure.
- The import page reports live progress and can cancel the browser request.

### Streaming exports

- Table and database exports write SQL, CSV, or JSON directly to the HTTP response with
  backpressure instead of constructing one large in-memory string.
- Adapter row iteration uses bounded batches and retains the selected database context.
- Row and byte limits stop oversized exports, and response trailers report truncation.
- Download filenames are stripped of path components and header-control characters.
- The old buffered adapter export methods were removed so routes cannot fall back to full-table
  buffering.

### Query limits

- Interactive read queries are wrapped as a single bounded subquery and return at most the
  configured row count.
- Query exports use a separate bounded maximum and share the streamed download writer.
- Multiple statements are rejected by the editor execution path.
- Query execution has a configurable timeout, while mutation statements retain their normal
  affected-row result.

### Configurable limits

| Setting                       | Default      |
| ----------------------------- | ------------ |
| `UPLOAD_LIMIT_BYTES`          | 50 MiB       |
| `QUERY_MAX_ROWS`              | 500 rows     |
| `QUERY_EXPORT_MAX_ROWS`       | 10,000 rows  |
| `QUERY_TIMEOUT_MS`            | 30 seconds   |
| `EXPORT_MAX_ROWS`             | 100,000 rows |
| `EXPORT_MAX_BYTES`            | 100 MiB      |
| `EXPORT_BATCH_ROWS`           | 500 rows     |
| `IMPORT_MAX_ROWS`             | 100,000 rows |
| `IMPORT_MAX_STATEMENTS`       | 10,000       |
| `IMPORT_STATEMENT_MAX_BYTES`  | 2 MiB        |
| `IMPORT_STATEMENT_TIMEOUT_MS` | 30 seconds   |
| `CSV_FIELD_MAX_BYTES`         | 1 MiB        |

## Verification coverage

- Chunked MySQL routine parsing with `DELIMITER` and semicolons inside strings.
- Chunked PostgreSQL dollar-quoted function parsing.
- Quoted, escaped, multiline, row-limited, and field-limited CSV input.
- Atomic rollback, continue-on-error reporting, pinned connections, setting restoration, and
  non-buffered file reads.
- Streamed JSON exports, row truncation, type handling, and safe filenames.
- Bounded read queries, unmodified mutation queries, and multi-statement rejection.
- Live MySQL SQL/CSV import with a stored procedure and multiline record.
- Live PostgreSQL function import with a dollar-quoted body.

## Local results

| Check                | Result                         |
| -------------------- | ------------------------------ |
| ESLint               | Passed                         |
| Prettier             | Passed                         |
| Node/Supertest suite | 50 passed, 0 failed, 4 CI-only |
| `git diff --check`   | Passed                         |

The four locally skipped tests require live MySQL 8.4 and PostgreSQL 17 services. The
`adapter-integration` GitHub Actions job supplies both databases and runs the shared adapter plus
dialect-specific import tests on every push to `refactor`.

## Operational notes

- SQL import is intentionally limited to one selected database context. MySQL dumps that execute
  `USE` may change that context on the same pinned connection; PostgreSQL `\connect` meta-commands
  are not supported because they are client commands rather than server SQL.
- MySQL DDL can auto-commit even under the atomic policy. The interface calls this out before an
  import starts.
- Batch export is a convenience data transfer, not a transactionally consistent backup while the
  source database is being modified concurrently.

## Deferred to later phases

- TypeScript migration.
- Resumable or background job storage for transfers that must survive a process restart.
- Native driver copy protocols such as PostgreSQL `COPY` or MySQL bulk loading.
- Full backup fidelity for views, triggers, events, users, privileges, and every vendor-specific
  schema object.
