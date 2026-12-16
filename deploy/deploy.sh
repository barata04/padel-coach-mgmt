#!/bin/sh
# The only command the deploy user may run (S4 D7): its SSH key is restricted with
# command="/srv/app/deploy.sh", so the requested command arrives in SSH_ORIGINAL_COMMAND.
#   put <compose.prod.yaml|otel-collector.yaml|secrets.env|deploy.sh>   file content on stdin
#   deploy <commit sha>                              verify, pull, migrate, roll out
#   status                                           print the deployed sha
set -eu
APP_DIR=${APP_DIR:-/srv/app}
sha=
REGISTRY=${REGISTRY:-ghcr.io/barata04}
IDENTITY='^https://github.com/barata04/padel-coach-mgmt/\.github/workflows/release\.yml@refs/heads/main$'
ISSUER=https://token.actions.githubusercontent.com
cd "$APP_DIR"

log() { printf '{"level":"%s","msg":"%s"%s}\n' "$1" "$2" "${3:+,$3}"; }
compose() { docker compose -f compose.prod.yaml "$@"; }
rollback() {
  log error "deploy failed, keeping the previous release" "\"sha\":\"$sha\",\"step\":\"$1\""
  if [ -f .env.prev ]; then cp .env.prev .env; fi
  exit 1
}

set -f # no globbing of the requested command
# shellcheck disable=SC2086 # word splitting of the requested command is intended
set -- ${SSH_ORIGINAL_COMMAND:-$*}
cmd=${1:-}

case "$cmd" in
put)
  case "${2:-}" in
  compose.prod.yaml | otel-collector.yaml | secrets.env | deploy.sh) ;;
  *) log error "refused file" "\"file\":\"${2:-}\"" && exit 2 ;;
  esac
  tmp=$(mktemp "$APP_DIR/.put.XXXXXX")
  cat >"$tmp"
  case "$2" in
  deploy.sh) chmod 0755 "$tmp" ;;
  # Read by the collector's own user inside its container; it holds no secrets.
  otel-collector.yaml) chmod 0644 "$tmp" ;;
  *) chmod 0600 "$tmp" ;;
  esac
  mv "$tmp" "$2"
  log info "file updated" "\"file\":\"$2\""
  ;;

status)
  cat DEPLOYED 2>/dev/null || echo none
  ;;

deploy)
  sha=${2:-}
  echo "$sha" | grep -Eq '^[0-9a-f]{40}$' || { log error "bad sha"; exit 2; }
  [ -f config.env ] || { log error "config.env missing"; exit 2; }

  # Resolve and verify each image: a signature from this repository's release workflow on main.
  new=$(mktemp)
  cat config.env >"$new"
  echo "RELEASE_SHA=$sha" >>"$new"
  for app in api web proxy postgres; do
    ref="$REGISTRY/padel-coach-mgmt-$app:$sha"
    if [ "${DEPLOY_INSECURE_SKIP_VERIFY:-0}" = 1 ]; then
      # CI's local stack only: images built on the runner are not signed. Pin by image id, as
      # production pins by digest, so an unchanged image keeps the same reference.
      digest_ref=$(docker image inspect --format '{{.Id}}' "$ref")
    else
      digest=$(cosign verify --certificate-identity-regexp "$IDENTITY" \
        --certificate-oidc-issuer "$ISSUER" "$ref" 2>/dev/null |
        jq -r '.[0].critical.image."docker-manifest-digest"') ||
        { log error "signature check failed" "\"image\":\"$app\""; exit 1; }
      digest_ref="$REGISTRY/padel-coach-mgmt-$app@$digest"
    fi
    echo "$(echo "$app" | tr '[:lower:]' '[:upper:]')_IMAGE=$digest_ref" >>"$new"
  done

  [ -f .env ] && cp .env .env.prev
  mv "$new" .env

  if [ "${DEPLOY_SKIP_PULL:-0}" != 1 ]; then compose pull --quiet || rollback pull; fi
  compose up -d --wait postgres otel-collector || rollback postgres
  compose run --rm migrate || rollback migrate
  old_api=$(grep '^API_IMAGE=' .env.prev 2>/dev/null || true)
  new_api=$(grep '^API_IMAGE=' .env)
  if [ -n "$(compose ps -q api)" ] && [ "$old_api" = "$new_api" ]; then
    log info "api unchanged"
  elif [ -n "$(compose ps -q api)" ]; then
    docker rollout -f compose.prod.yaml --wait-after-healthy 5 api || rollback rollout
  else
    compose up -d --wait api || rollback api
  fi
  compose up -d --no-deps --wait web proxy || rollback edge
  echo "$sha" >DEPLOYED
  docker image prune -af --filter "until=168h" >/dev/null 2>&1 || true
  log info "deployed" "\"sha\":\"$sha\""
  ;;

*)
  log error "unknown command"
  exit 2
  ;;
esac
