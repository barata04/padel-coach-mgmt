# S2 — Scorer UI (offline only)

> Status: **DRAFT**. Section 4 lists open owner decisions. Claude Code must not implement S2 until they are resolved and this status is READY.

## 1. Goal
Score a real match end-to-end in the browser, on **any device** (phone, tablet, laptop), with no backend. Everything is stored locally (Dexie) and derived through `@padel-coach-mgmt/scoring-engine`. This is the first slice usable courtside.

## 2. Scope
- Match setup: format preset (from S1 presets) → players → serve order → starting sides.
- Live scoring at capture level **L1** (who won the point), undo, decisive-point receiver picker (S1 §4.1).
- Scoreboard: sets, games, current points, server, pressure flags (break/set/match/decisive point), change-of-ends prompt.
- Local match list (in progress / finished) and a simple finished-match summary (final score, points won per pair).
- Local players list with quick "add guest" by name.
- PWA install, offline after the first load.
- PT + EN strings (ADR-019).

Out of scope: backend, sync, auth (S3); L2/L3 detail entry UI (S6/S9), unless decision D2 below changes the event model now; analytics beyond the basic summary.

## 3. Device targets (owner clarification, 2026-12-15)
Not tablet-only. Ease of use on every device:

| Device | Layout | Input |
|---|---|---|
| Phone, portrait | Scoreboard on top, two point buttons **stacked** | Touch |
| Phone, landscape / tablet / laptop | Scoreboard on top, two point buttons **side by side** | Touch, mouse |
| Laptop | Same as tablet | **Keyboard shortcuts** (see D8) |

E2E (Playwright) runs at three viewports: phone portrait (390×844), tablet landscape (1180×820), laptop (1440×900).

## 4. Open decisions (owner)

| # | Topic | Recommendation | Alternative |
|---|---|---|---|
| D1 | Button sides | Buttons **follow the court**: each pair's button is on the side where they play, and the buttons swap on change of ends (with a clear "Change ends" screen). On stacked phone layout, the pair at the far end is on top | Fixed: pair A always left/top |
| D2 | Point details (affects engine) | Record the point on the first tap; details are added later through a new **`PointAnnotated { targetEventId, detail }`** event (small S1 amendment) | Hold the point until details are entered |
| D3 | Mis-tap protection | Ignore repeat taps within ~600 ms; one-tap undo with a 5-second "Point undone · Redo" bar; no confirm dialogs during play | Confirm dialog on undo |
| D4 | Screen and feedback | Screen Wake Lock during a match; visual flash + optional click sound (vibration where supported); high-contrast light theme by default, dark theme option | System theme only |
| D5 | Orientation / layout | Responsive per §3: one screen design, stacked on narrow portrait, side by side otherwise | Separate phone design |
| D6 | Match setup | Max 4 steps (preset → players → serve order → sides), with defaults so a quick match is 3 taps after picking players | Single long form |
| D7 | Safety net before sync | "Export match (JSON)" in the match menu, plus "Import" for restore | None until S3 |
| D8 | Keyboard shortcuts (laptop) | `←` / `→` = point for the pair on that side (follows D1); `Z` or `Backspace` = undo; `Y` = redo; `Esc` = match menu. Shown in a "?" help overlay | No shortcuts |

## 5. Done when
_To be completed once section 4 is decided._
