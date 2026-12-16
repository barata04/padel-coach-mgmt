# syntax=docker/dockerfile:1
# Production Postgres with WAL-G for continuous archiving (S4 D9, ADR-010 §6).
# Build context: repository root. Example: docker build -f deploy/postgres/Dockerfile .
#
# WAL-G and gosu are built from source with a current Go toolchain: the released binaries carry
# Go standard-library CVEs that fail the Trivy gate (the same approach as Caddy in apps/web).
# golang.org/x/net is raised past the release's pin for CVE-2026-97044 and CVE-2026-97047.

FROM golang:1.27-trixie@sha256:0927a69e8e51ee2a7c8a9eebd81faf0dc9b363f3192a7e84f8c9b41635565f3c AS build
ARG WALG_VERSION=v3.0.10
ARG GOSU_VERSION=1.20
RUN apt-get update && apt-get install -y --no-install-recommends libsodium-dev && rm -rf /var/lib/apt/lists/*
RUN --mount=type=cache,target=/root/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    git clone --depth 1 --branch "$WALG_VERSION" https://github.com/wal-g/wal-g /src/wal-g \
 && cd /src/wal-g \
 && go get golang.org/x/net@v0.65.0 \
 && go build -tags "disable_grpc_modules grpcnotrace libsodium" -trimpath \
      -ldflags "-s -w -X github.com/wal-g/wal-g/cmd/pg.walgVersion=$WALG_VERSION" \
      -o /out/wal-g ./main/pg \
 && CGO_ENABLED=0 GOBIN=/out go install -trimpath -ldflags "-s -w" "github.com/tianon/gosu@$GOSU_VERSION"

FROM postgres:18-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl jq libsodium23 \
 && apt-get upgrade -y \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/wal-g /out/gosu /usr/local/bin/
COPY deploy/postgres/bin/ /usr/local/bin/
RUN wal-g --version && gosu --version
