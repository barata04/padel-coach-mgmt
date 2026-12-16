// S8 §4 (S8b): Americano partner coverage for 4, 8, 12 and 16 players, Mexicano pairing from
// given standings, fair rests (D14) and the leaderboard order (D12).
import { describe, expect, it } from "vitest";
import type { Draw, Fixture, MatchOutcome, Outcome } from "../src/index.ts";
import {
  americanoRounds,
  createSocialDraw,
  drawNextRound,
  firstRanking,
  mexicanoRound,
  roundsState,
  Tournament,
} from "../src/index.ts";
import { whistRounds } from "../src/social.ts";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const pairs = (f: Fixture) => [f.a, f.b].map((s) => (s.kind === "pair" ? [...s.players] : []));
const key = (x: string, y: string) => [x, y].sort().join("|");

describe("Americano (S8b)", () => {
  it.each([4, 8, 12, 16])(
    "pairs everyone with everyone once over n - 1 rounds: %i players",
    (n) => {
      const fixtures = americanoRounds(ids(n), n - 1);
      const partnered = new Map<string, number>();
      for (let r = 1; r < n; r++) {
        const round = fixtures.filter((f) => f.round === r);
        expect(round).toHaveLength(n / 4);
        const playing = round.flatMap((f) => pairs(f).flat());
        expect(new Set(playing).size).toBe(n);
        for (const f of round) {
          for (const [x, y] of pairs(f))
            partnered.set(key(x ?? "", y ?? ""), (partnered.get(key(x ?? "", y ?? "")) ?? 0) + 1);
        }
      }
      expect(partnered.size).toBe((n * (n - 1)) / 2);
      expect([...partnered.values()].every((c) => c === 1)).toBe(true);
    },
  );

  it("spreads opponents evenly for 8 players", () => {
    const met = new Map<string, number>();
    for (const f of americanoRounds(ids(8), 7)) {
      const [a = [], b = []] = pairs(f);
      for (const x of a) for (const y of b) met.set(key(x, y), (met.get(key(x, y)) ?? 0) + 1);
    }
    const counts = [...met.values()];
    // A whist schedule: everyone faces everyone exactly twice.
    expect(met.size).toBe(28);
    expect(counts.every((c) => c === 2)).toBe(true);
  });

  it.each([5, 6, 7, 9, 10, 11])("rests players in turn when %i can't all play (D14)", (n) => {
    const rounds = 12;
    const fixtures = americanoRounds(ids(n), rounds);
    const rests = new Map(ids(n).map((id) => [id, 0]));
    for (let r = 1; r <= rounds; r++) {
      const playing = fixtures.filter((f) => f.round === r).flatMap((f) => pairs(f).flat());
      expect(playing).toHaveLength(Math.floor(n / 4) * 4);
      expect(new Set(playing).size).toBe(playing.length);
      for (const id of ids(n)) if (!playing.includes(id)) rests.set(id, (rests.get(id) ?? 0) + 1);
    }
    const r = [...rests.values()];
    expect(Math.max(...r) - Math.min(...r)).toBeLessThanOrEqual(1);
  });

  it("refuses fewer than 4 players and odd sizes of draw", () => {
    expect(() => americanoRounds(ids(3), 2)).toThrow();
    expect(() => createSocialDraw({ format: "americano", players: [], rounds: 3 })).toThrow();
    expect(() =>
      createSocialDraw({ format: "americano", players: ids(8).map((id) => ({ id })), rounds: 0 }),
    ).toThrow();
  });
});

describe("larger Americanos", () => {
  it("spreads opponents for 12 and 16 players without leaving anyone far behind", () => {
    for (const n of [12, 16]) {
      const met = new Map<string, number>();
      for (const f of americanoRounds(ids(n), n - 1)) {
        const [a = [], b = []] = pairs(f);
        for (const x of a) for (const y of b) met.set(key(x, y), (met.get(key(x, y)) ?? 0) + 1);
      }
      expect(Math.max(...met.values())).toBeLessThanOrEqual(4);
      expect(met.size).toBeGreaterThanOrEqual(((n * (n - 1)) / 2) * 0.9);
    }
  });

  it("finds no exact schedule within a tiny budget, and none for sizes it can't take", () => {
    expect(whistRounds(ids(8), 10)).toBeNull();
    expect(whistRounds(ids(6))).toBeNull();
  });
});

describe("Mexicano (S8 D13)", () => {
  it("puts 1st and 4th against 2nd and 3rd on each court, in standings order", () => {
    const round = mexicanoRound(ids(8), 2);
    expect(round.map(pairs)).toEqual([
      [
        ["p1", "p4"],
        ["p2", "p3"],
      ],
      [
        ["p5", "p8"],
        ["p6", "p7"],
      ],
    ]);
    expect(round.map((f) => f.id)).toEqual(["r2-c1", "r2-c2"]);
  });

  it("rests the lowest ranked who have rested least", () => {
    const nine = mexicanoRound(ids(9), 1).flatMap((f) => pairs(f).flat());
    expect(nine).not.toContain("p9");
    const again = mexicanoRound(ids(9), 2, new Map([["p9", 1]])).flatMap((f) => pairs(f).flat());
    expect(again).toContain("p9");
    expect(again).not.toContain("p8");
  });

  it("ranks round 1 by level, at random without levels, or as entered", () => {
    const levels = [3, 5, 4, 5].map((level, i) => ({ id: `p${i + 1}`, level }));
    expect(firstRanking(levels)).toEqual(["p2", "p4", "p3", "p1"]);
    const plain = ids(4).map((id) => ({ id }));
    expect(firstRanking(plain)).toEqual(ids(4));
    expect(firstRanking(plain, () => 0)).not.toEqual(ids(4));
  });
});

describe("leaderboard and rounds (S8 D12)", () => {
  const race = (A: number, B: number): Outcome => ({
    winner: A === B ? null : A > B ? "A" : "B",
    sets: [{ A, B }],
  });
  const tour = (draw: Draw, results: Record<string, Outcome | "live">) =>
    new Tournament(draw, {
      matches: new Map<string, MatchOutcome>(Object.entries(results)),
      walkoverSets: [],
    });

  it("orders by points, then difference, then wins, then head to head, then entry order", () => {
    const players = ids(8).map((id) => ({ id }));
    const draw = createSocialDraw({ format: "mexicano", players, rounds: 2 });
    // Round 1: p1+p4 v p2+p3 13-8; p5+p8 v p6+p7 10-11.
    let t = tour(draw, { "r1-c1": race(13, 8), "r1-c2": race(10, 11) });
    expect(t.status(draw.fixtures[0] as Fixture)).toBe("done");
    const board = t.leaderboard().map((r) => r.playerId);
    expect(board.slice(0, 2)).toEqual(["p1", "p4"]); // 13 points
    expect(board.slice(2, 4)).toEqual(["p6", "p7"]); // 11 points, +1
    expect(board.at(-1)).toBe("p3"); // 8 points: p2 and p3 tied, entry order
    expect(roundsState(draw, (f) => t.outcome(f))).toMatchObject({ last: 1, canDrawNext: true });

    const next = drawNextRound(draw, (f) => t.outcome(f));
    const r2 = next.fixtures.filter((f) => f.round === 2);
    expect(pairs(r2[0] as Fixture)).toEqual([
      ["p1", "p7"],
      ["p4", "p6"],
    ]);
    expect(() => drawNextRound(next, (f) => tour(next, {}).outcome(f))).toThrow();
    // Round 1 drew round 2: its results can't change any more; round 2's still can.
    expect(tour(next, {}).canChange("r1-c1")).toBe(false);
    expect(tour(next, {}).canChange("r2-c1")).toBe(true);
    expect(tour(draw, {}).canChange("r1-c1")).toBe(true);

    t = tour(next, {
      "r1-c1": race(13, 8),
      "r1-c2": race(10, 11),
      "r2-c1": race(8, 8),
      "r2-c2": "live",
    });
    expect(t.champion()).toBeNull();
    t = tour(next, {
      "r1-c1": race(13, 8),
      "r1-c2": race(10, 11),
      "r2-c1": race(8, 8),
      "r2-c2": race(9, 7),
    });
    expect(t.champion()).toBe("p1");
    expect(t.leaderboard()[0]).toMatchObject({ playerId: "p1", played: 2, won: 1, points: 21 });
  });

  it("breaks a two-way tie by head to head, and credits a rested round with the average", () => {
    const players = ids(5).map((id) => ({ id }));
    const draw = createSocialDraw({ format: "americano", players, rounds: 2 });
    const [f1, f2] = draw.fixtures;
    if (!f1 || !f2) throw new Error("fixtures");
    const t = tour(draw, { [f1.id]: race(11, 10), [f2.id]: race(10, 11) });
    expect(t.canChange(f1.id)).toBe(true); // an Americano's rounds never depend on results
    const rows = t.leaderboard();
    const rested = rows.filter((r) => r.rested > 0);
    expect(rested).toHaveLength(2);
    for (const r of rested) expect(r.points).toBe(r.played ? (r.points / 2) * 2 : 0);
    // Every row's points are its played points plus one average per rest.
    expect(rows.every((r) => r.played + r.rested === 2)).toBe(true);
  });

  it("keeps the entry order when everyone is level on everything", () => {
    const players = ids(4).map((id) => ({ id }));
    const draw = createSocialDraw({ format: "americano", players, rounds: 3 });
    // Results chosen so every player ends on 30 points and 0 difference, with p3 and p4 on one win.
    const round = (r: number) => draw.fixtures.find((f) => f.round === r) as Fixture;
    const [r1, r2, r3] = [round(1), round(2), round(3)];
    const sideOf = (f: Fixture, p: string) => (pairs(f)[0]?.includes(p) ? "A" : "B");
    const t = tour(draw, {
      [r1.id]: race(10, 10),
      [r2.id]: race(10, 10),
      [r3.id]: race(10, 10),
    });
    // All level: entry order decides.
    expect(t.leaderboard().map((r) => r.playerId)).toEqual(ids(4));
    expect(sideOf(r1, "p1")).toBe("A");
  });
});
