# Padel Coach Mgmt — instructions for Claude Code

Padel match manager, live scorer and analytics. Installable PWA for phone, tablet and laptop.

## Read first
- `docs/00-vision-and-scope.md`: what and why
- `docs/01-domain-model.md`: entities, event log, scoring rules
- `docs/02-roadmap.md`: current slice
- `docs/decisions/`: ADRs. **Only `Accepted` ADRs are binding.**
- `docs/specs/`: one spec per roadmap slice. **Only implement a slice whose spec has no open owner questions.**

## Working rules
- The owner (Barata) approves every architectural decision. If a task needs a choice not covered by an Accepted ADR, **stop and propose an ADR** instead of choosing.
- Work only within the current roadmap slice.
- The scoring engine is a pure, dependency-free module. All scoring rules require tests before implementation.
- The match event log is append-only. Never mutate events; void them.
- When the owner makes a decision in a session, update the relevant ADR or spec (status, decision, date) and the decision log in the same commit, with a docs: commit message.

## Stack

### Frontend (Accepted, ADR-003, ADR-011…019)
- React + Vite, SPA, installable PWA (vite-plugin-pwa / Workbox)
- UI: shadcn/ui (Radix + Tailwind). Courtside variant: touch targets ≥ 64px, high contrast
- Devices: the scoring UI targets all devices (phone portrait, tablet, laptop), with keyboard shortcuts on laptop
- Routing: TanStack Router (type-safe routes and search params)
- Server state: TanStack Query
- Local state: Zustand for UI state only. The match event log lives in IndexedDB via Dexie; the score is **always derived** from events via the scoring engine and never stored as separate state
- Charts: Recharts via shadcn/ui chart components; custom SVG for court diagrams. Do not add another chart library without an ADR
- Forms: React Hook Form + Zod (schemas shared with the backend)
- i18n: react-i18next, PT + EN. No hard-coded user-facing strings
- Tests: Vitest + Testing Library; Playwright e2e at phone portrait, tablet landscape and laptop viewports

### Backend
- Language: TypeScript end-to-end, pnpm workspaces monorepo. The `scoring-engine` package is shared by the web app and the API (ADR-002)
- Runtime: Node.js LTS (ADR-022)
- Framework: Hono (ADR-005). API style: REST, with OpenAPI generated from Zod schemas via Hono's zod-openapi (ADR-020)
- **Stateless API**: no in-memory match state, sessions or caches that break with more than one instance
- Auth: Better Auth, self-hosted, passkeys + magic link (ADR-008)
- Database: PostgreSQL. Drizzle ORM **pinned to 0.45.x** (no 1.0 RCs). All DB access goes through the repository layer; never import Drizzle in route handlers (ADR-006)
- Migrations: `drizzle-kit generate` + committed SQL + `migrate`. Never use `drizzle-kit push` against shared databases
- Offline (ADR-004): every event goes to Dexie first; outbox sync to an idempotent `POST /matches/:id/events`; single scorer lease per match with explicit takeover. Never drop or auto-merge events. Don't use the Background Sync API
- Real-time (ADR-007): SSE downstream with `id` = event `seq` and `Last-Event-ID` replay; Postgres LISTEN/NOTIFY carries `{matchId, seq}` only, on a dedicated non-pooled connection
- Background jobs (ADR-021): pg-boss. Enqueue jobs in the **same transaction** as the event that triggers them (e.g. `SetEnded` → set-summary job). Jobs must be idempotent and retry-safe. Never use `setTimeout` or in-memory queues for deferred work

### Infrastructure
- Hosting (ADR-009): production is a Hetzner VPS running Docker Compose. An on-demand AWS stack (ECS Fargate, RDS, ALB) is defined in OpenTofu and only ever created and destroyed via CI. Never click-ops anything
- Container images must build for linux/amd64 and linux/arm64. The same images run on Hetzner and AWS
- IaC/CI/CD (ADR-010): OpenTofu only (`infra/modules`, `infra/envs/*`). GitHub Actions, GHCR, multi-arch images, Trivy + SBOM + cosign. Runtime secrets are SOPS+age encrypted; never commit plaintext secrets
- Reverse proxy: Caddy. SSE routes must not be buffered
- Observability: instrument with OpenTelemetry only (no vendor SDKs in app code except Grafana Faro in the web app). Structured JSON logs with trace IDs and no personal data
- Backups: WAL-G. Any schema/infra change must keep `backup-verify.yml` green

### Repo tooling (ADR-023)
- Biome for lint + format (no ESLint/Prettier), Turborepo for tasks, mise for tool versions, Lefthook hooks
- **Conventional Commits** are required, e.g. `feat(scoring): add star point`. Scopes: web, api, scoring, contracts, db, sync, infra, ci, docs
- Licence: AGPL-3.0-only. Do not add dependencies with incompatible licences

## Commands
Tool versions come from `.mise.toml` (`mise install`). Run from the repo root:
- `pnpm install`: install dependencies and Git hooks
- `pnpm check`: Biome lint/format check + typecheck + unit tests (the local gate; PR CI runs only lint + typecheck, the full suite runs on `main` and on demand, ADR-010 §4 amendment)
- `pnpm db:up` / `pnpm db:down`: start or stop the local Postgres (compose.dev.yaml). Integration tests and e2e need it; set `TEST_DATABASE_URL=postgres://padel:padel@localhost:5432/padel` to run the integration tests (they're skipped without it locally, and required in CI on `main`)
- `pnpm dev`: run web (Vite, :5173, proxies `/api`) and API (tsx watch, :3000; copy `apps/api/.env.example` to `apps/api/.env` first). Set `AUTH_DISABLED=true` in that `.env` to switch sign-in off locally (ADR-008 amendment): no passkey, secret or owner email needed
- `pnpm build` / `pnpm typecheck` / `pnpm test` / `pnpm e2e`: Turborepo tasks across the workspace
- `pnpm format`: apply Biome formatting, lint fixes and import sorting
- `pnpm --filter @padel-coach-mgmt/<pkg> <script>`: run in one package (e.g. `pnpm --filter @padel-coach-mgmt/scoring-engine test`)
- `pnpm --filter @padel-coach-mgmt/db db:generate`: generate a SQL migration (never `drizzle-kit push`)
- `docker build -f apps/<api|web>/Dockerfile .`: build an image (context is the repo root)
