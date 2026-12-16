# S6 — Milestone analytics

> Status: **READY** (2026-12-16). The owner delegated every decision in this spec to Claude on 2026-12-16 ("go for all decisions and specs yourself"). D1–D12 (§5) are recorded as Claude's, made on the owner's behalf, and are open to review in the pull request. S6 starts after S5. D1 adds an event type, so its scoring rules get tests before code (CLAUDE.md).

## 1. Goal
At the end of each set the scorer gets a **summary card**, and at the end of the match a **full report** (vision §6). Matches can be scored at **L2**: who won the point, how it ended (winner, forced or unforced error, ace, double fault) and which player, in about 3 taps, without slowing the score for live viewers. The first background jobs run, as ADR-021 describes.

Already settled, and not reopened here:
- ADR-001: the event log is the only truth; everything here is derived from it.
- ADR-021: pg-boss; jobs enqueued in the **same transaction** as the event that triggers them; idempotent and retry-safe; workers in-process in the API first.
- ADR-015: Recharts via shadcn/ui charts. ADR-016: React Hook Form + Zod.
- S3c D9: the match detail's Stats tab comes in this slice.
- Domain model §5: the engine's milestones (`GameEnded`, `SetEnded`, `TieBreakStarted`, `MatchEnded`) and pressure flags drive analytics.
- S5: the public page and the overlay, which gain a pair-level set summary (D9).

## 2. Scope
### Scoring engine (`packages/scoring-engine`)
- A new event, **`PointAnnotated { targetEventId, outcome, byPlayer? }`** (D1). It never changes the score. The engine checks it:
  - the target is a `PointPlayed` that isn't voided;
  - `ace`: the winner is the serving pair and the player is the server (filled in by the engine when absent);
  - `double_fault`: the winner is the receiving pair and the player is the server;
  - `winner`: the player belongs to the pair that won the point;
  - `forced_error` and `unforced_error`: the player belongs to the pair that lost it.
- A later annotation of the same point replaces the earlier one. `PointVoided` can target an annotation, to clear it.
- Voiding a point voids its annotations' effect too.
- The engine exposes each effective point's detail in its point list, so analytics don't re-implement these rules.

### Analytics (`packages/analytics`, new, pure)
- No dependencies but the scoring engine, and no I/O; shared by the web app and the API job (D3).
- **`setSummary(format, effectiveLog, setIndex)`** and **`matchReport(format, effectiveLog)`** return plain data:
  - **L1, for every match:**
    - games and points won;
    - service points won and games held, per pair;
    - break points won and saved;
    - deuce games, and Golden or Star points won;
    - tie-break points;
    - longest run of points;
    - the biggest game lead;
    - duration.
  - **L2, when points are annotated:**
    - winners, forced errors and unforced errors, per player and per pair;
    - aces and double faults per server;
    - the share of points annotated, so a partly tagged match says so.
  - **Momentum:** the cumulative point difference after each point, with game and set boundaries, for the chart.
- Every number is tested against hand-scored fixture matches (§6).

### API and jobs (`apps/api`, `packages/db`)
- pg-boss, pinned, MIT-licensed. Its `pgboss` schema is created and upgraded by the **migrate step** (`node dist/migrate.mjs`) before a deploy; API instances start pg-boss with `migrate: false`, so instances never race to change the schema (D6).
- **Trigger:** when the event insert (S3a) changes which sets of a match have ended, or ends or un-ends the match (an undo can do both), the same transaction enqueues `match-summaries` for that match. Its singleton key is the match id, so a burst of events gives one job.
- **Job:** it reads the match's whole log, runs `packages/analytics`, and upserts `match_summaries` rows (one per ended set and one for the match, each with the `seq` it is based on). It deletes rows for sets that are no longer ended. Running it twice gives the same rows. It retries 5 times with backoff; a failure is logged with the match id only.
- `GET /api/matches/:id/summaries` (owner); the S5 public snapshot gains the pair-level set summaries (D9).
- Metrics (S4b pipeline): job duration and failures by queue, and queue depth (ADR-010).

### Web (`apps/web`)
- **Capture level per match** (D2): L1 or L2, chosen in New match (default L1). It can be changed during the match from the scorer menu, because it's only a UI choice: the log doesn't change.
- **L2 capture** (D4): after a point button, a details strip opens under the score without covering the point buttons:
  - Outcome: `Winner`, `Forced error`, `Unforced error`, plus `Ace` and `Double fault` on serve.
  - Player: the two players of the right pair, named, with the server preselected for Ace and Double fault, so those are 2 taps.
  - The strip is skippable: tapping the next point leaves the point without detail. A point can be tagged later from the Points tab.
  - Keyboard on laptops: `W`, `F`, `U`, `A` and `D` for the outcomes; `J` and `K` for the players.
- **Set summary card** (D5): at the end of a set, a card slides in over the upper half of the scorer, never over the point buttons. It shows the L1 numbers and, at L2, each pair's top player by winners and the error counts. It closes on its own after 20 s, or when the next point is played, and the Stats tab keeps it.
- **Match report:** the match detail's new **Stats** tab, for finished and live matches. It has per-set and whole-match tables, the momentum chart, the L2 player table, and Export as JSON (with the summaries, which are derived and so are ignored on import).
- **Points tab:** each point shows its outcome and player, and the owner can tag or change a point there (as the lease holder, as for any event).
- The web app computes the card and the report **locally** from its own log, so they appear offline at once. The server rows are for the public page and for later cross-match analytics (S9).

### Out of scope
- L3 shot types and court zones (S9; domain model Q4).
- Cross-match trends, player and pair pages, head to head (S9).
- Sharing a summary as an image.
- Tagging from video.

## 3. Data
- `match_summaries`: `match_id`, `scope` (`set` or `match`), `set_index` (null for the match), `based_on_seq`, `data jsonb` (the `packages/analytics` output, versioned with `v`), `computed_at`. The key is (`match_id`, `scope`, `set_index`).
- `matches.capture_level`: `L1` or `L2`, default `L1`. It also lives on the Dexie match (no index, so no Dexie version change) and syncs like the other match fields.
- One generated migration for both.

## 4. Engine changes, test first
Before any code:
1. Add property and fixture tests for `PointAnnotated`, covering:
   - each outcome's player rule, and a rejection with a code for each broken rule;
   - an annotation of a voided point;
   - annotating twice (the later one wins);
   - voiding an annotation;
   - undo of a point with an annotation;
   - an annotation never changing the score (a property test over random logs).
2. Add analytics fixture matches: the full log, plus the hand-counted expected summary.
   - One per deuce mode, one with a tie-break, and one with a super tie-break.
   - One L2 match with every outcome.
   - One with undos across a set end.

## 5. Decisions (Claude, for the owner, 2026-12-16)
| # | Topic | Decision | Alternative not taken |
|---|---|---|---|
| D1 | How L2 detail is recorded | **A separate `PointAnnotated` event** after the `PointPlayed`. The point counts and syncs the moment the pair is tapped, so live viewers still see it within 2 s (S5), and tagging later (Points tab; video later) uses the same event. The existing optional `detail` on `PointPlayed` stays for imports; the latest annotation wins over it. The domain model is updated. | Record the point only after the 3 taps (live score waits; no later tagging) |
| D2 | Capture level | **Per match, changeable during the match**, stored on the match as a UI preference. | Fixed at match creation |
| D3 | Where analytics run | **One pure package used on both sides.** The device shows cards offline at once; the server job stores the same numbers for public views and later analytics. | Server only (no cards offline) or client only (no jobs, against ADR-021) |
| D4 | L2 input | A **strip under the score**, never a modal, and never blocking the next point (S2 D3: no confirm dialogs in play). Ace and Double fault preselect the server. | A bottom sheet after each point |
| D5 | Set summary card | Overlays the **upper half** for 20 s or until the next point. It never covers the point buttons, so a fast first point of the next set is never lost. | A full-screen card that must be dismissed |
| D6 | pg-boss schema | Created and upgraded by the **migrate step** before deploys; app instances use `migrate: false`. Drizzle doesn't manage the `pgboss` schema, and `drizzle-kit` is told to ignore it. | Let each API instance migrate pg-boss at start |
| D7 | Job granularity | **One `match-summaries` job per match** (a singleton key), recomputing every summary of the match. Undo across a set end is then handled by the same path. | One job per set end (needs extra logic for undo) |
| D8 | Server summaries' freshness | Each row stores `based_on_seq`. A reader may see a summary one job behind for a moment. The web app never shows server rows on the scoring device (it uses its own log). | Compute synchronously in the event transaction (slower inserts, against ADR-021) |
| D9 | What is public | Pair-level L1 numbers per set (points won, breaks) are on the public page and the bar overlay after each set. **Per-player numbers stay private** to the owner, like the player profile (S5 D2). | Everything public |
| D10 | Partly tagged matches | L2 numbers always show "from N of M points" when not every point is tagged. | Hide L2 numbers unless fully tagged |
| D11 | Keyboard | `W F U A D` for the outcome and `J K` for the player, on laptops, only while the strip is open, and listed in the `?` help. They avoid S2 D8's keys (`←` `→` `Z` `Backspace` `Y` `Esc` `Enter` `?`, and `1`/`2`, which a server or receiver choice can need at the same moment). | Mouse only |
| D12 | Momentum chart | A Recharts area chart (point difference, pair colours above and below zero, set boundaries marked), with the data table as an accessible alternative. | Custom SVG |

## 6. Tests
- **Scoring engine:** §4, first. Branch coverage stays at or above 95 %.
- **Analytics:** the fixture matches in §4, plus property tests:
  - points won always add up to the points played;
  - holds plus breaks equal the games played;
  - L2 counts never exceed the annotated points;
  - the momentum curve ends at the points difference.
- **Integration (Postgres):**
  - a batch ending a set enqueues exactly one job in the same transaction (a rolled-back insert enqueues nothing);
  - the job is idempotent (run twice, the same rows);
  - an undo across a set end removes that set's summary;
  - two API instances process the queue without duplicate rows;
  - the migrate step creates the `pgboss` schema, and an instance with `migrate: false` starts against it.
- **e2e (three viewports):**
  - score an L2 point in 3 taps (2 for an ace), and see it in the Points tab;
  - skip the strip by playing the next point;
  - the set summary card appears at a set end, offline too, and never covers the point buttons;
  - the Stats tab shows the report and the momentum chart;
  - tag a point afterwards in the Points tab;
  - the keyboard path on the laptop;
  - axe has no violations on the strip, the card and the Stats tab.

## 7. Done when
1. **A summary appears at the end of each set** on the scoring device, online or offline, and the match report is in the Stats tab at the end (the roadmap's "done when").
2. L2 scoring works at all three viewports in about 3 taps per point (2 for an ace or a double fault), and the live score isn't delayed by it.
3. `match_summaries` rows match the device's own cards for the fixture matches, and are corrected after an undo across a set end.
4. Jobs are enqueued in the event's transaction, idempotent, retried, and visible in the S4b metrics.
5. The public page shows the pair-level set summary; per-player numbers are only on the owner's devices.
6. `pnpm check` and the e2e suite pass in CI; the migration is generated and committed; the domain model lists `PointAnnotated`.

## 8. Decisions made while building S6 (Claude, for the owner, 2026-12-16)
The owner delegated these on 2026-12-16; they are open to review in the pull request.

| # | Topic | Decision |
|---|---|---|
| B1 | Undo and tags | A `PointAnnotated` is undoable like a point. Undo takes back the newest undoable event, so a tag made after its point is undone first. Voiding a point drops its tags, and tags of a voided point are ignored on replay. Tags are allowed after the match has finished (tagging from video later). |
| B2 | What a tag may say | The engine checks the tag against the point: an ace only if the serving pair won the point, a double fault only if it lost; a winner names a player of the winning pair, an error one of the losing pair. An ace or a double fault always names the server, filled in by the engine. The player is optional for the other outcomes ("Don't name a player" when tagging later). |
| B3 | When jobs run | A job is enqueued by any accepted batch that can change a summary: one that changes which sets have ended or whether the match is finished, or that voids or tags a point once any set has ended (it may belong to an ended set; telling which would cost a replay per batch, and a spare job is cheap and idempotent). The match row is written only once the match has finished; set rows for every ended set. A job reads the log and replaces the rows, skipping if a newer `based_on_seq` is stored. |
| B4 | Public set numbers | The public page and the bar overlay take their pair-level set numbers from the stream, which already reads the whole log (S5 D5): the snapshot gains `sets[i].stats` (points won, breaks) for ended sets, recomputed only when the set of ended sets changes. The stored rows (D8) can be a job behind, and a viewer should never see a set end without its numbers. `contracts` doesn't depend on `analytics`: the API passes the numbers in. |
| B5 | Where the set card sits | In the scoreboard's own box (D5 said "the upper half"). On phones and laptops the point buttons start above the middle of the screen, so a card in the upper half could cover them. It scrolls inside the box when the table is taller. |
| B6 | Recharts | Recharts 3.11.3 (MIT), with `react-is` as its peer dependency. ADR-015 already accepts it. A trimmed shadcn/ui `ChartContainer` (`components/ui/chart.tsx`) passes colours as CSS variables. The chart is hidden from screen readers, with its keyboard layer off; the data table under it is the accessible version. |
| B7 | Capture level sync | `captureLevel` is a match field (default L1) that syncs like the venue. It is the only field that can still change once a match has started, both on the device and on the server, and changing it makes a new version of the match (last write wins, S3 D8). |
| B8 | Export | The JSON export gains an optional `summaries` field (the match report). It is derived from the events, so import ignores it, and older files without it still import. |
| B9 | Dashboard and alert | Three panels join the dashboard: jobs waiting, job run time (p95) and failed attempts. A warning alert fires when more than 50 jobs have waited for 15 minutes; the runbook says what to check. |
| B10 | `drizzle-kit` and pg-boss | `drizzle.config.ts` sets `schemaFilter: ["public"]`, so a generated migration never touches the `pgboss` schema. |
