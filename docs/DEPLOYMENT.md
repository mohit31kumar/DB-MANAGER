# Deployment and operations

DB Manager is a public multi-user service. The app handles user-supplied database credentials
and arbitrary SQL authorized by each database account. Treat both the app and its internal
MySQL database as sensitive infrastructure. The application does not provision the user's
external databases.

## Local development (Docker Compose)

Install Docker with Compose v2. From the repository root:

1. Copy `.env.example` to `.env` (do not commit it).
2. Set `COMPOSE_DB_PASSWORD`, `COMPOSE_ROOT_PASSWORD`, `SESSION_SECRET`, and
   `CREDENTIAL_ENCRYPTION_KEYS` in `.env` using distinct random values. Generate
   the encryption key with `openssl rand -base64 32` and prefix it with `v1:`.
3. Run `docker compose up --build --wait`. Open `http://localhost:3000` (or your
   configured `APP_PORT`). Check `docker compose logs -f app` for the development
   email verification link. Do not use log delivery in production.
4. Use `docker compose stop` to stop, and `docker compose up -d` to resume.
   `docker compose down` preserves the internal database volume; **do not add
   `--volumes` unless you intend to permanently erase that database**.

The Compose stack is development-only. The app port binds to the loopback interface and
MySQL is not published on the host. The internal MySQL connection intentionally uses
plaintext on the isolated local Compose network; production validation still requires TLS.
If you need an external private database during development, explicitly allow private hosts
(and optionally plaintext) using the existing flags. The host name `localhost` inside
the container refers to the container itself, not your workstation. Metadata targets
remain blocked. Do not expose this development stack publicly.

## Production deployment (container or Node host)

- Use the Node.js 26 release line pinned by `.nvmrc` and `package.json`. Run
  `npm ci --omit=dev` and `node server.js`, or build the repository Dockerfile.
  The container runs as the non-root `node` user and starts Node directly.
- Provision the **internal MySQL** database and an application account with appropriate
  schema migration and application privileges. DB Manager's user-managed PostgreSQL
  support does not replace this internal MySQL requirement. Keep the internal DB on a
  protected network, use TLS with a trusted issuing CA, and restrict network access.
- Configure the environment using your hosting platform's secret store, not the
  Docker image or Git repository. Set `NODE_ENV=production`,
  `APP_BASE_URL=https://your-domain.example`, a unique `SESSION_SECRET` of
  at least 32 random characters, and the credential key ring and current key version.
  Set all `INTERNAL_DB_*` connection values with `INTERNAL_DB_SSL=true`.
  Provide `INTERNAL_DB_SSL_CA` when a private CA is required.
- Keep `ALLOW_PRIVATE_DB_HOSTS=false`, `DATABASE_TLS_REQUIRED=true`,
  `CSRF_ENABLED=true`, and `EMAIL_DELIVERY_MODE=smtp`. Set the SMTP host,
  port, sender and authenticated credentials as appropriate. For non-TLS SMTP ports,
  configure a server supporting STARTTLS (required in production); use a trusted provider. Do not print verification
  links or tokens in production logs.
- A TLS-terminating reverse proxy is required. Configure the proxy to overwrite
  untrusted forwarded headers, limit request sizes and rates, and keep the Node port
  inaccessible directly. The application assumes one trusted proxy hop in production.
- Configure platform health checks to `/health/ready`. Leave `APP_PORT` unset
  when using the platform-provided `PORT`; explicit `APP_PORT` takes priority.
  The application binds to all container interfaces. Give shutdown at least 30 seconds
  (greater than the configured shutdown deadline).
- For Render, configure the existing web service to use the repo root, Node 26,
  build command `npm ci --omit=dev`, start command `node server.js`, and
  health check path `/health/ready`. Verify against the service's settings before
  enabling automatic deployments. Use an always-on service plan if availability
  is required. A Docker deployment is optional; do not recreate or change an existing
  service runtime solely to adopt the Dockerfile.

Production secrets, hosted MySQL, SMTP, reverse proxy and domain are external prerequisites.
This repository contains deployable configuration, not a live production deployment.

## Probes and graceful shutdown

| Endpoint        | Purpose                      | Behavior                                                        |
| --------------- | ---------------------------- | --------------------------------------------------------------- |
| `/health`       | Backward-compatible liveness | 200 when HTTP is responding                                     |
| `/health/live`  | Liveness                     | 200 when HTTP is responding                                     |
| `/health/ready` | Readiness                    | 200 when internal DB responds; 503 on failure, timeout or drain |

Probes do not initialize sessions, return database details, or expose metrics. The readiness
probe is bounded and concurrent checks share a single pending DB operation. A stalled check
does not generate a growing queue of additional database probes.

SIGTERM and SIGINT stop accepting work, drain HTTP requests, close cached adapter pools,
then close the internal pool. A hard deadline terminates the process with a nonzero exit
if work or cleanup does not finish; in that case an in-progress import/query may be interrupted.
No guarantee of zero downtime or query durability is implied.

The scheduled five-minute keep-alive workflow has been removed. The same workflow file
now exposes a manually triggered readiness probe using the existing `RENDER_URL` secret.
Monitor availability with the platform or an independent monitor, not a repository cron job.

## Resource controls

Defaults are per Node.js process; size them for your database capacity and host resources.

| Variable               | Default | Purpose                                                       |
| ---------------------- | ------: | ------------------------------------------------------------- |
| `MAX_ACTIVE_REQUESTS`  |     100 | Concurrent outstanding HTTP responses (503 above cap)         |
| `MAX_CACHED_ADAPTERS`  |      32 | Cached plus opening/closing adapters per process              |
| `MAX_USER_ADAPTERS`    |       4 | Cached adapters per user per process                          |
| `ADAPTER_IDLE_MS`      |  300000 | Expire unused adapter leases after this duration              |
| `EXTERNAL_POOL_SIZE`   |       4 | External connections per driver pool                          |
| `MAX_POSTGRES_POOLS`   |       4 | Database-specific pools per PostgreSQL adapter                |
| `READINESS_TIMEOUT_MS` |    2000 | Readiness response deadline                                   |
| `SHUTDOWN_TIMEOUT_MS`  |   25000 | Shutdown deadline                                             |
| `METRICS_INTERVAL_MS`  |   60000 | Runtime log / idle cleanup cadence (at most the idle timeout) |

When an adapter limit is reached, the application rejects a new adapter rather than
evicting an actively used one. Idle adapter cleanup is periodic; a new database may
temporarily be unavailable until cleanup, reconnect, or connection removal. PostgreSQL
database-specific pools are capped for the life of an adapter. These are process-local
limits rather than global tenant quotas. HTTP response completion and client aborts
release request slots; they cannot guarantee server-side cancellation of every SQL statement.
Existing query/import/export limits still apply. Keep upstream rate limiting and resource
limits, especially if running multiple replicas. This does not implement distributed rate
limiting or an outbound-firewall replacement for SSRF protection.

JSON logs include request IDs, HTTP methods/status/duration, lifecycle events, safe error
codes, memory usage, and aggregate pool/lease counts. They intentionally omit URL/query
parameters, cookies, request/response bodies, SQL, DB hosts and credentials. Only development
email log mode includes verification URLs. Avoid exporting raw environment or logs containing
development verification links.

## Internal database backup and recovery

This is a disaster recovery procedure for **application data**: accounts, verification
state, saved connections, saved queries, sessions and schema metadata. It is not a backup of
the user's connected external databases. Coordinate backups for external databases independently.

- Enable encrypted, access-controlled scheduled backups through your MySQL provider
  with retention suitable for your recovery objectives. For self-hosted MySQL, use a
  restricted backup account and the vendor's supported backup utility.
- For transactional tables, a logical dump can be obtained with a client option file
  containing trusted TLS settings and credentials (restrict permissions on the file):

  ```bash
  mysqldump --defaults-extra-file=/secure/path/backup.cnf \
    --single-transaction --no-tablespaces --routines --triggers db_manager > db_manager.sql
  ```

  Do not run schema changes during a logical backup; protect and encrypt the dump
  immediately. The dump may contain password hashes, encrypted DB passwords and sessions.
  Do not store it in Git. Use your provider's documented privileges and TLS options.

- Back up the credential-encryption key ring and current version separately in a
  secure secret store. Losing the key ring can make saved connection credentials
  unrecoverable. Preserve old key versions until backups requiring them expire.
- Test restoration into a separate isolated MySQL instance, with the correct key ring
  and restricted network access, before replacing any production database. Use
  `mysql --defaults-extra-file=/secure/path/restore.cnf db_manager_restore < db_manager.sql`
  only after creating a **separate empty restore database**. Validate startup migrations,
  account access and credential decryption; revoke restored sessions before promotion.
- Record the backup timestamp and recovery test results. No automatic backup or restore
  command is enabled in this app; the operator owns scheduling, retention and recovery.

## Repository checks and release gate

CI runs lint, TypeScript, regression tests, dependency audit, real MySQL/PostgreSQL contract tests,
website build, and Docker Compose lifecycle smoke tests. Dependency review runs on pull requests.

For an owner-controlled release, configure GitHub Settings → Rules (or branch protection)
to require pull requests, prevent force pushes/deletions, and require successful
`application`, `website`, `adapter-integration`, `container-smoke` and `dependency-review`
checks on main. Consider one reviewer where available. Enable automatic deletion of merged
feature branches if desired; retain `refactor` until the migration is merged. These are repository
administration settings and are not changed by a commit on `refactor`.

Production checklist:

- [ ] Production configuration and secrets validated; no development overrides.
- [ ] HTTPS, trusted proxy and network egress rules configured.
- [ ] Internal DB and external database certificate validation tested.
- [ ] SMTP registration and verification tested without logging tokens.
- [ ] Readiness, shutdown and rolling deployment tested on target host.
- [ ] Load-tested resource limits and monitoring/alerting configured.
- [ ] Backup and isolated recovery rehearsed; keys safely backed up.
- [ ] Required GitHub checks and review rules enabled.
