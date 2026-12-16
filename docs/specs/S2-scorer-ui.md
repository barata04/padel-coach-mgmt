# S2 — Scorer UI (offline only)

> Status: **READY** (2026-12-15). Decisions D1–D8 were made by the owner (§4), amended the same day by S1 decisions 12–15 (server choice, undo of corrections, receiver). Claude Code may implement this slice.

## 1. Goal
Score a real match end-to-end in the browser, on **any device** (phone, tablet, laptop), with no backend. Everything is stored locally (Dexie) and derived through `@padel-coach-mgmt/scoring-engine`. This is the first slice usable courtside.

## 2. Scope
- **Match setup** (D6):
  - A pre-match **form** creates a *scheduled* match: format preset, both pairs, optional context.
  - At the court, **Start match** asks for the first server (required) and the starting sides, then writes `MatchStarted`.
  - **Server choice** (S1 decisions 12–13): at the start of game 1 and game 2 of every set, and before points 1 and 2 of a match tiebreak, the scorer must pick which player of the serving pair serves (`ServerChosen`). The point buttons stay disabled until then. In set 1, the Start screen covers game 1.
- **Live scoring:**
  - Capture level **L1** (who won the point).
  - Undo and redo (D3).
  - Decisive-point receiver picker (S1 §4.1): the receiving pair's two players, nothing pre-selected, skippable.
  - Undo cancels the latest action: a point or a server choice (S1 decision 14).
- **Scoreboard:** sets, games, current points, server, pressure flags (break/set/match/decisive point), a sides indicator and a change-of-ends prompt.
- **Matches:** a local match list (scheduled / in progress / finished) and a simple finished-match summary (final score, points won per pair).
- **Players:** a local players list with quick "add guest" by name.
- **Backup (D7):** export and import of a match as JSON.
- **App:** PWA install, offline after the first load, PT + EN strings (ADR-019).

Out of scope:
- Backend, sync and auth (S3).
- The L2/L3 detail entry UI and the `PointAnnotated` engine event (S6, see D2).
- Analytics beyond the basic summary.

## 3. Device targets (owner clarification, 2026-12-15)
Not tablet-only. Ease of use on every device:

| Device | Layout | Input |
|---|---|---|
| Phone, portrait (portrait **and** width < 600 px) | Scoreboard on top, two point buttons **stacked**, pair A on top | Touch |
| Phone, landscape | Compact scoreboard on top (short-height rule), two point buttons **side by side** | Touch |
| Tablet (portrait or landscape) / laptop | Scoreboard on top, two point buttons **side by side**, pair A on the left | Touch, mouse |
| Laptop | Same as tablet | **Keyboard shortcuts** (D8) |

E2E (Playwright) runs at three viewports: phone portrait (390×844), tablet landscape (1180×820) and laptop (1440×900).

## 4. Decisions (owner, 2026-12-15)

| # | Topic | Decision |
|---|---|---|
| D1 | Button sides | **Fixed** for the first version. Pair A is always on the left in side-by-side layouts and on top when stacked, and each button shows the pair's names. The owner sometimes watches from behind the back glass, so the court's sides don't reliably match the screen. The engine's `sides` drives only the "Change ends" prompt and a sides indicator. "Follow the court" may be revisited later |
| D2 | Point details | **Record on the first tap, annotate later** through a future `PointAnnotated { targetEventId, detail }` event. This is the accepted direction, but the engine change is **deferred to S6**, when the L2 entry UI first needs it. S2 is L1 only. The decisive-point receiver is chosen *before* the point (pre-filled picker), so it travels in `PointPlayed.detail.receiver` |
| D3 | Mis-tap protection | (1) Point taps within ~600 ms of the previous one are ignored, across **both** buttons. (2) One-tap undo voids the latest effective point. (3) A 5-second "Point undone · Redo" bar follows each undo; repeated undos keep the bar and only the latest can be redone. (4) Redo scores the point again as a **new** `PointPlayed` with the same winner and detail, because voids can't be voided. Undo also cancels a server choice (S1 decision 14); the choice is then asked again and there is no Redo for it. (5) No confirm dialogs during play |
| D4 | Screen and feedback | Screen Wake Lock during a match, reacquired on `visibilitychange`. A visual flash on every point. Click sound and vibration are optional, **off by default**; vibration works only where supported, never on iOS. A light high-contrast theme is the default, with a **manual** dark-theme toggle that doesn't follow the system setting. *Amended 2026-12-16 by S3c D1 (the scorer is dark, as designed) and D7 (Light, Dark and Auto; Light stays the default).* |
| D5 | Layout | One responsive design per §3: stacked buttons only on narrow portrait, side by side otherwise (tablet portrait included). Phone landscape uses a compact scoreboard so the buttons keep ≥ 64 px |
| D6 | Match setup | **Single form, filled in before the match.** (1) It creates a `scheduled` match with no events: format, pairs, context. It can be edited until the match starts and is locked afterwards. (2) **Start match** at the court asks "Who serves first?" (four player buttons, required) and the starting sides (default, editable), then writes `MatchStarted`. (3) The serving player is then picked at the start of game 1 and game 2 of every set (S1 decisions 12–13; replaces "change serve order at set start"). (4) A wrong side is fixed at any time with `SidesCorrected` |
| D7 | Safety net before sync | **Export match (JSON)** and **Import** from the match menu. (1) The file format carries a `version` field from day one and is the contract S3 must accept. (2) Imports are validated with Zod schemas in `packages/contracts`, brought forward from S3. (3) If the match id already exists, the match is imported as a copy with new ids. (4) The app calls `navigator.storage.persist()` at first launch |
| D8 | Keyboard shortcuts | `←` = point for pair A, `→` = point for pair B, always (fixed buttons, D1). `Z`/`Backspace` = undo, `Y` = redo, `Esc` = match menu, `Enter` = confirm "Change ends", `1`/`2` = pick the server when a server choice is due, or the receiver on a decisive point, `?` = help overlay. Shortcuts are ignored while focus is in a text field and for auto-repeated keys, and the D3 guard applies. Keys are matched by physical key (`event.code`) |

## 5. Done when
1. **E2E at all three viewports** (§3) covers:
   - creating a match with the form, editing it, and seeing it locked once started;
   - starting a match, where the first server is required;
   - a full match to completion, including a tiebreak, a decisive point with the receiver picker, change-of-ends prompts and the required server choices at games 1 and 2 of every set (and points 1 and 2 of a match tiebreak);
   - undo and redo, including several undos in a row, undo of a server choice and the 600 ms repeat guard;
   - export and re-import of a match, including import as a copy when the id exists.
2. **A keyboard-only match** is scored end to end on the laptop viewport (D8). Shortcuts don't fire while typing in the form.
3. **Offline:** after the first load, the app installs and scores a full match with the network disabled. Data survives a reload.
4. **Derived score:** the scoreboard is always derived from the Dexie event log through the scoring engine, with no stored score (CLAUDE.md, ADR-001). After a reload, the replayed state equals the pre-reload state.
5. **Wake Lock** is requested when a match is in progress and reacquired after the tab becomes visible again. Absence of the API is handled without errors.
6. **Strings:** no hard-coded user-facing strings; PT and EN are both complete.
7. **Touch targets:** point, undo and confirm controls on the scoring screen are ≥ 64 px in every layout, and contrast meets WCAG AA in both themes.
8. **A real match** is scored on a device with no backend (roadmap "done when").
