#!/usr/bin/env bash
# WAL-G round trip (S4 §4): migrate, base backup, more writes archived as WAL, then restore into
# a fresh container with restore-verify. Needs the postgres and api images built locally.
set -euo pipefail
cd "$(dirname "$0")"
c="docker compose -f compose.backup.yaml"
API_IMAGE=${API_IMAGE:-padel-coach-mgmt-api:test}
trap '$c --profile restore down -v >/dev/null 2>&1 || true' EXIT
$c up -d --wait postgres
# shellcheck disable=SC2016 # a Go template, not a shell expansion
net=$($c ps -q postgres | xargs docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}')
docker run --rm --network "$net" -e DATABASE_URL=postgres://padel:padel@postgres:5432/padel \
  "$API_IMAGE" node dist/migrate.mjs
$c exec -T -u postgres postgres backup-push
$c exec -T -u postgres postgres psql -v ON_ERROR_STOP=1 -d padel -c \
  "create table walg_probe(note text); insert into walg_probe values ('after-base-backup');"
seg=$($c exec -T -u postgres postgres psql -tA -d padel -c "select pg_walfile_name(pg_switch_wal())")
# Wait until the WAL segment holding the probe is archived.
for _ in $(seq 1 60); do
  last=$($c exec -T -u postgres postgres psql -tA -d padel -c "select coalesce(last_archived_wal, '') from pg_stat_archiver")
  [[ "$last" > "$seg" || "$last" == "$seg" ]] && break
  sleep 1
done
echo "archived up to $last (needed $seg)"
$c --profile restore run --rm restore
