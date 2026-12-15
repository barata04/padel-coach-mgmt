# S3 — Persistence & sync

> Status: **READY** (2026-12-15). The owner decided D1–D11 (§5), all as recommended. D1 splits the slice: **S3a** is implemented first, then **S3b**. D3 is recorded as ADR-024. Claude Code may implement S3a.

## 1. Goal
A match scored offline on one device reaches the server **exactly once, in order**, when the device is back online. A second device can explicitly **take over** scoring. Everything sits behind the owner's login.

Already settled by Accepted ADRs, and not reopened here:
- ADR-024: the device that creates a match holds its scorer lease (S3 D3).
- ADR-004: outbox, idempotent batch POST, scorer lease and takeover.
- ADR-006: Postgres, Drizzle 0.45.x, repository layer, generated migrations.
- ADR-007: NOTIFY as a signal only; SSE itself comes later.
- ADR-008: Better Auth with passkeys and magic link.
- ADR-020: REST, with OpenAPI generated from Zod.
- ADR-021: pg-boss. No jobs yet; the first job arrives in S6.

## 2. Scope
### API (`apps/api`, Hono + zod-openapi)
- Auth routes (Better Auth), mounted under `/auth/*`.
- Players and matches: list, create, update, soft-delete.
- `POST /matches/:id/events`: a batch, idempotent (§3).
- `GET /matches/:id/events?afterSeq=`: pull, for a second device.
- Lease routes: `GET /matches/:id/lease`, `POST /matches/:id/lease` (claim), `POST /matches/:id/lease/takeover`.
- OpenAPI document at `/openapi.json`, generated from the `packages/contracts` schemas.
- Stateless: no in-memory match state, so two instances behind one database behave the same as one.

### Database (`packages/db`, Drizzle 0.45, generated SQL migrations)
- Better Auth tables.
- `players`: owner, name, guest flag, `updatedAt`, `deletedAt`.
- `pairs` (D7).
- `matches`: format, players by slot, context, `updatedAt`, `deletedAt`.
- `match_events` columns:
  - `event_id`, UNIQUE;
  - `match_id`;
  - `seq`, assigned by the server, UNIQUE with `match_id`;
  - `client_seq`, `device_id`, `lease_epoch`;
  - `type`, `payload jsonb`;
  - `client_created_at`, `received_at`.
- `match_scorer_lease`: `match_id`, `device_id`, `user_id`, `claimed_at`, `epoch`.
- Route handlers never import Drizzle; everything goes through repositories.

### Web (`apps/web`)
- **Sign-in screen.** Scoring still works signed out on a device that already holds the lease (D3).
- **Dexie version 2 migration:**
  - events gain `syncStatus` (`pending | synced | rejected`), the server `seq` and a rejection reason;
  - matches gain `deletedAt`;
  - existing S2 data is kept (D6).
- **Sync worker:**
  - triggers: app start, `online`, `visibilitychange` to visible, after each new event (debounced), and a timer while events are pending;
  - exponential backoff with jitter;
  - never drops an event; no Background Sync API.
- **"N points not synced" indicator** on the scoring screen and the match list.
- **On 401:** pause the sync, keep the queue, ask to sign in again, then resume.
- **Rejected events:** a review screen (D5).
- **Second device:** pulls matches and events onto it.
- **Takeover:** a confirmation dialog, and a "Scoring moved to another device" screen on the old device (D4).

### Out of scope
- SSE streams, the public scoreboard and the OBS overlay (S5).
- Deployment, Caddy and production email (S4).
- pg-boss jobs and analytics (S6).
- Roles beyond the single owner (D9).
- Merging guest players.

## 3. Sync protocol
ADR-004, made concrete:
1. **Push.** The client sends pending events in `clientSeq` order, at most 200 per batch, with its `deviceId` and `leaseEpoch`.
2. **Checks.** The server checks each batch in one transaction, in this order:
   - Zod;
   - the lease: device and epoch;
   - a replay through `@padel-coach-mgmt/scoring-engine` of the stored log plus the batch.
3. **Duplicates.** An `event_id` already stored with an identical payload is acknowledged again with its original `seq`. The same id with a different payload is rejected with `EVENT_ID_CONFLICT`.
4. **Partial batches.** Events are accepted up to the first invalid one. That event and every later one in the batch come back as rejected, each with its reason. Nothing after a rejected event is applied, so the log never has gaps.
5. **Acks.** Each accepted event is acknowledged as `{eventId, seq}`. The client marks it `synced` and stores the `seq`.
6. **NOTIFY.** `NOTIFY match_events, '{"matchId":…,"seq":…}'` is sent inside the insert transaction, so S5 needs no change to the write path.
7. **Rejection codes:**
   - `LEASE_LOST`;
   - `STALE_EPOCH`;
   - `ENGINE_REJECTED:<engine code>`;
   - `EVENT_ID_CONFLICT`;
   - `MATCH_NOT_FOUND`;
   - `INVALID_EVENT`;
   - `SEQ_CONFLICT`: the server already has a different event at this device position (added in implementation);
   - `PRECEDING_EVENT_REJECTED`: an earlier event in the batch was rejected (added in implementation).

   Rejected events are never retried automatically.
8. **Gaps** (added in implementation): a batch whose new events don't continue the device's sequence is refused whole with a retryable `409 OUT_OF_ORDER` and the `expectedClientSeq`; the device resends from there. Nothing is written.

## 4. Required tests
From ADR-004's consequences, plus the stateless-API rule:
- Duplicate delivery: the same batch sent twice gives the same acks.
- Out-of-order batches and retried batches.
- A crash mid-sync: kill the app between the POST and the ack, and it resumes from Dexie without duplicates.
- Auth expiry with events still queued: nothing is lost after signing in again.
- Takeover while events are pending on the old device: they're rejected and shown for review, never merged.
- Two API instances against one database, alternating requests.
- API integration tests against a real Postgres, not mocks.
- Web e2e, at the three S2 viewports:
  - score offline, go online, and the match syncs;
  - the takeover flow across two browser contexts.

## 5. Decisions (owner, 2026-12-15)
All eleven were decided as recommended. The "Alternative" column records what was not chosen.

### Split (D1)
- **S3a — Server & single-device sync:** auth (D2), the database and migrations, the API, players/pairs/matches (D7, D8), the push half of §3, the sync worker and indicator, the 401 pause, the S2-match upload (D6), and the lease **recorded** at first sync (ADR-024), with the server rejecting other devices (`LEASE_LOST`).
- **S3b — Takeover & second devices:** the takeover routes and dialog, the old device's notice (D4), the rejected-events review screen (D5), and pulling matches and events onto another device (including soft deletes, D8).

| # | Topic | Decision | Alternative (not chosen) |
|---|---|---|---|
| D1 | Slice size | **Split S3.** S3a: auth, DB, API, and one-way sync from a single device. S3b: lease, takeover and pull onto a second device. Each part is smaller and can be demoed. The roadmap gains a row. | One S3, as the roadmap has it |
| D2 | Login in S3 | **Passkeys only.** Sign-up is closed. The first passkey is registered with a one-time setup token printed in the server log, for an allowlisted owner email. Magic links arrive with S4, together with a production email provider. | Pick an email provider now and ship magic links in S3 |
| D3 | When the lease is claimed | **When the match is created on a device**, or first synced from it. That device keeps the lease, so **Start and scoring at the court need no network** (S2 D6 stays true). Only a takeover needs the network. | ADR-004 taken literally: claim at Start, which needs the network courtside |
| D4 | How the old scorer learns of a takeover | **On its next sync:** a 409 `LEASE_LOST`, plus a lease check every 30 s while it's online and scoring. It then shows "Scoring moved to another device" and stops accepting taps. The SSE notice arrives in S5. | Bring the authenticated SSE scorer stream (ADR-007) forward into S3 |
| D5 | Events still pending on the old device after a takeover | Marked **rejected**, never merged (ADR-004). A review screen lists them, with "Export JSON" and "Discard". | A read-only list only |
| D6 | Matches already on devices from S2 | **Upload them on first sign-in**, after a confirmation that lists them. They become the account's, with their ids kept. | Leave them local-only; only new matches sync |
| D7 | Players and pairs | Players are **global to the account** (answers domain-model Q2), and guests keep their flag. `pairs` becomes a server entity, unique per unordered pair of players, and is **derived when a match is saved**, so the UI doesn't change. | Players per device, and no pair entity until S6 |
| D8 | Edits and deletes | Edits to a scheduled match: **last write wins** on `updatedAt`, as there's a single owner. Started matches stay locked. Deletes are **soft** (`deletedAt`) and reach other devices by pull. | Hard deletes; reject conflicting edits |
| D9 | Who can use it | **Only the owner** (a single account) in S3. The admin, scorer and viewer roles come later (ADR-008). | Add a "scorer" role now |
| D10 | Database for dev and CI | **Docker Compose** with `postgres:18-alpine`, pinned by digest, for local dev. CI uses a Postgres **service container**. API tests run against it with a fresh schema per test file, created by `migrate`. | Testcontainers inside the tests |
| D11 | New dependencies, where no ADR names the package | `better-auth` and its passkey plugin. **`pg` (node-postgres)** as the driver: mature, has the LISTEN support ADR-007's dedicated connection needs, and works with Drizzle 0.45. Exact versions and licences are listed in the implementation plan. | `postgres` (postgres.js) as the driver |

## 6. Done when
### S3a
1. A match scored offline on one device syncs exactly once after reconnecting, and the server log is identical to the device's.
2. The §4 tests for duplicate delivery, out-of-order and retried batches, a crash mid-sync, auth expiry, two API instances, and real-Postgres integration pass.
3. Events from a device that doesn't hold the lease are rejected with `LEASE_LOST`.
4. After the first sign-in, the S2 matches already on a device upload once you confirm (D6).
5. You can register a passkey with the setup token and sign in with it; sign-up is otherwise closed (D2).
6. `pnpm check` and the e2e suite pass in CI with a real Postgres; migrations are generated and committed (`push` is never used).
7. `/openapi.json` covers every new route.

### S3b
1. A takeover works between two browsers; the old device shows "Scoring moved to another device" within 30 s while online (D4).
2. The old device's pending events are rejected, never merged, and can be exported or discarded from the review screen (D5).
3. A second device pulls matches, events and soft deletes, and its replayed score matches the first device's.
4. The §4 test for takeover with pending events, and the two-browser e2e, pass.
