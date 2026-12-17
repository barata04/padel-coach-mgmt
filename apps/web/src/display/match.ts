// The match TV (S10 §3, U1, U4): the score fills the screen, readable from about 5 m. Rebuilt
// from each snapshot; the TV keeps no score of its own (ADR-001).
import type { LiveSnapshot, LiveStats } from "@padel-coach-mgmt/contracts";
import { type Conn, connLine, el, fill, timeOf } from "./dom.ts";
import type { TvOptions } from "./options.ts";
import type { TvWords } from "./words.ts";

const TEAMS = ["A", "B"] as const;

/**
 * The players change ends after the odd games of a set: while the next game hasn't started,
 * the TV shows the stats full screen (S10 D6). Tie-breaks change ends inside the game; skipped.
 */
export function atChangeOfEnds(s: LiveSnapshot): boolean {
  if (s.status !== "live" || s.isTieBreak || s.isMatchTieBreak) return false;
  if (s.points.A !== "0" || s.points.B !== "0") return false;
  return (s.games.A + s.games.B) % 2 === 1;
}

const pct = (won: number, of: number) => (of > 0 ? `${Math.round((won / of) * 100)}%` : "–");

/** The stats rows shown: label, then A's and B's values (pair level only, S10 D6). */
export function statRows(st: LiveStats, w: TvWords): [string, string, string][] {
  const rows: [string, string, string][] = [
    [w.pointsWon, String(st.pointsWon.A), String(st.pointsWon.B)],
    [
      w.serveWon,
      `${st.servicePointsWon.A}/${st.servicePoints.A} · ${pct(st.servicePointsWon.A, st.servicePoints.A)}`,
      `${st.servicePointsWon.B}/${st.servicePoints.B} · ${pct(st.servicePointsWon.B, st.servicePoints.B)}`,
    ],
    [
      w.breaks,
      `${st.breakPointsWon.A}/${st.breakPoints.A}`,
      `${st.breakPointsWon.B}/${st.breakPoints.B}`,
    ],
    [w.longestRun, String(st.longestRun.A), String(st.longestRun.B)],
  ];
  if (st.shots) {
    rows.push([w.winners, String(st.shots.winners.A), String(st.shots.winners.B)]);
    rows.push([w.errors, String(st.shots.errors.A), String(st.shots.errors.B)]);
  }
  return rows;
}

function statsTable(s: LiveSnapshot, st: LiveStats, w: TvWords, className: string): HTMLElement {
  const table = el("table", className);
  table.dataset.testid = className === "stats-panel" ? "stats-panel" : "stats-strip";
  const caption = el("caption", "", className === "stats-panel" ? w.changeEnds : w.stats);
  const head = el("thead");
  const hr = el("tr");
  hr.append(el("td"));
  for (const t of TEAMS) {
    const th = el("th", "", s.pairs[t]);
    th.setAttribute("scope", "col");
    hr.append(th);
  }
  head.append(hr);
  const body = el("tbody");
  for (const [label, a, b] of statRows(st, w)) {
    const tr = el("tr");
    const th = el("th", "", label);
    th.setAttribute("scope", "row");
    tr.append(th, el("td", "", a), el("td", "", b));
    body.append(tr);
  }
  table.append(caption, head, body);
  return table;
}

function badgeOf(s: LiveSnapshot, w: TvWords): string {
  if (s.status !== "live") return "";
  return [
    s.pressure.decisive ? w[s.pressure.decisive] : null,
    s.pressure.kind ? w[s.pressure.kind] : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function renderMatch(
  root: HTMLElement,
  s: LiveSnapshot,
  o: TvOptions,
  w: TvWords,
  conn: Conn,
  qr: HTMLElement | null,
): void {
  const live = s.status === "live";
  const main = el("main", "tv-match");
  main.append(el("h1", "sr-only", `${s.pairs.A} – ${s.pairs.B}`));

  const board = el("section", "score");
  board.setAttribute("aria-label", `${s.pairs.A} – ${s.pairs.B}`);
  board.setAttribute("aria-live", "polite");
  for (const team of TEAMS) {
    const row = el("div", "row");
    row.dataset.team = team;
    const dot = el("i", `dot${live && s.serverTeam === team ? " on" : ""}`);
    if (live && s.serverTeam === team) {
      dot.setAttribute("role", "img");
      dot.setAttribute("aria-label", w.serving);
    }
    row.append(dot, el("span", "name", s.pairs[team]));
    const sets = el("span", "sets");
    for (const set of live ? s.sets.slice(0, -1) : s.sets) {
      sets.append(el("span", `set${set.winner === team ? " won" : ""}`, String(set[team])));
    }
    row.append(sets);
    if (live) {
      if (!s.isMatchTieBreak) row.append(el("span", "games", String(s.games[team])));
      const points = el("span", "points", s.points[team]);
      points.dataset.testid = `tv-points-${team}`;
      row.append(points);
    }
    board.append(row);
  }
  main.append(board);

  const foot = el("footer", "foot");
  const status = live
    ? w.live
    : s.status === "finished"
      ? w.final
      : s.scheduledAt
        ? fill(w.startsAt, { time: timeOf(s.scheduledAt, o.lang) })
        : w.notStarted;
  foot.append(el("span", `status ${s.status}`, status));
  const badge = badgeOf(s, w);
  if (badge) foot.append(el("span", "badge", badge));
  const c = connLine(conn, w);
  if (c) foot.append(c);
  main.append(foot);

  if (o.stats && s.stats) {
    if (atChangeOfEnds(s)) main.append(statsTable(s, s.stats, w, "stats-panel"));
    else main.append(statsTable(s, s.stats, w, "stats-strip"));
  }
  if (qr) main.append(qr);
  root.replaceChildren(main);
}
