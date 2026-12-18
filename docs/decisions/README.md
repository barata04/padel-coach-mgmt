# Decision Log (ADRs)

Every architectural decision is recorded here. **Barata approves every decision.** Claude Code must not change an `Accepted` decision without a new ADR superseding it.

Status values: `Open` → `Proposed` → `Accepted` | `Rejected` | `Superseded by ADR-xxx`

| ID | Topic | Status | Recommendation (Claude) |
|---|---|---|---|
| ADR-001 | Event-sourced point log as the source of truth | **Accepted** (2026-12-15) | Append-only match events; score, state and stats always derived via the scoring engine. See `01-domain-model.md` |
| ADR-002 | Language & monorepo layout | **Accepted** (2026-12-15) | TypeScript end-to-end, pnpm workspaces. Shared `scoring-engine` package used by client and server. Must scale horizontally (stateless API, no in-process state) |
| ADR-003 | Frontend framework | **Accepted** (2026-12-15) | React + Vite, SPA/PWA. Owner decides every frontend library separately (ADR-011…019) |
| ADR-004 | Offline strategy | **Accepted** (2026-12-15) | Hand-rolled outbox (Dexie + idempotent batch POST), single-writer scorer lease with explicit takeover. See `ADR-004-offline-strategy.md`. Lease claiming amended by ADR-024 |
| ADR-005 | Backend framework | **Accepted** (2026-12-15) | Hono on Node |
| ADR-006 | Database & data access | **Accepted** (2026-12-15) | PostgreSQL + Drizzle pinned to stable 0.45.x behind a repository layer. See `ADR-006-database-and-data-access.md` |
| ADR-007 | Real-time transport | **Accepted** (2026-12-15) | POST up, SSE down (`id` = event seq, `Last-Event-ID` replay), Postgres LISTEN/NOTIFY as signal-only fan-out; NATS when triggers hit. See `ADR-007-real-time.md` |
| ADR-008 | Auth | **Accepted** (2026-12-15); amended 2026-12-17 | Better Auth, self-hosted: passkeys + magic link (needs a transactional email provider). Single user first; roles admin / scorer / viewer later. Amendment: `AUTH_DISABLED=true` switches sign-in off **for local development only** (every request is the owner; the API refuses it in production); on in `.env.example` |
| ADR-009 | Hosting | **Accepted** (2026-12-15) | Production: Hetzner VPS + Docker Compose (ARM64 preferred, multi-arch images). On-demand AWS stack (Fargate/RDS/ALB) in OpenTofu, created and destroyed via CI. Homelab staging optional. See `ADR-009-hosting.md` |
| ADR-010 | IaC / CI/CD / secrets / backups / observability | **Accepted** (2026-12-15); §4 amended 2026-12-17 (PRs: lint, typecheck, commitlint only) | OpenTofu (encrypted S3 state), cloud-init + SSH deploys with docker-rollout, Caddy, GitHub Actions + GHCR + Trivy/SBOM/cosign/Renovate, SOPS+age, WAL-G with monthly restore test, OpenTelemetry → Grafana Cloud, Telegram alerts. See `ADR-010-iac-cicd-observability.md` |
| ADR-011 | UI component library & styling | **Accepted** (2026-12-15) | shadcn/ui (Radix + Tailwind), with a custom "court-side" large-touch variant |
| ADR-012 | Routing | **Accepted** (2026-12-15) | TanStack Router (type-safe routes and search params) |
| ADR-013 | Server state | **Accepted** (2026-12-15) | TanStack Query |
| ADR-014 | Client/local state & offline storage | **Accepted** (2026-12-15) | Zustand (UI state) + Dexie over IndexedDB (event log, `useLiveQuery`) |
| ADR-015 | Charts & visualisation | **Accepted** (2026-12-15) | Recharts via shadcn/ui charts (themed, owned code) + custom SVG court diagrams. ECharts kept as an escape hatch for heavy/exotic charts. Avoid ApexCharts/Highcharts (licensing) |
| ADR-016 | Forms & validation | **Accepted** (2026-12-15) | React Hook Form + Zod, with schemas shared with the backend |
| ADR-017 | PWA / service worker | **Accepted** (2026-12-15) | vite-plugin-pwa (Workbox) |
| ADR-018 | Frontend testing | **Accepted** (2026-12-15) | Vitest + Testing Library + Playwright at phone portrait, tablet landscape and laptop viewports (updated 2026-12-15, see `specs/S2-scorer-ui.md` §3) |
| ADR-019 | i18n | **Accepted** (2026-12-15) | react-i18next, PT + EN from day one |
| ADR-020 | API style | **Accepted** (2026-12-15) | REST + OpenAPI generated from Zod (Hono zod-openapi) |
| ADR-021 | Background jobs | **Accepted** (2026-12-15) | pg-boss (Postgres-backed queue). Jobs enqueued in the same transaction as the triggering event; workers in-process first, separate `worker` container later |
| ADR-022 | Runtime | **Accepted** (2026-12-15) | Node.js LTS (not Bun) |
| ADR-023 | Repo tooling & licence | **Accepted** (2026-12-15) | Biome, Turborepo, mise, Conventional Commits + commitlint, no versioning (SHA tags), Lefthook, **AGPL-3.0-only**. See `specs/S0-foundations.md` §4 |
| ADR-024 | Scorer lease claimed at match creation | **Accepted** (2026-12-15) | The device that creates a match holds its lease; only a takeover needs the network. Amends ADR-004. See `ADR-024-lease-claimed-at-creation.md` |
| ADR-025 | API origin | **Accepted** (2026-12-15) | The API is served under `/api` on the web app's origin (Vite proxy in dev, Caddy in prod): first-party cookies, one passkey domain, no CORS. See `ADR-025-api-same-origin.md` |
| ADR-026 | Public live links | **Accepted** (Claude, delegated, 2026-12-16) | Public scoreboard and overlay use a revocable share id (`/api/live/:shareId`); the owner's stream keeps ADR-007's path. Amends ADR-007's public path only. See `ADR-026-public-live-links.md` |
| ADR-027 | Recording statistics from a second device | **Accepted** (2026-12-17) | A second, single-writer **stats log** per match with its own lease; derivation merges its annotations with the scorer's log. Keeps ADR-004's rules per log. See `ADR-027-second-device-stats.md` |

## Slice decisions

Owner decisions that are scoped to one slice live in that slice's spec, not in an ADR:

| Slice | Decisions | Date |
|---|---|---|
| S1 — Scoring engine | `specs/S1-scoring-engine.md` §10 (decisions 1–15; 12–15 added for S2) | 2026-12-15 |
| S2 — Scorer UI | `specs/S2-scorer-ui.md` §4 (D1–D8), amended by S1 decisions 12–15 | 2026-12-15 |
| S3a/S3b — Persistence & sync | `specs/S3-persistence-and-sync.md` §5 (D1–D11); D3 recorded as ADR-024 | 2026-12-15 |
| S3c — UI refresh (Courtside) | `specs/S3c-ui-refresh.md` §6 (D1–D10); D1 and D7 amend S2 D4 | 2026-12-16 |
| S3c — decisions while building (delegated to Claude) | `specs/S3c-ui-refresh.md` §8 (B1–B12) | 2026-12-16 |
| S4a/S4b — Deploy (delegated to Claude) | `specs/S4-deploy.md` §6 (D1–D16); D11 adjusts ADR-010 retention within its "adjustable" clause | 2026-12-16 |
| S4a — decisions while building (delegated to Claude) | `specs/S4-deploy.md` §8 (B1–B12) | 2026-12-16 |
| S4b — decisions while building (delegated to Claude) | `specs/S4-deploy.md` §9 (B13–B22) | 2026-12-16 |
| S5 — Live broadcast (delegated to Claude) | `specs/S5-live-broadcast.md` §5 (D1–D12); D1 recorded as ADR-026 | 2026-12-16 |
| S5 — decisions while building (delegated to Claude) | `specs/S5-live-broadcast.md` §8 (B1–B11) | 2026-12-16 |
| S6 — Milestone analytics (delegated to Claude) | `specs/S6-milestone-analytics.md` §5 (D1–D12); D1 adds `PointAnnotated` to the domain model | 2026-12-16 |
| S6 — decisions while building (delegated to Claude) | `specs/S6-milestone-analytics.md` §8 (B1–B10) | 2026-12-16 |
| S7 — AWS on-demand (delegated to Claude) | `specs/S7-aws-on-demand.md` §5 (D1–D12) | 2026-12-16 |
| S7 — decisions while building (delegated to Claude) | `specs/S7-aws-on-demand.md` §7 (B1–B11) | 2026-12-16 |
| S8a — decisions while building (delegated to Claude) | `specs/S8-tournaments.md` §7 (B1–B11); B2 stores a tournament as one synced document | 2026-12-16 |
| S8a/S8b — Tournaments (delegated to Claude) | `specs/S8-tournaments.md` §5 (D1–D14) | 2026-12-16 |
| S8b — decisions while building (delegated to Claude) | `specs/S8-tournaments.md` §8 (C1–C10); C1 adds an optional `race` to `MatchFormat` | 2026-12-16 |
| S9a/S9b — Deep analytics (delegated to Claude) | `specs/S9-deep-analytics.md` §5 (D1–D13); answers domain model Q1, Q3, Q4 | 2026-12-16 |
| S9a — decisions while building (delegated to Claude) | `specs/S9-deep-analytics.md` §7 (B1–B10); B1 states the receiver rule | 2026-12-16 |
| S9b — decisions while building (delegated to Claude) | `specs/S9-deep-analytics.md` §8 (E1–E8); E1 adds `mergedInto` to players | 2026-12-16 |
| S10a/S10b — Venue display & second-device stats | `specs/S10-venue-display.md` §6 (D1–D12), all as recommended; S10b per ADR-027 | 2026-12-17 |
| S10a — decisions while building (Claude, for the owner) | `specs/S10-venue-display.md` §8 (B1–B10); B6 adds `uqr` (MIT) | 2026-12-17 |
| Faster development (owner) | ADR-008 amendment (sign-in off locally via `AUTH_DISABLED`) and ADR-010 §4 amendment (PR CI without tests, images or stack rehearsal; those run on `main` and on demand). Also: Trivy accepts busybox CVE-2026-38754 until 2027-01-16 (`.trivyignore`) | 2026-12-17 |

## Template

```md
# ADR-XXX: Title
Status: Proposed | Accepted | ...
Date: YYYY-MM-DD

## Context
## Options considered
## Decision
## Consequences
```
