# ADR-025: The API is served on the web app's origin, under /api
Status: Accepted
Date: 2026-12-15

## Context
S3a adds login (Better Auth, passkeys; ADR-008) and sync from the web app to the API. Where the browser reaches the API decides how session cookies work, which domain passkeys are bound to, whether CORS is needed, and how the reverse proxy routes traffic (ADR-010).

## Options considered
- **A. Same origin:** the API lives under `/api` on the web app's own domain.
- B. A separate `api.` subdomain: needs CORS, cross-site cookie settings and passkey domain configuration.

## Decision: Option A (owner, 2026-12-15)
- Every API route is under `/api` (Better Auth under `/api/auth/*`, OpenAPI at `/api/openapi.json`). Health probes stay at `/healthz` and `/readyz` on the API container.
- Development: Vite's dev and preview servers proxy `/api` to the API on :3000.
- Production (S4): Caddy routes `/api/*` to the API containers and everything else to the web container, without buffering SSE routes.
- Session cookies are first-party (`SameSite=Lax`, `Secure` in production, `HttpOnly`). No CORS configuration.
- The passkey relying-party id is the app's host name.
- The service worker never caches `/api/*`.

## Consequences
- The web app and the API must always be published behind one host name.
- Moving the API to its own domain later needs a new ADR (CORS, cookies, passkey origins).
