# S1 — Scoring engine (`@padel-coach-mgmt/scoring-engine`)

> Status: **READY** (2026-12-15). Rules confirmed against the FIP Rules of Padel (2026 edition) and by the owner. Claude Code may implement this slice.
> Amended 2026-12-15 for S2: `ServerChosen`, `serverChoiceDue`, and undo of corrections (§10, decisions 12–15).

## 1. Goal
A pure, deterministic, dependency-free TypeScript module that turns a match format plus an ordered list of events into the full match state, point-by-point records and milestones. It runs identically in the browser (offline scorer) and on the server (validation, analytics) (ADR-001, ADR-002).

## 2. Design rules
- **Pure functions only.** No I/O, no `Date.now()`, no randomness, no globals. Timestamps come from events.
- **Zero runtime dependencies.** Types live here; Zod schemas for the same shapes live in `packages/contracts`.
- **Immutable state.** `apply` never mutates its input.
- **Never throws for domain errors.** It returns a `Result` (`{ ok: true, ... } | { ok: false, error }`). Throwing is reserved for programmer errors (impossible states).
- `replay(format, events)` **must equal** folding `apply` over the same events. This is a property test.

## 3. Public API (target shape; names can change in review)

```ts
type Team = 'A' | 'B';
type PlayerRef = 'A1' | 'A2' | 'B1' | 'B2';     // slots; real player IDs are mapped outside the engine
type DeuceMode = 'advantage' | 'golden_point' | 'star_point';

interface MatchFormat {
  bestOf: 1 | 3 | 5;
  gamesPerSet: number;               // 6 standard, 4 short sets
  tieBreakAt: number | null;         // games each, e.g. 6 → tiebreak at 6-6; null = advantage set
  tieBreakPoints: number;            // 7
  deuceMode: DeuceMode;
  finalSet:
    | { kind: 'standard' }                    // same as other sets
    | { kind: 'advantage_set' }               // no tiebreak: win by 2 games (FIP Rule 1.4 option 1)
    | { kind: 'match_tiebreak'; points: number }; // 7 (FIP alt. 1b) or 10 "super tiebreak" (FIP alt. 1c), win by 2
}

type MatchEvent =
  | { type: 'MatchStarted'; id: string; firstServer: PlayerRef; serveOrder: [PlayerRef, PlayerRef, PlayerRef, PlayerRef]; startSide: { A: 'left' | 'right' } }
  | { type: 'PointPlayed'; id: string; winner: Team; detail?: PointDetail }
  | { type: 'PointVoided'; id: string; targetEventId: string }   // undo: target is a PointPlayed, ServerChosen, ServeOrderChanged or SidesCorrected
  | { type: 'ServerChosen'; id: string; player: PlayerRef }      // which player of the pair due to serve serves now (§4.4)
  | { type: 'ServeOrderChanged'; id: string; serveOrder: [PlayerRef, PlayerRef, PlayerRef, PlayerRef] } // only valid before the first point of a set
  | { type: 'SidesCorrected'; id: string; sides: { A: 'left' | 'right' } }   // FIP Rule 5.3: fix a missed change of ends; score unaffected
  | { type: 'MatchEnded'; id: string; reason: 'retired' | 'walkover' | 'abandoned' | 'time_limit'; winner?: Team };

interface PointDetail {           // optional L2/L3 data; the engine passes it through untouched
  outcome?: 'winner' | 'unforced_error' | 'forced_error' | 'double_fault' | 'ace';
  byPlayer?: PlayerRef;
  shotType?: string;
  zone?: string;
  receiver?: PlayerRef;           // who actually received; set via the decisive-point picker, absent = unknown
}

function initialState(format: MatchFormat): MatchState;
function apply(state: MatchState, event: MatchEvent): Result<{ state: MatchState; milestones: Milestone[]; point?: PointRecord }>;
function replay(format: MatchFormat, events: MatchEvent[]): Result<{ state: MatchState; milestones: Milestone[]; points: PointRecord[] }>;
function effectiveEvents(events: MatchEvent[]): MatchEvent[];   // strips voided events and the void markers
```

`MatchState` exposes at least: `sets[]` (games per team + tiebreak points, if any), current game (`pointsA`, `pointsB`, `display` like `"40"`/`"AD"`), `isTieBreak`, `isMatchTieBreak`, `deuceCount`, `server`, `serveOrder`, sides, `status` (`not_started | in_progress | finished`), `winner?`, `serverChoiceDue` (§4.4), and **pre-point flags** for the *next* point: `isGamePoint`, `isBreakPoint`, `isSetPoint`, `isMatchPoint`, `isDecisivePoint` (golden/star), each attributed to the team that can win it.

`PointRecord` (one per effective point; the input for analytics): event id, index, set/game/point indices, server, receiver (if known), score before, winner, pre-point flags, `detail` passed through.

`Milestone`: `GameWon {team, held | broken}`, `SetWon`, `TieBreakStarted`, `MatchTieBreakStarted`, `DecisivePointPlayed`, `MatchWon`, `SidesChanged`.

## 4. Rules to implement

### 4.1 Game
- Points: 0, 15, 30, 40.
- **Advantage:** at 40-40, a team needs two consecutive points. Display: `40-40`, `AD-40`, `40-AD`.
- **Golden point:** at the first 40-40, the next point wins the game.
- **Star Point (FIP 2026):** advantages are played at most twice. Count each time the score is level at 40-40 or beyond (`deuceCount`):
  - deuceCount 1 → advantage play; if the side with advantage wins, game; if not, back to deuce.
  - deuceCount 2 → advantage play again, same as above.
  - deuceCount 3 → **Star Point**: one decisive point wins the game.
- For decisive points (golden and star), the receiving pair chooses the side (FIP Rule 1.1). The engine accepts `detail.receiver` and records it in the `PointRecord` (absent = `unknown`); it does not enforce the choice. *UI note for S2: on a decisive point, show a one-tap picker with the receiving pair's two players and **nothing pre-selected**, because the receiving pair chooses (decision 15); skipping is allowed.*
- The mixed-doubles rule (receiver same sex as server on decisive points) is **not** modelled.

### 4.2 Set
- Won by the first team to reach `gamesPerSet` with a lead of 2 games.
- If games reach `tieBreakAt`-`tieBreakAt`, play a tiebreak; its winner takes the set `tieBreakAt+1`–`tieBreakAt`.
- `tieBreakAt: null` → advantage set (play on until a 2-game lead).

### 4.3 Tiebreak and match tiebreak
- Tiebreak to `tieBreakPoints` (7), win by 2. A match tiebreak to `finalSet.points` (7 or 10), win by 2, replaces the deciding set when `finalSet.kind === 'match_tiebreak'`.
- `finalSet.kind === 'advantage_set'`: the deciding set has no tiebreak (play on until a 2-game lead).
- Serving: the player due to serve next serves point 1 (once); the opposing pair then serves the next two points, and serving alternates in pairs of points following the set's order.
- Sides change every 6 points of a tiebreak (sum of points is a multiple of 6).
- After a tiebreak, the **pair that did not serve first in the tiebreak** serves the first game of the next set (FIP). Which player of that pair serves first is chosen with `ServerChosen` (§4.4); default = next in that pair's rotation.
- A match tiebreak is recorded as a set with `matchTieBreak: { A: n, B: m }`.

### 4.4 Serve rotation
- `serveOrder` alternates teams: e.g. `[A1, B1, A2, B2]`. The server advances one slot per game.
- `ServeOrderChanged` is only valid before the first point of a set (pairs may change who serves first at the start of a set).
- **Server choice windows** (decision 12): before the first point of **game 1 and game 2 of every set**, and before **points 1 and 2 of a match tiebreak**. A regular set's tiebreak has no window.
- `ServerChosen { player }` is valid only while a window is open (else `SERVER_CHOICE_CLOSED`), and `player` must belong to the pair due to serve now (else `WRONG_PAIR_TO_SERVE`). It swaps that pair's two players in the rotation, so the pair order never changes. Choosing again in the same window replaces the earlier choice.
- `MatchStarted.firstServer` is the choice for the first window of the match. Until the other pair's choice, its order in `serveOrder` is a placeholder.
- `serverChoiceDue: Team | null` is the pair whose server still has to be chosen in the open window, or `null` (no window, already chosen, or covered by `MatchStarted`). The engine does **not** reject points while a choice is due: the UI enforces it (decision 13), so logs without choices stay valid.

### 4.5 Sides
- Change ends after the 1st game of each set and then after every two games (when the set's total game count is odd).
- FIP Rule 5.1: change after the 1st, 3rd and every odd game **within a set** (the count restarts each set). So a set ending on an odd total (6-3, 7-5, 7-6 where the tiebreak counts as game 13) ends with a change, and the next set changes again after its game 1. A set ending on an even total (6-4) has no change at the end.
- `SidesCorrected` (FIP Rule 5.3) overrides the current sides without changing the score; subsequent changes continue from the corrected sides.

### 4.6 Match
- Won by the first team to win `ceil(bestOf/2)` sets.
- `MatchEnded` with `retired | walkover | abandoned | time_limit` ends the match immediately. `winner` is required for retired/walkover; optional for `time_limit` (deciding a timed match is a league/tournament rule, S8). The score is kept as it stood.
- Any event other than `PointVoided` after the match is finished → error `MATCH_FINISHED`. Voiding the last point of a finished match reopens it (undo of a match point).

### 4.7 Void / undo
- `PointVoided` removes its target from the effective log. Targets may be `PointPlayed`, `ServerChosen`, `ServeOrderChanged` or `SidesCorrected` (decision 14); voiding `MatchStarted`, `MatchEnded` or a void → `INVALID_VOID_TARGET`. Voiding a void is not allowed (re-score the point instead). The UI's undo = void the latest effective event of those four types.
- State is always recomputed with `replay` over `effectiveEvents`. There is no incremental "un-apply".

## 5. Errors (`Result.error.code`)
`MATCH_NOT_STARTED`, `MATCH_ALREADY_STARTED`, `MATCH_FINISHED`, `UNKNOWN_VOID_TARGET`, `TARGET_ALREADY_VOIDED`, `INVALID_VOID_TARGET` (target is not a point or a correction), `SERVE_ORDER_CHANGE_MID_SET`, `INVALID_SERVE_ORDER` (teams don't alternate / duplicates / wrong pair serves first), `WINNER_REQUIRED`, `DUPLICATE_EVENT_ID` (an event id is reused, including the id of a voided event), `SERVER_CHOICE_CLOSED` (`ServerChosen` outside a window), `WRONG_PAIR_TO_SERVE` (`ServerChosen` names a player of the pair not due to serve).

## 6. Test matrix (minimum)

Example-based tests, one `describe` per area:

| Area | Cases |
|---|---|
| Game, advantage | love game; 40-30 hold; deuce → AD → game; deuce → AD → deuce (×5) → game; display strings |
| Game, golden point | first 40-40 → next point wins for each team; `isDecisivePoint` flag set; no AD display ever |
| Game, star point | win at 1st AD; lose AD → deuce 2 → win at 2nd AD; deuce 3 → star point won by server; by receiver; `deuceCount` values; display; flag |
| Set | 6-0; 6-4; 7-5; 5-5 → 7-5; 6-6 → tiebreak → 7-6; advantage set (tieBreakAt null) 8-6; mini sets (4 games, tiebreak at 4-4) |
| Tiebreak | 7-0; 7-5; 6-6 → 8-6; 12-10; serve pattern 1-2-2-2…; side change at 6 and 12; next set first server |
| Final set variants | match tiebreak to 10: 10-8, 9-9 → 11-9; match tiebreak to 7: 7-5, 6-6 → 8-6; advantage final set 6-6 → 8-6 (no tiebreak); standard final set with tiebreak |
| Serve | rotation across games and sets; `ServeOrderChanged` valid at set start, rejected mid-set; invalid orders rejected |
| Server choice | game 1 and game 2 windows in each set, after a tiebreak and in a match tiebreak (points 1 and 2); closed window rejected; wrong pair rejected; choosing twice in a window; `serverChoiceDue` through a full match; undo of a choice, then of the point before it |
| Sides | after game 1, 3, 5…; set ends 6-4 (even, no change) vs 6-3 (odd, change); tiebreak set; `SidesCorrected` mid-set keeps score and later changes follow from the corrected sides |
| Match | best of 1 / 3 / 5; straight sets; three sets; retirement; walkover; time limit with and without a winner; events after end rejected |
| Void | undo a normal point; undo a game-winning point (game reopens); undo a set point; undo a match point (match reopens); void unknown target; double void |
| Pressure flags | break point (receiver can win game); set point; match point; double flags (set & match point); decisive point; flags at deuce in each deuce mode |
| Milestones | held vs broken; TieBreakStarted; MatchTieBreakStarted; DecisivePointPlayed; SidesChanged; MatchWon emitted exactly once |
| Presets | each preset in §8 produces a valid `MatchFormat` and a full simulated match completes |
| Golden fixtures | *Follow-up, not blocking S1:* real matches transcribed point by point by the owner (one with a super tiebreak, one with Star Points) → final score and point count match |

Property-based tests (fast-check), with arbitrary valid formats and random point-winner sequences:
1. `replay(events)` equals the fold of `apply` over the same events.
2. Determinism: same input → deep-equal output.
3. A match never has more than `bestOf` sets; a finished match has exactly one winner and a `MatchWon` milestone exactly once.
4. Game/set invariants: no set ends without the required margin or a tiebreak; a game never ends without the required margin, except on a decisive point.
5. Void round-trip: appending `PointPlayed` then voiding it yields the same state as before.
6. Points per game ≥ 4; with golden point, at most 7; with star point, at most 11.
7. The server always alternates teams between consecutive games.

Coverage gate: **≥ 95% branches** for this package in CI.

## 7. Performance
- `replay` of a 5-set match (~400 points) < 5 ms on a mid-range tablet. Add a micro-benchmark (Vitest bench), not a CI gate.

## 8. Format presets (exported constants)

| Preset id | bestOf | gamesPerSet | tieBreakAt | deuceMode | finalSet |
|---|---|---|---|---|---|
| `FIP_PRO_2026` | 3 | 6 | 6 | `star_point` | standard |
| `CLUB_STANDARD` | 3 | 6 | 6 | `golden_point` | match tiebreak 10 |
| `MINI_SETS` | 3 | 4 | 4 | `golden_point` | match tiebreak 10 |
| `SINGLE_SET` | 1 | 6 | 6 | `golden_point` | — |

The UI (S2) shows these presets plus "Custom". Presets are plain data; adding one never requires engine changes.

## 9. Out of scope for S1
- Americano/Mexicano scoring and timed-match winner rules (tournament/league slice S8).
- Statistics aggregation (analytics module, S6). The engine only emits `PointRecord`s.
- Mapping player IDs to slots, persistence, UI.
- Mixed-doubles receiver rule.

## 10. Decisions log (owner, 2026-12-15)
1. Star Point on the 3rd deuce (max two advantages): confirmed (FIP Rule 1.1).
2. Decisive-point receiver: optional one-tap picker; absent = unknown. *Amended by decision 15: nothing pre-selected.*
3. After a tiebreak, the pair that did not serve first in it serves the next set: confirmed (FIP).
4. Ends change on odd games within a set, count restarts per set; `SidesCorrected` event added (FIP Rules 5.1, 5.3).
5. Formats: all FIP final-set variants supported via config; presets as in §8.
6. Match tiebreak length configurable (7 or 10).
7. Timed matches: `time_limit` end reason only; the winner rule belongs to S8.
8. `ServeOrderChanged` may only reorder players **within** pairs: the pair serving a set's first game is fixed by the rotation (or by decision 3 after a tiebreak). An order whose first server is on the other pair → `INVALID_SERVE_ORDER`.
9. Any point may be voided, not only the latest, as long as the remaining effective log still replays. If it doesn't (e.g. a later `ServeOrderChanged` becomes mid-set, or later points fall after the match end), the void is rejected with the underlying error code.
10. `MatchEnded` before `MatchStarted` is accepted only for `walkover` (winner required) and `abandoned`; `retired` and `time_limit` → `MATCH_NOT_STARTED`.
11. New error code `DUPLICATE_EVENT_ID` (§5).
12. *(2026-12-15, for S2)* The other pair's server is only known after the first game of each set, so the server is chosen at the start of **game 1 and game 2 of every set**, and before **points 1 and 2 of a match tiebreak**, through a new `ServerChosen` event (§4.4).
13. *(2026-12-15, for S2)* The choice is **always required** in the UI, in every set (no pre-selection). The engine exposes `serverChoiceDue` and does not enforce it.
14. *(2026-12-15, for S2)* Undo also cancels corrections: `PointVoided` may target `ServerChosen`, `ServeOrderChanged` and `SidesCorrected`, so undoing past a choice is never blocked.
15. *(2026-12-15, for S2)* On a decisive point the receiving pair chooses who receives, so the picker pre-selects nobody. Player court positions are not needed.

### Implementation interpretations (Claude, 2026-12-15, for owner review)
- **Flags** are lists of teams (`readonly Team[]`): empty, one team, or both. At a golden or Star Point both teams have game point. `isDecisivePoint` is a boolean.
- **Tiebreaks** emit no `GameWon` and have no break points. Game point in a tiebreak = the team that would win it; set and match points apply as usual.
- **Rotation across sets** continues one slot per game, with a tiebreak counting as one game. This yields decision 3 without a special case. `MatchStarted.firstServer` picks the starting slot in `serveOrder`; after `ServeOrderChanged`, `serveOrder[0]` serves the set's first game.
- **Sides** are `{ A: 'left' | 'right' }`, with B on the other end. No change of ends after the match-winning game. A tiebreak that ends exactly on a multiple of 6 points changes ends once (the set-end change), not twice.
- **Voids:** `apply(PointVoided)` returns the recomputed state and no milestones. `replay` returns the milestones and point records of the **effective** log only, so an undone match point never leaves a second `MatchWon`.
- **`MatchEnded`** with a winner emits `MatchWon { team, reason }`. Without one (abandoned, or time_limit without a winner), the match is finished with no winner and no `MatchWon`.
- **`PointRecord.receiver`** is `detail.receiver ?? null`. `detail` is passed through untouched and not validated.
- **An invalid `MatchFormat`** makes `initialState` throw (programmer error: formats are validated with Zod before they reach the engine). A match tiebreak must be to 7 or 10 points.
- **Zod schemas** for these shapes in `packages/contracts` were deferred to S3, when sync first needs them. *Update 2026-12-15:* S2 decision D7 (JSON import) brings them forward to S2.

### Follow-up from S2 decisions (owner, 2026-12-15)
- **`PointAnnotated { targetEventId, detail }`** (S2 D2) is the accepted direction for adding point details after the tap. It is **not** part of S1: the engine change, its rules (repeated annotations, annotating a voided point) and its tests come with S6.
