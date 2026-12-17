// The tournament court board (S10 §3, U2): the live courts, up next, and the standings between
// rounds. Names and scores come from the public tournament (S8 D9); the TV derives the rest with
// the same tournament model as the public page.
import type { PublicTournament } from "@padel-coach-mgmt/contracts";
import type { Fixture } from "@padel-coach-mgmt/tournaments";
import { publicView } from "@/domain/tournament";
import { type Conn, connLine, el, fill, timeOf } from "./dom.ts";
import type { TvOptions } from "./options.ts";
import type { TvWords } from "./words.ts";

/** A finished match stays on the board this long after the TV saw it end (S10 D7). */
export const FINISHED_STAYS_MS = 2 * 60_000;
/** Courts beyond one screen are paged at this interval (S10 D7). */
export const PAGE_MS = 15_000;

export interface BoardCourt {
  readonly fixtureId: string;
  readonly court: string | null;
  readonly a: string;
  readonly b: string;
  readonly sets: readonly { readonly A: number; readonly B: number }[];
  readonly points: { readonly A: string; readonly B: string } | null;
  readonly serverTeam: "A" | "B" | null;
  readonly finished: boolean;
  readonly winner: "A" | "B" | null;
}

export interface BoardNext {
  readonly fixtureId: string;
  readonly court: string | null;
  readonly time: string | null;
  readonly a: string;
  readonly b: string;
}

export interface BoardTable {
  readonly title: string;
  readonly social: boolean;
  readonly rows: readonly {
    readonly name: string;
    readonly played: number;
    readonly won: number;
    readonly points?: number;
  }[];
}

export interface BoardModel {
  readonly name: string;
  readonly courts: readonly BoardCourt[];
  readonly next: readonly BoardNext[];
  readonly tables: readonly BoardTable[];
  readonly champion: string | null;
}

const byTimeThenRound = (x: Fixture, y: Fixture) =>
  (x.time ?? "~").localeCompare(y.time ?? "~") || x.round - y.round;

/**
 * What the board shows. `recentlyFinished` are the fixtures the TV saw end in the last
 * FINISHED_STAYS_MS; other finished matches have left the board.
 */
export function boardModel(
  p: PublicTournament,
  recentlyFinished: ReadonlySet<string>,
  w: TvWords,
): BoardModel {
  const view = publicView(p);
  if (!view) return { name: p.name, courts: [], next: [], tables: [], champion: null };
  const side = (f: Fixture, s: "A" | "B") => view.sideName(f, s) ?? "–";
  const courts: BoardCourt[] = [];
  for (const f of view.draw.fixtures) {
    const m = p.matches[f.id];
    if (!m) continue;
    const finished = m.status === "finished";
    if (finished && !recentlyFinished.has(f.id)) continue;
    courts.push({
      fixtureId: f.id,
      court: f.court ?? null,
      a: side(f, "A"),
      b: side(f, "B"),
      sets: m.sets,
      points: finished ? null : m.points,
      serverTeam: finished ? null : (m.serverTeam ?? null),
      finished,
      winner: m.winner,
    });
  }
  courts.sort((x, y) =>
    (x.court ?? "~").localeCompare(y.court ?? "~", undefined, { numeric: true }),
  );
  const next = view.draw.fixtures
    .filter((f) => !p.matches[f.id] && view.tour.status(f) === "ready")
    .sort(byTimeThenRound)
    .slice(0, 6)
    .map((f) => ({
      fixtureId: f.id,
      court: f.court ?? null,
      time: f.time ?? null,
      a: side(f, "A"),
      b: side(f, "B"),
    }));
  const tables: BoardTable[] = view.draw.social
    ? [
        {
          title: w.leaderboard,
          social: true,
          rows: view.tour
            .leaderboard()
            .slice(0, 10)
            .map((r) => ({
              name: view.playerName(r.playerId),
              played: r.played,
              won: r.won,
              points: r.points,
            })),
        },
      ]
    : view.draw.groups.map((g) => ({
        title: view.draw.groups.length > 1 ? fill(w.group, { name: g.name }) : w.standings,
        social: false,
        rows: view.tour.standings(g.id).map((r) => ({
          name: view.entryName(r.entryId) ?? "?",
          played: r.played,
          won: r.won,
        })),
      }));
  return { name: p.name, courts, next, tables, champion: view.championName() };
}

function courtCard(c: BoardCourt, w: TvWords): HTMLElement {
  const card = el("article", `court${c.finished ? " finished" : ""}`);
  card.dataset.testid = "tv-court";
  const label = c.court ? fill(w.court, { name: c.court }) : "";
  card.setAttribute("aria-label", label || `${c.a} – ${c.b}`);
  const head = el("header", "court-head");
  head.append(el("span", "court-name", label), el("span", "", c.finished ? w.final : w.live));
  card.append(head);
  for (const team of ["A", "B"] as const) {
    const row = el("div", `row${c.winner === team ? " won" : ""}`);
    const serving = c.serverTeam === team;
    const dot = el("i", `dot${serving ? " on" : ""}`);
    if (serving) {
      dot.setAttribute("role", "img");
      dot.setAttribute("aria-label", w.serving);
    }
    row.append(dot, el("span", "name", team === "A" ? c.a : c.b));
    const sets = el("span", "sets");
    for (const s of c.sets) sets.append(el("span", "set", String(s[team])));
    row.append(sets);
    if (c.points) row.append(el("span", "points", c.points[team]));
    card.append(row);
  }
  return card;
}

function table(t: BoardTable, w: TvWords): HTMLElement {
  const tbl = el("table", "standings");
  tbl.dataset.testid = "tv-standings";
  tbl.append(el("caption", "", t.title));
  const head = el("thead");
  const hr = el("tr");
  const cols = [
    "#",
    t.social ? w.player : w.pair,
    w.played,
    w.won,
    ...(t.social ? [w.points] : []),
  ];
  for (const c of cols) {
    const th = el("th", "", c);
    th.setAttribute("scope", "col");
    hr.append(th);
  }
  head.append(hr);
  const body = el("tbody");
  t.rows.forEach((r, i) => {
    const tr = el("tr");
    tr.append(
      el("td", "", String(i + 1)),
      el("td", "name", r.name),
      el("td", "", String(r.played)),
      el("td", "", String(r.won)),
    );
    if (t.social) tr.append(el("td", "", String(r.points ?? 0)));
    body.append(tr);
  });
  tbl.append(head, body);
  return tbl;
}

export function renderBoard(
  root: HTMLElement,
  m: BoardModel,
  o: TvOptions,
  w: TvWords,
  conn: Conn,
  now: number,
  qr: HTMLElement | null,
): void {
  const main = el("main", "tv-board");
  const head = el("header", "board-head");
  head.append(el("h1", "", m.name));
  const c = connLine(conn, w);
  if (c) head.append(c);
  main.append(head);

  const content = el("section", "board-main");
  if (m.champion) {
    const champ = el("p", "champion", `${w.champion}: ${m.champion}`);
    champ.dataset.testid = "tv-champion";
    content.append(champ);
  }
  if (m.courts.length > 0) {
    content.setAttribute("aria-label", w.onCourt);
    const pages = Math.ceil(m.courts.length / o.courts);
    const page = Math.floor(now / PAGE_MS) % pages;
    const grid = el("div", `courts n${Math.min(o.courts, m.courts.length)}`);
    for (const court of m.courts.slice(page * o.courts, (page + 1) * o.courts)) {
      grid.append(courtCard(court, w));
    }
    content.append(grid);
    if (pages > 1) {
      const p = el("p", "page", fill(w.page, { n: page + 1, m: pages }));
      p.dataset.testid = "tv-page";
      content.append(p);
    }
  } else {
    // Between rounds: the standings (S10 §3).
    if (!m.champion) content.append(el("p", "idle", w.noLive));
    const tables = el("div", "tables");
    for (const t of m.tables) tables.append(table(t, w));
    content.append(tables);
  }
  main.append(content);

  const side = el("aside", "board-side");
  side.setAttribute("aria-label", w.upNext);
  if (m.next.length > 0) {
    side.append(el("h2", "", w.upNext));
    const list = el("ol", "next");
    list.dataset.testid = "tv-next";
    for (const n of m.next) {
      const li = el("li");
      const when = [
        n.court ? fill(w.court, { name: n.court }) : "",
        n.time ? timeOf(n.time, o.lang) : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (when) li.append(el("span", "when", when));
      li.append(el("span", "who", `${n.a} – ${n.b}`));
      list.append(li);
    }
    side.append(list);
  }
  if (qr) side.append(qr);
  main.append(side);
  root.replaceChildren(main);
}
