// Numbers worked out from the matches on this device (S3c D2, D4). Nothing here is stored.
import type { Team } from "@padel-coach-mgmt/scoring-engine";
import type { MatchStatus } from "./match";

/** What the counts need from one match. */
export interface MatchFacts {
  readonly id: string;
  /** When it was played or is planned: the schedule, else the first point, else creation. */
  readonly when: string;
  readonly status: MatchStatus;
  readonly winner: Team | null;
  readonly pairA: readonly string[];
  readonly pairB: readonly string[];
  /** Effective points played. */
  readonly points: number;
}

export type Result = "W" | "L";

export interface PlayerStats {
  /** Finished matches with a winner. */
  readonly played: number;
  readonly won: number;
  /** 0 to 1, or null before the first decided match. */
  readonly winRate: number | null;
  /** The last five results, oldest first. */
  readonly form: readonly Result[];
}

const EMPTY: PlayerStats = { played: 0, won: 0, winRate: null, form: [] };

/** Stats per player id, from finished matches that have a winner. */
export function playerStats(matches: readonly MatchFacts[]): ReadonlyMap<string, PlayerStats> {
  const decided = matches
    .filter((m) => m.status === "finished" && m.winner)
    .sort((a, b) => a.when.localeCompare(b.when));
  const results = new Map<string, Result[]>();
  for (const m of decided) {
    for (const [team, ids] of [
      ["A", m.pairA],
      ["B", m.pairB],
    ] as const) {
      for (const id of ids) {
        const r = results.get(id) ?? [];
        r.push(m.winner === team ? "W" : "L");
        results.set(id, r);
      }
    }
  }
  const out = new Map<string, PlayerStats>();
  for (const [id, r] of results) {
    const won = r.filter((x) => x === "W").length;
    out.set(id, { played: r.length, won, winRate: won / r.length, form: r.slice(-5) });
  }
  return out;
}

export const statsOf = (stats: ReadonlyMap<string, PlayerStats>, id: string): PlayerStats =>
  stats.get(id) ?? EMPTY;

export interface MonthCounts {
  /** Matches started (live or finished). */
  readonly matches: number;
  /** Points tracked in them. */
  readonly points: number;
  /** Different players in them. */
  readonly players: number;
}

/** Year and month of a local date, e.g. 2026-11 for November. */
const monthKey = (d: Date) => d.getFullYear() * 12 + d.getMonth();

function countMonth(matches: readonly MatchFacts[], key: number): MonthCounts {
  const inMonth = matches.filter(
    (m) => m.status !== "scheduled" && monthKey(new Date(m.when)) === key,
  );
  return {
    matches: inMonth.length,
    points: inMonth.reduce((n, m) => n + m.points, 0),
    players: new Set(inMonth.flatMap((m) => [...m.pairA, ...m.pairB])).size,
  };
}

/** This month's counts and last month's, in local time (S3c D4). */
export function monthCounts(
  matches: readonly MatchFacts[],
  now: Date,
): { readonly current: MonthCounts; readonly previous: MonthCounts } {
  const key = monthKey(now);
  return { current: countMonth(matches, key), previous: countMonth(matches, key - 1) };
}

/** Same local calendar day. */
export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}
