#!/usr/bin/env bash
# Production-like stack test (S4 §4): the four images under compose.prod.yaml, deployed by
# deploy.sh itself, with Caddy's internal CA instead of Cloudflare. Checks the edge (TLS,
# headers, routes), that the API keeps answering during a rollout, and that a failing migration
# leaves the previous release serving. Needs the images tagged $REGISTRY/padel-coach-mgmt-<app>:<sha>
# for two shas (SHA1, SHA2; only the API image may differ between them, so the rollout check
# measures the API alone: changed web or proxy images restart, by design, S4 D10) and the
# docker-rollout plugin.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
: "${REGISTRY:=local}" "${SHA1:?}" "${SHA2:?}"
export REGISTRY DEPLOY_INSECURE_SKIP_VERIFY=1 DEPLOY_SKIP_PULL=1
app=$(mktemp -d)
export APP_DIR=$app
cleanup() {
  (cd "$app" && docker compose -f compose.prod.yaml --profile tools down -v --remove-orphans >/dev/null 2>&1) || true
  # The data directory belongs to the container's postgres user: remove it from a container.
  docker run --rm -v "$app:/w" busybox:1.37 rm -rf /w/pgdata >/dev/null 2>&1 || true
  rm -rf "$app" || true
}
trap cleanup EXIT
cp "$root/deploy/compose.prod.yaml" "$root/deploy/deploy.sh" "$app/"
cp "$root/deploy/otel/collector.yaml" "$app/otel-collector.yaml"
mkdir -p "$app/pgdata"
cat >"$app/config.env" <<CONF
APP_HOST=localhost
TLS_MODE=internal
PGDATA_DIR=$app/pgdata
CONF
# Throwaway values for this test only.
cat >"$app/secrets.env" <<CONF
POSTGRES_USER=padel
POSTGRES_PASSWORD=stack-test
POSTGRES_DB=padel
DATABASE_URL=postgres://padel:stack-test@postgres:5432/padel
BETTER_AUTH_SECRET=stack-test-secret-stack-test-secret-0123
OWNER_EMAIL=owner@example.test
CONF
curl_() { curl -sk --max-time 5 "$@"; }
check() { if "$@"; then echo "ok: $*"; else echo "FAILED: $*"; exit 1; fi; }

echo "--- $(date +%T) first deploy ($SHA1)"
"$app/deploy.sh" deploy "$SHA1"
check test "$("$app/deploy.sh" status)" = "$SHA1"
check test "$(curl_ -o /dev/null -w '%{http_code}' https://localhost/)" = 200
check test "$(curl_ -o /dev/null -w '%{http_code}' https://localhost/healthz)" = 200
check test "$(curl_ -o /dev/null -w '%{http_code}' https://localhost/api/healthz)" = 200
headers=$(curl_ -D - -o /dev/null https://localhost/)
for h in strict-transport-security content-security-policy x-content-type-options referrer-policy permissions-policy; do
  check grep -qi "^$h:" <<<"$headers"
done
no_server_header() { ! grep -qi "^server:" <<<"$headers"; }
check no_server_header
check grep -q '"env":"production"' <<<"$(curl_ https://localhost/config.json)"
check test "$(curl_ -o /dev/null -w '%{http_code}' https://localhost/api/auth/ok)" = 200
check test "$(curl_ -o /dev/null -w '%{http_code}' https://localhost/api/auth-methods)" = 200
# Telemetry: the API's spans reach the collector (its debug exporter logs them).
traces_arrived() {
  for _ in $(seq 1 40); do
    (cd "$app" && docker compose -f compose.prod.yaml logs otel-collector 2>&1) |
      grep -q '"msg":"Traces"' && return 0
    curl_ -o /dev/null https://localhost/api/auth-methods || true
    sleep 0.5
  done
  (cd "$app" && docker compose -f compose.prod.yaml logs --tail 15 otel-collector api) >&2
  return 1
}
check traces_arrived

echo "--- $(date +%T) rollout to $SHA2 while polling /api/auth/ok"
failures=0
( while [ ! -f "$app/.stop" ]; do
    # A real API route, as user traffic sees it. /api/healthz is readiness, which a draining
    # container answers with 503 by design (S4 §8 B5).
    code=$(curl_ -o /dev/null -w '%{http_code}' https://localhost/api/auth/ok || true)
    [ "$code" = 200 ] || echo "$(date +%T) $code" >>"$app/poll-failures"
    sleep 0.2
  done ) &
poller=$!
"$app/deploy.sh" deploy "$SHA2"
touch "$app/.stop"; wait "$poller"
if [ -f "$app/poll-failures" ]; then
  failures=$(wc -l <"$app/poll-failures" | tr -d ' ')
  cat "$app/poll-failures"
fi
check test "$failures" = 0
check test "$("$app/deploy.sh" status)" = "$SHA2"

echo "--- $(date +%T) a failing migration keeps $SHA2 serving"
bad=badbadbadbadbadbadbadbadbadbadbadbadbad0
for a in web proxy postgres; do docker tag "$REGISTRY/padel-coach-mgmt-$a:$SHA2" "$REGISTRY/padel-coach-mgmt-$a:$bad"; done
# An API image whose migrate step fails.
printf 'FROM %s\nCMD ["node","dist/server.mjs"]\nRUN printf "process.exit(3)\\n" > dist/migrate.mjs\n' \
  "$REGISTRY/padel-coach-mgmt-api:$SHA2" | docker build -q -t "$REGISTRY/padel-coach-mgmt-api:$bad" - >/dev/null
if "$app/deploy.sh" deploy "$bad"; then echo "FAILED: the bad deploy succeeded"; exit 1; fi
check test "$("$app/deploy.sh" status)" = "$SHA2"
check test "$(curl_ -o /dev/null -w '%{http_code}' https://localhost/api/healthz)" = 200
check grep -q "^API_IMAGE=$(docker image inspect --format '{{.Id}}' "$REGISTRY/padel-coach-mgmt-api:$SHA2")$" "$app/.env"

echo "--- $(date +%T) the put command accepts only known files"
cp "$app/compose.prod.yaml" "$app/compose.keep"
check bash -c "echo x | '$app/deploy.sh' put compose.prod.yaml"
check bash -c "! (echo x | '$app/deploy.sh' put ../etc/passwd)"
mv "$app/compose.keep" "$app/compose.prod.yaml"
echo "stack test passed"
