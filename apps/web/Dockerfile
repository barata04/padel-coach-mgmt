# syntax=docker/dockerfile:1
# Build context: repository root. Example: docker build -f apps/web/Dockerfile .

FROM node:26.15.0-alpine3.25@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS build
RUN npm install -g pnpm@12.29.0
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter "@padel-coach-mgmt/web..." \
 && pnpm --filter @padel-coach-mgmt/web build

# Caddy 2.11.9 rebuilt with patched dependencies. The upstream binary ships
# klauspost/compress 1.20.1 (CVE-2026-116591) and golang.org/x/net 0.60.0
# (CVE-2026-78661), and later x/net CVE-2026-97044 and CVE-2026-97047 (fixed in 0.64), which
# fail the Trivy gate. Drop the --replace flags (and this
# stage) once a Caddy release includes the fixes.
FROM --platform=$BUILDPLATFORM caddy:2.11.9-builder-alpine@sha256:9b3b78b3c3217d80a9c3b1ed0bef225f88a08b13b6ab49d2acb9c25236ce2d8b AS caddy
ARG TARGETOS TARGETARCH
RUN --mount=type=cache,target=/root/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    GOOS=$TARGETOS GOARCH=$TARGETARCH xcaddy build v2.11.9 \
      --output /usr/bin/caddy \
      --replace github.com/klauspost/compress=github.com/klauspost/compress@v1.20.2 \
      --replace golang.org/x/net=golang.org/x/net@v0.65.0

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS runtime
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
# The base image can lag behind Alpine security fixes; pick them up at build time. CI passes the
# day as APK_DAY, so a cached upgrade layer is at most a day old.
ARG APK_DAY=unset
RUN echo "packages as of $APK_DAY" && apk upgrade --no-cache && chown -R 65532:65532 /data /config
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
