# Runbook: production (Hetzner)

How to set up, deploy, roll back, restore and rebuild production (S4, ADR-009, ADR-010). Every change goes through the repository. The only commands run from a laptop are the one-time bootstrap and emergency SSH as the admin user.

## 1. First setup (once)
You need the accounts in `docs/specs/S4-deploy.md` §5.

1. **Keys.**
   - Create your age key with `age-keygen -o ~/.config/sops/age/keys.txt`.
   - Create a second age key for the release workflow, and save its private part as the `SOPS_AGE_KEY` secret of the `production` GitHub Environment.
   - Put both public keys in `.sops.yaml`.
   - Create an SSH key pair for deploys with `ssh-keygen -t ed25519 -f deploy_key`. Its private part becomes the `DEPLOY_SSH_KEY` secret (`production` Environment), and its public part goes in `terraform.tfvars`.
2. **Bootstrap AWS** (state bucket, KMS key, OIDC roles):
   ```sh
   cd infra/bootstrap
   export TF_VAR_state_passphrase=...   # keep it in the password manager
   export TF_VAR_budget_email=...       # AWS budget alerts (S7 D7)
   AWS_PROFILE=<you> tofu init && AWS_PROFILE=<you> tofu apply
   git add terraform.tfstate             # encrypted with the passphrase; safe to commit
   ```
   Set the outputs as repository variables: `TOFU_STATE_BUCKET`, `TOFU_STATE_KMS_KEY`, `TOFU_PLAN_ROLE_ARN` and `TOFU_APPLY_ROLE_ARN`.
3. **Hetzner and Cloudflare.**
   - Create a read-only and a read-write Hetzner API token: secrets `HCLOUD_TOKEN_READ` and `HCLOUD_TOKEN`.
   - Create Cloudflare tokens, one with Zone Read and one with Zone and DNS Edit plus API Tokens Write: secrets `CLOUDFLARE_API_TOKEN_READ` and `CLOUDFLARE_API_TOKEN`.
   - Enable Object Storage and create S3 credentials: secrets `OBJSTORE_ACCESS_KEY` and `OBJSTORE_SECRET_KEY`.
   - In GitHub, create the Environments `production-infra` (required reviewer: you), `production` and `backup-verify`.
4. **Infrastructure.**
   - Copy `infra/envs/prod-hetzner/terraform.tfvars.example` to `terraform.tfvars`, fill it in and merge it in a pull request.
   - The plan is posted on the PR; after the merge, approve the `production-infra` run.
5. **Secrets.**
   - Fill in a copy of `deploy/secrets/prod.env.example` and encrypt it to `deploy/secrets/prod.env.sops`. The `CF_API_TOKEN` comes from `tofu output -raw caddy_dns_token`, run in `infra/envs/prod-hetzner` with the apply role.
   - Store `WALG_LIBSODIUM_KEY` in the password manager too.
6. **Deploy settings** (repository variables):
   - `APP_HOST`;
   - `PROD_SSH_HOST`: the server's IPv4 address (`tofu output server_ipv4`);
   - `PROD_SSH_KNOWN_HOSTS`: from `ssh-keyscan -t ed25519 <ip>`, checked against the Hetzner console.
7. **First deploy:** run `release` manually, or merge any change to `main`.
8. **Register the owner's passkey.**
   - SSH in as the admin user and run `docker compose -f /srv/app/compose.prod.yaml logs api | grep setupToken`.
   - Open `https://<APP_HOST>/setup` within the hour.
9. **Backups.**
   - Create a read-only Object Storage key: secrets `WALG_READ_ACCESS_KEY` and `WALG_READ_SECRET_KEY` (`backup-verify` Environment). Add `WALG_LIBSODIUM_KEY` there too.
   - Set the variables `WALG_S3_PREFIX`, `WALG_S3_ENDPOINT` (`https://hel1.your-objectstorage.com`) and `WALG_S3_REGION` (`hel1`).
   - Run `backup-verify` once, after the first nightly backup.
10. **Observability and alerts (S4b).**
    - Create a Grafana Cloud stack (free tier) in an EU region. Note its URL, numeric id and the Synthetic Monitoring API URL shown under Testing & synthetics → Config.
    - Create a service account (Admin) with a token: secret `GRAFANA_AUTH`. Create the Synthetic Monitoring access token: `GRAFANA_SM_TOKEN`. Create an access policy token with the Frontend Observability scopes: `GRAFANA_CLOUD_TOKEN`.
    - Create a Telegram bot with BotFather, add it to a chat, and get the chat id: secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.
    - Set `enable_observability = true` with `grafana_url`, `grafana_stack_id` and `grafana_sm_url` in `terraform.tfvars`, and merge. The alerts, the uptime check, the dashboard and the Faro app are created by the apply.
    - From the stack's OpenTelemetry page, add `OTEL_EXPORTER=otlphttp/grafana`, `GRAFANA_OTLP_ENDPOINT`, `GRAFANA_OTLP_USER` and `GRAFANA_OTLP_TOKEN` to the secrets, and `FARO_URL` from `tofu output -raw faro_url`. The next deploy starts sending.
    - Check: stop the API (`docker compose -f /srv/app/compose.prod.yaml stop api`); a Telegram alert arrives within 5 minutes, and a resolution after `start api`. In the browser console on the app, `faro.api.pushError(new Error("faro test"))` shows up under Frontend Observability.
11. **Magic links (S4b).**
    - Set `enable_email = true` and merge. The apply verifies the domain in SES with DKIM, SPF and DMARC records on Cloudflare.
    - In the SES console (eu-central-1), request production access (SES starts in a sandbox that only sends to verified addresses).
    - Add `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM` from the `ses_*` outputs to the secrets. After the next deploy, "Email me a link" appears on the sign-in screen.

## 2. Everyday
- **Deploy:** merge to `main`. `ci`, then `release`, then the deploy runs, with signatures verified on the server.
- **Rollback:** run `release` with `sha` set to an older commit. It skips the build and deploys that commit's images. Migrations only go forward, so every migration must still work with the previous release: expand first, and contract in a later release.
- **What is running:** `ssh deploy@<host> status` prints the deployed commit.
- **Telemetry:** dashboards and alerts are in the Grafana Cloud stack, folder "Padel Coach Mgmt". Alerts arrive on Telegram:
  - **App down:** check `ssh deploy@<host> status`, then, as the admin user, `docker compose -f /srv/app/compose.prod.yaml ps` and `logs --tail 100 api proxy`.
  - **5xx rate:** the API's logs carry a `trace_id`; open that trace in Grafana (Explore → Tempo) to see the failing query or route.
  - **Disk above 80 %:** `df -h`; `docker system prune` frees old images. The database lives on the Volume (`/srv/pgdata`), which can be resized in the Hetzner console.
  - **Jobs backing up:** set and match summaries (S6) run as pg-boss jobs in the API. Check the API's logs for `job failed` and `pg-boss error`; failed jobs retry with backoff up to 5 times. `select state, count(*) from pgboss.job group by 1` shows the queue. Summaries are derived from the event log, so a stuck job loses nothing: once the API is healthy, the next event of the match recomputes them.
  - **Backup missing:** see §3.
- **Rotating a secret:** run `sops deploy/secrets/prod.env.sops`, open a pull request and merge it. The next deploy applies it.

## 3. Restore (point in time)
- **When a backup is missing** (the "Backup missing" alert): run `sudo systemctl start padel-backup` and read `journalctl -u padel-backup`. A failure there usually means expired Object Storage credentials or a full Volume.
1. Stop writes with `sudo docker compose -f /srv/app/compose.prod.yaml stop api proxy`.
2. Move the old data aside: `sudo mv /srv/pgdata/postgres /srv/pgdata/postgres.broken && sudo mkdir /srv/pgdata/postgres`.
3. Restore. With no target, recovery runs to the end of the archived WAL; set `recovery_target_time` to stop earlier.
   ```sh
   cd /srv/app
   sudo docker compose -f compose.prod.yaml run --rm --user postgres --entrypoint sh postgres -c '
     wal-g backup-fetch "$PGDATA" LATEST && touch "$PGDATA/recovery.signal" &&
     echo "restore_command = '"'"'wal-g wal-fetch %f %p'"'"'" >> "$PGDATA/postgresql.auto.conf"'
   sudo docker compose -f compose.prod.yaml up -d postgres api proxy
   ```
4. Check `https://<host>/healthz`, then run `backup-verify`. Remove `postgres.broken` after a week.

The same steps, without production, run in CI on every pull request (`deploy/test/backup-roundtrip.sh`).

## 4. Rebuilding the server
The database is on its own Volume (S4 D2), so the server can be replaced:
1. Stop Postgres cleanly: `sudo docker compose -f /srv/app/compose.prod.yaml stop`.
2. Open a pull request (or run `infra` manually) with `tofu apply -replace=module.server.hcloud_server.this`. The volume is kept and re-attached.
3. Update `PROD_SSH_KNOWN_HOSTS` and, if the address changed, `PROD_SSH_HOST`. Then run `release` manually with the current `sha`.

## 5. Cost
CAX11 plus a 20 GB Volume plus Object Storage is about €11 a month at 2026-12 prices. Re-check before ordering (ADR-009).

## 6. AWS on-demand (S7)
A complete copy of the app on AWS, for demos, interviews and load tests. It runs production's
images on a fresh database with invented demo data, never production data (S7 D5).

**Setup (once).**
1. Re-apply `infra/bootstrap` with `TF_VAR_budget_email` set. It adds the `padel-ondemand-ci` role, its permissions boundary, read access for pull request plans, and the $20/month budget, which emails at 50, 80 and 100 %.
2. Repository variables: `AWS_ONDEMAND_ROLE_ARN` and `AWS_ONDEMAND_BOUNDARY_ARN` (bootstrap outputs), `AWS_ONDEMAND_DOMAIN` (the Cloudflare zone's domain; the app runs at `app.aws.<domain>`) and `CLOUDFLARE_ZONE_ID`.
3. Create the GitHub Environment `aws-ondemand`, with no required reviewers: the scheduled teardown must not wait for anyone. Its secrets:
   - `OWNER_EMAIL`;
   - `CLOUDFLARE_DNS_TOKEN`, a Cloudflare token with DNS Edit on the zone, for the `aws` NS records;
   - optionally `GRAFANA_OTLP_ENDPOINT`, `GRAFANA_OTLP_USER` and `GRAFANA_OTLP_TOKEN` (telemetry, as `deployment.environment=aws-ondemand`), and `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (teardown failures).

**Up.** Run `aws-ondemand` with `action: up`. The inputs are `hours` (1 to 24, default 4), `sha` (default: what production runs), `seed` and `loadtest`. The run:
1. verifies the images' signatures;
2. applies with the services stopped, then runs the migrate task and the seed;
3. starts the services, waits until they're stable, and smoke-checks `/healthz` and `/`.

The run summary has the URL and the command that prints the setup token from CloudWatch; open `/setup` within the hour. Running `up` again on a live stack updates it and moves its expiry. Updating stops the services for a few minutes while migrations run.

**Down.** Run it with `action: down`. After `tofu destroy`, the leftover check (S7 D9) looks for anything tagged `env=aws-ondemand`, network interfaces, log groups and SSM parameters, for up to 10 minutes. A stack is also destroyed every 30 minutes once its `expires_at` has passed, and every night at 02:00 UTC whatever its expiry. On the 1st of each month, a whole cycle runs: up for an hour, smoke check, a 2-minute load test, then down.

**If a teardown fails** (a Telegram alert, or a red `down` job):
- Run `down` again: most failures are AWS deleting things slowly, such as the ENIs left by tasks or RDS.
- If it fails again, the job log names the resource. Delete it in the console (eu-central-1), then run `down` once more, so the state and the leftover check agree.
- Check that the budget stays quiet the next day. An empty VPC costs nothing, but a leftover RDS instance or ALB does.
- A run queued behind another can be replaced by a newer one (GitHub keeps one pending run per concurrency group); if a manual `down` shows as cancelled, run it again.

**Load test.** With `loadtest: true`, k6 (built with the xk6-sse extension) runs `loadtest/live.js`: 20 scorers sync points to their own shared matches while 1,000 viewers watch. The run summary shows the p95 time from tap to viewer (an upper bound: sync p95 plus delivery p95) and any gaps in the event ids. The thresholds follow S5's 2 seconds. While a load test runs, the per-client stream limit is raised, because one runner opens every viewer.

**Cost.** About $0.12 an hour while up: the ALB, 3 small Fargate tasks, `db.t4g.micro`, and public IPv4 addresses. Nothing when down except Route 53 queries. Re-check at the first real run (S7 D12).

## 7. Venue TV (S10a)
1. Share the match or the tournament in the app, open **Show on TV**, choose the language, theme, stats or courts per screen, and copy the TV link.
2. On the TV, open the link in its browser, a kiosk stick, or a laptop or phone cast to the TV, and make it full screen. The TV needs no account; turning sharing off stops it.
3. The page asks the browser to keep the screen on (Screen Wake Lock). Where the browser can't, turn off the TV's and the stick's sleep and screensaver, and its auto power-off.
4. Nothing else needs touching. The TV reconnects by itself, reloads itself within about 5 minutes of a release, and shifts its content a few pixels every 10 minutes against burn-in.

