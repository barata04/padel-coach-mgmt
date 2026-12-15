# ADR-007: Real-time transport
Status: Accepted
Date: 2026-12-15

## Context
Score updates must reach spectators, a public scoreboard and an OBS browser-source overlay within ~2 s when online. The API must stay stateless and horizontally scalable (ADR-002). Scorer writes already go through the offline outbox (ADR-004).

## Options considered
- Upstream: **HTTP POST** vs WebSocket
- Downstream: **SSE** vs WebSocket vs polling vs managed service (Ably/Pusher)
- Cross-instance fan-out: **Postgres LISTEN/NOTIFY** vs Redis pub/sub vs NATS vs Centrifugo

## Decision
1. **Upstream (scorer → server): HTTP POST** via the ADR-004 outbox. There is no WebSocket for writes.
2. **Downstream (server → viewers, overlay, scorer notifications): Server-Sent Events.**
   - Endpoint: `GET /matches/:id/stream` (public, read-only) and an authenticated scorer stream for lease/takeover notices.
   - SSE `id:` = the match event `seq`. On reconnect, the client sends `Last-Event-ID` and the server replays every event with `seq > Last-Event-ID` from Postgres before going live. **No gaps after reconnects.**
   - Each message carries the event, plus the derived score snapshot so thin clients (the overlay) don't need the scoring engine.
   - A heartbeat comment every ~20 s. Proxies and the ingress must allow long-lived streams (no response buffering, idle timeout above the heartbeat interval).
   - Served over HTTP/2 to avoid the per-domain connection limit of HTTP/1.1.
3. **Fan-out between API instances: Postgres LISTEN/NOTIFY, as a signal only.**
   - The event insert transaction runs `NOTIFY match_events, '{"matchId":…,"seq":…}'`. The payload is IDs only; events are always read from the DB.
   - Each API instance holds **one dedicated listener connection that bypasses PgBouncer** and multiplexes it to its local SSE clients.
   - After a listener reconnect, each instance re-reads from the DB for its active streams (notifications are not durable).

## Consequences
- No new infrastructure; correctness comes from the DB, so notifications can be lossy without harm.
- Long-lived connections become a capacity concern per instance; expose metrics for open SSE connections.
- **Migration triggers to NATS (or Centrifugo):** more than one region, a need for durable cross-service events, or NOTIFY showing up as commit contention in DB metrics. The SSE contract (`id` = `seq`) must stay the same across that migration.
