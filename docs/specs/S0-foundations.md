# S0 — Foundations

> Status: **READY** (2026-12-15). All choices decided; no open owner questions. Claude Code may implement this slice.

## 1. Goal
An empty but production-shaped monorepo: every package builds, is linted, typechecked and tested in CI, and the two apps produce multi-arch container images. No features.

## 2. Repository layout
```
padel-coach-mgmt/
├─ apps/
│  ├─ web/                 # React + Vite PWA (ADR-003, 011–019)
│  └─ api/                 # Hono on Node (ADR-005, 020, 022)
├─ packages/
│  ├─ scoring-engine/      # pure TS, zero runtime deps (S1)
│  ├─ contracts/           # shared Zod schemas + inferred types (API contract, events)
│  ├─ db/                  # Drizzle schema, migrations, repositories (ADR-006), used by api only
│  └─ tsconfig/            # shared tsconfig bases
├─ infra/                  # OpenTofu (ADR-010), empty modules/envs in S0
├─ deploy/                 # compose files, Caddyfile, SOPS-encrypted env (filled in S4)
├─ docs/                   # this documentation
├─ .github/workflows/      # ci.yml in S0
├─ CLAUDE.md
└─ README.md
```

Dependency rules (enforced by lint or by package boundaries):
- `scoring-engine` depends on nothing.
- `contracts` depends only on `zod`.
- `web` may depend on `scoring-engine` and `contracts`. **Never on `db`.**
- `api` may depend on `scoring-engine`, `contracts` and `db`.

## 3. Baseline (already decided)
- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`, ESM everywhere.
- pnpm workspaces. Node LTS pinned (`engines` + version file).
- Vitest in every package. Playwright set up in `apps/web` with one smoke test at a tablet landscape viewport (1180×820) and a phone portrait viewport.
- `apps/api`: Hono app with `GET /healthz` (liveness) and `GET /readyz` (readiness; DB check is added in S3) and an OpenAPI doc endpoint (zod-openapi) with an empty spec.
- `apps/web`: Vite + React + Tailwind + shadcn/ui initialised, TanStack Router with one route, i18n scaffolding (PT + EN) with one key, PWA plugin configured (manifest + icons placeholder).
- Dockerfiles: multi-stage, non-root user, `linux/amd64` + `linux/arm64`. `web` is served as static files (the Caddy image comes in S4; in S0 any static server is acceptable for the smoke test).
- `ci.yml`: install with cache → lint → typecheck → unit tests → Playwright smoke → docker buildx (no push in S0) → Trivy scan of the built images.

## 4. Tooling (decided 2026-12-15, ADR-023)

| # | Topic | Decision | Implementation notes |
|---|---|---|---|
| T1 | Lint + format | **Biome** | Single root `biome.json`. Run `biome check` in CI (format + lint, no writes). Enable the React hooks dependency rule and import sorting; use `noRestrictedImports` to block `@padel-coach-mgmt/db` outside `apps/api` |
| T2 | Task runner | **Turborepo** | `turbo.json` pipelines: `build`, `typecheck`, `lint`, `test`, `e2e`. Root scripts call turbo. Local cache only in S0 (remote cache optional later) |
| T3 | Tool versions | **mise** | `.mise.toml` pins node (LTS), pnpm, opentofu, sops, age, lefthook, trivy. CI uses `jdx/mise-action` |
| T4 | Commits | **Conventional Commits** | commitlint (`@commitlint/config-conventional`) in CI on PR commits. Scopes: `web`, `api`, `scoring`, `contracts`, `db`, `sync`, `infra`, `ci`, `docs` |
| T5 | Versioning | **None for now** | Images tagged with the commit SHA (+ `main`). Revisit when publishing packages or public releases |
| T6 | Git hooks | **Lefthook** | `pre-commit`: `biome check --write` on staged files only. `commit-msg`: commitlint. No tests in hooks; CI is the real gate |
| T7 | Licence | **AGPL-3.0-only** | `LICENSE` file at root, `"license": "AGPL-3.0-only"` in every `package.json`, SPDX header not required. README states the licence |

## 5. Done when
- `pnpm install && pnpm check` (lint + typecheck + test) passes locally and in CI.
- Both images build for amd64 and arm64 in CI, and Trivy passes.
- README explains how to run everything locally in ≤ 5 commands.
- `CLAUDE.md` "Commands" section is filled in.
- `LICENSE` (AGPL-3.0) present; Lefthook installs via `mise`/`pnpm install`; a non-conventional commit fails CI.
