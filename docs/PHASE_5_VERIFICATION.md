# Phase 5 — Deployment and operational readiness

Starting commit: `784d31f3dbd9c340aae4fd4baa5d3c05b5589529` (Phase 4).
The Phase 4 CI run passed. Phase 5 retains the JavaScript/TypeScript migration boundary,
EJS frontend, authentication, database schema, and network restrictions.

## Implementation

- Public, session-free liveness and dependency readiness probes; bounded shared readiness checks.
- Structured logs without raw request URLs, SQL, credentials or exception bodies.
- Signal-driven drain, timeout, idle HTTP socket cleanup, and adapter/internal pool shutdown.
- Per-process request, adapter, per-user, and PostgreSQL database pool caps;
  concurrent adapter creation deduplication and idle lease cleanup.
- Host-port fallback, production SMTP STARTTLS enforcement and internal MySQL TLS hostname verification.
- Production non-root Docker image and loopback-only local development Compose stack.
- CI container smoke test for health, internal MySQL outage and clean termination; PR dependency review.
- Manual deployment readiness probe in place of the old scheduled keep-alive.
- Deployment and backup/recovery documentation with explicit limitations.

## Verification

Local `npm run check` covers configuration, request/probe behavior, logging privacy,
shutdown deadlines, adapter lifecycle and existing security regression tests. The live database
contract tests and Docker smoke are CI jobs; the local executor lacks Docker. Verify the
GitHub Actions run for the Phase 5 commit to confirm those results.

## Operator-owned follow-up

No live Render service, production database, secrets or deployment resources were changed.
The main branch was observed to be unprotected; repository administration controls are
not applied by this refactor commit. Enable protection and required checks before merging
using the [deployment guide](DEPLOYMENT.md). Backup scheduling, restore rehearsals,
production monitoring and load testing must be performed on the target deployment.
