# S3c — UI refresh (Courtside)

> Status: **READY** (2026-12-16). The owner decided D1–D10 (§6). D1 and D2 differ from the draft's recommendation: the scorer is dark as designed (amends S2 D4), and player profile data comes in from the start. Claude Code may implement this slice.

## 1. Goal
Give the app the "Courtside" look and structure from the owner's Claude Design session, **for the features that exist today**: a clear app shell with tabs, a calmer and more legible scorer, and screens that put the important information first. Nothing the app does today is lost. The one new piece of domain data is the player profile (D2, §3.5).

Source design: the claude.ai design canvas "Padel Coach Mgmt UI redesign" (16 boards, 2026-12-15). Baseline screenshots of the current UI: the design review page built on 2026-12-15 (36 screens at three viewports).

Already settled, and not reopened here:
- ADR-011: shadcn/ui (Radix + Tailwind), with a courtside variant whose touch targets are ≥ 64 px.
- ADR-012: TanStack Router. ADR-014: Zustand for UI state only; the score is always derived from events.
- ADR-015: Recharts via shadcn/ui charts, and custom SVG. No other chart library.
- ADR-018: e2e at phone portrait, tablet landscape and laptop.
- ADR-019: every string in PT and EN.
- S2 D1 (fixed button sides: pair A left or on top), D3 (mis-tap protection, no confirm dialogs in play), D5 (layout rules) and D8 (keyboard shortcuts) stay as they are. S2 D4 is amended by D1 here (the scorer's colours) and D7 (theme options).

## 2. What the design proposes, and where each part lands

| Board | This slice | Later |
|---|---|---|
| Foundations (colour, type, buttons, status chips) | Yes, adjusted for contrast (D5, D6) | |
| Sitemap: tabs, sidebar, global +, live-score bar | Yes, four tabs (D3) | Tournaments tab in S8 |
| Home dashboard | Live match, today's matches, this month's counts (D4) | Trends, court time per player: S9 |
| Matches: day strip, All / Live / Upcoming / Results | Yes | |
| Match detail: header, Summary, Points | Yes | |
| Match detail: Stats tab | No (D9) | S6 |
| Live score | Yes, restyled; every current flow kept (§3.4) | |
| New match | Yes | |
| Players list | Yes, as designed: profile data (D2, §3.5), matches played, win rate and last-5 form | |
| Player detail, Teams, Team detail | No | S9 (cross-match analytics, partners, head to head) |
| Tournaments, Tournament detail | No | S8 |
| Profile and settings | Yes (D8) | Club, roles: not planned |
| Laptop dashboard with sidebar | Yes, limited to the data in the Home row above | |

The design's sample data (a club name, "Owner · Coach", 142 matches, levels, win rates) shows where things go. It is not a promise of features.

## 3. Scope
### 3.1 Foundations
- **Tokens** in `apps/web/src/styles.css` (Tailwind `@theme`), light and dark:
  - ink `#0B1220`, ground `#F4F5F7`, muted text `#5B6473`;
  - the "next action" accent, lime `#C6F432`;
  - one fixed colour per pair, used wherever that pair appears: blue `#2457F5` for A, coral `#FF6B4A` for B (D5).
- **Contrast rules** (WCAG 2.2 AA), checked by a unit test over the token pairs actually used:
  - body text ≥ 4.5:1;
  - large text, icons and component boundaries ≥ 3:1.
  - Measured on 2026-12-16: white on pair-A blue 5.6:1; ink on lime 14.6:1; ink on coral 6.7:1.
  - Two failures that set rules: **lime on white is 1.3:1**, so lime is only ever a background behind ink. **Coral on white is 2.8:1**, so pair B's colour can't be text or a thin marker on a light background; text there uses a darker shade of coral (D5).
- **Type** (D6): Space Grotesk 700 for scores and big numbers, Inter for everything else, with tabular figures for scores.
- **Buttons:**
  - one lime "next action" button per screen at most;
  - primary (ink), secondary (outline), destructive;
  - 64 px tall where used courtside, 44 px minimum elsewhere.
- **Status chips** always pair an icon with words, never colour alone:
  - Synced; Offline · N saved here; Scored on another device; Needs review;
  - Golden point; Set point; Tiebreak; Change ends.
- **Pair identity:** two-letter initials ("AN BE") in the pair's colour, used in lists, headers and the scorer.

### 3.2 App shell and navigation (D3)
- **Phone:** a bottom tab bar (Home, Matches, Players, Profile). Each tab item is ≥ 64 px tall with an icon and a label.
- **Tablet:** the same tab bar. List screens may show their detail beside them (split view) in landscape.
- **Laptop:** a left sidebar with the same entries, plus the sync status and "+ New match" with the shortcut `N`.
- **Global "+ New match"** on every overview screen.
- **Live-score bar** above the tabs while a match is live, whether it's scored on this device or elsewhere. It shows both pairs, the current score and "Score ›". It opens the scorer, or the read-only view when the match is scored elsewhere.
- **The scorer is full-screen**, with no tab bar or sidebar. The current back arrow returns to where the user came from.
- **Routes:** the existing routes stay; new ones are `/matches` and `/profile`. `/` becomes Home. Deep links still work, and the service worker's navigation fallback is unchanged.

### 3.3 Screens
- **Home** (D4):
  - the live match card, as in the design;
  - "Today": the scheduled matches, with a link to all matches;
  - "This month": counts worked out from the matches on the device, compared with last month: matches, points tracked, players.
  - A first-run empty state with one action, "New match".
- **Matches:**
  - a day strip centred on today, plus the filters All, Live, Upcoming and Results;
  - rows show the time or "FT", the duration, both pairs in their colours, and the score of each set, with the winner in bold;
  - search by player name;
  - the "Scored on another device" and "Needs review" chips stay;
  - delete moves into the match detail screen, behind its existing confirmation.
- **Match detail** (new; replaces the summary screen):
  - **Header:** pair identities, the result in sets, the scores of each set, format, venue and court, and duration.
  - **Summary:** the winner and how the match ended (finished, retirement, walkover, abandoned or time limit), points won by each pair, points played, and a one-line description of the match. The description is built from the event log by fixed rules, never generated text.
  - **Points:** the point-by-point log, newest first, with the winner in their pair's colour, the score after each point, and tags (break point, set point, match point, golden point, tiebreak, change of ends).
  - **Actions:** Start, Edit and Delete for scheduled matches; Continue scoring or View for live ones; export JSON for all. The refused-points review stays at its route, reached from the "Needs review" chip.
- **Live score:** see §3.4.
- **New match:**
  - preset cards, with "Customise" opening the current format fields;
  - **pair slots**: Pair A and Pair B, each with two players, "vs" between them, and "Add player" with quick guest creation;
  - each chosen player shows their level and preferred side, so the scorer can check the pairs make sense;
  - "Details · optional" (type, when, venue and court) collapsed into rows that open on tap;
  - a sticky "Create match" button that says what's missing ("Choose 1 more player to continue");
  - "Import" moves to this screen's header.
  - React Hook Form + Zod and the validation stay as they are.
- **Players** (D2):
  - a searchable list with filters All, Members and Guests, sorted by win rate, matches played or name;
  - each row: an avatar with initials, the name, level, preferred side, matches played, win rate and the last five results (won or lost), as in the design;
  - matches, win rate and form are worked out from the finished matches on the device, and nothing derived is stored;
  - add and edit a player with the profile fields in §3.5. A guest can still be created from a name alone and completed later.
- **Profile** (D8):
  - identity: your name and email from the account, or "Not signed in";
  - preferences: language, theme (D7), sound and vibration;
  - data and sync: the sync state with its last time, import a match, passkeys (list and add);
  - sign out.

### 3.4 The scorer: what must survive the restyle
The design's scorer board is a simplified prototype. The real scorer keeps every S2 and S3 behaviour, restyled:
- **Scoreboard and identity:**
  - the scoreboard: sets, games, points, the server dot, situation badges, and the sides line;
  - pair names and colours on the point buttons, fixed sides (S2 D1).
- **Prompts in play, inline and never modal:**
  - the change-of-ends prompt;
  - the server choice at games 1 and 2 of every set and points 1–2 of a match tiebreak;
  - the decisive-point receiver picker.
- **Correcting and controlling:**
  - undo, and redo with its 5 s bar, the 600 ms guard and the point flash;
  - wake lock, sound and vibration;
  - the match menu: export, correct sides, end match (reason and winner), quick settings (D8), keyboard help, back to matches;
  - keyboard shortcuts (S2 D8).
- **Sync and other devices:**
  - the compact sync status, now with words as well as an icon ("Offline · 4");
  - the read-only "Scored on another device" view with "Take over scoring";
  - "Scoring moved to another device" and the review flow (S3b).
- **Theme:** the design's dark scorer, in both app themes (D1).

### 3.5 Player profile data (D2)
The fields the domain model already lists for a player (`docs/01-domain-model.md` §2), all optional so a guest can still be a name only:

| Field | Values | Shown as |
|---|---|---|
| `fullName` | text, up to 120 characters | Profile and list; `displayName` stays the short name used on the scoreboard |
| `level` | 1.0–7.0 in steps of 0.5 | "Level 4.5" |
| `preferredSide` | `drive` (right), `reves` (left), `both` | "Right side", "Left side", "Either side" (PT: "Direita", "Esquerda", "Ambos") |
| `dominantHand` | `right`, `left` | "Right-handed", "Left-handed" |
| `club` | text, up to 80 characters | Under the name |

- **Database:** a generated migration adds the five nullable columns to `players`. Drizzle stays on 0.45.x and `drizzle-kit push` is never used.
- **Contracts and API:** `PlayerUpload` and `PulledPlayer` gain the fields. They're optional, so an older app version that leaves them out still syncs. `PUT /api/players/:id` stores them under the same last-write-wins rule (S3 D8), and the pull returns them.
- **Device:** local players gain the fields. They are not indexed, so no Dexie version change is needed (decided while building, 2026-12-16). Export and import carry them; the export format version stays 1, because the fields are optional.
- `photoUrl` is left out, since it needs file storage, which no slice has planned yet.

### 3.6 Out of scope
- Match statistics (the Stats tab, D9: S6).
- Teams, player and team detail, and head to head (S9). Tournaments (S8). Live updates on the dashboard faster than the 30 s refresh (S5).
- Clubs as an entity, and roles: a player's club is plain text (§3.5). Changes to the scoring engine or the sync protocol; the API changes only for the player fields (§3.5).

## 4. Approach
- Restyle the shadcn/ui components through the tokens first. Then add the app shell as a TanStack Router layout route, then rebuild the screens one at a time, each with its e2e test updated in the same commit.
- **No new libraries** except the fonts (D6). Icons stay on `lucide-react`; the design's icons are mapped to Lucide equivalents.
- **Lists, counts and the point log** are derived from Dexie with `useLiveQuery`, like the current list. No new stored state.
- **Accessibility:**
  - the tab bar is a `nav` with `aria-current`;
  - chips are text, not colour alone;
  - focus is visible, and the `a11y.spec.ts` axe checks run on every new screen.

## 5. Tests
- **E2E for player profiles:** create a player with every field, edit it, see it in the list, in New match and on a second device after sync.
- **The existing e2e suite keeps passing,** with selectors updated where screens moved. The full match, undo and redo, keyboard, export and import, offline, sync, takeover and upload specs cover the flows in §3.4.
- **New e2e tests at all three viewports:**
  - tab and sidebar navigation;
  - the live-score bar appearing and opening the scorer;
  - the Matches filters and day strip;
  - match detail with Summary and Points;
  - the New match pair slots and the "missing" hint;
  - Profile changes taking effect (language, theme);
  - passkey list.
- **Integration tests (Postgres):** the profile fields round-trip through `PUT` and the pull, last write wins on them, and an upload without them still succeeds (§3.5).
- **Unit tests:**
  - token contrast pairs (§3.1);
  - the player row's matches, win rate and form, including guests and unfinished matches;
  - export and import with the profile fields;
  - the month counts on Home;
  - the point-log tags and score-after-point;
  - the match description rules.
- **Visual review:** the 36-screen screenshot set is regenerated at the three viewports for the owner to compare with the baseline. It isn't a gate.

## 6. Decisions (owner, 2026-12-16)
D3–D10 were decided as recommended. D1 and D2 were decided differently from the draft's recommendation, as recorded below.

| # | Topic | Decision | Alternative (not chosen) |
|---|---|---|---|
| D1 | The scorer's colours | **As designed: the scorer is dark**, in both app themes: ink background, white and lime score figures, pair colours on the buttons. This amends S2 D4's light scorer for daylight. Contrast follows §3.1, and courtside legibility in sunlight is checked on the owner's phone before merge | Keep the scorer light by default, with the dark scorer as its dark theme (the draft's recommendation) |
| D2 | Player profile data | **As much information as possible from the start:** the profile fields of §3.5 are added now across the database, API, sync and forms. The Players list shows them with matches played, win rate and last-5 form, as designed. Player detail, Teams and head to head stay in S9 | Names and guest flag only until S6/S9 (the draft's recommendation) |
| D3 | Navigation | **Four tabs now** (Home, Matches, Players, Profile). Tournaments joins in S8. A bottom bar on phone and tablet, a sidebar on laptop | Five tabs now, with Tournaments as "coming soon"; or only restyle the current single home screen |
| D4 | What Home shows | **The live match, today's matches, and three counts for this month vs last month** (matches, points tracked, players), from data the device already has | No dashboard; Home is the Matches list until S9 |
| D5 | Pair colours | **Blue for A and coral for B.** Coral is a fill behind ink text; a darker coral is used wherever pair B's colour is text or a thin marker on a light background (≥ 4.5:1). A contrast unit test guards it | Keep today's blue and yellow |
| D6 | Fonts (a new dependency) | **Space Grotesk and Inter, bundled** from `@fontsource` packages (SIL OFL 1.1, compatible with AGPL-3.0) and precached by the service worker, so they work offline. Nothing loads from Google | System fonts only |
| D7 | Theme options | **Light, Dark and Auto, defaulting to Light.** This amends S2 D4's manual-only toggle | Light and Dark only |
| D8 | Settings while scoring | **A small settings sheet in the scorer's menu** (theme, sound, vibration, language). Profile has the full list | Send the scorer to Profile and back |
| D9 | Match detail "Stats" tab | **Left for S6.** This slice ships Summary and Points | Build per-match stats now |
| D10 | Place on the roadmap | **S3c, before S4** | After S4 |

## 7. Done when
1. **The four tabs, the laptop sidebar, the global "+ New match" and the live-score bar** work at all three viewports.
2. **Home, Matches, Match detail (Summary and Points), New match, Players and Profile** match the design within the decisions in §6, and player profiles sync between devices (§3.5). They read the same in both themes and in PT and EN.
3. **Every behaviour listed in §3.4 still works.** The existing e2e suite passes, with only selector changes.
4. **The new e2e and unit tests in §5 pass.** The contrast test covers every token pair in use, and `a11y.spec.ts` has no violations on the new screens.
5. **The app still works fully offline**, including the fonts (D6), and installs as before.
6. **`pnpm check` and the e2e suite pass in CI,** with the Postgres integration tests. The migration is generated and committed, and the regenerated screenshot set is attached to the pull request.
7. **The owner has checked the dark scorer courtside** on a phone in daylight (D1).

## 8. Decisions made while building (Claude, for the owner, 2026-12-16)
The owner delegated these on 2026-12-16 ("go for all decisions yourself"); each is open to review in the pull request.

| # | Topic | Decision |
|---|---|---|
| B1 | Dexie version | Not bumped. The profile fields are not indexed, so local players simply gain them (§3.5). |
| B2 | Wire format of the profile | On upload, `null` clears a field and a field left out keeps the stored value, so an older app version can't wipe a profile. The device always sends all five fields. |
| B3 | Dark scorer (D1) | The scoreboard is dark in both themes, as designed. The panel with the point buttons follows the theme: light ground in Light, a dark card in Dark. Pair colours and button text are fixed in both. |
| B4 | Pair A in the dark theme | Pair A's fill stays `#2457F5` in every theme, because white text on the lighter `#4D7BFF` fails AA (3.9:1). The lighter blue is used only for thin marks on the night background. |
| B5 | Match detail route | `/matches/:id/details`. The old `/summary` route redirects to it. Live rows in lists open the scorer; other rows open the detail. |
| B6 | Import | In the New match header (an imported match opens at once) and in Profile → Data and sync. |
| B7 | Unsent players and matches | They count as pending changes in the sync status and start a sync, like points do. Before, a player edit alone waited for the next point or reconnect (an S3a gap the Players screen made visible). |
| B8 | Point flash and reduced motion | The flash plays only when the system allows motion. The e2e suite runs with reduced motion, which also cuts a ~0.9 s wait per tap that Playwright spent on the animation (present on `main` too). |
| B9 | e2e owner reset | `POST /api/e2e/reset-owner` deletes passkeys only, not sessions: deleting sessions signed out the other tests running in parallel (an S3b flake). |
| B10 | Signed-out avatar and chips | A person icon replaces "?" initials. Every sync chip, the compact one included, shows words ("Sign in", "Offline · 4", "Synced"). |
| B11 | One lime action per screen | Players keeps lime for "Add player"; its "+ New match" is an outline icon. Home, Matches and Profile use the lime "+". Laptops use the sidebar's "+ New match" (`N`). |
| B12 | Screenshot set | A 12-screen set at the three viewports replaces the 36-screen capture for review; it covers every new screen. |
