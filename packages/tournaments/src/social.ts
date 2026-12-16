// Americano and Mexicano (S8b): individual players, partners that change every round, and
// matches that are races to a points total (D11). Americano's schedule is fixed at the start;
// Mexicano draws each round from the standings (D13). With a player count that isn't a multiple
// of 4, players rest in turn (D14). Pure: randomness comes in as a function.
import {
  DEFAULT_TIE_BREAKS,
  type Draw,
  type Fixture,
  type Outcome,
  type SocialPlayer,
} from "./types.ts";

type Pair = readonly [string, string];

const key = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

class Counts {
  private readonly m = new Map<string, number>();
  get(x: string, y: string) {
    return this.m.get(key(x, y)) ?? 0;
  }
  add(x: string, y: string) {
    this.m.set(key(x, y), this.get(x, y) + 1);
  }
  remove(x: string, y: string) {
    this.m.set(key(x, y), this.get(x, y) - 1);
  }
}

/** All ways to split pairs into matches (at most 10 395, for 12 pairs). */
function* matchings(pairs: readonly Pair[]): Generator<[Pair, Pair][]> {
  if (pairs.length < 2) {
    yield [];
    return;
  }
  const [first, ...rest] = pairs as [Pair, ...Pair[]];
  for (let i = 0; i < rest.length; i++) {
    const others = [...rest.slice(0, i), ...rest.slice(i + 1)];
    for (const m of matchings(others)) yield [[first, rest[i] as Pair], ...m];
  }
}

const opponentCost = (m: readonly [Pair, Pair][], opponents: ReadonlyMap<string, number>) => {
  let cost = 0;
  for (const [a, b] of m) {
    for (const x of a) for (const y of b) cost += ((opponents.get(key(x, y)) ?? 0) + 1) ** 2;
  }
  return cost;
};

const withOpponents = (m: readonly [Pair, Pair][], opponents: ReadonlyMap<string, number>) => {
  const next = new Map(opponents);
  for (const [a, b] of m) {
    for (const x of a) for (const y of b) next.set(key(x, y), (next.get(key(x, y)) ?? 0) + 1);
  }
  return next;
};

/**
 * Splits each round's pairs into matches so opponents repeat as little as possible over the
 * whole schedule: a beam search across rounds, scored by the squares of how often each two
 * players have met. Exhaustive for 8 players; narrower as the number of splits grows.
 */
function matchRounds(rounds: readonly (readonly Pair[])[]): [Pair, Pair][][] {
  type Beam = { cost: number; opponents: Map<string, number>; chosen: [Pair, Pair][][] };
  let beam: Beam[] = [{ cost: 0, opponents: new Map(), chosen: [] }];
  for (const pairs of rounds) {
    const options = [...matchings(pairs)];
    const width = Math.max(1, Math.floor(20_000 / options.length));
    const next: Beam[] = [];
    for (const b of beam) {
      for (const m of options) {
        next.push({
          cost: b.cost + opponentCost(m, b.opponents),
          opponents: b.opponents,
          chosen: [...b.chosen, m],
        });
      }
    }
    next.sort((x, y) => x.cost - y.cost);
    beam = next.slice(0, width).map((b) => {
      const m = b.chosen.at(-1) ?? [];
      return { ...b, opponents: withOpponents(m, b.opponents) };
    });
  }
  return beam[0]?.chosen ?? [];
}

/**
 * A whist schedule for a multiple of 4 players over n - 1 rounds: everyone partners everyone
 * once and faces everyone exactly twice. Found by a bounded backtracking search; null when the
 * budget runs out first (the circle method and the opponent search take over then).
 */
export function whistRounds(ids: readonly string[], budget = 300_000): [Pair, Pair][][] | null {
  const n = ids.length;
  if (n % 4 !== 0 || n < 4) return null;
  const partners = new Counts();
  const opponents = new Counts();
  const rounds: [Pair, Pair][][] = [];
  let steps = 0;
  const solveRound = (left: string[], round: [Pair, Pair][]): boolean => {
    if (++steps > budget) return false;
    if (left.length === 0) {
      rounds.push([...round]);
      if (rounds.length === n - 1 || solveRound([...ids], [])) return true;
      rounds.pop();
      return false;
    }
    const [x, ...rest] = left as [string, ...string[]];
    for (const y of rest) {
      if (partners.get(x, y) > 0) continue;
      const others = rest.filter((z) => z !== y);
      for (let i = 0; i < others.length; i++) {
        const u = others[i] as string;
        for (let j = i + 1; j < others.length; j++) {
          const v = others[j] as string;
          if (partners.get(u, v) > 0) continue;
          const cross = [
            [x, u],
            [x, v],
            [y, u],
            [y, v],
          ] as const;
          if (cross.some(([p, q]) => opponents.get(p, q) >= 2)) continue;
          partners.add(x, y);
          partners.add(u, v);
          for (const [p, q] of cross) opponents.add(p, q);
          const next = others.filter((z) => z !== u && z !== v);
          if (
            solveRound(next, [
              ...round,
              [
                [x, y],
                [u, v],
              ],
            ])
          )
            return true;
          partners.remove(x, y);
          partners.remove(u, v);
          for (const [p, q] of cross) opponents.remove(p, q);
          if (steps > budget) return false;
        }
      }
    }
    return false;
  };
  return solveRound([...ids], []) ? rounds : null;
}

/** Who rests this round: the fewest rests so far, then in turn from a rotating start (D14). */
function resting(ids: readonly string[], rests: Map<string, number>, count: number, round: number) {
  const n = ids.length;
  return ids
    .map((id, i) => ({ id, rests: rests.get(id) ?? 0, turn: (i - round * count + n * 64) % n }))
    .sort((a, b) => a.rests - b.rests || b.turn - a.turn)
    .slice(0, count)
    .map((x) => x.id);
}

const toFixtures = (round: number, matches: readonly [Pair, Pair][]): Fixture[] =>
  matches.map(([a, b], court) => ({
    id: `r${round}-c${court + 1}`,
    stage: "round",
    round,
    slot: court,
    a: { kind: "pair", players: a },
    b: { kind: "pair", players: b },
  }));

/**
 * Americano rounds. With a multiple of 4 players, partners follow the circle method, so over
 * n - 1 rounds everyone partners everyone exactly once; opponents are spread as evenly as the
 * greedy matching allows. Otherwise each round picks who rests, then the least-used partners.
 */
export function americanoRounds(ids: readonly string[], rounds: number): Fixture[] {
  const n = ids.length;
  if (n < 4) throw new Error("an Americano needs at least 4 players");
  // Exact for 4 and 8 players (found in well under a second); larger fields use the circle
  // method and the opponent search, since the exact search doesn't finish quickly for them.
  const whist = n % 4 === 0 && n <= 8 ? whistRounds(ids) : null;
  if (whist) {
    return Array.from({ length: rounds }, (_, r) =>
      toFixtures(r + 1, whist[r % (n - 1)] ?? []),
    ).flat();
  }
  const partners = new Counts();
  const pairRounds: Pair[][] = [];
  const rests = new Map<string, number>();
  const restCount = n % 4;
  for (let r = 0; r < rounds; r++) {
    let pairs: Pair[];
    if (restCount === 0) {
      // Circle method: the first stays, the rest rotate; pair i with n - 1 - i.
      const cycle = r % (n - 1);
      const rest = ids.slice(1);
      const rotated = [ids[0] as string, ...rest.slice(cycle), ...rest.slice(0, cycle)];
      pairs = Array.from({ length: n / 2 }, (_, i) => [rotated[i], rotated[n - 1 - i]] as Pair);
    } else {
      const out = new Set(resting(ids, rests, restCount, r));
      for (const id of out) rests.set(id, (rests.get(id) ?? 0) + 1);
      const active = ids.filter((id) => !out.has(id));
      pairs = [];
      const free = [...active];
      while (free.length >= 2) {
        const x = free.shift() as string;
        let best = 0;
        for (let i = 1; i < free.length; i++) {
          if (partners.get(x, free[i] as string) < partners.get(x, free[best] as string)) best = i;
        }
        const [y] = free.splice(best, 1) as [string];
        pairs.push([x, y]);
      }
    }
    for (const [x, y] of pairs) partners.add(x, y);
    pairRounds.push(pairs);
  }
  return matchRounds(pairRounds).flatMap((m, r) => toFixtures(r + 1, m));
}

/** One Mexicano round from a ranking, best first: on each court 1st and 4th play 2nd and 3rd. */
export function mexicanoRound(
  ranking: readonly string[],
  round: number,
  rests: ReadonlyMap<string, number> = new Map(),
): Fixture[] {
  const restCount = ranking.length % 4;
  // The lowest ranked with the fewest rests sit out (D14).
  const out = new Set(
    [...ranking]
      .map((id, i) => ({ id, i, rests: rests.get(id) ?? 0 }))
      .sort((a, b) => a.rests - b.rests || b.i - a.i)
      .slice(0, restCount)
      .map((x) => x.id),
  );
  const playing = ranking.filter((id) => !out.has(id));
  const matches: [Pair, Pair][] = [];
  for (let i = 0; i + 3 < playing.length; i += 4) {
    const [p1, p2, p3, p4] = playing.slice(i, i + 4) as [string, string, string, string];
    matches.push([
      [p1, p4],
      [p2, p3],
    ]);
  }
  return toFixtures(round, matches);
}

/** Mexicano's first ranking: by level when every player has one, else at random (D13). */
export function firstRanking(players: readonly SocialPlayer[], random?: () => number): string[] {
  if (players.every((p) => p.level !== undefined)) {
    return [...players]
      .map((p, i) => ({ p, i }))
      .sort((a, b) => (b.p.level ?? 0) - (a.p.level ?? 0) || a.i - b.i)
      .map(({ p }) => p.id);
  }
  const ids = players.map((p) => p.id);
  if (random) {
    for (let j = ids.length - 1; j > 0; j--) {
      const k = Math.floor(random() * (j + 1));
      [ids[j], ids[k]] = [ids[k] as string, ids[j] as string];
    }
  }
  return ids;
}

export interface SocialOptions {
  readonly format: "americano" | "mexicano";
  readonly players: readonly SocialPlayer[];
  readonly rounds: number;
  readonly random?: () => number;
}

export function createSocialDraw(o: SocialOptions): Draw {
  const n = o.players.length;
  if (n < 4 || n > 24) throw new Error("Americano and Mexicano take 4 to 24 players");
  if (o.rounds < 1 || o.rounds > 30) throw new Error("1 to 30 rounds");
  const ids = o.players.map((p) => p.id);
  return {
    format: o.format,
    entries: [],
    groups: [],
    fixtures:
      o.format === "americano"
        ? americanoRounds(ids, o.rounds)
        : mexicanoRound(firstRanking(o.players, o.random), 1),
    qualifiersPerGroup: 0,
    bestOfNext: 0,
    tieBreaks: DEFAULT_TIE_BREAKS,
    social: { players: o.players, rounds: o.rounds },
  };
}

export interface LeaderRow {
  readonly playerId: string;
  readonly played: number;
  readonly won: number;
  readonly rested: number;
  /** Points won, including the average credited for each rested round (D14). */
  readonly points: number;
  readonly against: number;
}

const pairOf = (f: Fixture, side: "A" | "B") => {
  const s = side === "A" ? f.a : f.b;
  return s.kind === "pair" ? s.players : null;
};

/**
 * The leaderboard (S8 D12): total points won, then the points difference, then matches won,
 * then head to head between two tied players, then the order players were entered.
 */
export function leaderboard(draw: Draw, outcome: (f: Fixture) => Outcome | null): LeaderRow[] {
  const players = draw.social?.players ?? [];
  const rounds = new Map<number, Fixture[]>();
  for (const f of draw.fixtures.filter((x) => x.stage === "round")) {
    rounds.set(f.round, [...(rounds.get(f.round) ?? []), f]);
  }
  const complete = [...rounds].filter(([, fs]) => fs.every((f) => outcome(f)));
  const rows = players.map((p) => {
    let played = 0;
    let won = 0;
    let points = 0;
    let against = 0;
    let rested = 0;
    for (const [, fs] of complete) {
      const f = fs.find((x) => pairOf(x, "A")?.includes(p.id) || pairOf(x, "B")?.includes(p.id));
      if (!f) {
        rested++;
        continue;
      }
      const o = outcome(f) as Outcome;
      const side = pairOf(f, "A")?.includes(p.id) ? "A" : "B";
      const s = o.sets[0] ?? { A: 0, B: 0 };
      played++;
      points += side === "A" ? s.A : s.B;
      against += side === "A" ? s.B : s.A;
      if (o.winner === side) won++;
    }
    const credit = played ? rested / played : 0;
    return {
      playerId: p.id,
      played,
      won,
      rested,
      points: Math.round(points * (1 + credit) * 10) / 10,
      against: Math.round(against * (1 + credit) * 10) / 10,
    };
  });
  const order = new Map(players.map((p, i) => [p.id, i]));
  const headToHead = (x: string, y: string) => {
    let net = 0;
    for (const [, fs] of complete) {
      for (const f of fs) {
        const a = pairOf(f, "A");
        const b = pairOf(f, "B");
        const s = outcome(f)?.sets[0];
        if (!a || !b || !s) continue;
        if (a.includes(x) && b.includes(y)) net += s.A - s.B;
        if (b.includes(x) && a.includes(y)) net += s.B - s.A;
      }
    }
    return net;
  };
  const sorted = [...rows].sort(
    (a, b) =>
      b.points - a.points ||
      b.points - b.against - (a.points - a.against) ||
      b.won - a.won ||
      (order.get(a.playerId) ?? 0) - (order.get(b.playerId) ?? 0),
  );
  // Head to head only separates exactly two tied players (as D4 does for groups).
  for (let i = 0; i + 1 < sorted.length; i++) {
    const x = sorted[i] as LeaderRow;
    const y = sorted[i + 1] as LeaderRow;
    const tied = (r: LeaderRow) =>
      r.points === x.points && r.points - r.against === x.points - x.against && r.won === x.won;
    if (
      !tied(y) ||
      (sorted[i + 2] && tied(sorted[i + 2] as LeaderRow)) ||
      (i > 0 && tied(sorted[i - 1] as LeaderRow))
    )
      continue;
    if (headToHead(y.playerId, x.playerId) > 0) {
      sorted[i] = y;
      sorted[i + 1] = x;
    }
  }
  return sorted;
}

/** The last round drawn, whether it's complete, and whether another may be drawn (Mexicano). */
export function roundsState(draw: Draw, outcome: (f: Fixture) => Outcome | null) {
  const fixtures = draw.fixtures.filter((f) => f.stage === "round");
  const last = Math.max(0, ...fixtures.map((f) => f.round));
  const lastComplete = fixtures.filter((f) => f.round === last).every((f) => outcome(f));
  const planned = draw.social?.rounds ?? 0;
  return {
    last,
    lastComplete,
    canDrawNext: draw.format === "mexicano" && lastComplete && last < planned,
    finished: lastComplete && last >= planned,
  };
}

/** Adds Mexicano's next round, drawn from the leaderboard (D13). */
export function drawNextRound(draw: Draw, outcome: (f: Fixture) => Outcome | null): Draw {
  const state = roundsState(draw, outcome);
  if (!state.canDrawNext) throw new Error("The last round isn't complete, or all rounds are drawn");
  const board = leaderboard(draw, outcome);
  const rests = new Map(board.map((r) => [r.playerId, r.rested]));
  return {
    ...draw,
    fixtures: [
      ...draw.fixtures,
      ...mexicanoRound(
        board.map((r) => r.playerId),
        state.last + 1,
        rests,
      ),
    ],
  };
}
