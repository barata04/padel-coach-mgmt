# S8 — Tournaments

> Status: **READY** (2026-12-16). The owner delegated every decision in this spec to Claude on 2026-12-16 ("go for all decisions and specs yourself"). D1–D14 (§5) are recorded as Claude's, made on the owner's behalf, and are open to review. D1 splits the slice: **S8a** (groups and knockout) first, then **S8b** (Americano and Mexicano). S8b changes the scoring engine, so its rules get tests before code (CLAUDE.md).

## 1. Goal
The owner runs a club tournament end to end in the app (the roadmap's "done when"):
- enter the pairs;
- draw the groups;
- score the matches live or record their results;
- watch the standings and the bracket fill in;
- share the whole thing with players and viewers through one link.

Then the social formats: **Americano** and **Mexicano**, where partners rotate and matches are races to a number of points.

Already settled, and not reopened here:
- ADR-001: a match's score comes from its event log. A fixture's result comes from its match, never from a second copy.
- ADR-004 and ADR-024: matches keep their outbox, lease and takeover. Tournament matches are ordinary matches with a fixture link.
- ADR-026: public views use a revocable share id.
- S3 D7 and D8: the owner's players are global; edits are last-write-wins, and deletes are soft.
- S3c: a Tournaments tab arrives in this slice. S5 and S6: live pages and summaries work for tournament matches unchanged.
- Domain model §2: Tournament, TournamentEntry, Group, Round, Fixture.

## 2. Scope
### S8a — Groups and knockout
- **Formats:**
  - `groups_knockout`: round-robin groups, then a knockout from the group standings;
  - `round_robin`: one group;
  - `single_elim`: a knockout only.
- **Data:**
  - `tournaments`: name, format, match format (snapshotted into each match), dates, venue, courts, status (`draft | running | finished`), share id.
  - `tournament_entries`: a pair of players, a seed and an optional label.
  - `tournament_groups`, `tournament_rounds`, `fixtures`:
    - `fixtures` holds the round, the group or bracket slot, the entries or "winner of fixture X" sources, the court, the time and the match id;
    - a fixture can instead have a **result-only** score (D7).
  - All of it syncs like players and matches (S3: push with last-write-wins, then pull), owner only.
- **Draw and schedule (pure functions in `packages/tournaments`, new, with no I/O):**
  - snake seeding into groups;
  - round-robin rounds by the circle method, ordered so no entry plays two rounds in a row where that can be avoided;
  - standard bracket placement (seed 1 against the lowest seed), with byes for the top seeds when the field isn't a power of two;
  - group qualifiers placed so teams from the same group meet as late as possible.
- **Standings** (pure): played, won, lost, sets for and against, games for and against, then the tie-breaks (D4). They are derived from the fixtures' matches and result-only scores, never stored.
- **Screens:**
  - Tournaments tab: a list of tournaments, with live and next fixtures first.
  - Create flow: name and format, match format, the entries (pick players; guests allowed), seeds, then the draw preview with "Redraw" and "Swap".
  - Tournament detail, with three tabs:
    - **Fixtures**: by round, filterable by court, with Start, Score or Result on each;
    - **Groups**: the standings tables;
    - **Bracket**: an SVG bracket that scrolls on a phone and fits on a laptop.
  - Starting a fixture creates its match with the players and format filled in. The match then works like any other: scorer, lease, live view and summary.
- **Public view** `/t/:shareId`: fixtures, standings and bracket, updated live through an SSE stream of tournament changes (D9). Each fixture links to its live page.

### S8b — Americano and Mexicano
- **Formats:** individual entries (4 to 24 players, a multiple of 4), N rounds, M courts.
  - **Americano:** a schedule fixed at the start, built so each player partners every other player once where the numbers allow, and meets every opponent as evenly as possible.
  - **Mexicano:**
    - Round 1 is drawn by level, or at random when levels are missing.
    - Each later round is drawn from the standings: on each court, 1st and 4th play 2nd and 3rd of that group of four.
    - A round is drawn only once the previous round is complete.
- **Scoring engine, a new format kind `points_race`** (D11):
  - `{ kind: "points_race", totalPoints: 16 | 21 | 24 | 32, servesPerTurn: 4 }`;
  - a match is a race to a fixed number of points played (not won); each point counts once for its pair;
  - no games, sets, deuce or tie-breaks;
  - the serve passes every `servesPerTurn` points in the usual A1, B1, A2, B2 rotation;
  - no change of ends;
  - the engine flags the last point and ends the match there.
  - Undo, void, lease and sync work unchanged: it is still a log of `PointPlayed` events.
- **Standings:** total points won, then the points difference, then matches won, then head to head between the tied players (D12).
- **Screens:** the same tournament detail, with a Rounds tab (courts and four players each) and a Leaderboard. The scorer shows "12 – 9 · 21 to play" instead of games and sets.

### Out of scope
- Registration by players, payments, check-in.
- Automatic court and time scheduling beyond round order (D6).
- Several owners or tournament staff accounts (roles stay single-owner, S3 D9).
- Mixed-doubles rules (domain model notes the Star Point receiver rule only).

## 3. Rules details
- **Withdrawals:** an entry can withdraw. Its remaining group matches become walkovers (6–0 6–0 under the tournament's match format; recorded result-only), and its played matches stand. In a knockout, its opponent advances.
- **Changing the draw:** allowed while no fixture has a match or a result. After that, only the court and time of unplayed fixtures can change.
- **Knockout advancement:** a fixture whose match finishes fills the "winner of" slots that point to it. An undo of a match's last point empties them again, until something has been played from them. After that, the undo is refused with a message (the next fixture's match must be deleted first). This is the only case where the app refuses an undo.

## 4. Tests
- **`packages/tournaments`:**
  - property tests: every pair meets once in a round-robin, there are no double bookings in a round, and bracket placement is correct for every field size from 2 to 64;
  - the tie-break order (D4) with fixtures for each step;
  - the Americano partner coverage for 4, 8, 12 and 16 players;
  - Mexicano pairing from given standings.
- **Scoring engine (S8b, first):**
  - `points_race` ends exactly at the total;
  - the serve rotation by turn;
  - undo across the last point reopens the match;
  - every existing format is unaffected (the S1 matrix stays green).
- **Integration (Postgres):** tournament entities sync and pull; last-write-wins on the draw; the public tournament stream sends changes, and revoking its share id ends it.
- **e2e (three viewports):**
  - create an 8-pair groups-and-knockout tournament;
  - score one fixture live and record another as a result;
  - see the standings and the bracket update;
  - share it and watch it in a second browser;
  - S8b: an 8-player Americano with 3 rounds, with one round scored.

## 5. Decisions (Claude, for the owner, 2026-12-16)
| # | Topic | Decision | Alternative not taken |
|---|---|---|---|
| D1 | Slice size | **Split:** S8a (groups, round robin, knockout) and S8b (Americano and Mexicano, with an engine change). | One slice |
| D2 | Where tournaments live | Synced entities like players and matches: created and edited **offline**, pushed and pulled with last-write-wins, owner only. | Online-only tournament admin |
| D3 | Group sizes and qualifiers | Groups of 3 to 6. The top 1 or 2 per group qualify (the owner's choice per tournament), plus the best third places when needed to fill the bracket, compared with the same tie-breaks. | Fixed groups of 4 |
| D4 | Tie-breaks in groups | In order: matches won; head to head (between two tied entries only); set difference; game difference; games won; then a **draw by lot** that the owner records in the app (stored on the group). This is the order club tournaments commonly use; it's stored per tournament so it can change later. | Set or game difference before head to head |
| D5 | Seeding | Manual seeds, prefilled from the pairs' average level (S3c profile) and editable. Groups are filled by snake seeding; brackets use standard placement. | Random draw only |
| D6 | Scheduling | Fixtures get a round order and an optional court and time set by hand. **No automatic court and time planner** in S8. | A scheduler that spreads matches over courts and slots |
| D7 | Results without live scoring | A fixture can hold a **result-only** score (sets and games), marked "result only" in every view, with no point log, so no stats or summary. Starting a match on that fixture later replaces the result. | Generating fake point events to reach the score (would break ADR-001's meaning) |
| D8 | Tab bar | **Five tabs** on phones and tablets: Home, Matches, Tournaments, Players, Profile, and the same entries in the laptop sidebar. | A Tournaments section inside Matches |
| D9 | Public tournament view | One share id for the tournament (ADR-026 pattern) at `/t/:shareId`. Sharing a tournament **shares its matches' live views** too. A tournament SSE stream sends a small "changed" signal and the page refetches the tournament (no replay needed: the tournament isn't an event log). | Share each match separately |
| D10 | Withdrawals | Walkovers for the rest of the group, played matches stand, and the opponent advances in a knockout (§3). | Remove the entry and its results |
| D11 | Americano scoring | A **`points_race` format** in the engine (points played, 4 serves per turn, no change of ends). Common club totals are offered as presets (16, 21, 24, 32); 21 is the default. | Record only the final points, with no live scoring |
| D12 | Americano standings | Total points won, then the points difference, then matches won, then head to head. | Matches won first |
| D13 | Mexicano pairing | **1st and 4th against 2nd and 3rd** within each group of four by the current standings, courts in standings order. Round 1 is by level, or at random without levels. | 1st and 2nd against 3rd and 4th |
| D14 | Odd numbers | Americano and Mexicano need a multiple of 4 players **per round**. With other numbers, players rest in turn (the schedule rotates the rest fairly), and a rested round scores the average of that player's other rounds. | Refuse other numbers |

## 6. Done when
### S8a
1. **A club tournament is run end to end:** 8 or more pairs, groups, then a knockout, with live-scored and result-only fixtures. The standings and bracket are correct throughout, and a champion is shown.
2. Everything works offline on the scoring device and syncs to another device afterwards.
3. The public `/t/:shareId` view updates live, and revoking it ends access.
4. `packages/tournaments` has the property tests in §4, and the e2e flow passes at three viewports.

### S8b
1. An Americano and a Mexicano with 8 players and 3 or more rounds are run end to end, with live scoring of `points_race` matches and a correct leaderboard.
2. The engine change is test-first, the S1 matrix stays green, and branch coverage stays at or above 95 %.

## 7. Decisions made while building S8a (Claude, for the owner, 2026-12-16)
The owner delegated these on 2026-12-16; they are open to review in the pull request.

| # | Topic | Decision |
|---|---|---|
| B1 | Where draws are made | A pure package, `packages/tournaments` (no dependencies, like the scoring engine): snake seeding, round robins by the circle method (each round starts with a match that shares no pair with the last one of the round before), standard bracket order with byes for the top seeds, and qualifier seeds chosen so pairs from one group meet as late as possible (exhaustive for up to 8 groups). Property tests cover every field from 2 to 64. |
| B2 | One document per tournament | §2 listed five tables. A tournament is stored as **one row with its draw as JSON** (entries, groups, fixtures and "winner of fixture X" sources), synced whole with last-write-wins like players (D2). A draw is small, always edited as a whole by one owner, and read whole by every screen; five tables would need a multi-table sync protocol for no gain. The contracts check the JSON against the package's `Draw` type. |
| B3 | Linking matches | A match carries `tournamentId` and `fixtureId`, set when the fixture is started and never changed (no foreign key, since a device may sync the match before the tournament). The fixture's result is always read from its match (ADR-001). |
| B4 | Results are derived | Knockout sides, standings, qualifiers, best of the next place and the champion are computed when read, from match outcomes and result-only scores. Nothing derived is stored, so an undo or a late sync can never leave a stale bracket. |
| B5 | Locking a result | A fixture's result can't change once a fixture it feeds has a match or a result (§3). On the device, undo of such a match is refused with a notice, and its result-only score can't be edited or cleared. |
| B6 | Walkovers | A withdrawn pair loses its unplayed fixtures 6-0 6-0 (D10). The score counts in standings, like a played match; played matches stand. |
| B7 | Lots | The owner records a draw by lot for a group only when two pairs are tied on every other tie-break, by ordering them in a dialog. It is stored on the group (D4). Without one, the seeds decide. |
| B8 | Public stream | D9 said the stream sends a small "changed" signal and the page refetches. It sends **the whole public view** instead (a few kB), debounced to one per second, so a change needs no extra request. A tournament's stream listens to `tournament_changes` (sent with every save and with each new fixture match) and to its matches' events. Turning sharing off sends `ended`. A new match of a shared tournament is shared in the same transaction. |
| B9 | Changing the draw | Redraw and Swap are offered in the preview before the tournament is created. After that, only the court, the time, results and withdrawals change, which is narrower than §3 allows. Delete is offered while nothing has been played. |
| B10 | Tournament list | The tab lists tournaments, most recently changed first, with format, pairs and venue; live fixtures are on each tournament's Fixtures tab and on the public page's "Live now" links, rather than first in the list. |
| B11 | Rate limit and client key | The public tournament stream counts against the same live stream limits as match streams (S5 D7), with S7's client-address header. |

## 8. Decisions made while building S8b (Claude, for the owner, 2026-12-16)
The owner delegated these on 2026-12-16; they are open to review in the pull request.

| # | Topic | Decision |
|---|---|---|
| C1 | How a race is a format | D11 sketched a format `kind: "points_race"`. The engine has an **optional `race: { totalPoints, servesPerTurn }`** on `MatchFormat` instead, so every reader of `bestOf` and sets still compiles and existing formats are unchanged. With `race`, the other fields are ignored. `raceFormat(total)` builds one; races are not presets of the match form, because they belong to Americano and Mexicano rounds. Totals are validated as 1–99 (16, 21, 24 and 32 are offered), serves per turn as 1–8. |
| C2 | End of a race | The match ends when `totalPoints` points have been played. The pair with more points wins; with an even total it can end **level**, finished with no winner and no `MatchWon`. The last-point flag (`isMatchPoint`) marks the pairs who would win with the next point. Undo across the last point reopens the match, and retirement ends a race like any match. |
| C3 | Race score and scorer | The running score is kept as the single set's games, with no game score. The scorer shows each pair's points and "12 – 9 · 21 to play" in place of the set line; the live bar, sidebar and home card show the points. |
| C4 | Americano schedule | For 4 and 8 players, an exact schedule found by a bounded search: everyone partners everyone once and faces everyone exactly twice over n − 1 rounds. For 12 to 24 players, which that search can't solve quickly, partners follow the circle method (everyone once over n − 1 rounds), and a beam search across rounds spreads opponents (in tests, at most 4 meetings and at least 90 % of pairs met). Rounds beyond n − 1 repeat the cycle. |
| C5 | Other numbers (D14) | §2's "a multiple of 4" is relaxed by D14. 4 to 24 players are accepted. Each round rests the players who have rested least, in turn, and pairs the rest with their least-used partners. On the leaderboard, a rested round adds the player's average points scored and conceded. |
| C6 | Mexicano rounds | Round 1 is by level when every player has one, or at random (Redraw draws again) otherwise. The owner draws each later round with a button once the last round is complete; the lowest-ranked players who have rested least sit out. **A round's results lock once the next round is drawn**, because they decided its pairs; an Americano's results never lock. |
| C7 | Leaderboard ties (D12) | Head to head separates exactly two tied players, by their points difference in matches against each other, as D4 does for groups. Further ties keep the order the players were entered. A level race counts as neither a win nor a loss. The winner is shown as "Winner: name" once the last planned round is complete. |
| C8 | Social draws | An Americano or Mexicano draw has no entries. It has `social: { players, rounds }`, and fixtures of stage `round` whose sides are `{ kind: "pair", players }`, ids `r{round}-c{court}`. Withdrawals are not offered for these formats. |
| C9 | Result-only races | One score per match, which must add up to the total; a tie is allowed. |
| C10 | Public page | As with pairs (D9), no player ids reach the public page: each player gets an alias for the view (`p1`, `p2`…), the rounds' pairs use the aliases, and a `players` map gives their names. Levels are left out. |

