# S5 — Live broadcast

> Status: **READY** (2026-12-16). The owner delegated every decision in this spec to Claude on 2026-12-16 ("go for all decisions and specs yourself"). D1–D12 (§5) are recorded as Claude's, made on the owner's behalf, and are open to review in the pull request. D1 is recorded as ADR-026. S5 starts after S4a and S4b are merged: it needs a public URL, and its metrics go to the S4b pipeline.

## 1. Goal
Anyone with a link can follow a match live: on a **public scoreboard page** on their phone, or as an **OBS browser-source overlay** on a livestream. Updates arrive **within 2 seconds** of the scorer's tap when both sides are online (vision §5), and a reconnect **never leaves a gap**. The owner's other devices see the match move live too, and the old scoring device learns about a takeover at once instead of within 30 s.

Already settled, and not reopened here:
- ADR-007: POST up (the ADR-004 outbox), SSE down with `id` = event `seq` and `Last-Event-ID` replay, a heartbeat about every 20 s, Postgres LISTEN/NOTIFY as a signal only on a dedicated non-pooled connection, each message carrying the event and the derived snapshot. The NOTIFY is already sent inside the event insert transaction (S3a).
- ADR-026: public views use a revocable share id; the owner's stream keeps `/api/matches/:id/stream`.
- ADR-025: everything under `/api` on one origin. S4: the proxy already streams `/api/*` unbuffered.
- ADR-002 / CLAUDE.md: a stateless API. Nothing in memory may change what a client sees depending on which instance it reaches.

## 2. Scope
### Contracts (`packages/contracts`)
- `LiveSnapshot`: status (`scheduled | live | finished`), the two pairs' display names, sets, games, points (as shown: `0 15 30 40 AD`, tie-break numbers, Golden or Star point), the server, which side each pair is on, the pressure flag (break, set or match point; Golden or Star point), `lastSeq` and `updatedAt`.
- `LiveMessage`: `{ seq, event: { type, payload }, snapshot }`, and `LeaseNotice` for the owner's stream.

### API (`apps/api`)
- `PUT /api/matches/:id/share` (owner) turns sharing on (creates a `shareId`) or off (clears it). Pulled by other devices like any match field.
- `GET /api/live/:shareId`: the current `LiveSnapshot`, `Cache-Control: no-store`.
- `GET /api/live/:shareId/stream`: public SSE (§3).
- `GET /api/matches/:id/stream`: the owner's SSE, private matches included, plus `event: lease` notices.
- **One listener per instance:** a dedicated `pg.Client` (not from the pool) runs `LISTEN match_events` and `LISTEN match_leases`, and dispatches to the streams open on this instance. If the connection drops, it reconnects with backoff, then every open stream re-reads from its last sent `seq` (notifications aren't durable).
- **Lease NOTIFY:** claiming and taking over a lease send `NOTIFY match_leases '{"matchId":…,"epoch":…}'` in the same transaction.
- Metrics (S4b pipeline): open SSE connections by kind, messages sent, listener reconnects, replayed events per reconnect.

### Database (`packages/db`)
- `matches.share_id`: text, nullable, unique. One generated migration.
- A repository read for the events of a match after a `seq`, with a limit (exists from S3b; reused).

### Web (`apps/web`)
- **Share live** in the match detail and the scorer menu: a switch, the link with Copy and the system share sheet (Web Share API where available), and the overlay link with its options. Turning it off asks for confirmation ("Links already shared will stop working").
- **Public scoreboard** at `/live/:shareId`: no tabs, no login; big score, server dot, set chips, pressure badge, "Live", "Final" or "Starts at …", and "Last update hh:mm" when nothing has happened for 2 minutes. PT and EN, following the browser (D9). Works on a phone in portrait and landscape, and on a TV browser.
- **Overlay** at `/overlay/:shareId` (D3): a separate, small page.
- **The owner's devices:** the match detail and the Matches list follow the owner's stream while a match is live, instead of waiting for the next pull. The scoring device uses it for lease notices (the 30 s check stays as the fallback when the stream is down).
- **Sync latency:** when online, a new point starts a sync after 150 ms instead of 1 s (D8).

### Out of scope
- Comments, reactions, chat or viewer counts shown to viewers.
- Stats in the overlay beyond the score (S6 adds set summaries; a later overlay layout can show them).
- Tournament overlays and court lists (S8).
- A QR code for the link (needs a library; a later small change).

## 3. Streams
- **Headers:** `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`. The first line is `retry: 3000`.
- **On connect:** the server reads `Last-Event-ID` (or `?after=` for clients that can't set the header). It sends every event with a greater `seq`, in pages of 500, each with the snapshot after it, and then goes live. With no `Last-Event-ID`, it sends one `event: snapshot` message (id = current `lastSeq`), not the whole log, so a viewer joining late gets one message.
- **Live:** on a NOTIFY for the match, the stream reads events after its last sent `seq` from Postgres (never from the notification) and sends them in order.
- **Snapshots:** derived by replaying the match's effective log through the scoring engine, as the web app does. An undo is an event like any other: its message carries the snapshot with the point removed. Each stream keeps the engine state of its last message, so a new event is applied to it, not replayed from the start (D5).
- **Heartbeat:** `: hb` every 20 s.
- **End:** after `MatchEnded`, the stream sends the final snapshot, stays open for 10 minutes (an undo of the last point is still possible), then sends `event: end` and closes.
- **Limits (D7):** at most 2,000 open streams per instance and 20 per client IP (from `CF-Connecting-IP`, trusted only from Cloudflare). Above that: 503 with `Retry-After: 10`. The IP is used for counting in memory only and is never logged.
- **Revocation:** when sharing is turned off, open public streams of that match get `event: end` and close within 5 seconds (the share update sends a NOTIFY too).

## 4. Overlay
- A separate Vite entry, `overlay.html`, written in plain TypeScript with no React. The budget is **25 kB gzipped**, fonts excluded. It uses the Courtside tokens and the two fonts from S3c.
- It doesn't register the service worker. An OBS browser source must not cache an old version.
- Transparent background. It is designed for a 1920×1080 source and scales with `?scale=`.
- Options in the query string, all built by the Share panel:
  - `layout=bug|bar`: a compact corner box (default), or a lower-third bar with set history;
  - `pos=tl|tr|bl|br` for the bug;
  - `theme=dark|light`;
  - `lang=pt|en`;
  - `sets=1|0`: show finished sets.
- Score changes animate for 250 ms (a slide of the point digits). There is no reduced-motion check, because OBS sources have none.
- If the stream is lost, the last score stays on screen and a small grey dot shows. After 30 s offline it adds "Reconnecting". It never blanks the score.

## 5. Decisions (Claude, for the owner, 2026-12-16)
| # | Topic | Decision | Alternative not taken |
|---|---|---|---|
| D1 | Public links | **A revocable share id**, recorded as ADR-026. Matches are private until the owner shares them. | The match id plus a public flag (links can't be revoked) |
| D2 | What viewers see | Display names, score, server, sides, pressure flag and status. Never full names, levels, clubs or anything from the player profile (S3c D2). The share panel says that the pair names become public. | Show player profiles on the public page |
| D3 | Overlay technology | A **separate small page** without React or the service worker, so an OBS source loads fast and never runs stale code. | A route inside the SPA (the whole app bundle, plus the service worker, in OBS) |
| D4 | Late joiners | One **snapshot message** on connect without `Last-Event-ID`; the full log only to clients that ask for a replay. | Always replay from seq 0 (hundreds of messages for a late viewer) |
| D5 | Where snapshots are derived | **On the API, per stream**, from Postgres: the engine state of the last message is kept for that open connection only, and rebuilt from the database on reconnect. This is per-connection state, not a cache another instance would need, so the API stays stateless (any instance gives the same answer). | A snapshot table written on each event (another write path to keep in step) |
| D6 | Owner's stream | `/api/matches/:id/stream` (ADR-007's path) for live updates on the owner's other devices and **lease notices** for the scoring device. The 30 s lease check stays as the fallback. | Keep polling for lease changes |
| D7 | Connection limits | 2,000 streams per instance and 20 per IP, with 503 and `Retry-After` above. Recorded as settings (`LIVE_MAX_STREAMS`, `LIVE_MAX_PER_IP`) so a load test (S7) can tune them. | No limits |
| D8 | Getting under 2 s | The outbox's debounce drops from 1 s to **150 ms** when online, so a tap reaches the server in about 0.3 s. Fast scoring sends one batch for close taps anyway. | Keep 1 s (the 2 s target would be at risk on slow mobile links) |
| D9 | Languages on public pages | **The browser's language** (PT or EN, else EN). The overlay takes `lang=` because OBS's browser language isn't the stream's. | The owner's app language |
| D10 | Search engines | Public pages and API responses send `X-Robots-Tag: noindex` and `<meta name="robots" content="noindex">`. | Indexable public pages |
| D11 | Scheduled matches | Sharing is allowed before the start; the page shows the pairs and "Starts at hh:mm", and moves to live on the first event without a reload. | Sharing only once a match has started |
| D12 | Testing two instances | The e2e setup starts **two API processes** on one database, each behind its own preview server (:4173 → API 1, :4174 → API 2). Live specs score through the first and watch through the second, so every live test also proves the NOTIFY fan-out across instances. | One instance plus a unit test of the listener |

## 6. Tests
- **Contracts:** `LiveSnapshot` round-trips; snapshots from the engine match the web app's scoreboard for the S1 fixtures (each deuce mode, tie-break, super tie-break, undo).
- **Integration (Postgres):**
  - a stream receives events from another connection's insert, in order;
  - `Last-Event-ID` replays exactly the missing events, across page boundaries;
  - a listener reconnect (the server side kills the connection) loses nothing;
  - two API instances on one database deliver the same messages;
  - revoked and unknown share ids give 404, and an open stream ends on revoke;
  - the per-IP and per-instance limits;
  - no public message contains a device id, user id or match id.
- **e2e (three viewports where there is UI):**
  - share a match, open `/live/:shareId` in a second browser context with no login, score, and see each point within 2 s (measured from the tap);
  - undo on the scorer reverts the public score;
  - take the viewer offline, score 3 points, bring it back: all 3 arrive, no gap;
  - the overlay at 1920×1080 updates, with a transparent background, and shows "Reconnecting" when the API is stopped, without losing the score;
  - turning sharing off ends the public page with a message;
  - a takeover in one browser shows the "Scoring moved" screen in the other within 2 s;
  - axe has no violations on the public page.
- **Overlay size:** a build check fails if the overlay bundle grows past 25 kB gzipped.

## 7. Done when
1. A shared match can be followed live at `/live/:shareId` on a phone and a laptop without logging in, and the owner can revoke the link.
2. **The overlay works in OBS on a real stream** (checked by the owner, as the roadmap says), in both layouts.
3. A tap on the scorer reaches the public page and the overlay in under 2 s on the production site, measured by the e2e test against a local stack and by the owner once in production.
4. **Reconnects replay without gaps**, including across a listener reconnect and between two API instances.
5. The scoring device learns about a takeover through the stream within 2 s, with the 30 s check still working when the stream is down.
6. The metrics in §2 are in the S4b dashboard; no personal data reaches logs or public payloads.
7. `pnpm check` and the e2e suite pass in CI; the migration is generated and committed.

## 8. Decisions made while building S5 (Claude, for the owner, 2026-12-16)
The owner delegated these on 2026-12-16; they are open to review in the pull request.

| # | Topic | Decision |
|---|---|---|
| B1 | Where share state lives | **On the server only.** The Share panel reads and sets it with `GET` / `PUT /api/matches/:id/share`; it isn't copied into Dexie or pulled like other match fields (§2 said "pulled by other devices"). A share link only works online anyway, and keeping it out of the local log avoids a second sync path. The panel says so when offline or when the match hasn't reached the server yet. |
| B2 | One listener, three channels | The per-instance listener (`application_name = padel-live-listener`) also listens on **`match_shares`**: turning sharing off sends a NOTIFY in the same transaction, so open public streams end at once instead of on their next event. |
| B3 | Who counts as a client for the limits | `CF-Connecting-IP` when present, else one shared "direct" bucket. The firewall only lets Cloudflare reach port 443 (S4a), and the proxy overwrites the header with the client address it resolved through `trusted_proxies`, so a client can't set it; in development everything shares the one bucket. Counts live in memory per instance and are never logged. |
| B4 | A refused owner stream | EventSource doesn't retry a 404, and a match that hasn't reached the server yet gives one. The web app **reopens the owner's stream with backoff** (1 s, doubling to 30 s) when the browser gives up. |
| B5 | Public pages don't run the app shell | `/live/*` renders without sync, persistent storage or the "upload local matches" prompt, so a viewer's browser never touches the owner's IndexedDB or account. |
| B6 | Public strings | The public page's strings live under `broadcast.*` in the PT and EN catalogues, read with `getFixedT` in the browser's language (D9). The overlay carries its own ten words in PT and EN in plain TypeScript, to stay inside its budget (3.1 kB gzipped). |
| B7 | Serving the overlay | `/overlay/:shareId` is rewritten to `overlay.html` by the web image's Caddyfile (no-cache, `X-Robots-Tag: noindex`), and by a small Vite plugin in dev and preview. The service worker neither precaches nor falls back for it. `/live/*` also gets `X-Robots-Tag: noindex`. |
| B8 | The second preview in e2e | Vite 8 refuses a second preview of the same project; the second (:4174) runs `vite preview --bypass-lock` on the same build. Both API instances run the e2e server; the second (`E2E_SECOND=1`) skips the database reset. |
| B9 | e2e coverage per viewport | The live specs run on one viewport each (the public page and overlay on phone, the takeover on laptop): the stream logic doesn't depend on the viewport, and the public page's layout is covered by axe there. The "viewer offline" case is covered by an e2e with the scorer offline (the points arrive in order once it's back) and by the API tests of `Last-Event-ID` replay across pages and a killed listener; the overlay's "Reconnecting" after 30 s by its unit tests. |
| B10 | Dashboard | Four panels join the S4b dashboard: open streams by kind, messages per second, events replayed per reconnect (p95) and listener reconnects. No new alert: a stuck listener shows up as replays, and the API alerts already cover errors. |
| B11 | Sync timer race (found by the 150 ms debounce) | A pass that ended with events still pending used to replace the short "new event" timer with the 30 s fallback, so a point scored during a pass could wait 30 s. The sync loop now keeps whichever timer fires first, and the outbox signature lists pending event keys rather than a count. This also fixed a long-standing flake in the profiles e2e under load. |
