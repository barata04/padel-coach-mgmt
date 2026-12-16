# ADR-026: Public live views use a revocable share id
Status: Accepted (Claude, delegated by the owner, 2026-12-16)
Date: 2026-12-16

## Context
ADR-007 names the public stream `GET /matches/:id/stream` (served as `/api/matches/:id/stream` under ADR-025). S5 makes matches watchable by anyone with a link: the public scoreboard and the OBS overlay. Using the match id in public links has three problems:
- **No revocation.** A match id never changes. Once a link is posted in a stream chat, the owner can't stop that link from working without deleting the match.
- **Ids leak data.** Match ids are UUID v7 (domain model §2), so they reveal when the match was created, and they're used in the owner's own API calls.
- **One path, two audiences.** The owner's other devices need the same stream for private matches, with lease notices; viewers must get a smaller payload with no device or lease details.

## Options considered
- **A. Share id.** A match the owner makes public gets a random `shareId` (128 bits, base64url). Public routes use it. Turning sharing off deletes it; turning it on again makes a new one, so old links die.
- B. Match id plus a `public` flag. That is simpler, but a link can never be revoked, only the whole match hidden.
- C. Signed, expiring tokens. These revoke by time only and need a signing key; links in a video description would break.

## Decision: Option A
- Public, read-only, no login: `GET /api/live/:shareId` (the current snapshot) and `GET /api/live/:shareId/stream` (SSE). An unknown or revoked share id answers 404, the same as a match that never existed.
- Owner, signed in: `GET /api/matches/:id/stream` keeps ADR-007's path. It works for private and public matches, and adds lease notices (`event: lease`) for the scoring device.
- Both streams follow ADR-007 unchanged: SSE `id` = event `seq`, `Last-Event-ID` replay from Postgres, a heartbeat about every 20 s, NOTIFY as a signal only.
- The public payload carries `{seq, type, payload}` of each event and the derived snapshot. It never carries device ids, user ids, lease data or the match id.

## Consequences
- `matches` gains a nullable, unique `share_id`. Making a match public or private is an owner action that syncs like any match edit.
- Web routes `/live/:shareId` and `/overlay/:shareId` are public. They're excluded from the service worker's navigation fallback for signed-in data, and marked `noindex`.
- Moving the public stream to NATS or Centrifugo later (ADR-007's triggers) keeps these paths and the `id` = `seq` contract.
- This amends only ADR-007's public path. Its transport, replay and fan-out rules stay as they are.
