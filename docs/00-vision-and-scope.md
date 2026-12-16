# 00 — Vision & Scope

> Status: **v0.2** (2026-12-16). Reviewed on Barata's behalf by Claude (delegated 2026-12-16): no changes to the content; every capability C1–C7 is now covered by a roadmap slice with a spec (S0–S9). Architectural choices still live only in Accepted ADRs in `docs/decisions/`.

## 1. Why this exists

A padel match manager + live scorer + analytics engine, built by a padel player/coach who is also a senior software/DevOps engineer.

Goals, in priority order:
1. **Personal tool first.** Useful to me courtside, as a player and as a coach, even if I'm the only user.
2. **Career showcase.** A public, well-engineered project that shows full-cycle skills: domain modelling, real-time systems, offline-first clients, analytics, IaC, CI/CD, observability.
3. **Possible product later.** Don't block multi-tenancy, but don't build it now.

Non-goal: shipping fast for the sake of it. Shipping *steadily* is the goal: small, finished slices.

## 2. Devices & context

- **Any device, one web app.** Phone, tablet and laptop browsers are all first-class, for scoring too. The priority is **ease of use**, not a specific device.
- Responsive by design: phone portrait (stacked controls), tablet and laptop (side-by-side controls), with **keyboard shortcuts** on laptops.
- Scoring screens: big targets (≥ 64px), high contrast (outdoor sun), usable one-handed between points.
- **Club Wi-Fi is unreliable** → live scoring must keep working offline and sync later. This is the single biggest architectural driver.

## 3. Core capabilities

| # | Capability | Summary |
|---|---|---|
| C1 | Players | Profiles, dominant hand, preferred side (drive/revés), level, club. |
| C2 | Teams (pairs) | A pair of players. Pairs are first-class because padel stats are pair-dependent. |
| C3 | Matches | Configurable format (sets, games, tie-break rules, deuce mode). Friendly, league or tournament. |
| C4 | Tournaments | Formats: groups + knockout, round robin, single elimination, Americano, Mexicano. |
| C5 | Live score | Point-by-point capture with undo, serve tracking, side changes. Offline-capable. |
| C6 | Live broadcast | Public live scoreboard + **OBS browser-source overlay** for livestreams. |
| C7 | Analytics | Real-time (during match), milestone-triggered (end of game/set/match), on-demand (historical queries). |

## 4. Capture modes (key UX idea)

Not every match deserves the same effort to record. Three capture levels, chosen per match:

- **L1 — Score only:** tap which pair won the point. ~1 tap/point.
- **L2 — Outcome:** + how it ended (winner / unforced error / forced error) + which player. ~3 taps/point.
- **L3 — Coach mode:** + shot type (bandeja, víbora, smash, volley, lob, chiquita, bajada, por 3/por 4, etc.) + optionally court zone. ~4–5 taps/point, or tagged post-match from video.

Analytics degrade gracefully: L1 still gives momentum, serve/return holds, break points, pressure points (deuce/Star Point/tie-break).

## 5. Out of scope (for now)

- Payments, court booking, club management.
- Automatic tracking from video/computer vision (interesting later, given the livestream rig).
- Native mobile apps (PWA is enough).
- Multi-tenant SaaS concerns (billing, orgs, quotas).

## 6. Success criteria for v1

- I can score a full real match offline, on a phone, tablet or laptop, without fighting the UI.
- An OBS overlay shows the live score with < 2 s delay when online.
- At the end of each set I get a summary card; at the end of the match I get a full report.
- The repo is public, deployable from scratch with one command and has CI.
