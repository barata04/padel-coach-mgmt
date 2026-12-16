// Across matches (S9b): each match is replayed once into facts (who played, who won, and the
// numbers per player and pair), then player, pair and head-to-head views aggregate the facts.
// Pure, so it runs in the web app's worker (S9 D9). Merged players (D11) are resolved here, by
// alias, so events and matches never change.
import {
  type MatchEvent,
  type MatchFormat,
  type PlayerRef,
  type PointRecord,
  replay,
  type Team,
} from "@padel-coach-mgmt/scoring-engine";

export type CaptureLevel = "L1" | "L2" | "L3";

export interface CareerMatch {
  readonly id: string;
  /** When it was played (or created): an ISO date-time. */
  readonly date: string;
  readonly context: string;
  readonly tournamentId?: string | null;
  readonly captureLevel: CaptureLevel;
  readonly slots: Readonly<Record<PlayerRef, string>>;
  readonly format: MatchFormat;
  readonly events: readonly MatchEvent[];
}

export interface PlayerFacts {
  readonly team: Team;
  readonly servePoints: number;
  readonly serveWon: number;
  readonly returnPoints: number;
  readonly returnWon: number;
  readonly winners: number;
  readonly errors: number;
}

export interface SideFacts {
  readonly players: readonly [string, string];
  readonly pointsWon: number;
  readonly setsWon: number;
  readonly servePoints: number;
  readonly serveWon: number;
  readonly pressurePoints: number;
  readonly pressureWon: number;
}

export interface MatchFacts {
  readonly id: string;
  readonly date: string;
  /** "2026-12". */
  readonly month: string;
  readonly context: string;
  readonly tournamentId: string | null;
  readonly captureLevel: CaptureLevel;
  readonly finished: boolean;
  readonly winner: Team | null;
  readonly points: number;
  readonly sides: { readonly A: SideFacts; readonly B: SideFacts };
  /** By (resolved) player id. */
  readonly players: Readonly<Record<string, PlayerFacts>>;
}

/** Follows merge aliases to the player that counts (S9 D11); cycles stop where they loop. */
export function aliasResolver(mergedInto: ReadonlyMap<string, string>) {
  return (id: string): string => {
    const seen = new Set<string>();
    let current = id;
    while (mergedInto.has(current) && !seen.has(current)) {
      seen.add(current);
      current = mergedInto.get(current) as string;
    }
    return current;
  };
}

const TEAMS: readonly Team[] = ["A", "B"];
const REFS: readonly PlayerRef[] = ["A1", "A2", "B1", "B2"];
const teamOf = (p: PlayerRef): Team => (p.startsWith("A") ? "A" : "B");
const isPressure = (p: PointRecord) =>
  p.flags.isBreakPoint.length > 0 ||
  p.flags.isSetPoint.length > 0 ||
  p.flags.isMatchPoint.length > 0 ||
  p.flags.isDecisivePoint;

/** One match's facts, or null when its log doesn't replay or it never started. */
export function factsOf(
  m: CareerMatch,
  resolve: (id: string) => string = (x) => x,
): MatchFacts | null {
  const r = replay(m.format, m.events);
  if (!r.ok || r.state.status === "not_started") return null;
  const id = (ref: PlayerRef) => resolve(m.slots[ref]);
  const points = r.points;
  const side = (t: Team): SideFacts => {
    const served = points.filter((p) => teamOf(p.server) === t);
    const pressure = points.filter(isPressure);
    return {
      players: [id(`${t}1`), id(`${t}2`)],
      pointsWon: points.filter((p) => p.winner === t).length,
      setsWon: r.state.setsWon[t],
      servePoints: served.length,
      serveWon: served.filter((p) => p.winner === t).length,
      pressurePoints: pressure.length,
      pressureWon: pressure.filter((p) => p.winner === t).length,
    };
  };
  const players: Record<string, PlayerFacts> = {};
  for (const ref of REFS) {
    const team = teamOf(ref);
    const served = points.filter((p) => p.server === ref);
    const received = points.filter((p) => p.receiver === ref);
    const ended = points.filter((p) => p.detail?.byPlayer === ref && p.detail.outcome);
    const won = (o: string | undefined) => o === "winner" || o === "ace";
    players[id(ref)] = {
      team,
      servePoints: served.length,
      serveWon: served.filter((p) => p.winner === team).length,
      returnPoints: received.length,
      returnWon: received.filter((p) => p.winner === team).length,
      winners: ended.filter((p) => won(p.detail?.outcome)).length,
      errors: ended.filter((p) => !won(p.detail?.outcome)).length,
    };
  }
  return {
    id: m.id,
    date: m.date,
    month: m.date.slice(0, 7),
    context: m.context,
    tournamentId: m.tournamentId ?? null,
    captureLevel: m.captureLevel,
    finished: r.state.status === "finished",
    winner: r.state.winner,
    points: points.length,
    sides: { A: side("A"), B: side("B") },
    players,
  };
}

export interface Filters {
  /** Inclusive ISO dates ("2026-01-01"). */
  readonly from?: string;
  readonly to?: string;
  readonly contexts?: readonly string[];
  readonly tournamentId?: string;
  /** Only matches captured at this level or above (S6 D10). */
  readonly minLevel?: CaptureLevel;
}

const LEVEL: Record<CaptureLevel, number> = { L1: 1, L2: 2, L3: 3 };

export function filterFacts(facts: readonly MatchFacts[], f: Filters): MatchFacts[] {
  return facts.filter(
    (m) =>
      (!f.from || m.date.slice(0, 10) >= f.from) &&
      (!f.to || m.date.slice(0, 10) <= f.to) &&
      (!f.contexts?.length || f.contexts.includes(m.context)) &&
      (!f.tournamentId || m.tournamentId === f.tournamentId) &&
      (!f.minLevel || LEVEL[m.captureLevel] >= LEVEL[f.minLevel]),
  );
}

/** The side a player (or both players of a pair) played on, if any. */
function sideOf(m: MatchFacts, ids: readonly string[]): Team | null {
  for (const t of TEAMS) if (ids.every((x) => m.sides[t].players.includes(x))) return t;
  return null;
}

const other = (t: Team): Team => (t === "A" ? "B" : "A");
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const byDate = (a: MatchFacts, b: MatchFacts) => a.date.localeCompare(b.date);

export interface WinRecord {
  readonly matches: number;
  readonly wins: number;
  readonly losses: number;
  /** Wins over finished matches with a winner; null without any. */
  readonly winRate: number | null;
  /** The last 5 results, newest first. */
  readonly form: readonly ("W" | "L")[];
}

function recordOf(ms: readonly MatchFacts[], ids: readonly string[]): WinRecord {
  const results = [...ms].sort(byDate).flatMap((m) => {
    const t = sideOf(m, ids);
    if (!t || !m.finished || !m.winner) return [];
    return [m.winner === t ? ("W" as const) : ("L" as const)];
  });
  const wins = results.filter((x) => x === "W").length;
  return {
    matches: ms.length,
    wins,
    losses: results.length - wins,
    winRate: ratio(wins, results.length),
    form: results.slice(-5).reverse(),
  };
}

export interface TrendPoint {
  readonly month: string;
  readonly matches: number;
  readonly pointsWon: number | null;
  readonly serveWon: number | null;
  readonly returnWon: number | null;
  readonly winnersPerMatch: number | null;
  readonly errorsPerMatch: number | null;
}

/** By calendar month, months with at least 3 matches only (S9 D8). */
function trendsOf(ms: readonly MatchFacts[], ids: readonly string[]): TrendPoint[] {
  const months = new Map<string, MatchFacts[]>();
  for (const m of ms) months.set(m.month, [...(months.get(m.month) ?? []), m]);
  return [...months]
    .filter(([, list]) => list.length >= 3)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, list]) => {
      let won = 0;
      let played = 0;
      let serve = 0;
      let served = 0;
      let ret = 0;
      let received = 0;
      let winners = 0;
      let errors = 0;
      let tagged = 0;
      for (const m of list) {
        const t = sideOf(m, ids) as Team;
        won += m.sides[t].pointsWon;
        played += m.points;
        for (const id of ids) {
          const p = m.players[id];
          if (!p) continue;
          serve += p.serveWon;
          served += p.servePoints;
          ret += p.returnWon;
          received += p.returnPoints;
          winners += p.winners;
          errors += p.errors;
        }
        if (m.captureLevel !== "L1") tagged++;
      }
      return {
        month,
        matches: list.length,
        pointsWon: ratio(won, played),
        serveWon: ratio(serve, served),
        returnWon: ratio(ret, received),
        winnersPerMatch: tagged ? winners / tagged : null,
        errorsPerMatch: tagged ? errors / tagged : null,
      };
    });
}

export interface Together {
  /** The partner, or the opposing pair's two players. */
  readonly ids: readonly string[];
  readonly matches: number;
  readonly wins: number;
  readonly winRate: number | null;
}

function together(
  entries: Map<string, { ids: string[]; ms: MatchFacts[] }>,
  me: readonly string[],
) {
  return [...entries.values()]
    .map(({ ids, ms }) => {
      const r = recordOf(ms, me);
      return { ids, matches: ms.length, wins: r.wins, winRate: r.winRate };
    })
    .sort((a, b) => b.matches - a.matches || (b.winRate ?? -1) - (a.winRate ?? -1));
}

export interface PlayerCareer {
  readonly record: WinRecord;
  readonly trends: readonly TrendPoint[];
  readonly partners: readonly Together[];
  readonly opponents: readonly Together[];
}

export function playerCareer(facts: readonly MatchFacts[], playerId: string): PlayerCareer {
  const mine = facts.filter((m) => sideOf(m, [playerId]));
  const partners = new Map<string, { ids: string[]; ms: MatchFacts[] }>();
  const opponents = new Map<string, { ids: string[]; ms: MatchFacts[] }>();
  for (const m of mine) {
    const t = sideOf(m, [playerId]) as Team;
    const partner = m.sides[t].players.find((x) => x !== playerId);
    if (partner) {
      const e = partners.get(partner) ?? { ids: [partner], ms: [] };
      e.ms.push(m);
      partners.set(partner, e);
    }
    for (const o of m.sides[other(t)].players) {
      const e = opponents.get(o) ?? { ids: [o], ms: [] };
      e.ms.push(m);
      opponents.set(o, e);
    }
  }
  return {
    record: recordOf(mine, [playerId]),
    trends: trendsOf(mine, [playerId]),
    partners: together(partners, [playerId]),
    opponents: together(opponents, [playerId]),
  };
}

/** An unordered pair's key (domain model §2): its two ids, sorted. */
export const pairKey = (a: string, b: string) => (a < b ? `${a}+${b}` : `${b}+${a}`);
export const pairIds = (key: string) => key.split("+") as [string, string];

export interface PairSummary extends WinRecord {
  readonly key: string;
  readonly players: readonly [string, string];
}

/** Every pair that has played at least once (S9 D10), most matches first. */
export function pairsOf(facts: readonly MatchFacts[]): PairSummary[] {
  const keys = new Set(facts.flatMap((m) => TEAMS.map((t) => pairKey(...m.sides[t].players))));
  return [...keys]
    .map((key) => {
      const players = pairIds(key);
      return {
        key,
        players,
        ...recordOf(
          facts.filter((m) => sideOf(m, players)),
          players,
        ),
      };
    })
    .sort((a, b) => b.matches - a.matches || a.key.localeCompare(b.key));
}

export interface PairDetail {
  readonly record: WinRecord;
  readonly trends: readonly TrendPoint[];
  /** Against each opposing pair. */
  readonly opponents: readonly Together[];
}

export function pairDetail(facts: readonly MatchFacts[], key: string): PairDetail {
  const players = pairIds(key);
  const ours = facts.filter((m) => sideOf(m, players));
  const opponents = new Map<string, { ids: string[]; ms: MatchFacts[] }>();
  for (const m of ours) {
    const them = m.sides[other(sideOf(m, players) as Team)].players;
    const k = pairKey(...them);
    const e = opponents.get(k) ?? { ids: [...pairIds(k)], ms: [] };
    e.ms.push(m);
    opponents.set(k, e);
  }
  return {
    record: recordOf(ours, players),
    trends: trendsOf(ours, players),
    opponents: together(opponents, players),
  };
}

export interface HeadToHead {
  readonly matches: readonly {
    readonly id: string;
    readonly date: string;
    readonly winner: "x" | "y" | null;
    readonly sets: { readonly x: number; readonly y: number };
  }[];
  readonly wins: { readonly x: number; readonly y: number };
  readonly sets: { readonly x: number; readonly y: number };
  readonly points: { readonly x: number; readonly y: number };
  /** Pressure points (break, set, match, decisive) won by each side. */
  readonly pressure: { readonly x: number; readonly y: number };
}

/** Two players or pairs on opposite sides of the net. */
export function headToHead(
  facts: readonly MatchFacts[],
  x: readonly string[],
  y: readonly string[],
): HeadToHead {
  const rows = [...facts].sort(byDate).flatMap((m) => {
    const tx = sideOf(m, x);
    const ty = sideOf(m, y);
    if (!tx || !ty || tx === ty) return [];
    return [{ m, tx, ty }];
  });
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0);
  return {
    matches: rows.map(({ m, tx, ty }) => ({
      id: m.id,
      date: m.date,
      winner: m.winner === tx ? "x" : m.winner === ty ? "y" : null,
      sets: { x: m.sides[tx].setsWon, y: m.sides[ty].setsWon },
    })),
    wins: {
      x: rows.filter(({ m, tx }) => m.winner === tx).length,
      y: rows.filter(({ m, ty }) => m.winner === ty).length,
    },
    sets: {
      x: sum(({ m, tx }) => m.sides[tx].setsWon),
      y: sum(({ m, ty }) => m.sides[ty].setsWon),
    },
    points: {
      x: sum(({ m, tx }) => m.sides[tx].pointsWon),
      y: sum(({ m, ty }) => m.sides[ty].pointsWon),
    },
    pressure: {
      x: sum(({ m, tx }) => m.sides[tx].pressureWon),
      y: sum(({ m, ty }) => m.sides[ty].pressureWon),
    },
  };
}
