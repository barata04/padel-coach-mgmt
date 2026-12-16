# S4 — Deploy for real

> Status: **READY** (2026-12-16). The owner delegated every decision in this spec to Claude on 2026-12-16 ("go for all decisions and specs yourself"). D1–D16 (§6) are recorded as Claude's, made on the owner's behalf, and are open to review in the pull request. D1 splits the slice: **S4a** is implemented first, then **S4b**. Nothing here is applied to real infrastructure until the owner has supplied the accounts in §5.

## 1. Goal
The app runs in production at its own HTTPS address. A merge to `main` ships it with no manual step and no downtime for the API. The database can be restored to any point in the last two weeks, and a monthly job proves it. The owner can see traces, logs and metrics, and gets a Telegram message when the app is down.

Already settled by Accepted ADRs, and not reopened here:
- ADR-009: production is one Hetzner VPS running Docker Compose, ARM64 preferred; images are multi-arch; DNS and edge on Cloudflare; no click-ops.
- ADR-010: OpenTofu with encrypted S3 state; cloud-init hardening; SSH deploys with docker-rollout; migrations as a one-off container before the rollout; Caddy; GHCR, Trivy, SBOM (Syft), cosign, Renovate; SOPS + age runtime secrets; WAL-G with a monthly restore test; OpenTelemetry to Grafana Cloud; Grafana Faro; Telegram alerts.
- ADR-025: the API is served under `/api` on the web app's origin; no CORS.
- ADR-008 and S3 D2: magic links arrive in S4, with a production email provider.
- ADR-022: Node LTS. ADR-006: `drizzle-kit generate` + `migrate`, never `push`.

## 2. Scope
### S4a — Production, releases and backups
- **Infrastructure (`infra/`, OpenTofu):**
  - `infra/bootstrap`: the S3 state bucket, the GitHub OIDC provider and the CI roles (D4). Applied once, from the owner's machine.
  - `infra/modules/hetzner-vps`: server, Volume for the database, firewall, SSH key, cloud-init.
  - `infra/modules/cloudflare-site`: DNS record, zone settings for SSE, and a scoped DNS token for Caddy.
  - `infra/modules/backup-bucket`: the object-storage bucket for WAL-G.
  - `infra/envs/prod-hetzner`: wires the modules together.
- **VPS bootstrap (cloud-init):** Debian 13; SSH keys only, no root login; nftables firewall; unattended security upgrades; Docker Engine and the Compose plugin; a `deploy` user limited to one deploy script (D7); the database Volume mounted at `/srv/pgdata`.
- **Runtime (`deploy/`):**
  - `deploy/compose.prod.yaml`: `proxy`, `web`, `api` and `postgres`.
  - `deploy/proxy/`: the edge Caddy image (D6).
  - `deploy/postgres/`: Postgres 18 with WAL-G (D9).
  - `deploy/secrets/prod.env.sops`: runtime secrets, encrypted (D8).
  - `deploy/deploy.sh`: the only command the deploy user may run.
- **Pipelines (`.github/workflows/`):**
  - `ci.yml`: also builds the proxy and postgres images, runs `tofu fmt -check`, `validate` and `tflint`, and runs `compose config` and `caddy validate`.
  - `infra.yml`: `tofu plan` on pull requests touching `infra/`, posted as a comment; `apply` on `main` after the owner's approval (D5).
  - `release.yml`: on `main`, builds multi-arch images, scans, attests and signs them, then deploys (D10).
  - `backup-verify.yml`: a monthly restore test, and on demand (D12).
- **App changes:** the API reads its settings for production (cookie `Secure`, `APP_ORIGIN`, the passkey relying-party id from the host name), and `/api/healthz` is reachable through the proxy for the uptime check.
- **Runbook:** `docs/runbook.md`: first deploy, rollback, restore, rotating a secret, replacing the server.

### S4b — Observability, alerts and magic links
- **API:** the OpenTelemetry Node SDK for traces, metrics and logs; spans for HTTP, Postgres and the sync routes; the ADR-010 metrics that exist today (sync request latency, events ingested per second, events per batch). JSON logs keep the trace id and carry no personal data.
- **Collector:** an `otel-collector` service in Compose, exporting to Grafana Cloud over OTLP (D13), with host metrics from the VPS.
- **Web:** Grafana Faro for errors and web vitals, configured at runtime (D14), never sending names or emails.
- **Alerts (OpenTofu, Grafana provider):** a synthetic check of `/api/healthz` every minute from two locations; alert rules for the app being down, 5xx rate, failed backups and disk use; a Telegram contact point (D15).
- **Magic links:** Better Auth's magic-link plugin for the owner's email only, sent through Amazon SES (D16), as a way back in when no passkey is at hand.

### Out of scope
- SSE, the public scoreboard and the overlay (S5). The proxy is configured for SSE now, so S5 needs no proxy change.
- pg-boss and the `worker` container (S6).
- The AWS on-demand stack (S7). This slice only creates the AWS pieces S4 needs: the state bucket, OIDC roles and SES.
- A staging environment (the homelab stays optional, ADR-009).

## 3. Design
### 3.1 Request path
```
browser ──HTTPS──▶ Cloudflare (proxied, Full strict) ──HTTPS :443──▶ proxy (Caddy)
                                                              ├─ /api/*   ─▶ api:3000 (n replicas during a rollout)
                                                              ├─ /healthz ─▶ api:3000/readyz
                                                              └─ else     ─▶ web:8080 (static SPA)
```
- The firewall opens 443 only to Cloudflare's published IP ranges (read by OpenTofu at plan time) and 22 to everyone (D7). Port 80 stays closed; Cloudflare redirects HTTP to HTTPS.
- **SSE-ready:** `/api/*` is proxied with `flush_interval -1`, no response buffering and a 1-hour read timeout. Cloudflare's 100 s idle timeout stays above the S5 heartbeat (ADR-007, about 20 s).
- **The web image doesn't change.** It still serves static files on :8080, so the same image runs behind an AWS load balancer in S7 (ADR-009: same images everywhere). TLS, routing and headers live in the Hetzner-only proxy image.
- **Security headers at the proxy:** HSTS (1 year, no preload yet), `X-Content-Type-Options`, `Referrer-Policy: same-origin`, `Permissions-Policy`, and a Content-Security-Policy that allows only self, plus the Faro collector URL in S4b.
- **Real client IP:** Caddy trusts `CF-Connecting-IP` only from Cloudflare's ranges. Logs keep no IP addresses (no personal data).

### 3.2 Releases
1. `ci.yml` passes on `main`.
2. `release.yml` builds `api`, `web`, `proxy` and `postgres` for amd64 and arm64 on native runners, and joins them into one manifest per image, tagged with the commit SHA (ADR-023: no version numbers).
3. Trivy fails the release on fixable HIGH or CRITICAL findings. Syft attaches an SPDX SBOM. cosign signs each manifest keylessly with the workflow's OIDC identity.
4. The `deploy` job (GitHub Environment `production`, only from `main`) decrypts the runtime secrets, copies them and the compose file to the server over SSH, and runs `deploy.sh <sha>`.
5. `deploy.sh`:
   1. verifies each image signature with `cosign verify` against this repository's workflow identity;
   2. pulls the images by digest;
   3. runs the migrations as a one-off `api` container (`node dist/migrate.mjs`);
   4. rolls the API with docker-rollout (a new replica, health check, then the old one stops);
   5. restarts `web` and `proxy` only if their digest changed;
   6. records the deployed SHA in `/srv/app/DEPLOYED` and prints it.
6. A smoke check from the runner then requests `https://<host>/healthz` and `/`, and fails the run if they aren't 200.
- **Rollback:** `release.yml` has a `workflow_dispatch` input `sha`. It skips the build and deploys that commit's existing images. Migrations are forward-only, so they must be backwards-compatible with the previous release (expand, then contract in a later release). That rule goes into the runbook and the PR template.

### 3.3 Database and backups
- `postgres` runs from the `deploy/postgres` image (the pinned `postgres:18-alpine` plus a pinned WAL-G binary, checksummed at build time), with its data on the Hetzner Volume.
- **WAL archiving:** `archive_mode = on`, `archive_command = 'wal-g wal-push %p'`, `archive_timeout = 300` (at most 5 minutes of writes at risk if the server is lost).
- **Base backups:** a systemd timer on the host runs `wal-g backup-push` at 03:30 UTC daily.
- **Retention (D11):** the last 14 daily backups with their WAL (point-in-time recovery over two weeks), plus the first backup of each month marked permanent and kept for 6 months. A second timer prunes after each backup.
- **Encryption:** WAL-G encrypts everything with libsodium before upload. The key lives in the SOPS file, and a copy is in the owner's password manager (runbook step).
- **Restore test (`backup-verify.yml`):**
  1. Fetch the latest base backup and WAL into an ephemeral Postgres 18 container on the runner, using a read-only bucket key from the `backup-verify` GitHub Environment.
  2. Recover to the end of the archived WAL.
  3. Check:
     - the newest backup is less than 26 hours old;
     - the migrations table holds the migrations of the release now deployed;
     - the tables have rows (`players`, `matches` and `match_events`, each counted);
     - `match_events` has no gaps in `seq` for any match.
  4. Fail loudly (and alert via Telegram in S4b) if anything is off. The runner's container is destroyed at the end, and no data is uploaded as an artifact.

### 3.4 Secrets
- `deploy/secrets/prod.env.sops`, encrypted with SOPS for two age recipients: the owner's key, and the deploy key stored as a secret of the `production` GitHub Environment.
- It holds `DATABASE_URL` and the Postgres password, `BETTER_AUTH_SECRET`, `OWNER_EMAIL`, the WAL-G bucket credentials and encryption key, Caddy's Cloudflare DNS token and, in S4b, the Grafana Cloud OTLP token and the SES SMTP credentials.
- The runner decrypts the file and copies it to the server as `/srv/app/.env` (mode 0600, owned by `deploy`). The server holds no age key.
- Rotating a secret means editing the SOPS file in a pull request and merging; the next deploy applies it.
- `OWNER_EMAIL` sits in the encrypted file, never in the repo in plain text.

### 3.5 Observability (S4b)
- **Instrumentation:** `@opentelemetry/sdk-node` started before the app (`--import`), with the HTTP, undici and pg instrumentations, and a Hono middleware for route names. Exact packages and versions are chosen at planning time. All are Apache-2.0.
- **Pipeline:** API → OTLP gRPC → `otel-collector` (contrib image, pinned) → Grafana Cloud's OTLP gateway. The collector also scrapes host metrics, drops health-check spans, and samples traces at 100 % at first (tail sampling later if the free tier limit is near).
- **Logs:** the API's JSON lines are exported through the OTel logs bridge, with the trace id. The existing redaction rule stays: ids only, no names or emails.
- **Dashboards:** one JSON dashboard in `infra/modules/grafana-observability` (requests, latency, sync batches, Postgres, host), applied by OpenTofu.

### 3.6 Magic links (S4b)
- Better Auth's magic-link plugin, enabled only when the SES settings are present. A link is sent only to `OWNER_EMAIL`; any other address gets the same "check your email" answer and nothing is sent.
- Links expire after 10 minutes and work once. Requests are rate-limited (3 per 15 minutes per address).
- The sign-in screen gets "Email me a link" under the passkey button, in PT and EN. After a magic-link sign-in, Profile suggests adding a passkey on this device.
- SES: the sending domain is verified with DKIM records managed in OpenTofu on Cloudflare. The IAM user can only send from `no-reply@<domain>`. SPF and DMARC records are added too.

## 4. Tests
- **CI, on every pull request:**
  - `tofu fmt -check`, `tofu validate` and `tflint` for every module and environment;
  - `docker compose -f deploy/compose.prod.yaml config` with a sample env file;
  - `caddy validate` on the proxy config;
  - the proxy and postgres images build for both architectures and pass Trivy;
  - **a production-like smoke test**: the four images run together in Compose on the runner, with a local CA certificate instead of Cloudflare, and the e2e smoke spec runs against `https://localhost`. It checks `/`, `/api/healthz`, that an `/api` response streams unbuffered (a test endpoint in the e2e server only), the security headers, and that the service worker doesn't cache `/api`.
- **WAL-G, in CI:** the postgres image archives WAL to a MinIO container, takes a base backup, and `backup-verify`'s restore script recovers it into a fresh container with the same checks as production. The script is the same one the monthly job runs.
- **`deploy.sh`, in CI:** shellcheck. It runs against the Compose stack above with fake signatures disabled by a test-only flag, and proves that a failing migration stops the rollout with the old API still serving.
- **S4b unit and integration tests:** the logger never writes a name or email (a test over the log redaction); spans exist for a sync batch (in-memory exporter); magic links are sent only to the owner's address and are rate-limited (Better Auth test utilities, no SES call); the SES transport is a stub in tests.
- **e2e:** sign-in by magic link, through a test mailbox in the e2e server.

## 5. What the owner provides before the first apply
None of these are decisions; they're accounts and values only the owner can supply. The code is written and checked without them.
1. A domain on Cloudflare (free plan), and the host name for the app (`app_host` in `infra/envs/prod-hetzner/terraform.tfvars`).
2. A Hetzner Cloud project and API tokens: one read-only (plans), one read-write (apply).
3. An AWS account for the state bucket, OIDC roles and SES. `infra/bootstrap` is applied once from the owner's machine with their own credentials; after that, CI uses OIDC only.
4. Hetzner Object Storage enabled in the project (for WAL-G).
5. An age key pair for the owner (`age-keygen`); the public key goes into `.sops.yaml`.
6. In S4b: a Grafana Cloud stack (free tier), a Telegram bot token and chat id, and SES production access (a request to AWS).

## 6. Decisions (Claude, for the owner, 2026-12-16)
Delegated by the owner on 2026-12-16. Each is a recommendation the owner can overturn in review; none needs a new ADR, because each applies ADR-009 and ADR-010 rather than changing them.

| # | Topic | Decision | Alternative not taken |
|---|---|---|---|
| D1 | Slice size | **Split S4.** S4a: production, releases, backups (done when the app is reachable over HTTPS and the restore test is green). S4b: observability, alerts and magic links (done when traces are visible and an alert reaches Telegram). | One S4, as on the roadmap |
| D2 | Server | Hetzner **CAX11** (2 Ampere vCPU, 4 GB, ARM64) in **Falkenstein (fsn1)**, Debian 13, with a separate **20 GB Volume** for the database, so the server can be rebuilt without touching the data. Prices are re-checked at order time (ADR-009). | x86 CX22; data on the server's own disk |
| D3 | TLS | **Cloudflare proxied (orange cloud), SSL mode Full (strict).** Caddy gets a publicly trusted certificate through the **ACME DNS-01** challenge with the Cloudflare DNS plugin and a token scoped to DNS edits on this one zone. Port 80 is never opened. | Cloudflare Origin CA certificate (15 years, but it's a key to manage, and it isn't trusted when Cloudflare is bypassed) |
| D4 | OpenTofu state and CI access | State in an **AWS S3 bucket in eu-central-1**, with versioning, `use_lockfile` and OpenTofu state encryption (key from the AWS KMS key the bootstrap creates). GitHub OIDC roles: `tofu-plan` (read, plus lock files) for pull requests and `tofu-apply` for `main`. `infra/bootstrap` is the only stack applied from a laptop, once; it is code too. | Hetzner Object Storage for the state (no OIDC, so long-lived keys in CI) |
| D5 | Applying infrastructure | `infra.yml` plans on pull requests and applies on `main` **only after the owner approves** the `production-infra` Environment. App deploys don't wait for approval: merging the pull request is the approval. | Automatic apply on merge |
| D6 | Edge proxy | A **separate `proxy` image** (`deploy/proxy/Dockerfile`): the same patched Caddy build as the web image, plus the Cloudflare DNS module, with the edge Caddyfile. The web image stays a plain static server so it runs unchanged behind the S7 load balancer. | Make the web image the edge proxy (then it differs between Hetzner and AWS) |
| D7 | SSH | Port 22 is open (GitHub's runner IPs change), keys only, no passwords, no root, with nftables rate limiting on new SSH connections. The `deploy` user's key is restricted with `command="/srv/app/deploy.sh",no-pty,no-port-forwarding` and can only deploy a SHA. The owner's admin key has a separate user with sudo. | A VPN or Tailscale for deploys (another moving part and account) |
| D8 | Where secrets are decrypted | **On the runner.** It sends the plain `.env` over SSH (mode 0600). The server never holds an age key, so a compromised server can't decrypt older secrets in the repository. | Decrypt on the server with an age key stored there |
| D9 | Postgres image | A small **`postgres` image of our own**: pinned `postgres:18-alpine` + pinned WAL-G release (Apache-2.0) verified by SHA-256, built multi-arch and scanned like the others. Postgres stays in Compose on the Volume. | A sidecar container running WAL-G over a shared socket |
| D10 | Release flow | **Every merge to `main` deploys** once CI is green, by commit SHA. Images are signed, and `deploy.sh` verifies the signatures before pulling. Rollback is a manual run with an older SHA. The API rolls with docker-rollout; `web` and `proxy` restart only when changed, a few seconds' gap that the offline-first app absorbs. | Tagged releases with manual promotion |
| D11 | Backup storage and retention | **Hetzner Object Storage in Helsinki (hel1)**: another location from the server, and no AWS keys on the VPS. 14 daily base backups with WAL (two weeks of point-in-time recovery), plus monthly backups kept 6 months. This adjusts ADR-010's 7/4/6 rule, which the ADR allows ("adjustable"): WAL-G has no native weekly tier, and 14 days covers it. | AWS S3 or Backblaze B2; 7 daily + 4 weekly + 6 monthly with custom marking scripts |
| D12 | When the restore test runs | **Monthly** (1st of the month, 05:00 UTC), on demand, and **after every deploy that adds a migration** (CLAUDE.md: schema changes must keep `backup-verify.yml` green). It never runs on pull requests, because it reads production data. | Weekly |
| D13 | Observability backend | **Grafana Cloud free tier**, as ADR-010 says, through **one collector on the VPS**. Alerts and dashboards are code (OpenTofu Grafana provider), not built in the UI. | Self-hosted Grafana stack on the homelab (later, no app change needed) |
| D14 | Web config at runtime | The proxy serves **`/config.json`** from environment variables (Faro URL, environment name), and the web app reads it at start. The web image stays identical across environments, with no build-time secrets. If it's missing, Faro stays off. | Build-time `VITE_*` variables (different images per environment) |
| D15 | Uptime and alerting | **Grafana Cloud Synthetic Monitoring** checks `https://<host>/api/healthz` every minute from two EU probes; an alert fires after 3 failed minutes. Alerts go to a **Telegram** contact point. Backup failures and disk use above 80 % alert too. | A separate uptime service (UptimeRobot etc.) |
| D16 | Email for magic links | **Amazon SES in eu-central-1**, using the AWS account already needed for state. It costs cents a month, DKIM/SPF/DMARC are managed in OpenTofu, and the SMTP credentials are a SOPS secret. Magic links go to the owner's address only. | Resend or Postmark (another account; Postmark is paid) |

## 7. Done when
### S4a
1. `tofu plan` for `infra/envs/prod-hetzner` is clean on `main` and posted on infra pull requests. `fmt`, `validate` and `tflint` are green in CI.
2. **Production is reachable over HTTPS** at the owner's host name: the app loads, installs as a PWA, signs in with a passkey and syncs a match.
3. A merge to `main` deploys by itself: images are built for both architectures, scanned, have an SBOM, are signed, and are verified on the server before running. The API keeps answering during the deploy (a `/api/healthz` poll during the rollout sees no failures).
4. A rollback to the previous SHA works from `workflow_dispatch`.
5. **`backup-verify.yml` is green** against the production backups, and the restore script passes in CI against MinIO.
6. The production-like Compose smoke test passes in CI, including the unbuffered streaming check and the security headers.
7. `docs/runbook.md` covers first deploy, rollback, restore, rotating a secret and rebuilding the server, and the owner has run the restore steps once.
8. No plaintext secret in the repository; `OWNER_EMAIL` and every token are only in the SOPS file or GitHub Environments.

### S4b
1. **Traces from a real sync are visible in Grafana Cloud**, linked to their log lines by trace id, with no names or emails in either.
2. The ADR-010 metrics that exist today are on the dashboard: sync request latency, events per batch, events ingested per second, host and Postgres.
3. Stopping the API on the server sends a Telegram alert within 5 minutes, and a resolution message after it starts again.
4. Faro reports a test error from the production web app.
5. The owner can sign in by magic link on a device without a passkey; other addresses get no email.
6. Dashboards, alert rules and the contact point exist only as OpenTofu code.

## 8. Decisions made while building S4a (Claude, for the owner, 2026-12-16)
| # | Topic | Decision |
|---|---|---|
| B1 | Postgres base image | `postgres:18-trixie` (Debian), not Alpine: WAL-G links against glibc. Same major version as development and CI (18). |
| B2 | WAL-G and gosu | **Built from source** with the current Go toolchain (WAL-G v3.0.10 with libsodium, gosu 1.20). The released binaries carry Go standard-library CVEs that fail the Trivy gate, the same reason Caddy is rebuilt. |
| B3 | A Trivy false positive | `.trivyignore` lists CVE-2021-38599 only: the source build's pseudo-version makes Trivy match a 2021 advisory fixed in WAL-G 1.1. Each entry carries its reason. |
| B4 | S3 server in CI | **versitygw** (Apache-2.0) instead of MinIO, whose images are no longer published. The bucket is a folder on a volume. |
| B5 | Zero-downtime API rollout | On SIGTERM the API **drains**: `/readyz` answers 503 for `SHUTDOWN_DRAIN_SECONDS` (4 s in production, 0 elsewhere) before it closes, and the proxy routes on `/readyz` every second to every container answering as `api` (Caddy's dynamic A upstreams). `deploy.sh` restarts `web` and `proxy` with `--no-deps`, so the edge never touches the API. |
| B6 | Archiving without a bucket | `archive-wal` does nothing unless `WALG_ENABLED=1`, so local and CI stacks don't fill up with unarchived WAL. Production sets it, and backup-verify's 26-hour age check catches a stale archive. |
| B7 | Bootstrap state | `infra/bootstrap` keeps its state locally, encrypted with a passphrase (OpenTofu state encryption), and the encrypted file is committed. Nothing else is applied from a laptop. |
| B8 | First copy of deploy.sh | Written by cloud-init (the deploy key can only run that script); later releases replace it with `deploy.sh put deploy.sh`. |
| B9 | Workflows before the accounts exist | `infra.yml`, the deploy job and `backup-verify.yml` are skipped until the owner sets their repository variables (runbook §1), so CI stays green while the code is merged ahead of the accounts. Images are still built, signed and pushed on every merge to `main`. |
| B10 | The production smoke test | `deploy/test/stack-test.sh` runs `deploy.sh` itself against the four images under `compose.prod.yaml`, with Caddy's internal CA. It is a shell test, not Playwright: the app's own e2e suite already covers the browser. |
| B11 | Unchanged images keep their digest | Image builds aren't reproducible, so a rebuild always gets a new digest and Compose would restart Postgres and the edge on every deploy. `release.yml` therefore tags each image with a **hash of its inputs** (its source folders, the shared packages and the root files) **plus the ISO week**. When that tag exists, the commit's tag points at the same manifest, so nothing restarts and the API rollout is skipped. Every image is still rebuilt, rescanned and re-signed weekly, to pick up base-image fixes. |
| B12 | Faster health checks during starts | Compose overrides the images' health checks with `start_interval: 1s`, so `--wait` and the rollout don't wait 30 s per container. |

## 9. Decisions made while building S4b (Claude, for the owner, 2026-12-16)
The owner delegated these on 2026-12-16; they are open to review in the pull request.

| # | Topic | Decision |
|---|---|---|
| B13 | Instrumentation without auto-instrumentation | The API ships as one bundled file, which `require`/`import` hooks can't see. So it uses the **lean SDK packages** (`sdk-trace`, `sdk-metrics`, `sdk-logs`, OTLP/HTTP exporters; no `sdk-node`, no gRPC), started first in `server.ts` instead of `--import`. HTTP spans and the request-duration metric come from **`@hono/otel`** (MIT), named by the matched route, with no query strings in URLs (magic-link tokens live there). Postgres spans come from a **small wrapper around `pg`'s `Client.prototype.query`**, only inside a request, with parameterised SQL and never values. No undici instrumentation: the API makes no outgoing HTTP calls (email is SMTP). |
| B14 | OTLP over HTTP, not gRPC | §3.5 said gRPC. HTTP/protobuf avoids bundling `@grpc/grpc-js`, and the collector accepts both. |
| B15 | Logs | One `log()` for the API: JSON on stdout with `trace_id` and `span_id`, and the same record through the OTel logs bridge. Personal keys (`email`, `name`, `token`, ...) become `[redacted]` and emails are masked in any string, with a test. |
| B16 | Collector config and secrets | `deploy/otel/collector.yaml` is a fourth file `deploy.sh put` accepts (mode 0644, no secrets). Without `OTEL_EXPORTER` it exports to the debug exporter, so CI's stack test checks that the API's traces reach it. The Postgres receiver uses the app's database user; a separate `pg_monitor` role can come later. |
| B17 | The backup alert | `backup-push` posts a `padel.backup.last_success` gauge to the collector as OTLP JSON (curl was added to the Postgres image), and the alert fires when there is none in 26 hours. It needs no credentials on the host and also catches a timer that never ran. |
| B18 | Magic-link limit | Better Auth deletes a link's verification row when it's used, so the 3-per-15-minutes limit keeps its own table, **`magic_link_send`** (migration 0003), checked and written in one transaction under an advisory lock, safe across instances. It stores no address: only the owner's ever gets a link. The plugin's built-in limiter stays at its default, which is per instance. |
| B19 | Mail transport | **Nodemailer (MIT-0) over SMTP** to SES, as D16 planned, so the API needs no AWS SDK. The SES module creates an IAM user that can only send as `no-reply@<domain>` and outputs its SMTP password. |
| B20 | Magic links on the web | `GET /api/auth-methods` says whether magic links are on, and the sign-in screen shows "Email me a link" only then. The link lands on `/profile?suggestPasskey=1`, which suggests adding a passkey on this device. |
| B21 | Staged infrastructure | `enable_observability` and `enable_email` (default false) let S4a's infrastructure be applied before the Grafana and SES accounts exist. Alerting uses `grafana_apps_notifications_receiver_v1beta1`, since the classic contact-point resource is deprecated. |
| B22 | Faro | Loaded with a dynamic import only when `/config.json` has a Faro URL. Console capture is off, there is no user identity, and a `beforeSend` hook masks emails anywhere in the payload. Sessions aren't persisted. |

