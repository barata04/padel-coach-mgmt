# syntax=docker/dockerfile:1
# Edge proxy for the Hetzner deployment (S4 D6): TLS through ACME DNS-01 on Cloudflare, routing
# /api to the API and everything else to the static web container, SSE unbuffered.
# Build context: repository root. Example: docker build -f deploy/proxy/Dockerfile .

# The same patched Caddy build as apps/web/Dockerfile, plus the Cloudflare DNS module.
FROM --platform=$BUILDPLATFORM caddy:2.11.9-builder-alpine@sha256:9b3b78b3c3217d80a9c3b1ed0bef225f88a08b13b6ab49d2acb9c25236ce2d8b AS caddy
ARG TARGETOS TARGETARCH
RUN --mount=type=cache,target=/root/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    GOOS=$TARGETOS GOARCH=$TARGETARCH xcaddy build v2.11.9 \
      --output /usr/bin/caddy \
      --with github.com/caddy-dns/cloudflare@v0.2.4 \
      --replace github.com/klauspost/compress=github.com/klauspost/compress@v1.20.2 \
      --replace golang.org/x/net=golang.org/x/net@v0.65.0

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY deploy/proxy/Caddyfile /etc/caddy/Caddyfile
# Alpine security fixes at build time. CI passes the day as APK_DAY, so a cached upgrade layer is
# at most a day old.
ARG APK_DAY=unset
RUN echo "packages as of $APK_DAY" && apk upgrade --no-cache && chown -R 65532:65532 /data /config && caddy list-modules | grep -q dns.providers.cloudflare
USER 65532:65532
EXPOSE 8443
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:2019/config/ >/dev/null || exit 1
