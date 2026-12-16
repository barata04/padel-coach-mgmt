# 01 — Domain Model

> Status: **v0.2** (2026-12-16). Core principle (section 1) Accepted as ADR-001. The open questions in §6 were answered by slice decisions (S3 D7, S9 D2, D3 and D11); the S9 answers were made by Claude on the owner's behalf (delegated 2026-12-16). Fields keep evolving with each slice's spec.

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
`id, displayName, fullName?, dominantHand (L/R), preferredSide (drive|reves|both), level?, club?, photoUrl?, isGuest, mergedInto?, createdAt`

`mergedInto` is a merge alias (S9 D11): the player counts as that one in every derived view, and is left out of the players list. Matches and events keep the original id, so removing the alias unmerges.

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
race?: { totalPoints 1–99 (16 | 21 | 24 | 32 offered), servesPerTurn }  (S8 D11, C1: a points race; the rest is ignored)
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
- `Group`, `Round`, `Fixture`, which links to a Match. Stored together as the tournament's draw, one synced document (S8 B2); a match names its `tournamentId` and `fixtureId`.
- Americano/Mexicano: rotating partners, scored by total points rather than sets: matches are points races (`MatchFormat.race`). The draw holds the players and planned rounds (`social`), and each round's fixtures name their two pairs of players directly (S8 C1–C10).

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

## 6. Answered questions

- Q1, the receiver: **derived** from each pair's positions (`PositionsSet { team, drive, reves }`, at the start and at set starts) and the point number in the game. The explicit receiver on a decisive point still wins. See S9 D2.
- Q2, global or per-club players: **global** to the owner's account. See S3 D7 (owner, 2026-12-15).
- Q3, guests: quick-created with a name and the guest flag (S3 D7); **merged later through aliases**, never by editing events. See S9 D11.
- Q4, the L3 shot taxonomy: a **versioned list (v1)** by family, with stable codes and PT and EN labels; the owner's coaching vocabulary can revise it in a later version. Zones: six per half, where the shot was hit from. See S9 D3 and D4.

Later additions from slice specs:
- `PointAnnotated` (S6 D1), `PositionsSet` (S9 D2).
- A `points_race` match format for Americano and Mexicano (S8 D11).
- `Match.shareId` (ADR-026); `Tournament.shareId` (S8 D9); `Player.aliasOf` (S9 D11).
