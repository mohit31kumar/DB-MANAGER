# DB Manager

**DB Manager** is a powerful, web-based database management tool built with Node.js. Connect to any MySQL/MariaDB or PostgreSQL database (local or remote) by simply pasting a connection string, then browse, manage, and query your data right from the browser — no database client installation required.

- ✅ **Paste a connection string, you're in** — no tedious setup
- ✅ **Manage remote databases** from anywhere, in the browser
- ✅ **No local DB client or GUI app** — works on any device with a browser
- ✅ **Built for everyone** — developers and non-technical users alike

![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?style=for-the-badge&logo=express&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-4479A1?style=for-the-badge&logo=mysql&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-336791?style=for-the-badge&logo=postgresql&logoColor=white)
![Bootstrap](https://img.shields.io/badge/Bootstrap-563D7C?style=for-the-badge&logo=bootstrap&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)
![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg?style=for-the-badge)

## Screenshots

### Connect — paste a connection string

![Connect — paste a connection string](docs/screenshots/connection.png)
_Paste your `mysql://` connection string and click "Parse & Fill" — the form is populated automatically._

### Dashboard — browse your databases

![Dashboard — browse databases](docs/screenshots/dashboard.png)
_Every connection you've added, on one screen._

### Table data browser

![Table data browser with CRUD](docs/screenshots/table.png)
_Browse, insert, edit, and delete rows with pagination and sorting._

### SQL query editor

![SQL query editor with results](docs/screenshots/query-editor.png)
_Syntax-highlighted editor with exportable results._

### Import / Export

![Import / export](docs/screenshots/import-export.png)
_Import SQL dumps and CSV files, export results in multiple formats._

## Features

### Multi-Connection Support

- Connect to multiple MySQL/MariaDB and PostgreSQL databases simultaneously
- Add, edit, delete database connections
- Connection string auto-parse (supports `mysql://`, `postgres://`/`postgresql://`, JDBC, and simple formats)
- Verified TLS connections for cloud databases (TiDB Cloud, AWS RDS, Google Cloud SQL)
- Per-user isolated connections

### User Management

- Public registration with verified email addresses
- SMTP verification links with expiry, one-time tokens, cooldowns, and request limits
- Per-user connection storage (MySQL)
- Password hashing with bcrypt
- Persistent MySQL-backed sessions
- Five-attempt login lockout by username and IP

### Hosted-Service Network Safety

- Public database hosts are supported
- Loopback and private addresses are blocked by default; a development-only opt-in enables them
- Link-local, reserved, and known cloud-metadata addresses are always blocked
- DNS results are revalidated and the connection is pinned to a validated IP before a
  database pool is opened

### Database Operations

- Browse all databases and tables
- Create new databases with collation selection
- Drop databases with confirmation

### Table Management

- View table structure (columns, indexes, CREATE TABLE SQL)
- Add, modify, drop columns with full type configuration
- Change table engine through a validated allowlist (InnoDB, MyISAM, MEMORY, ARCHIVE, CSV)
- Change table collation
- Rename tables
- Drop tables with confirmation
- Truncate tables

### Data Manipulation (CRUD)

- Browse table data with pagination and column sorting
- Insert new rows with type-appropriate forms
- Edit existing rows with pre-filled forms
- Delete single or multiple rows
- Safely address rows with single or composite primary keys
- NULL value toggle for nullable columns

### SQL Query Editor

- Syntax-highlighted code editor (CodeMirror)
- Execute arbitrary SQL queries
- EXPLAIN query support
- SQL formatting/prettification
- Export results as CSV, SQL, or JSON
- Server-enforced row and execution-time limits for interactive and exported queries
- Query history (localStorage)
- Ctrl+Enter keyboard shortcut

### Import/Export

- Stream SQL and CSV uploads from disk without loading the complete file into memory
- Parse MySQL `DELIMITER` routines and PostgreSQL dollar-quoted function bodies
- Choose atomic rollback or continue-on-error import behavior with live progress and cancellation
- Import quoted, escaped, and multiline CSV records with a custom delimiter
- Stream table and database exports as SQL, CSV, or JSON with row and byte limits
- Export bounded query results with sanitized download filenames

### UI/UX

- Responsive design (desktop + mobile)
- Collapsible sidebar navigation
- Bootstrap 5 with clean, modern styling
- Dark navbar with connection switcher
- Toast notifications and loading spinners

## Connect with a Connection String

No need to hunt through settings — just paste a connection string. DB Manager auto-parses it and fills in the rest:

### URI format

```
mysql://user:password@host:port/dbname
```

```bash
mysql://admin:mypassword@db.example.com:3306/mydb
```

With SSL (cloud databases):

```
mysql://user:password@host:port/dbname?sslMode=require
```

### PostgreSQL URI format

```
postgres://user:password@host:port/dbname
postgresql://user:password@host:port/dbname
```

```bash
postgres://admin:mypassword@db.example.com:5432/mydb
```

With SSL:

```
postgres://user:password@host:port/dbname?sslmode=require
```

### JDBC format

```
jdbc:mysql://host:port/dbname?user=...&password=...&sslMode=require
jdbc:postgresql://host:port/dbname?user=...&password=...&sslmode=require
```

### Simple format

```
user:password@host:port/dbname
```

Paste any of these into the connection form, click **Parse & Fill**, and the fields are populated for you — hit **Test Connection** to verify, then save.

## Quick Start

### Prerequisites

- Node.js 26 (supported release line)
- MySQL/MariaDB or PostgreSQL server (local or remote)

### Installation

```bash
# Clone the repository
git clone https://github.com/mohit31kumar/DB-MANAGER.git
cd DB-MANAGER

# Install dependencies
npm ci

# Configure environment
cp .env.example .env
# Edit .env with your application, SMTP, and internal MySQL settings

# Start the server
npm start
```

### First Run

1. Open `http://localhost:3000` in your browser
2. You'll be redirected to the registration page
3. Create an account and verify its email address
4. Add your first public database connection (or paste a connection string)
5. Start managing your databases

## Deployment and operations

See the [deployment and operations guide](docs/DEPLOYMENT.md) for Docker Compose,
production hosting, liveness/readiness probes, resource controls, structured logs,
graceful shutdown, and backup/recovery procedures.
The Compose stack is local development only; production retains mandatory TLS and
public-host restrictions. `/health` is compatible with existing liveness consumers;
use `/health/ready` to check the internal MySQL dependency.

## Configuration

Edit `.env` file:

```env
NODE_ENV=development
APP_BASE_URL=http://localhost:3000
APP_PORT=3000
SESSION_SECRET=replace-with-at-least-32-random-characters
REGISTRATION_ENABLED=true
SESSION_TTL_HOURS=24
CSRF_ENABLED=true
AUTH_MAX_FAILED_ATTEMPTS=5
AUTH_LOCKOUT_MINUTES=15
REQUEST_BODY_LIMIT=100kb
UPLOAD_LIMIT_BYTES=52428800
QUERY_MAX_ROWS=500
QUERY_EXPORT_MAX_ROWS=10000
QUERY_TIMEOUT_MS=30000
EXPORT_MAX_ROWS=100000
EXPORT_MAX_BYTES=104857600
EXPORT_BATCH_ROWS=500
IMPORT_MAX_ROWS=100000
IMPORT_MAX_STATEMENTS=10000
IMPORT_STATEMENT_MAX_BYTES=2097152
IMPORT_STATEMENT_TIMEOUT_MS=30000
CSV_FIELD_MAX_BYTES=1048576

# Encrypt saved database credentials (generate with: openssl rand -base64 32)
CREDENTIAL_ENCRYPTION_CURRENT_VERSION=v1
CREDENTIAL_ENCRYPTION_KEYS=v1:replace-with-a-base64-encoded-32-byte-key
ALLOW_PRIVATE_DB_HOSTS=false
DATABASE_TLS_REQUIRED=true

# Internal MySQL database for app data
INTERNAL_DB_HOST=localhost
INTERNAL_DB_PORT=3306
INTERNAL_DB_USER=root
INTERNAL_DB_PASSWORD=
INTERNAL_DB_NAME=db_manager
# Required outside development. Enable for TLS-capable remote servers too.
INTERNAL_DB_SSL=false
# Optional PEM CA for the internal MySQL server; literal \n is accepted.
INTERNAL_DB_SSL_CA=

# Email verification (use log only for local development)
EMAIL_DELIVERY_MODE=log
EMAIL_VERIFICATION_TTL_MINUTES=30
EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS=60
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM="DB Manager <no-reply@example.com>"
```

Production requires `APP_BASE_URL` to use HTTPS, a session secret of at least 32 characters, an
explicit credential-encryption key ring, CSRF and database TLS enforcement, SMTP delivery, and
valid SMTP host/from settings. Set `INTERNAL_DB_SSL=true` outside development so the internal
MySQL connection also uses certificate-verified TLS.

### Trusted private certificate authorities

TLS remains certificate-verified for both MySQL and PostgreSQL. If an external database uses a
certificate issued by a private or self-signed CA, provide its PEM CA bundle to Node.js before
starting the app:

```bash
NODE_EXTRA_CA_CERTS=/absolute/path/to/database-ca.pem npm start
```

`NODE_EXTRA_CA_CERTS` is read when Node.js starts, so setting it only in the app's `.env` file does
not update Node's trust store. On supported Node.js versions, you can instead include the operating
system CA store with `NODE_OPTIONS=--use-system-ca npm start`. Both options preserve certificate-chain
and hostname validation. For the internal MySQL server, either option works; alternatively, set
`INTERNAL_DB_SSL_CA` to its PEM CA certificate.

### Local database development

To connect to a trusted local or LAN database without TLS, modify your local `.env`:

```env
NODE_ENV=development
ALLOW_PRIVATE_DB_HOSTS=true
DATABASE_TLS_REQUIRED=false
```

Restart DB Manager and enter the database host (for example `127.0.0.1`); the TLS switch defaults
off in this explicitly enabled local-development mode. If your local database supports TLS, leave
`DATABASE_TLS_REQUIRED=true` instead. Public database hosts always require verified TLS;
link-local, reserved, and known metadata targets remain blocked. The app refuses to start
with the private-host or optional-TLS settings outside development. Only enable private hosts on a trusted
development instance, never one exposed to untrusted users.

When rotating credential keys, add the new version first and retain older keys until startup has
reencrypted every stored credential. For example:

```env
CREDENTIAL_ENCRYPTION_CURRENT_VERSION=v2
CREDENTIAL_ENCRYPTION_KEYS=v2:NEW_BASE64_KEY,v1:OLD_BASE64_KEY
```

## Architecture

```mermaid
flowchart TD
    User[User / Browser] -->|HTTP| Express[Express Server]
    Express --> Auth[Auth Routes\nlogin / register / logout]
    Express --> Conn[Connection Routes\nmanage connections]
    Express --> DB[Database Routes\nbrowse / create / drop]
    Express --> Table[Table Routes\nstructure / CRUD]
    Express --> Query[Query Routes\nSQL editor]
    Express --> Import[Import Routes\nSQL / CSV]
    Auth --> Store[(Internal MySQL\nusers · connections)]
    Conn --> Store
    DB --> Adapter{DB Adapters}
    Table --> Adapter
    Query --> Adapter
    Import --> Adapter
    Adapter -->|mysql2 / pg| Remote[(User Databases\nMySQL / MariaDB · PostgreSQL)]
    Store -->|mysql2| Internal[(Internal MySQL)]
```

Feature controllers and services in `features/` talk to the user's databases through the DB adapter layer (`db/adapter.js`, `db/mysql-adapter.js`, `db/postgres-adapter.js`), while application data (users and saved connections) is stored in the internal `db_manager` database via `store.js`.

## Project Structure

```
db-manager/
├── app.js                 # Testable Express application factory
├── server.js              # Express app entry point
├── config.js              # Environment parsing and production validation
├── db/                    # DB adapters (mysql2 for MySQL, pg for PostgreSQL)
│   ├── adapter.mts        # Typed adapter contract (adapter.js compatibility entry)
│   ├── index.js           # Adapter factory, connection pools, testConnection
│   ├── mysql-adapter.js   # MySQL/MariaDB implementation
│   ├── postgres-adapter.js # PostgreSQL implementation
│   ├── row-key.js         # Composite and typed row identities
│   └── validation.mts     # Typed database-option allowlists (validation.js entry)
├── infrastructure/        # Internal schema migration runner
├── store.js               # MySQL store (users, connections, saved queries)
├── security/              # Outbound database target policy
├── services/              # Email, streaming import/export, and query-limit services
├── features/              # Route wiring, controllers and feature services
│   ├── auth/
│   ├── connections/
│   ├── dashboard/
│   ├── databases/
│   ├── tables/
│   ├── query/
│   └── import-export/
├── middleware/            # Request context, adapter guard, error handling
├── shared/                # Shared typed input validation
├── tsconfig.json          # Strict incremental TypeScript checking
├── views/                 # EJS templates
│   ├── partials/          # Header, footer, credit
│   └── table/             # Table-specific views
├── public/                # CSS, JavaScript
└── test/                  # Node test runner and Supertest coverage
```

## Development checks

Run `npm ci` and `npm run check` (lint, strict TypeScript checking and tests) before committing.
The supported application runtime remains Node.js 26. TypeScript modules use native
type stripping and CommonJS compatibility entry points, with no application build step.
The MySQL/PostgreSQL driver implementations, controllers, and EJS views remain JavaScript;
the adapter contract and shared/database validation are the first typed modules.
See [Phase 4 verification notes](docs/PHASE_4_VERIFICATION.md) for the migration boundary.

## Security

- Passwords hashed with **bcrypt**
- Email addresses verified through one-time, expiring, hashed tokens
- Saved database passwords encrypted with versioned **AES-256-GCM** keys
- Persistent MySQL-backed sessions with secure production cookies
- Synchronizer-token CSRF protection on state-changing requests
- Username and IP login lockouts after repeated failures
- **Per-user isolated connections** — users only see their own databases
- Mandatory certificate-verified **TLS**, except for explicitly enabled private development connections
- Private and local database targets are blocked by default; link-local, reserved, and known metadata targets are always blocked
- Helmet security headers and bounded JSON, form, and upload request sizes
- Bounded query execution plus row-, statement-, field-, and byte-limited imports and exports

Existing plaintext credentials are encrypted automatically during the Phase 1 startup migration.
Existing saved connections without TLS remain blocked unless they meet the local development policy
or are edited and saved with TLS.
Internal application-schema upgrades are recorded in `internal_schema_migrations` and run once in
version order rather than repeating alteration attempts on every startup.

## FAQ / Troubleshooting

**My cloud database (TiDB Cloud / AWS RDS / Google Cloud SQL) won't connect.**
Confirm that the server supports TLS and presents a certificate trusted by Node.js for the database
hostname. A self-signed/private CA can be trusted with `NODE_EXTRA_CA_CERTS` as described above.
For hostname mismatch errors, use a database hostname covered by the certificate. DB Manager does
not downgrade to plaintext or accept untrusted certificates.

**The database server does not support TLS.**
Enable TLS on the server. For a private local development database only, non-TLS access can be
enabled with both `ALLOW_PRIVATE_DB_HOSTS=true` and `DATABASE_TLS_REQUIRED=false`; public and
non-development connections cannot disable TLS.

**I get an error after pasting my connection string.**
Make sure the format is one of `mysql://user:pass@host:port/db`, `jdbc:mysql://...`, or `user:pass@host:port/db`, then click **Test Connection** before saving.

**Can I connect to multiple databases at once?**
Yes — add as many connections as you need and switch between them from the navbar dropdown.

**Can I connect to PostgreSQL databases too?**
Yes. PostgreSQL is fully supported with the same feature set as MySQL/MariaDB: browse databases/tables, structure, CRUD rows, SQL query editor, and import/export. Just select **PostgreSQL** as the database type when adding a connection (or paste a `postgres://`/`postgresql://` connection string and it's detected automatically).

**Is a local MySQL server required?**
Only one MySQL server is needed to store app data (users and connections). The databases you manage can be anywhere — local or remote — and can be MySQL/MariaDB or PostgreSQL.

## Contributing

Contributions are welcome! Feel free to open an [issue](https://github.com/mohit31kumar/DB-MANAGER/issues) or submit a pull request.

## Tech Stack

| Component       | Technology                              |
| --------------- | --------------------------------------- |
| Backend         | Node.js + Express                       |
| Database Driver | mysql2 (MySQL/MariaDB), pg (PostgreSQL) |
| User Storage    | MySQL                                   |
| Templating      | EJS                                     |
| Frontend        | Bootstrap 5 + CodeMirror                |
| Authentication  | bcrypt + express-session                |

## License

MIT License — see [LICENSE](LICENSE) file.

## Author

**Mohit Kumar** — [@mohit31kumar](https://github.com/mohit31kumar)

---

Built with ❤️ by [Mohit Kumar](https://github.com/mohit31kumar)
