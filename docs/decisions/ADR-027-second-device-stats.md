# ADR-027: Recording statistics from a second device
Status: Accepted (owner, 2026-12-17)
Date: 2026-12-17

## Context
ADR-004 makes each match a **single-writer log**: one device holds the scorer lease, its events reach the server in order, and events from any other device are rejected. ADR-024 gives the lease to the device that creates the match. Point detail (L2 outcomes, L3 shots and zones) is written into the same log as `PointAnnotated` events that point at a `PointPlayed` by id, and the latest annotation for a point wins (S6 D1, S9 B3).

At a venue it's common that **one person scores and another records statistics** (S10 U5). Recording L3 detail while also scoring is about 5 extra taps per point (S9 B5), too much for an umpire. Today the only options are to tag after the match (tag mode, S9a) or to hand the device over with a takeover, which stops the first device from scoring.

Any solution must keep what ADR-004 protects: a scorer never waits for the network, events are never dropped or merged silently, and the score is always a replay of an ordered log.

## Options considered
- **A. Second writer in the same log.** The server accepts `PointAnnotated` (only that type) from a second device without the lease and assigns it a `seq` in the same log.
  - Simple model, one log.
  - But the two devices' events interleave on the server in an order neither device saw. The scorer's local log no longer matches the server's until it pulls, and the S3 rejected-events review would have to tell a real conflict from a tag that arrived "late".
  - A tag for a point the scorer has just undone is rejected by the engine, so the stats taker's offline tags can be rejected in bulk.
  - It weakens the single-writer guarantee for every match.
- **B. A second log per match, with its own single writer.** Each match can have one **stats log**, held by a **stats lease** (same rules as the scorer lease: one device, an epoch, an explicit takeover). It carries only `PointAnnotated` and its voids.
  - Each log keeps ADR-004's single-writer, in-order, never-merged rules on its own.
  - Derivation reads both: the scorer's log gives the score, and tags come from both logs with a fixed precedence (S10 D12).
  - A tag for a point the scorer later voids is **kept and ignored** in derivation rather than rejected, so it reappears if the void is undone. The stats taker sees the point marked "undone by the scorer".
  - The stats taker's device needs the scorer's points to know what to tag. It follows the match through the owner's stream (ADR-007, S5) and keeps tagging offline from what it has.
- **C. The scorer's device relays the tags.** The stats taker sends tags to the server, which forwards them to the scorer's device, which appends them to its own log as the single writer.
  - The log stays single-writer.
  - But tags reach the log only while the scorer is online and running the app, so tags can wait indefinitely or be lost if the scorer's device is wiped.
  - It needs a new downstream channel to one device, and the scorer's device becomes a dependency for statistics.
- **D. No second device.** Keep tagging after the match (S9a tag mode) or at the scorer.
  - No change.
  - But it doesn't serve U5.

## Decision: Option B (owner, 2026-12-17)
- The match gets an optional **stats log** with a **stats lease**:
  - claimed explicitly from the second device ("Take stats for this match"), online;
  - a takeover to another stats device follows ADR-004;
  - the scorer lease is unchanged.
- Events in the stats log are validated with Zod and the stats lease. They're also checked against the scorer's log for **referential validity**: the target point exists in the scorer's log, or the tag is held until it does, up to a limit.
- Derivation, on the device and the server, takes the score from the scorer's log and annotations from both logs. Precedence is per S10 D12, and tags whose point is voided are ignored.
- The SSE stream (ADR-007) carries both logs. Each stream keeps its own `seq` and `Last-Event-ID`, so replay stays gap-free per log.
- Pending stats events behave like scorer events: rejected events go to the review screen and are never merged.

## Consequences
- **Engine:** `replay` stays as it is. A new pure function in the scoring engine or analytics merges annotations from a second log into the point records, with tests first (CLAUDE.md). The rules:
  - precedence between the two logs;
  - tags on voided points are ignored;
  - the result is the same whatever order the two logs arrive in.
- **DB:**
  - `match_events` gains a `log` column (`score` or `stats`), with `seq` unique per match and log;
  - a stats lease row per match;
  - migration via `drizzle-kit generate`.
- **API:** `POST /matches/:id/events` takes the log in the batch. The lease checks and errors (`LEASE_LOST`, `STALE_EPOCH`) apply per log. A stats batch with any event type other than annotations and their voids is rejected.
- **Web:** a "Take stats" mode that follows the scorer's points live and reuses the L2 strip, L3 picker and tag mode. The scorer sees "Stats by another device".
- **Tests:** both devices offline then online in either order; the scorer undoes a tagged point; a stats takeover with pending tags; two API instances.
- **Unchanged:** ADR-004's rules for scoring, ADR-024's lease at creation, and ADR-008's single owner (the stats taker signs in as the owner until roles exist, S10 D11).

## Related decisions (owner, 2026-12-17)
- S10 D11: the stats taker is the owner's account on a second device; no stats link without an account.
- S10 D12: the stats taker's tags win for the points it tagged; the scorer's tags fill the rest.
