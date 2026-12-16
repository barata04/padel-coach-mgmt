# 01 — Domain Model

> Status: **DRAFT v0.1**. Core principle (section 1) Accepted as ADR-001; names and fields are still up for discussion.

## 1. Core principle: the point log is the source of truth

A match is an **append-only log of events** (mostly `PointPlayed`). The score, the server, sides and all statistics are **derived** by replaying the log through a pure scoring function.

Why:
- Undo is just "remove/void the last event".
- Offline sync is easy: events have client-generated IDs (UUIDv7) and a sequence number. Merging means appending, not reconciling state.
- Analytics read the same log the scorer writes. No duplicate truth.
- The scoring engine is a pure function → trivially unit-testable and can run on both client and server.

```
score = events.reduce(applyEvent, initialState(matchFormat))
```

## 2. Entities

### Player
`id, displayName, fullName?, dominantHand (L/R), preferredSide (drive|reves|both), level?, club?, photoUrl?, isGuest, createdAt`

Since S3c (D2), all optional: `level` is 1.0–7.0 in steps of 0.5; `preferredSide` `drive` = right side, `reves` = left side; `photoUrl` is not built yet.

### Pair (Team)
`id, playerA, playerB, name?`. Uniqueness on the unordered pair of players. Stats are tracked per player **and** per pair.

### MatchFormat (value object, snapshotted into every match)
```
sets: bestOf 1 | 3 | 5
gamesPerSet: 6 | 4 (short sets) | custom
tieBreakAt: 6-6 | 4-4 | none
tieBreakPoints: 7
deuceMode: advantage | golden_point | star_point
(presets: FIP_PRO_2026, CLUB_STANDARD, MINI_SETS, SINGLE_SET; see specs/S1)
finalSet: standard | advantage_set | match_tiebreak(7|10)
```

### Match
`id, format, pairA, pairB, context (friendly | league | tournament), tournamentId?, roundRef?, venue?, court?, scheduledAt, startedAt, endedAt, status (scheduled | live | finished | abandoned), captureLevel (L1|L2|L3), initialServer, initialSides`

### MatchEvent (append-only)
```
id (uuidv7), matchId, seq, type, payload, createdAt, deviceId, voided (bool)
```
Event types (initial set):
- `MatchStarted { servingPlayerId, sides }`
- `PointPlayed { winner: A|B, outcome?: winner|unforced_error|forced_error|double_fault|ace, byPlayerId?, shotType?, zone?, rallyLength? }`
- `PointVoided { targetEventId }` (undo)
- `PointAnnotated { targetEventId, outcome, byPlayer? }`: L2 detail added after the point, never changing the score; the latest one wins (S6 D1)
- `ServeOrderChanged` (set start only) / `SidesCorrected` (FIP Rule 5.3): manual corrections
- `Timeout`, `Injury`, `Note { text }`
- `MatchEnded { reason: retired | walkover | abandoned | time_limit }` (a normal finish is derived by the engine, not an event)

### Tournament
`id, name, format (groups_knockout | round_robin | single_elim | americano | mexicano), matchFormat, dates, venue, status`
- `TournamentEntry` (pair or individual player for Americano/Mexicano)
- `Group`, `Round`, `Fixture`, which links to a Match.
- Americano/Mexicano: rotating partners, scored by total points rather than sets, so a separate scoring mode is needed.

## 3. Scoring engine rules (must be covered by tests)

- Standard game: 15 / 30 / 40 / game.
- Deuce modes:
  - **Advantage:** unlimited advantages.
  - **Golden point:** at the first 40-40, the next point wins; the receiving pair chooses the side.
  - **Star Point (FIP 2026):** advantage up to two times; if the score returns to deuce a third time, one decisive point is played. The receiving pair chooses the side, players can't swap positions and in mixed doubles the receiver must be the same sex as the server.
- Tie-break to 7 (win by 2) at 6-6; serve rotation 1-2-2-…; sides change every 6 points.
- Super tie-break to 10 (win by 2) replacing the deciding set.
- Side changes after odd games of each set (1, 3, 5…), plus the tie-break rule.
- Serve rotation across 4 players: A1 → B1 → A2 → B2 (order set at start, adjustable per set).

## 4. Derived state (output of the engine)

`sets[], currentGame {pointsA, pointsB, display}, server, receiver, sides, isTieBreak, isDeciding, isGamePoint/SetPoint/MatchPoint/BreakPoint, deuceCount, winner?`

## 5. Milestones (trigger analytics)

The engine emits milestone signals when replaying the log: `GameEnded`, `SetEnded`, `TieBreakStarted`, `MatchEnded`, plus the "pressure moment" flags (break point, Star/Golden point, set point, match point). Analytics jobs subscribe to these.

## 6. Open questions

- Q1: Do we track the receiver individually (needed for return stats), or derive it from the serve side?
- Q2: Are players global (shared across all my matches) or per-club? (Leaning towards global.)
- Q3: Guest players: quick-create with just a name, merge later?
- Q4: For L3, which shot taxonomy? (Proposal in a later doc; your coaching vocabulary should drive it.)
