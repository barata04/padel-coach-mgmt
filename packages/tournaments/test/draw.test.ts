// S8 §4: every pair meets once in a round robin, nobody plays twice in a round, bracket
// placement is right for every field size from 2 to 64, and same-group qualifiers are apart.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  bracketOrder,
  createDraw,
  knockoutFixtures,
  meetingRound,
  nextPowerOfTwo,
  qualifierSeeds,
  roundRobin,
  snakeGroups,
  swapEntries,
} from "../src/index.ts";
import type { Entry, Source } from "../src/types.ts";

const entries = (n: number): Entry[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `e${i + 1}`,
    players: [`p${2 * i}`, `p${2 * i + 1}`],
    seed: i + 1,
  }));

describe("round robin", () => {
  it("pairs everyone once, with nobody twice in a round, for 2 to 12 entries", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 12 }), (n) => {
        const ids = entries(n).map((e) => e.id);
        const rounds = roundRobin(ids);
        const pairs = rounds.flat().map(([a, b]) => [a, b].sort().join("|"));
        expect(new Set(pairs).size).toBe(pairs.length);
        expect(pairs.length).toBe((n * (n - 1)) / 2);
        for (const round of rounds) {
          const seen = round.flat();
          expect(new Set(seen).size).toBe(seen.length);
        }
        expect(rounds).toHaveLength(n % 2 === 0 ? n - 1 : n);
      }),
    );
  });

  it("avoids back-to-back matches across rounds where it can", () => {
    const rounds = roundRobin(entries(6).map((e) => e.id));
    for (let r = 1; r < rounds.length; r++) {
      const last: readonly string[] = rounds[r - 1]?.at(-1) ?? [];
      const first: readonly string[] = rounds[r]?.[0] ?? [];
      expect(first.some((id) => last.includes(id))).toBe(false);
    }
  });
});

describe("brackets", () => {
  it("puts seed 1 against the lowest seed and keeps the top two apart until the final", () => {
    expect(bracketOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(() => bracketOrder(6)).toThrow();
  });

  it("is a correct bracket with byes for the top seeds, for every field from 2 to 64", () => {
    for (let n = 2; n <= 64; n++) {
      const size = nextPowerOfTwo(n);
      const order = bracketOrder(size);
      // Each first-round pair's seeds add up to size + 1.
      for (let i = 0; i < size; i += 2)
        expect((order[i] ?? 0) + (order[i + 1] ?? 0)).toBe(size + 1);
      const sources: Source[] = entries(n).map((e) => ({ kind: "entry", entryId: e.id }));
      const fixtures = knockoutFixtures(sources);
      expect(fixtures).toHaveLength(n - 1); // one loser per fixture, one champion
      const firstRound = fixtures.filter((f) => f.round === 1);
      const byes = size - n;
      expect(firstRound).toHaveLength(size / 2 - byes);
      // The byes go to the top seeds: none of them plays in round 1.
      const inRound1 = new Set(
        firstRound.flatMap((f) => [f.a, f.b]).map((s) => (s.kind === "entry" ? s.entryId : "")),
      );
      for (let s = 1; s <= byes; s++) expect(inRound1.has(`e${s}`)).toBe(false);
      // Every entry appears exactly once as an entry source.
      const placed = fixtures.flatMap((f) => [f.a, f.b]).filter((s) => s.kind === "entry");
      expect(placed).toHaveLength(n);
      expect(Math.max(...fixtures.map((f) => f.round))).toBe(Math.log2(size));
    }
  });

  it("keeps entries of the same group apart as long as possible", () => {
    for (let g = 2; g <= 8; g++) {
      const seeds = qualifierSeeds(g, 2, 0);
      const order = bracketOrder(nextPowerOfTwo(2 * g));
      const slot = (groupId: string, place: number) =>
        order.indexOf(
          seeds.findIndex((s) => s.kind === "group" && s.groupId === groupId && s.place === place) +
            1,
        );
      for (let i = 0; i < g; i++) {
        const id = `g${String.fromCharCode(65 + i)}`;
        // Never in the first round; with a full bracket, only in the final half of the draw.
        expect(meetingRound(slot(id, 1), slot(id, 2))).toBeGreaterThanOrEqual(
          g === 2 ? 2 : Math.log2(nextPowerOfTwo(2 * g)) - (g > 4 ? 1 : 0),
        );
      }
    }
  });
});

describe("draws", () => {
  it("snake-seeds groups: A B C C B A ...", () => {
    const groups = snakeGroups(entries(9), 3);
    expect(groups.map((g) => g.entryIds)).toEqual([
      ["e1", "e6", "e7"],
      ["e2", "e5", "e8"],
      ["e3", "e4", "e9"],
    ]);
  });

  it("builds groups then a knockout, filling the bracket with the best thirds", () => {
    const d = createDraw({ format: "groups_knockout", entries: entries(12), groupCount: 3 });
    expect(d.groups.map((g) => g.entryIds.length)).toEqual([4, 4, 4]);
    expect(d.bestOfNext).toBe(2); // 6 qualifiers + 2 thirds = 8
    expect(d.fixtures.filter((f) => f.stage === "group")).toHaveLength(18);
    expect(d.fixtures.filter((f) => f.stage === "knockout")).toHaveLength(7);
    const eight = createDraw({ format: "groups_knockout", entries: entries(8), groupCount: 2 });
    expect(eight.bestOfNext).toBe(0);
  });

  it("refuses groups outside 3 to 6 and too many qualifiers", () => {
    expect(() =>
      createDraw({ format: "groups_knockout", entries: entries(5), groupCount: 2 }),
    ).toThrow();
    expect(() =>
      createDraw({ format: "groups_knockout", entries: entries(14), groupCount: 2 }),
    ).toThrow();
    expect(() =>
      createDraw({ format: "groups_knockout", entries: entries(8), groupCount: 1 }),
    ).toThrow();
    expect(() =>
      createDraw({
        format: "groups_knockout",
        entries: entries(6),
        groupCount: 2,
        qualifiersPerGroup: 3,
      }),
    ).toThrow();
    expect(() =>
      createDraw({
        format: "groups_knockout",
        entries: entries(6),
        groupCount: 2,
        qualifiersPerGroup: 2,
        bestOfNext: 3,
      }),
    ).toThrow();
    expect(() => createDraw({ format: "single_elim", entries: entries(1) })).toThrow();
  });

  it("makes a round robin and a single elimination", () => {
    expect(createDraw({ format: "round_robin", entries: entries(5) }).fixtures).toHaveLength(10);
    expect(createDraw({ format: "single_elim", entries: entries(6) }).fixtures).toHaveLength(5);
  });

  it("redraws within seed pots only, and swaps entries everywhere", () => {
    let x = 0.37;
    const random = () => {
      x = (x * 9301 + 49297) % 1;
      return x;
    };
    const d = createDraw({ format: "groups_knockout", entries: entries(8), groupCount: 2, random });
    const pots = d.groups.map((g) => g.entryIds.map((id) => Number(id.slice(1))));
    // Seeds 1-2 are never in the same group, nor 3-4, 5-6, 7-8.
    for (const g of pots)
      for (let p = 1; p <= 7; p += 2) expect(g.includes(p) && g.includes(p + 1)).toBe(false);
    const se = createDraw({ format: "single_elim", entries: entries(4), random });
    expect(se.entries.map((e) => e.seed)).toEqual([1, 2, 3, 4]);

    const s = swapEntries(d, "e1", "e2");
    expect(s.groups[0]?.entryIds).toContain(d.groups[0]?.entryIds.includes("e1") ? "e2" : "e1");
    const ids = (dr: typeof d) =>
      dr.fixtures.flatMap((f) => [f.a, f.b]).filter((q) => q.kind === "entry").length;
    expect(ids(s)).toBe(ids(d));
  });
});

describe("draw options", () => {
  it("picks about four entries per group by default, and handles many groups and places", () => {
    expect(createDraw({ format: "groups_knockout", entries: entries(16) }).groups).toHaveLength(4);
    // More than 8 groups: a fixed order instead of a search, still a full bracket.
    const many = qualifierSeeds(9, 2, 0);
    expect(many).toHaveLength(18);
    expect(new Set(many.map((s) => JSON.stringify(s))).size).toBe(18);
    const three = qualifierSeeds(2, 3, 2);
    expect(three.filter((s) => s.kind === "group" && s.place === 3)).toHaveLength(2);
    expect(three.at(-1)).toEqual({ kind: "best", place: 4, rank: 2 });
  });
});
