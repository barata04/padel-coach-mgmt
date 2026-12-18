# ADR-010: IaC, CI/CD, secrets, backups and observability
Status: Accepted
Date: 2026-12-15

## Context
Hosting is split between a Hetzner VPS running Docker Compose (production) and an on-demand AWS stack (ADR-009). The project is a DevOps showcase, so all infrastructure must be reproducible, reviewed and observable, while staying cheap.

## Decision

### 1. Infrastructure as Code
- **OpenTofu** for everything (Hetzner, Cloudflare DNS, AWS).
- Remote state in an **S3 bucket** with native lockfile locking, plus **OpenTofu state encryption** enabled.
- Layout: `infra/modules/*` (reusable), `infra/envs/prod-hetzner`, `infra/envs/aws-ondemand`.
- PRs touching `infra/` run `tofu fmt -check`, `validate`, `tflint` and `plan`, and post the plan as a PR comment. Apply only from `main`, via a protected GitHub Environment.

### 2. VPS bootstrap and deploys
- **cloud-init** (rendered by OpenTofu) does the hardening: SSH keys only, no root login, firewall, unattended security upgrades, Docker Engine + Compose plugin, a dedicated deploy user.
- Deploys: GitHub Actions → SSH → `docker compose pull && docker compose up -d`. The API is updated with **docker-rollout** for zero downtime. Migrations (ADR-006) run as a one-off container **before** the rollout.

### 3. Reverse proxy
- **Caddy**: automatic TLS, HTTP/2, static `web` files, reverse proxy to `api`. SSE routes stream with no buffering; timeouts are above the SSE heartbeat (ADR-007).

### 4. CI/CD (GitHub Actions)
- Images in **GHCR**, built multi-arch (amd64 + arm64) using **native ARM64 runners** where available, falling back to buildx/QEMU.
- PR pipeline: lint, typecheck, unit tests, Playwright e2e (tablet viewports), build, IaC checks.
  - **Amended 2026-12-17 (owner), for faster development:** pull requests run only lint,
    typecheck, commitlint and the IaC checks. Unit, integration and e2e tests, the image builds
    (Trivy, SBOM) and the production-stack rehearsal run on every push to `main`, which still
    gates `release.yml`, and on demand (`workflow_dispatch`, any branch). Revert this when the
    pace settles.
- Supply chain: **Trivy** image scan (fail on high/critical with a fix available), **SBOM** with Syft, **cosign** keyless signing, **Renovate** for dependency updates.
- Workflows: `ci.yml` (PRs), `release.yml` (main → build, sign, deploy prod), `aws-ondemand.yml` (manual up/down + scheduled forced teardown), `backup-verify.yml` (monthly).

### 5. Secrets
- CI secrets in **GitHub Environments** (`production`, `aws-ondemand`). Cloud access via **GitHub OIDC** (AWS role); no long-lived cloud keys.
- Runtime secrets on the VPS: **SOPS + age**-encrypted `.env` files committed to the repo, decrypted on deploy. Plaintext secrets are never committed.

### 6. Backups
- **WAL-G** continuous WAL archiving + base backups to object storage (point-in-time recovery). Retention: 7 daily, 4 weekly, 6 monthly (adjustable).
- **`backup-verify.yml` runs monthly**: restores the latest backup into an ephemeral Postgres, runs sanity queries (row counts, latest event timestamp) and fails loudly if anything is off.

### 7. Observability
- **OpenTelemetry is the standard**: the Node SDK in `api`/`worker` for traces, metrics and logs; an **OTel Collector** container on the VPS.
- Backend for now: **Grafana Cloud free tier**. Because the pipeline is pure OTel, it can be pointed at a self-hosted Grafana stack (e.g. on the homelab) later without code changes.
- Frontend: **Grafana Faro** for errors and web vitals.
- External uptime checks; **alerts go to Telegram**.
- Required custom metrics: open SSE connections, pending sync events per batch, sync request latency, events ingested/sec, pg-boss job duration and failures, LISTEN/NOTIFY reconnects.
- Structured JSON logs with trace IDs. No personal data in logs.

## Consequences
- Many moving parts in CI. They are introduced gradually per roadmap slice, not all in S0.
- Grafana Cloud free-tier limits must be watched; sampling can be tuned via the Collector.
