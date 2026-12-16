// Draws the overlay from a snapshot: plain DOM, rebuilt on each update (a few dozen nodes).
import type { LiveSnapshot } from "@padel-coach-mgmt/contracts";

export type Snap = LiveSnapshot;

export interface Options {
  readonly layout: "bug" | "bar";
  readonly pos: "tl" | "tr" | "bl" | "br";
  readonly theme: "dark" | "light";
  readonly lang: "pt" | "en";
  readonly sets: boolean;
  readonly scale: number;
}

export interface Words {
  readonly live: string;
  readonly final: string;
  readonly scheduled: string;
  readonly reconnecting: string;
  readonly golden: string;
  readonly star: string;
  readonly match: string;
  readonly set: string;
  readonly break: string;
  /** "{n}", "{pa}", "{pb}", "{ba}" and "{bb}" are filled in (S6 D9). */
  readonly setLine: string;
}

/**
 * The bar's line about the set just ended: pair-level points and breaks (S6 D9), shown until
 * the first game of the next set is won, and at the end of the match.
 */
export function setLine(s: Snap, w: Words): string | null {
  const live = s.status === "live";
  if (live && s.games.A + s.games.B > 0) return null;
  if (s.status === "scheduled") return null;
  const ended = live ? s.sets.slice(0, -1) : s.sets;
  const i = ended.length - 1;
  const stats = ended[i]?.stats;
  if (!stats) return null;
  return w.setLine
    .replace("{n}", String(i + 1))
    .replace("{pa}", String(stats.pointsWon.A))
    .replace("{pb}", String(stats.pointsWon.B))
    .replace("{ba}", String(stats.breaks.A))
    .replace("{bb}", String(stats.breaks.B));
}

/** Reads the overlay link's options; anything unknown falls back to the default. */
export function parseOptions(search: string): Options {
  const q = new URLSearchParams(search);
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const v = q.get(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  };
  const scale = Number(q.get("scale"));
  return {
    layout: pick("layout", ["bug", "bar"] as const, "bug"),
    pos: pick("pos", ["tl", "tr", "bl", "br"] as const, "tl"),
    theme: pick("theme", ["dark", "light"] as const, "dark"),
    lang: pick("lang", ["pt", "en"] as const, "en"),
    sets: q.get("sets") !== "0",
    scale: Number.isFinite(scale) && scale > 0 && scale <= 4 ? scale : 1,
  };
}

function el(tag: string, className: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function render(
  root: HTMLElement,
  s: Snap,
  previous: Snap | null,
  o: Options,
  w: Words,
  conn: { offline: boolean; reconnecting: boolean },
): void {
  const live = s.status === "live";
  const box = el("div", "box");
  for (const team of ["A", "B"] as const) {
    const row = el("div", "row");
    row.dataset.team = team;
    row.append(el("i", `dot${live && s.serverTeam === team ? " on" : ""}`));
    row.append(el("span", "name", s.pairs[team]));
    if (o.sets || o.layout === "bar") {
      for (const set of live ? s.sets.slice(0, -1) : s.sets) {
        row.append(el("span", `set${set.winner === team ? " won" : ""}`, String(set[team])));
      }
    }
    if (live) {
      if (!s.isMatchTieBreak) row.append(el("span", "games", String(s.games[team])));
      const points = el("span", "points");
      points.dataset.testid = `points-${team}`;
      points.append(el("span", "", s.points[team]));
      if (previous && previous.points[team] !== s.points[team]) points.classList.add("bump");
      row.append(points);
    }
    box.append(row);
  }

  const foot = el("div", "foot");
  const status = live ? w.live : s.status === "finished" ? w.final : w.scheduled;
  const badge = live
    ? [
        s.pressure.decisive ? w[s.pressure.decisive] : null,
        s.pressure.kind ? w[s.pressure.kind] : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  foot.append(el("span", "", status));
  if (badge) foot.append(el("span", "badge", badge));
  const line = o.layout === "bar" ? setLine(s, w) : null;
  if (line) {
    const e = el("span", "stats", line);
    e.dataset.testid = "set-stats";
    foot.append(e);
  }
  if (conn.offline) {
    const c = el("span", "conn");
    c.dataset.testid = "offline";
    c.append(el("i", ""));
    if (conn.reconnecting) c.append(document.createTextNode(w.reconnecting));
    foot.append(c);
  }
  box.append(foot);
  root.replaceChildren(box);
}
