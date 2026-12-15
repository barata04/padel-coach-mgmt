# Padel Coach Mgmt

Padel match manager, live scorer and analytics: a tablet-first PWA. See [`docs/`](docs/) for the vision, domain model, roadmap and architecture decisions.

## Run it locally

You need [mise](https://mise.jdx.dev) (it pins Node, pnpm and the other tools in `.mise.toml`).

```sh
mise install          # Node 26 LTS, pnpm, OpenTofu, SOPS, age, Lefthook, Trivy
pnpm install          # dependencies + Git hooks (Lefthook)
pnpm check            # lint + typecheck + unit tests
pnpm dev              # web on http://localhost:5173, API on http://localhost:3000
```

Playwright smoke tests: `pnpm --filter @padel-coach-mgmt/web exec playwright install chromium` once, then `pnpm e2e`.

## Layout

| Path | What |
|---|---|
| `apps/web` | React + Vite PWA |
| `apps/api` | Hono API on Node (`/healthz`, `/readyz`, `/openapi.json`) |
| `packages/scoring-engine` | Pure, dependency-free scoring engine |
| `packages/contracts` | Shared Zod schemas |
| `packages/db` | Drizzle schema, migrations, repositories (API only) |
| `packages/tsconfig` | Shared TypeScript configs |
| `infra/`, `deploy/` | OpenTofu and deployment files (filled from S4) |

## Container images

```sh
docker build -f apps/api/Dockerfile -t padel-coach-mgmt-api .
docker build -f apps/web/Dockerfile -t padel-coach-mgmt-web .
```

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org) with scopes `web`, `api`, `scoring`, `contracts`, `db`, `sync`, `infra`, `ci` and `docs`. This is checked by a Git hook and in CI.

## Licence

[AGPL-3.0-only](LICENSE).
