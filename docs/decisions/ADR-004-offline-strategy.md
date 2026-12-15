# ADR-004: Offline strategy
Status: Accepted (lease claiming amended by ADR-024, 2026-12-15)
Date: 2026-12-15

## Context
Live scoring happens courtside on a tablet, where Wi-Fi is unreliable. A full match must be scorable with no network and sync later without losing or duplicating points. Per ADR-001, a match is an append-only event log. Each match has exactly **one scorer device** writing to it.

## Options considered
- **A. Hand-rolled outbox** (Dexie + idempotent batch endpoint)
- B. Third-party sync engine (PowerSync, Electric + TanStack DB, Zero, …): rejected. These sync table state rather than an event log, add a service to operate, bring licensing/churn risk, and hide the most interesting part of the system.

## Decision: Option A

### Client (web app)
- Every event is written to Dexie first (`match_events` table), with `syncStatus: pending | synced | rejected`.
- Event identity: client-generated **UUIDv7** `id` + per-match monotonically increasing `clientSeq`.
- The UI always renders from the local log (via the scoring engine). It never waits for the network to show a point.
- A sync worker pushes pending events in order, in batches, to `POST /matches/:id/events`.
  - Triggers: app start, `online` event, `visibilitychange` to visible, after each new event (debounced), and a periodic timer while pending events exist.
  - Exponential backoff with jitter. Never drop events on failure.
  - **Do not rely on the Background Sync API** (not available on iPad/Safari).
- Reference data (players, pairs, match setup) is cached locally (TanStack Query persistence + Dexie). Guest players and pairs can be created offline with client-generated UUIDv7 IDs and synced like events.
- Call `navigator.storage.persist()` on first launch. The scorer UI shows a visible **"N points not synced"** indicator.
- Auth expiry while offline must never discard queued events. On 401, pause the sync, prompt for re-auth, then resume.

### Server (API)
- `POST /matches/:id/events` accepts a batch. It is **idempotent**: `UNIQUE(event_id)`, and duplicates are acknowledged as success.
- Events are validated (Zod schema + scorer lease + replay through the scoring engine). Invalid events are rejected with a reason and marked `rejected` client-side for manual review; they are never silently dropped.
- The server assigns the authoritative per-match `seq` and returns acks `{eventId, seq}`.

### Single-writer rule (scorer lease)
- Starting to score a match **claims a scorer lease** (`match_scorer_lease`: matchId, deviceId, userId, claimedAt, epoch).
- Events from a device without the current lease are rejected.
- **Takeover is explicit**: another device can take over (confirmation dialog), which increments `epoch`. The previous device is notified via its SSE stream (ADR-007), stops scoring, and must reconcile any pending events. These are rejected and flagged so a human can decide, never auto-merged.
- Claiming or taking over requires connectivity. Scoring after that does not.
  - **Amended by ADR-024:** the device that creates a match holds its lease, so only a takeover needs connectivity.

## Consequences
- No extra infrastructure; the full sync logic is owned and testable.
- Must be covered by tests: duplicate delivery, out-of-order batches, crash mid-sync, auth expiry mid-queue, and takeover with pending events.
- Reconsider only if several devices need to edit the same data concurrently (not on the roadmap).
