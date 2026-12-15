# ADR-006: Database and data access
Status: Accepted
Date: 2026-12-15

## Context
The match event log (ADR-001) is append-only, and most of the analytics are SQL-heavy (window functions, CTEs, materialized views). The API must scale horizontally (ADR-002). Validation uses Zod, shared between the frontend and the API (ADR-016).

## Options considered
- Database: **PostgreSQL**, SQLite/libSQL, MySQL, MongoDB
- Access layer: **Drizzle**, Prisma 7, Kysely + codegen + separate migration tool, raw SQL

## Decision
- **PostgreSQL** is the system of record.
- **Drizzle ORM, pinned to the stable 0.45.x line** (and the matching drizzle-kit). Do **not** use 1.0 release candidates.
- All database access goes through a thin **repository layer** (`packages/db` or `apps/api/src/db`). Route handlers and services never import Drizzle directly. This keeps the future 0.x → 1.0 upgrade in one place.
- Migrations: `drizzle-kit generate` produces SQL files that are committed and reviewed in PRs, then applied by `migrate` in CI/CD. **`drizzle-kit push` is forbidden outside local throwaway databases.**
- Analytics queries may use Drizzle's `sql` template or `.sql` files, and are kept in a dedicated `analytics` module.
- Zod schemas for persistence are generated from the Drizzle tables where practical. API contract schemas stay hand-written in the shared package.

## Consequences
- One planned migration task when Drizzle 1.0 reaches GA (tracked as a roadmap item, not done ad hoc).
- Postgres also carries LISTEN/NOTIFY (ADR-007) and the job queue (ADR-021, if accepted). Revisit when load justifies dedicated infrastructure.
- Scaling path: indexes → partition `match_events` by month → read replica for analytics → PgBouncer → TimescaleDB/ClickHouse only if needed.
