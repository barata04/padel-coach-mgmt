# 02 — Roadmap (vertical slices)

> Status: **v0.4** (2026-12-17). Architecture decisions ADR-001…026 are Accepted (ADR-026 by delegation); ADR-027 is Proposed. S0–S9b are merged; S10 is a draft with open owner questions.
> Each slice is small, demoable and fully finished (tests, CI, docs) before the next one starts. A slice is only "done" when its *Done when* column is true **and** CI is green on `main`.

| Slice | Deliverable | Done when | Spec |
|---|---|---|---|
| **S0 — Foundations** ✅ merged 2026-12-15 | Monorepo skeleton, tooling, CI (lint/typecheck/test), empty apps that build | `pnpm install && pnpm check` passes locally and in CI; empty web app and API build as multi-arch images | `specs/S0-foundations.md` |
| **S1 — Scoring engine** ✅ merged 2026-12-15 | `@padel-coach-mgmt/scoring-engine`: pure TS, all deuce modes, tie-breaks, super tie-break, serve/side rotation, milestones, void/undo | Full test matrix green; ≥ 95% branch coverage; property tests pass | `specs/S1-scoring-engine.md` |
| **S2 — Scorer UI (offline only)** ✅ merged 2026-12-15 | Responsive scorer (phone, tablet, laptop) with L1 capture, undo, Dexie event log, PWA install | A real match is scored on any device with no backend | `specs/S2-scorer-ui.md` |
| **S3a — Server & single-device sync** ✅ merged 2026-12-15 | API + Postgres, passkey auth, players/pairs/matches, outbox sync from one device, lease recorded at first sync (ADR-024) | A match scored offline syncs exactly once when back online | `specs/S3-persistence-and-sync.md` (§6 S3a) |
| **S3b — Takeover & second devices** ✅ merged 2026-12-15 | Explicit takeover, old-device notice, rejected-events review, pull onto another device | Takeover works between two devices without losing or merging events | `specs/S3-persistence-and-sync.md` (§6 S3b) |
| **S3c — UI refresh (Courtside)** ✅ merged 2026-12-16 | The Courtside look from the owner's design session: tokens and fonts, tab bar / sidebar shell, Home, Matches, Match detail, New match, Players with profile data, Profile, dark scorer | Every current flow still works at all three viewports, in both themes and PT + EN, with the new screens and contrast tests green | `specs/S3c-ui-refresh.md` |
| **S4a — Production, releases, backups** ✅ merged 2026-12-16 | OpenTofu Hetzner env, edge Caddy, release pipeline (sign, verify, rollout), WAL-G backups with a restore test | Prod reachable over HTTPS; restore test green | `specs/S4-deploy.md` (§7 S4a) |
| **S4b — Observability & magic links** ✅ merged 2026-12-16 | OTel → Grafana Cloud, Faro, Telegram alerts as code, magic links via SES | Traces visible; an alert reaches Telegram | `specs/S4-deploy.md` (§7 S4b) |
| **S5 — Live broadcast** ✅ merged 2026-12-16 | SSE streams, public scoreboard, OBS overlay | Overlay works in OBS on a real stream; reconnects replay without gaps | `specs/S5-live-broadcast.md` |
| **S6 — Milestone analytics** ✅ merged 2026-12-16 | pg-boss jobs, set/match summary cards, L2 capture | Summary appears at the end of each set | `specs/S6-milestone-analytics.md` |
| **S7 — AWS on-demand** ✅ merged 2026-12-16 | OpenTofu AWS env + up/down workflows with guardrails, demo seed, k6 load test | `aws-ondemand.yml up` → working app → `down` leaves nothing behind | `specs/S7-aws-on-demand.md` |
| **S8a — Tournaments: groups & knockout** ✅ merged 2026-12-16 | Groups, round robin, knockout, standings, bracket, public tournament view | A club tournament run end-to-end | `specs/S8-tournaments.md` (§6 S8a) |
| **S8b — Americano & Mexicano** ✅ merged 2026-12-16 | Rotating partners, `points_race` scoring, leaderboard | An 8-player Americano and Mexicano run end-to-end | `specs/S8-tournaments.md` (§6 S8b) |
| **S9a — Coach mode** ✅ merged 2026-12-16 | L3 capture (shot, zone), derived receiver, court SVG heatmaps, serve & return stats | L3 scoring and tag mode work; heatmaps match fixtures | `specs/S9-deep-analytics.md` (§6 S9a) |
| **S9b — Across matches** ✅ merged 2026-12-16 | Player and pair pages, trends, head-to-head, merging guests | Player, team and head-to-head pages correct within the on-device budget | `specs/S9-deep-analytics.md` (§6 S9b) |
| **S10a — Venue display (TV)** | Match TV and tournament court board, live pair stats in the snapshot, "Show on TV" | A TV runs a whole match and a tournament board without a reload; its stats equal the Stats tab | `specs/S10-venue-display.md` (draft, §7 S10a) |
| **S10b — Second-device stats** | A stats taker records L2/L3 tags on a second device while another device scores | Both devices work offline and the combined stats are correct; needs ADR-027 | `specs/S10-venue-display.md` (draft, §7 S10b) |

Note: deploying for real (S4) moved ahead of live broadcast (S5), because the overlay needs a public URL, and early deploys catch infrastructure issues sooner.

## Planned technical debt
- Drizzle 0.45 → 1.0 upgrade once 1.0 is GA (ADR-006).
