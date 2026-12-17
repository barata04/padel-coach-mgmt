# S10 — Venue display (TV) and second-device stats

> Status: **READY** (2026-12-17). The owner accepted every recommendation in §6 (D1–D12) and ADR-027 (option B) on 2026-12-17. S10a comes first; S10b follows (D1).

## 1. Goal
At a venue, a **TV shows the live score** that people can read from across the club: one match per screen, or every court of a tournament on one board. Optionally the TV also shows **live statistics**, from the same events the scorer records. In a second step, **another person can record the statistics on their own device** while someone else scores, without either device waiting for the other.

Already settled, and not reopened here:
- ADR-001: score and stats are always derived from the event log. The TV never keeps its own score.
- ADR-007 and ADR-026: SSE downstream with `Last-Event-ID` replay, behind a revocable share id. S5 built `/live/:shareId`, `/overlay/:shareId` and the public match stream. S8a built `/t/:shareId` and the tournament stream (`/api/t/:shareId/stream`), which already follows every match of a tournament.
- S5 D3: public display pages are a **separate small entry** without React or the service worker, so a weak browser loads them fast and never runs stale code. The overlay is 3.1 kB gzipped (S5 B6).
- S6 D1: point detail is added with `PointAnnotated`, and the latest one wins. S6 D3: `packages/analytics` is pure and runs on the device and the server.
- S8 D6: fixtures can carry a court and a time, set by hand.

## 2. Use cases
| # | Who | What they see or do |
|---|---|---|
| U1 | Players and spectators at one court | The score of that court's match on a TV next to it, readable from about 5 m. |
| U2 | Everyone at a tournament | One TV with every live court, what's on next, and the standings between rounds. A QR code opens the same view on their phone. |
| U3 | A club livestreaming a match | Unchanged: the S5 overlay in OBS. |
| U4 | Spectators who like numbers | The TV in U1 also shows live pair statistics (points won, serve, breaks, runs; winners and errors when the match is tagged at L2 or L3). |
| U5 | A coach or a second helper | Records how points end (L2/L3) on their own phone while the umpire or a player scores on another. **S10b (ADR-027).** |

## 3. Scope
### S10a — TV display
- **Entry:** a new public entry, `display.html`, in plain TypeScript and built the same way as the overlay. It shares the overlay's stream client and score rendering, so both read the same numbers.
- **Match TV** at `/tv/:shareId` (U1, U4):
  - the score fills the screen: pairs, games, points, set chips, server dot, and the pressure badge (break, set, match, golden or star point);
  - status lines for "Starts at …", "Final" and "Reconnecting";
  - an optional **stats panel** (D5): a strip beside the score, or a full-screen page between games (D6).
- **Court board** at `/tv/t/:shareId` (U2):
  - a grid of live courts (score, pairs, set chips), with up to 4 courts per screen at 1080p, paged when there are more (D7);
  - **Up next:** scheduled fixtures with court and time (S8 D6);
  - between rounds, the standings or the Americano/Mexicano leaderboard;
  - a QR code to `/t/:shareId` (D8).
- **"Show on TV"** in the match and tournament share sheets. It shows the TV link and a QR code, so the TV browser can be pointed at it without typing.
- **Options in the URL** (D4): `lang`, `theme`, `stats`, `courts`. A TV usually has no keyboard, so nothing is configured on the TV itself.
- **TV behaviour** (D9):
  - stays awake where the browser allows it;
  - reloads itself after a new release;
  - shifts its content a few pixels every 10 minutes against burn-in;
  - scales from 720p to 4K;
  - the minimum text size is set for reading at 5 m.
- **Server:** the public snapshot gains pair-level **live stats** (D5), computed with `packages/analytics` when the snapshot is built. No new stream, endpoint or share id.

### S10b — Second-device stats (ADR-027)
- A **stats taker** joins a match from the match's menu on a second device and records L2/L3 tags for the points the scorer plays, using the existing L2 strip, L3 picker and tag mode (S6, S9a).
- The scorer's device and the stats taker's device each write **their own log**, and neither can block the other (ADR-027 option B).
- The scorer sees that someone is taking stats. Both devices, the TV and the Stats tab show the combined result.
- Who may be a stats taker (D11) and which tag wins when both devices tag the same point (D12) are owner decisions.

### Out of scope
- Native TV apps (Android TV, tvOS) and Chromecast receivers. The web display runs in TV browsers, kiosk sticks and casting from a laptop; a native app can follow if that isn't enough.
- Sponsor logos and ad rotation (D10).
- Video, replays and camera control.
- Several people scoring the same match. ADR-004's single scorer stays.

## 4. Design notes
- **One source of numbers.** The TV renders the snapshot. Live stats are derived on the server from the same events with the same `packages/analytics` code as the app's Stats tab, so the TV and the app can't disagree.
- **Privacy on public screens.** By default the TV shows pair-level numbers only (D6). Player-level numbers on a public screen name individuals, guests included.
- **Weak browsers.** TV browsers are often old Chromium builds with little memory. The entry has a size budget (D2) and is tested in an old-Chromium Playwright project at 1920×1080.
- **Reconnects.** As on the overlay, the last score stays on screen with "Reconnecting" until the stream is back, then replays without gaps (ADR-007).

## 5. Tests
- **Unit:** the display's rendering from snapshots (match TV, court board, paging, up next, standings), the live-stats derivation (fixture matches counted by hand, L1 vs L2/L3), URL options, and the burn-in shift.
- **API:** the snapshot carries live stats that match `packages/analytics` for the fixtures; no player-level data unless D6 allows it.
- **e2e:**
  - match TV at 1920×1080 updates within 2 s of a tap;
  - the court board follows 3 matches of a tournament, pages past 4 courts, and shows up next and standings;
  - "Reconnecting" and recovery with the API stopped;
  - axe on both views;
  - "Show on TV" opens the right link.
- **Budget:** the build fails if `display.html` grows past its budget (D2).
- **S10b:** at least the offline and conflict cases in ADR-027 §Consequences.

## 6. Decisions (owner, 2026-12-17)
The owner accepted each recommendation as written.

| # | Topic | Decision | Alternative (not chosen) |
|---|---|---|---|
| D1 | Slice split | **S10a** (TV display, U1–U4) first; **S10b** (second-device stats, U5) after ADR-027 is accepted. S10a needs no change to the event model. | One S10 |
| D2 | Technology and budget | A **separate plain-TypeScript entry** like the overlay (S5 D3), sharing its stream client and score rendering. Budget **40 kB gzipped**, fonts excluded (the court board and standings need more than the overlay's 25 kB). | A React route inside the SPA (the whole app bundle and the service worker on a TV) |
| D3 | URLs | `/tv/:shareId` and `/tv/t/:shareId`, using the **existing** share ids, so the links people already share work for TVs. | A separate "display" share id per screen, revocable on its own |
| D4 | Configuring a TV | **URL options** (`lang`, `theme`, `stats`, `courts`), built by "Show on TV" in the app with a QR code. | A settings screen on the TV (needs a remote or keyboard) |
| D5 | Where live stats are computed | **On the server, into the snapshot**: pair-level numbers via `packages/analytics` when the snapshot is built. The TV stays small and computes nothing. | The TV replays the events itself (more JavaScript on a weak browser, and every point's detail becomes public) |
| D6 | What stats a public TV shows | **Pair level only**: points won, points won on serve, breaks (converted / chances), longest run; winners and errors per pair when the match is at L2/L3. Shown as a strip beside the score, plus a full-screen panel at each change of ends. | Player-level numbers too (names individuals and guests on a public screen) |
| D7 | Court board capacity | **Up to 4 courts per screen** at 1080p, paged every 15 s when there are more; finished matches leave the board after 2 minutes. | Fit every court on one screen, however small |
| D8 | QR codes | A **small MIT-licensed QR encoder** (AGPL-compatible), as a new dependency of the display entry and the app; package and size checked at planning. | Write a QR encoder ourselves |
| D9 | Keeping TVs on and current | Screen Wake Lock where the browser has it, otherwise a documented kiosk setup; check for a new release every 5 minutes and reload when idle; burn-in shift every 10 minutes. | Leave it to the venue's TV settings |
| D10 | Branding | The tournament or match name only in S10. Club and sponsor logos come later, with their own decisions (uploads, storage, sizes). | Add a logo URL option now |
| D11 | Who can be a stats taker (S10b) | **The owner on a second device** (same account), as ADR-008 is single-user today. A helper uses a device signed in as the owner. Roles come with ADR-008's roles. | A revocable "stats link" (a write capability without an account) |
| D12 | Both devices tag the same point (S10b) | **The stats taker's log wins** for points it has tagged, because that person is there to take stats; the scorer's tags fill the rest. | The latest tag wins across both logs, by time |

## 7. Done when
### S10a
1. A match TV and a tournament court board run on a real TV browser for a whole match without a manual reload (checked by the owner).
2. A tap reaches the TV in under 2 s; a reconnect leaves no gap.
3. The TV's live stats equal the app's Stats tab for the same match.
4. The display entry is within budget, and axe passes on both views.
5. `pnpm check` and the e2e suite pass in CI.

### S10b
1. A stats taker records L2/L3 tags on a second device while another device scores, both able to work offline.
2. Both logs reach the server in order and are never merged; a scorer's undo hides a tagged point's tags without rejecting them.
3. The combined stats are the same on both devices, the TV and the server, whatever order the logs arrive in.
4. `pnpm check` and the e2e suite pass in CI.

## 8. Decisions made while building S10a (Claude, for the owner, 2026-12-17)
The owner asked Claude to build S10a on 2026-12-17; these are open to review in the pull request.

| # | Topic | Decision |
|---|---|---|
| B1 | Computing live stats | Each public snapshot's stats come from `matchSummary` in `packages/analytics` over the events the stream has read, so the TV and the Stats tab use the same code. This replays the match on every event, per open stream. That is cheap at club scale (a few hundred events); it gets a cache if the S7 load test shows otherwise. Winners include aces; errors are forced and unforced errors plus double faults. |
| B2 | Stats are opt-in | The stats strip shows only with `stats=1`; "Show on TV" has the switch. A TV without it shows the score alone. |
| B3 | Change of ends | Derived from the snapshot alone: a live match at 0-0 after an odd number of games in the set, outside tie-breaks. The stats fill the screen until the next point is played. |
| B4 | The court board's data | The TV derives the board with the public page's tournament model (`publicView`) from the existing tournament stream; no new endpoint. Public fixtures gain an optional `serverTeam` for the serving dot. Courts are ordered by court name. **Up next** lists up to 6 fixtures that are ready to play and have no match yet, by time and then round. With no live court, the board shows the standings, or the leaderboard for an Americano or Mexicano; a knockout has no table, so it shows "No matches on court right now" and up next. |
| B5 | Finished matches on the board | A match the TV saw finish stays for 2 minutes (D7). Matches already finished when the TV opened aren't shown. |
| B6 | QR codes | `uqr` 0.1.3 (MIT, no dependencies; D8). Always dark on white, whatever the theme, so phones read it. On the TV it opens the public page (`/live/…` or `/t/…`); `qr=0` hides it. In the app, "Show on TV" shows the TV link's QR code, for a phone or tablet that casts to the TV. |
| B7 | Releases and burn-in | Every 5 minutes the TV compares the entry script the server serves with its own, and reloads after 10 s without an update. Burn-in: the content moves round a 6 px square, one step every 10 minutes. |
| B8 | Size budget | The build check now counts each entry's shared chunks too. The TV is 16.5 kB gzipped (budget 40 kB); the overlay is 3.7 kB (25 kB). |
| B9 | Tests on TV browsers | Playwright has no old-Chromium build, so the TV e2e runs at 1920×1080 in the bundled Chromium, on one project, as S5's live specs do (B9). Offline emulation doesn't cut an open stream, so "Reconnecting" is unit-tested, as the overlay's is. Done-when 1 (a real TV for a whole match) stays the owner's check. |
| B10 | Keeping TVs on | Screen Wake Lock where the browser has it; otherwise the kiosk setup in `runbook.md` §7. |

