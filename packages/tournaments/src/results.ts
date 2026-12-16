// Reading a draw against results (S8 §2, §3): who plays each fixture, how it ended, the group
// standings with the S8 D4 tie-breaks, and the champion. Nothing here is stored: it's derived
// from the fixtures' matches (passed in as outcomes) and result-only scores, every time.
import { type LeaderRow, leaderboard, roundsState } from "./social.ts";
import type { Draw, Entry, Fixture, Outcome, Side, Source, TieBreak } from "./types.ts";

/** A fixture's match: finished (its outcome), or started and not finished. */
export type MatchOutcome = Outcome | "live";

export interface Context {
  /** By fixture id, for fixtures that have a match. */
  readonly matches: ReadonlyMap<string, MatchOutcome>;
  /** The sets a walkover is recorded as, for the winner (S8 D10), e.g. 6-0 6-0. */
  readonly walkoverSets: readonly { readonly A: number; readonly B: number }[];
}

export interface Row {
  readonly entryId: string;
  readonly played: number;
  readonly won: number;
  readonly lost: number;
  readonly setsFor: number;
  readonly setsAgainst: number;
  readonly gamesFor: number;
  readonly gamesAgainst: number;
}

export type FixtureStatus = "waiting" | "ready" | "live" | "done";

const flip = (s: { A: number; B: number }) => ({ A: s.B, B: s.A });
const entryOf = (draw: Draw, id: string | null): Entry | undefined =>
  id ? draw.entries.find((e) => e.id === id) : undefined;

export class Tournament {
  private readonly fixtures: Map<string, Fixture>;
  private readonly memo = new Map<string, Outcome | null>();

  constructor(
    readonly draw: Draw,
    readonly ctx: Context,
  ) {
    this.fixtures = new Map(draw.fixtures.map((f) => [f.id, f]));
  }

  /** The entry a source stands for, once it's known. */
  resolve(source: Source): string | null {
    switch (source.kind) {
      case "entry":
        return source.entryId;
      case "winner": {
        const f = this.fixtures.get(source.fixtureId);
        const o = f ? this.outcome(f) : null;
        return f && o?.winner ? this.side(f, o.winner) : null;
      }
      case "group":
        return this.groupComplete(source.groupId)
          ? (this.standings(source.groupId)[source.place - 1]?.entryId ?? null)
          : null;
      case "best":
        return this.bestOfPlace(source.place)?.[source.rank - 1] ?? null;
      case "pair":
        return null; // players, not entries: see sideNames()
    }
  }

  side(f: Fixture, side: Side): string | null {
    return this.resolve(side === "A" ? f.a : f.b);
  }

  /**
   * How a fixture ended: its match once finished; else its result-only score, unless a match
   * was started (that replaces the result, S8 D7); else a walkover if one side withdrew.
   */
  outcome(f: Fixture): Outcome | null {
    if (this.memo.has(f.id)) return this.memo.get(f.id) ?? null;
    const m = this.ctx.matches.get(f.id);
    let o: Outcome | null = null;
    if (m && m !== "live") o = m;
    else if (!m && f.result) o = f.result;
    else if (!m) {
      const a = entryOf(this.draw, this.side(f, "A"));
      const b = entryOf(this.draw, this.side(f, "B"));
      if (a && b && a.withdrawn !== b.withdrawn) {
        const winner: Side = a.withdrawn ? "B" : "A";
        const sets = this.ctx.walkoverSets.map((s) => (winner === "A" ? s : flip(s)));
        o = { winner, sets, walkover: true };
      }
    }
    this.memo.set(f.id, o);
    return o;
  }

  status(f: Fixture): FixtureStatus {
    if (this.outcome(f)) return "done";
    if (this.ctx.matches.get(f.id) === "live") return "live";
    return this.players(f, "A") && this.players(f, "B") ? "ready" : "waiting";
  }

  /** The two players on a side, once known: a social round's pair, or the entry's pair. */
  players(f: Fixture, side: Side): readonly [string, string] | null {
    const s = side === "A" ? f.a : f.b;
    if (s.kind === "pair") return s.players;
    return entryOf(this.draw, this.side(f, side))?.players ?? null;
  }

  /** Americano and Mexicano (S8b): the leaderboard, from the finished rounds only. */
  leaderboard(): LeaderRow[] {
    return leaderboard(this.draw, (f) => this.outcome(f));
  }

  groupFixtures(groupId: string): Fixture[] {
    return this.draw.fixtures.filter((f) => f.stage === "group" && f.groupId === groupId);
  }

  groupComplete(groupId: string): boolean {
    return this.groupFixtures(groupId).every((f) => this.outcome(f));
  }

  private rows(groupId: string): Row[] {
    const group = this.draw.groups.find((g) => g.id === groupId);
    const rows = new Map<string, Row>(
      (group?.entryIds ?? []).map((id) => [
        id,
        {
          entryId: id,
          played: 0,
          won: 0,
          lost: 0,
          setsFor: 0,
          setsAgainst: 0,
          gamesFor: 0,
          gamesAgainst: 0,
        },
      ]),
    );
    for (const f of this.groupFixtures(groupId)) {
      const o = this.outcome(f);
      if (!o) continue;
      for (const side of ["A", "B"] as const) {
        const id = this.side(f, side);
        const r = id ? rows.get(id) : undefined;
        if (!r) continue;
        const mine = (s: { A: number; B: number }) => (side === "A" ? s.A : s.B);
        const theirs = (s: { A: number; B: number }) => (side === "A" ? s.B : s.A);
        rows.set(r.entryId, {
          ...r,
          played: r.played + 1,
          won: r.won + (o.winner === side ? 1 : 0),
          lost: r.lost + (o.winner && o.winner !== side ? 1 : 0),
          setsFor: r.setsFor + o.sets.filter((s) => mine(s) > theirs(s)).length,
          setsAgainst: r.setsAgainst + o.sets.filter((s) => theirs(s) > mine(s)).length,
          gamesFor: r.gamesFor + o.sets.reduce((n, s) => n + mine(s), 0),
          gamesAgainst: r.gamesAgainst + o.sets.reduce((n, s) => n + theirs(s), 0),
        });
      }
    }
    return [...rows.values()];
  }

  /** Who won the group's fixture between two entries, if they've played. */
  private headToHead(groupId: string, x: string, y: string): string | null {
    for (const f of this.groupFixtures(groupId)) {
      const a = this.side(f, "A");
      const b = this.side(f, "B");
      if (!((a === x && b === y) || (a === y && b === x))) continue;
      const o = this.outcome(f);
      if (o?.winner) return o.winner === "A" ? a : b;
    }
    return null;
  }

  private value(r: Row, t: Exclude<TieBreak, "head_to_head" | "lot">): number {
    switch (t) {
      case "won":
        return r.won;
      case "set_diff":
        return r.setsFor - r.setsAgainst;
      case "game_diff":
        return r.gamesFor - r.gamesAgainst;
      case "games_won":
        return r.gamesFor;
    }
  }

  /** Orders tied rows by the tie-breaks in turn, each applied to what is still tied (S8 D4). */
  private order(rows: Row[], breaks: readonly TieBreak[], groupId: string | null): Row[] {
    const [t, ...rest] = breaks;
    if (rows.length <= 1) return rows;
    const seed = (r: Row) => entryOf(this.draw, r.entryId)?.seed ?? Number.MAX_SAFE_INTEGER;
    if (!t) return [...rows].sort((x, y) => seed(x) - seed(y));
    if (t === "head_to_head") {
      const [x, y] = rows;
      if (rows.length !== 2 || !x || !y || !groupId) return this.order(rows, rest, groupId);
      const w = this.headToHead(groupId, x.entryId, y.entryId);
      if (w === x.entryId) return [x, y];
      if (w === y.entryId) return [y, x];
      return this.order(rows, rest, groupId);
    }
    if (t === "lot") {
      const lots = this.draw.groups.find((g) => g.id === groupId)?.lots ?? [];
      const at = (r: Row) => {
        const i = lots.indexOf(r.entryId);
        return i < 0 ? Number.MAX_SAFE_INTEGER : i;
      };
      const sorted = [...rows].sort((x, y) => at(x) - at(y));
      // Still tied without a lot: the remaining order (seeds) decides.
      return at(sorted[0] as Row) === Number.MAX_SAFE_INTEGER
        ? this.order(rows, rest, groupId)
        : sorted;
    }
    const buckets = new Map<number, Row[]>();
    for (const r of rows) {
      const v = this.value(r, t);
      buckets.set(v, [...(buckets.get(v) ?? []), r]);
    }
    return [...buckets.entries()]
      .sort(([a], [b]) => b - a)
      .flatMap(([, tied]) => this.order(tied, rest, groupId));
  }

  standings(groupId: string): Row[] {
    return this.order(this.rows(groupId), this.draw.tieBreaks, groupId);
  }

  /**
   * The entries in `place` across complete groups, best first, by the tie-breaks that compare
   * across groups (head to head and lots don't). Null until every group is complete.
   */
  bestOfPlace(place: number): string[] | null {
    if (!this.draw.groups.every((g) => this.groupComplete(g.id))) return null;
    const rows = this.draw.groups.flatMap((g) => {
      const r = this.standings(g.id)[place - 1];
      return r ? [r] : [];
    });
    const across = this.draw.tieBreaks.filter((t) => t !== "head_to_head" && t !== "lot");
    return this.order(rows, across, null).map((r) => r.entryId);
  }

  /** The tournament's winner, once its last fixture is decided. */
  champion(): string | null {
    if (this.draw.social) {
      const done = roundsState(this.draw, (f) => this.outcome(f)).finished;
      return done ? (this.leaderboard()[0]?.playerId ?? null) : null;
    }
    const last =
      this.draw.format === "round_robin"
        ? null
        : [...this.draw.fixtures]
            .filter((f) => f.stage === "knockout")
            .sort((x, y) => y.round - x.round)[0];
    if (this.draw.format === "round_robin") {
      const g = this.draw.groups[0];
      return g && this.groupComplete(g.id) ? (this.standings(g.id)[0]?.entryId ?? null) : null;
    }
    const o = last ? this.outcome(last) : null;
    return last && o?.winner ? this.side(last, o.winner) : null;
  }

  /**
   * Whether a fixture's result can still change (an undo of its match's last point, S8 §3):
   * not once a fixture fed by it has a match or a result.
   */
  canChange(fixtureId: string): boolean {
    // A Mexicano round decided the next one's pairs (S8 D13): locked once that is drawn.
    const own = this.draw.fixtures.find((f) => f.id === fixtureId);
    if (this.draw.format === "mexicano" && own?.stage === "round") {
      return !this.draw.fixtures.some((f) => f.round > own.round);
    }
    return !this.draw.fixtures.some(
      (f) =>
        [f.a, f.b].some((s) => s.kind === "winner" && s.fixtureId === fixtureId) &&
        (this.ctx.matches.has(f.id) || f.result !== undefined),
    );
  }
}

/** A finished match's outcome from its sets: games per set; a match tie-break counts 1-0. */
export function outcomeFromSets(
  sets: readonly {
    readonly games: { readonly A: number; readonly B: number };
    readonly matchTieBreak: { readonly A: number; readonly B: number } | null;
    readonly winner: Side | null;
  }[],
  winner: Side | null,
  /** A race's single score counts whatever its result (S8b). */
  race = false,
): Outcome {
  return {
    winner,
    sets: sets
      .filter((s) => race || s.winner !== null)
      .map((s) =>
        s.matchTieBreak ? (s.winner === "A" ? { A: 1, B: 0 } : { A: 0, B: 1 }) : { ...s.games },
      ),
  };
}
