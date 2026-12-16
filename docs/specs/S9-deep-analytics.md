# S9 — Deep analytics & coach mode

> Status: **READY** (2026-12-16). The owner delegated every decision in this spec to Claude on 2026-12-16 ("go for all decisions and specs yourself"). D1–D13 (§5) are recorded as Claude's, made on the owner's behalf, and are open to review. They answer domain model Q1 (the receiver) and Q4 (shot types). D1 splits the slice: **S9a** (coach mode in one match) first, then **S9b** (across matches). Both change the scoring engine or its events, so those rules get tests before code (CLAUDE.md).

## 1. Goal
A coach can record **how** each point was played (L3: the shot that ended it, and where it was hit from), and see it per match: shot mix, heatmaps on a court diagram, and serve and return stats per player. Across matches, every player and pair gets a page with trends, partners and head to head. These are the Player detail, Teams and Team detail boards from the S3c design.

Already settled, and not reopened here:
- ADR-001: everything is derived from the event log.
- ADR-015: Recharts for charts; **custom SVG** for court diagrams.
- S6 D1: point detail is added by `PointAnnotated`, and the latest one wins. S6 D3: the pure `packages/analytics` serves the device and the server.
- S3 D7 / domain model Q2: players are global to the owner. S3 D7: guests keep their flag (Q3, merging, is decided here as D11).
- Vision §4: L3 is about 4–5 taps per point, or tagged after the match.

## 2. Scope
### S9a — Coach mode in a match
- **Positions and the receiver (D2):**
  - A new event, `PositionsSet { team, drive: PlayerRef, reves: PlayerRef }`, recorded at the start from the players' preferred sides (S3c profile) and changeable at the start of a set (like `ServeOrderChanged`).
  - From it, the engine derives the **receiver of every point**: the drive player receives on the first point of each game and the revés player on the second, alternating, with the tie-break rule.
  - The existing explicit receiver on a decisive point (S1 decisions 12–15) still wins, because on a Golden or Star point the receiving pair chooses.
  - Matches without `PositionsSet` keep an unknown receiver; return stats then say "not enough data".
- **L3 capture:**
  - `PointAnnotated` gains `shotType` and `zone`. Both are optional, and the latest annotation still wins.
  - The scorer's L2 strip (S6) gets a third step at L3, with the shot types grouped by family (D3) and a mini court for the zone (D4). It stays skippable.
  - **Tag mode** in the Points tab: for tagging after the match, one point at a time, with keyboard shortcuts on laptops.
- **Shot taxonomy (D3):** a versioned list in `packages/contracts` with stable codes and PT and EN labels.
- **Analytics (`packages/analytics`):**
  - per player: shot mix, winners and errors by shot type, and a zone heatmap;
  - serve: first-serve points won by server (L1), aces and double faults (L2);
  - return: points won on return by receiver;
  - pressure points won by player, when the receiver is known.
- **Screens:**
  - The match detail's Stats tab gains **Shots**, **Court** (an SVG heatmap per player, switchable between won and lost points) and **Serve & return**.
- **Capture level L3** joins L1 and L2 in New match and in the scorer menu (S6 D2).

### S9b — Across matches
- **Player detail** (Players → a player):
  - profile, matches, win rate and form;
  - trends by month: points won %, service and return %, winners and errors per match;
  - partners, ranked by matches and win rate together;
  - most frequent opponents.
- **Teams:** every pair that has played (the `pairs` entity, S3 D7), with matches, win rate and form. **Team detail:** the pair's trends, and head to head against each opposing pair.
- **Head to head:** any two players or pairs: the matches between them, sets, points won, and pressure points.
- **Filters:** date range, context (friendly, league, tournament), tournament, and capture level (so L2 and L3 numbers only count tagged matches, as in S6 D10).
- **Where it's computed (D9):** on the device, from the local event log, through `packages/analytics`, in a **Web Worker**.
- **Guests (Q3, D11):** two players can be merged (a guest into a member, or duplicates). The merge is an owner action that rewrites references in matches **by recording a player alias**, never by editing events.

### Out of scope
- Video tagging with a video player (D12).
- Rally length, or shot-by-shot sequences within a point (only the last shot is recorded).
- Sharing player pages publicly.
- Comparisons with other owners' data.

## 3. Court zones
- Each half of the court is split into **6 zones** from the hitter's side: three depths (net, transition, back), each split into drive and revés. Codes: `N-D`, `N-R`, `T-D`, `T-R`, `B-D`, `B-R`.
- The zone is **where the ending shot was hit from**. "Where it landed" isn't recorded, because it's too slow courtside.
- The heatmap draws the hitter's half with the 6 zones shaded by count. Contrast uses the S3c pair-colour ramps and passes the token test. A data table is the accessible alternative.

## 4. Tests
- **Scoring engine (first):**
  - `PositionsSet`, and the receiver for every point type: standard game, tie-break, after `ServeOrderChanged`, a decisive-point override;
  - `PositionsSet` allowed only at set starts;
  - undo and void of `PositionsSet`;
  - a property test that the receiver always belongs to the receiving pair.
- **Contracts:** the taxonomy has unique stable codes, and every code has PT and EN labels; an annotation with an unknown code is rejected.
- **Analytics:**
  - fixture matches with hand-counted shot mixes and heatmaps;
  - a property test that the shot mix adds up to the annotated points;
  - trends over a 200-match fixture computed in the Web Worker within budget (D9);
  - merging players (aliases) changes the totals as expected, with the events untouched.
- **e2e (three viewports):**
  - an L3 point in 5 taps;
  - tag mode with keyboard shortcuts on the laptop;
  - the Court heatmap;
  - a player page with trends;
  - head to head between two pairs;
  - merging a guest into a member;
  - axe on every new screen.

## 5. Decisions (Claude, for the owner, 2026-12-16)
| # | Topic | Decision | Alternative not taken |
|---|---|---|---|
| D1 | Slice size | **Split:** S9a (L3 capture, receiver, per-match coach stats) and S9b (player and pair pages, trends, head to head, merging). | One slice |
| D2 | Receiver (domain model **Q1**) | **Derived** from each pair's positions (`PositionsSet`: who plays drive and who plays revés) and the point number in the game, with the decisive-point receiver still recorded explicitly. One event per set instead of a tap per point. | Record the receiver on every point (one more tap) |
| D3 | Shot taxonomy (domain model **Q4**) | A versioned list, **v1**, by family. **Serve:** serve. **Return:** return. **Volley:** forehand volley, backhand volley, drop volley (dejada). **Overhead:** bandeja, víbora, flat smash, smash por 3, smash por 4, gancho. **Ground:** forehand, backhand, chiquita, lob (globo), bajada, contrapared, salida de pared. **Other:** other. Codes are stable English slugs (e.g. `overhead.vibora`); labels are PT and EN. The owner's coaching vocabulary can change the list in a later version: old codes stay readable. | Free text |
| D4 | Zones | **Six zones per half, where the shot was hit from** (§3). | A 9-zone grid; recording where the ball landed |
| D5 | L3 input | A third step in the S6 strip: families first, then the shot (2 taps), then the zone on a mini court (1 tap). It's skippable at every step, and the `?` help lists the keys. Laptop keys: number keys for the family and the shot once the strip has focus, arrow keys plus Enter for the zone. | One long list of shots |
| D6 | Which shot is recorded | The **last shot of the point**: the winner, or the shot that missed. That's what the outcome refers to, and it keeps L3 at about 5 taps. | Every shot of the rally |
| D7 | Serve and return stats | At L1: points won on serve and on return per player, once positions are known. At L2: aces and double faults. **First and second serves are not recorded:** that would add a tap to every point. | Record first or second serve per point |
| D8 | Trends | By calendar month, with at least 3 matches in a month to plot a point. Shown as Recharts line charts with the data table as an alternative. | By match |
| D9 | Where cross-match analytics run | **On the device**, in a Web Worker, because every match is already on each of the owner's devices (S3b pull) and works offline. Budget: 200 matches in under 500 ms on a mid-range phone. If the budget fails, the S6 job writes per-match player facts on the server and the pages read those instead; that switch needs no new ADR, because it's the S6 pipeline. | Server endpoints from the start |
| D10 | Pairs | Pairs are the unordered pair of players (domain model §2). Teams lists pairs with at least 1 match together. | Named teams the owner creates |
| D11 | Merging players (domain model **Q3**) | **Aliases:** merging B into A records "B is A" on the player; every derived view resolves aliases. Events and matches aren't changed (ADR-001), and an unmerge removes the alias. Merging syncs like any player edit. | Rewrite player ids in matches (changes the history) |
| D12 | Tagging from video | **Not in S9.** Tag mode works next to any video player the coach already uses. A built-in synced video player is a later idea in the backlog. | A built-in local video player with timestamp sync |
| D13 | Privacy | Player pages are private to the owner. Nothing per-player becomes public (S5 D2 and S6 D9). | Public player pages |

## 6. Done when
### S9a
1. A match can be scored at L3 in about 5 taps per point, or tagged afterwards in tag mode, at all three viewports.
2. The receiver is derived for every point of a match with positions, and return stats appear.
3. The Stats tab shows the shot mix, the court heatmap per player and the serve and return numbers, matching hand-counted fixtures.
4. The engine changes are test-first, the S1 matrix stays green and branch coverage stays at or above 95 %.

### S9b
1. Player detail, Teams, Team detail and head to head show correct numbers for the fixture matches, with the filters.
2. The 200-match budget holds in the Web Worker (D9).
3. A guest can be merged into a member and unmerged, with the events unchanged.
4. `pnpm check` and the e2e suite pass in CI.

## 7. Decisions made while building S9a (Claude, for the owner, 2026-12-16)
The owner delegated these on 2026-12-16; they are open to review in the pull request.

| # | Topic | Decision |
|---|---|---|
| B1 | The receiver rule | D2's "drive on the first point, revés on the second, with the tie-break rule" is one rule: the serve goes to the right (drive) side when the points played in the game or tie-break are even, so the receiving pair's drive player receives then and the revés player otherwise. A race (S8 D11) counts the points played in the match. A pair without positions has an unknown receiver; each pair's positions are independent. |
| B2 | `PositionsSet` | It needs the match started and no point yet in the set (`POSITIONS_MID_SET`), and drive and revés must be the two players of the pair (`INVALID_POSITIONS`). It is undone like a correction. At the start, positions come from the players' preferred sides when they tell (one prefers drive and the other doesn't, or one prefers revés and the other doesn't). The scorer menu changes them at a set's start. |
| B3 | Writing an L3 tag | An L3 point's tag is **one** `PointAnnotated` with the outcome, player, shot and zone. It is written when the zone is picked, the strip is skipped, or the next point starts, with what was chosen so far; the latest annotation replaces all of a point's tags. At L2 the tag is written at the player, as in S6. |
| B4 | Aces and double faults at L3 | The shot is recorded as `serve` without asking; only the zone is asked. |
| B5 | Taps | A family with one shot (serve, return, other) is picked in one tap. A winner or an error at L3 is 5 taps after the point: outcome, player, family, shot, zone. |
| B6 | Keys | D5's arrow keys for the zone would clash with scoring the next point (← and → score). Digits 1–7 pick the family, the shot and the zone (in the order N-D, N-R, T-D, T-R, B-D, B-R) while the strip shows them, and the `?` help lists them. |
| B7 | Tag mode | A panel in the Points tab, at L3 whatever the match's capture level. It starts at the first point without a shot, shows the set, the score before the point and the server, and moves on when a point is tagged. N and P move between points, and Esc stops. The single-point tag button uses the same strip, with L3 steps when the match is at L3. |
| B8 | Shot and zone codes | Shots are `family.name` slugs (`overhead.vibora`); serve, return and other are single codes. Zones are `N-D` to `B-R`. The contracts validate annotation codes; a point's own `detail` stays a free string, for old logs. |
| B9 | Pressure points | Break, set, match and decisive points the player served or received. |
| B10 | Coach stats layout | The Stats tab adds the Shots table (winners and errors per player and shot), the Court heatmaps (one per player, switchable between won and lost, with a zone table), and the Serve & return table. Return shows "Not enough data" without positions. |

## 8. Decisions made while building S9b (Claude, for the owner, 2026-12-16)
The owner delegated these on 2026-12-16; they are open to review in the pull request.

| # | Topic | Decision |
|---|---|---|
| E1 | The merge alias | A nullable `mergedInto` (a player id) on the player, in the contracts, the `players` table (migration `0007_player_merge`), the upload and the pull. It syncs like any player edit (last write wins), and null unmerges. A player can't be merged into itself; chains resolve to the last player, and a loop stops where it repeats. |
| E2 | Where aliases resolve | When a match is replayed into facts, so every view (Players list, player, teams, head to head) counts the alias as the player. A merged player leaves the Players list; their page still opens, says whom they were merged into, and offers Unmerge. |
| E3 | Match facts | Each started match is replayed once into facts: who played on each side, the winner, points, sets, serve and pressure points per side, and serve, return, winners and errors per player. Matches that never started, deleted matches and refused events are left out; a log that fails to replay is skipped rather than failing the page. |
| E4 | The worker | One module worker (`new Worker(new URL(…), { type: "module" })`, no new dependency) replays every match on each change to the store; the pages filter and aggregate the facts on the main thread, which is cheap. Tests without workers compute inline. The 200-match budget is tested in `packages/analytics`; CI allows 1.5 s for slow runners. |
| E5 | Record and form | Win rate is wins over finished matches with a winner; form is the last five of those, newest first. Unfinished matches count in Matches only. |
| E6 | Trends | Points won % per month for the player's side; serve and return % from the player's own points (return needs positions, S9a); winners and errors per tagged (L2 or L3) match. |
| E7 | Navigation | Player rows open the player page, where Edit opens the S3c form. Players has links to Teams and Head to head. A partner leads to the pair's page, an opponent to head to head; a pair's opponent leads to head to head between the pairs. Head to head keeps its sides in the URL (`/h2h?x=…&y=…`, comma-separated ids). |
| E8 | i18n key types | With S9b's strings, i18next's key types got too deep for TypeScript where a helper typed `t` from `useTranslation`; those helpers now take i18next's `TFunction`. A separate namespace doesn't help, because the key types include every namespace. |
