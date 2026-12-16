// Making a draw (S8 §2): snake seeding into groups, round robins by the circle method, standard
// bracket placement with byes for the top seeds, and group qualifiers placed so entries from
// the same group meet as late as possible. Pure: randomness comes in as a function.
import {
  DEFAULT_TIE_BREAKS,
  type Draw,
  type Entry,
  type Fixture,
  type Group,
  type Source,
  type TournamentFormat,
} from "./types.ts";

export const nextPowerOfTwo = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(2, n)));

/** Seeds 1..size in bracket slot order, top to bottom: 1 meets size, 2 meets size - 1, ... */
export function bracketOrder(size: number): number[] {
  if (size < 2 || nextPowerOfTwo(size) !== size) throw new Error("size must be a power of two");
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2 + 1;
    order = order.flatMap((s) => [s, n - s]);
  }
  return order;
}

/** The knockout round (1-based) in which two bracket slots would meet. */
export const meetingRound = (slotA: number, slotB: number) =>
  Math.floor(Math.log2(slotA ^ slotB)) + 1;

const letter = (i: number) => String.fromCharCode(65 + i);

/** Entries by seed, dealt into groups in a snake: A B C C B A A B C ... */
export function snakeGroups(entries: readonly Entry[], groupCount: number): Group[] {
  const sorted = [...entries].sort((x, y) => x.seed - y.seed);
  const groups = Array.from({ length: groupCount }, () => [] as string[]);
  sorted.forEach((e, i) => {
    const lap = Math.floor(i / groupCount);
    const pos = i % groupCount;
    groups[lap % 2 === 0 ? pos : groupCount - 1 - pos]?.push(e.id);
  });
  return groups.map((entryIds, i) => ({ id: `g${letter(i)}`, name: letter(i), entryIds }));
}

/**
 * Every pairing once, in rounds where nobody plays twice (circle method; with an odd count one
 * entry rests each round). Each round starts with a match that shares no entry with the last
 * match of the round before, where it can, so nobody plays twice in a row on one court.
 */
export function roundRobin(ids: readonly string[]): [string, string][][] {
  const list: (string | null)[] = ids.length % 2 === 0 ? [...ids] : [...ids, null];
  const n = list.length;
  const rounds: [string, string][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const round: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a != null && b != null) round.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(round);
    // Keep the first in place and rotate the rest.
    list.splice(1, 0, list.pop() ?? null);
  }
  for (let r = 1; r < rounds.length; r++) {
    const last = rounds[r - 1]?.at(-1);
    const round = rounds[r] ?? [];
    const i = round.findIndex(([a, b]) => !last?.includes(a) && !last?.includes(b));
    if (i > 0) rounds[r] = [...round.slice(i), ...round.slice(0, i)];
  }
  return rounds;
}

function groupFixtures(groups: readonly Group[]): Fixture[] {
  return groups.flatMap((g) =>
    roundRobin(g.entryIds).flatMap((round, r) =>
      round.map(
        ([a, b], i): Fixture => ({
          id: `${g.id}-r${r + 1}-${i + 1}`,
          stage: "group",
          groupId: g.id,
          round: r + 1,
          a: { kind: "entry", entryId: a },
          b: { kind: "entry", entryId: b },
        }),
      ),
    ),
  );
}

/**
 * A knockout from sources in seed order (index 0 is seed 1). With fewer sources than the
 * bracket size, the top seeds get byes: no fixture, they go straight to round 2.
 */
export function knockoutFixtures(bySeed: readonly Source[]): Fixture[] {
  const size = nextPowerOfTwo(bySeed.length);
  const order = bracketOrder(size);
  const fixtures: Fixture[] = [];
  let next: Source[] = [];
  for (let i = 0; i < size / 2; i++) {
    const a = bySeed[(order[2 * i] ?? 0) - 1];
    const b = bySeed[(order[2 * i + 1] ?? 0) - 1];
    if (a && b) {
      const id = `ko-r1-${i + 1}`;
      fixtures.push({ id, stage: "knockout", round: 1, slot: i, a, b });
      next.push({ kind: "winner", fixtureId: id });
    } else {
      // With fewer than half the slots empty, a pair always has at least one side.
      next.push((a ?? b) as Source);
    }
  }
  for (let round = 2; next.length > 1; round++) {
    const winners: Source[] = [];
    for (let i = 0; i < next.length / 2; i++) {
      const a = next[2 * i] as Source;
      const b = next[2 * i + 1] as Source;
      const id = `ko-r${round}-${i + 1}`;
      fixtures.push({ id, stage: "knockout", round, slot: i, a, b });
      winners.push({ kind: "winner", fixtureId: id });
    }
    next = winners;
  }
  return fixtures;
}

function* permutations<T>(items: readonly T[]): Generator<T[]> {
  if (items.length <= 1) {
    yield [...items];
    return;
  }
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const p of permutations(rest)) yield [items[i] as T, ...p];
  }
}

/**
 * Seeds for the group qualifiers: the group winners first (in group order), then each later
 * place, with that place's seeds shuffled among themselves so that entries of the same group
 * meet as late as possible (the earliest such meeting as late as it can be, then the sum).
 */
export function qualifierSeeds(
  groupCount: number,
  qualifiersPerGroup: number,
  bestOfNext: number,
): Source[] {
  const total = groupCount * qualifiersPerGroup + bestOfNext;
  const size = nextPowerOfTwo(total);
  const order = bracketOrder(size);
  const slotOf = (seed: number) => order.indexOf(seed);
  // seed index → group index, for the placed tiers.
  const groupOfSeed = new Map<number, number>();
  for (let g = 0; g < groupCount; g++) groupOfSeed.set(g + 1, g);
  const bySeed: Source[] = Array.from({ length: groupCount }, (_, g) => ({
    kind: "group",
    groupId: `g${letter(g)}`,
    place: 1,
  }));
  for (let place = 2; place <= qualifiersPerGroup; place++) {
    const seeds = Array.from({ length: groupCount }, (_, g) => (place - 1) * groupCount + g + 1);
    const score = (assign: readonly number[]) => {
      let min = Number.POSITIVE_INFINITY;
      let sum = 0;
      assign.forEach((seed, g) => {
        for (const [other, og] of groupOfSeed) {
          if (og !== g) continue;
          const m = meetingRound(slotOf(seed), slotOf(other));
          min = Math.min(min, m);
          sum += m;
        }
      });
      return min * 1000 + sum;
    };
    let best = [...seeds].reverse();
    if (groupCount <= 8) {
      let bestScore = score(best);
      for (const p of permutations(seeds)) {
        const s = score(p);
        if (s > bestScore) {
          best = p;
          bestScore = s;
        }
      }
    }
    best.forEach((seed, g) => {
      groupOfSeed.set(seed, g);
      bySeed[seed - 1] = { kind: "group", groupId: `g${letter(g)}`, place };
    });
  }
  for (let r = 1; r <= bestOfNext; r++) {
    bySeed.push({ kind: "best", place: qualifiersPerGroup + 1, rank: r });
  }
  return bySeed;
}

/** Shuffles entries within pots of equal standing, keeping the seeds' bands (for Redraw). */
function shuffledSeeds(entries: readonly Entry[], pot: number, random: () => number): Entry[] {
  const sorted = [...entries].sort((x, y) => x.seed - y.seed);
  const out: Entry[] = [];
  for (let i = 0; i < sorted.length; i += pot) {
    const band = sorted.slice(i, i + pot);
    for (let j = band.length - 1; j > 0; j--) {
      const k = Math.floor(random() * (j + 1));
      [band[j], band[k]] = [band[k] as Entry, band[j] as Entry];
    }
    out.push(...band);
  }
  return out.map((e, i) => ({ ...e, seed: i + 1 }));
}

export interface DrawOptions {
  readonly format: TournamentFormat;
  readonly entries: readonly Entry[];
  /** groups_knockout: 2 or more groups of 3 to 6 (S8 D3). */
  readonly groupCount?: number;
  readonly qualifiersPerGroup?: number;
  /** Best of the next place to add; by default, enough to fill the bracket (at most one per group). */
  readonly bestOfNext?: number;
  /** For a redraw: shuffles entries within their seed pot. Without it the draw follows the seeds. */
  readonly random?: () => number;
}

export function createDraw(o: DrawOptions): Draw {
  const n = o.entries.length;
  if (n < 2) throw new Error("a tournament needs at least 2 entries");
  const base = { format: o.format, tieBreaks: DEFAULT_TIE_BREAKS };
  if (o.format === "single_elim") {
    const bands = o.random ? shuffledSeeds(o.entries, 2, o.random) : o.entries;
    const entries = [...bands].sort((x, y) => x.seed - y.seed);
    return {
      ...base,
      entries,
      groups: [],
      fixtures: knockoutFixtures(entries.map((e) => ({ kind: "entry", entryId: e.id }))),
      qualifiersPerGroup: 0,
      bestOfNext: 0,
    };
  }
  const groupCount =
    o.format === "round_robin" ? 1 : (o.groupCount ?? Math.max(2, Math.round(n / 4)));
  if (o.format === "groups_knockout") {
    if (groupCount < 2) throw new Error("groups_knockout needs at least 2 groups");
    if (n / groupCount < 3 || Math.ceil(n / groupCount) > 6) {
      throw new Error("groups must have 3 to 6 entries");
    }
  }
  const entries = o.random ? shuffledSeeds(o.entries, groupCount, o.random) : [...o.entries];
  const groups = snakeGroups(entries, groupCount);
  const fixtures = groupFixtures(groups);
  if (o.format === "round_robin") {
    return { ...base, entries, groups, fixtures, qualifiersPerGroup: 0, bestOfNext: 0 };
  }
  const qpg = o.qualifiersPerGroup ?? 2;
  const smallest = Math.min(...groups.map((g) => g.entryIds.length));
  if (qpg < 1 || qpg >= smallest) throw new Error("too many qualifiers for the group size");
  const placed = groupCount * qpg;
  const gap = nextPowerOfTwo(placed) - placed;
  // Every group has an entry in the next place (qpg < smallest), so up to one per group can fill.
  const bestOfNext = o.bestOfNext ?? Math.min(groupCount, gap);
  if (bestOfNext > groupCount) {
    throw new Error("not enough entries for the best of the next place");
  }
  return {
    ...base,
    entries,
    groups,
    fixtures: [...fixtures, ...knockoutFixtures(qualifierSeeds(groupCount, qpg, bestOfNext))],
    qualifiersPerGroup: qpg,
    bestOfNext,
  };
}

/** Swaps two entries everywhere in the draw (S8 §3: only before any fixture is played). */
export function swapEntries(draw: Draw, x: string, y: string): Draw {
  const swap = (id: string) => (id === x ? y : id === y ? x : id);
  const src = (s: Source): Source => (s.kind === "entry" ? { ...s, entryId: swap(s.entryId) } : s);
  return {
    ...draw,
    groups: draw.groups.map((g) => ({ ...g, entryIds: g.entryIds.map(swap) })),
    fixtures: draw.fixtures.map((f) => ({ ...f, a: src(f.a), b: src(f.b) })),
  };
}
