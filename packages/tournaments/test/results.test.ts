// S8 §3, §4: standings with each tie-break step (D4), result-only scores and their replacement
// by a match (D7), walkovers (D10), knockout advancement and the champion.
import { describe, expect, it } from "vitest";
import { createDraw, type MatchOutcome, outcomeFromSets, Tournament } from "../src/index.ts";
import type { Draw, Entry, Outcome } from "../src/types.ts";

const entries = (n: number, withdrawn: string[] = []): Entry[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `e${i + 1}`,
    players: [`p${2 * i}`, `p${2 * i + 1}`],
    seed: i + 1,
    ...(withdrawn.includes(`e${i + 1}`) ? { withdrawn: true } : {}),
  }));
const WO = [
  { A: 6, B: 0 },
  { A: 6, B: 0 },
];
const won = (winner: "A" | "B", ...sets: [number, number][]): Outcome => ({
  winner,
  sets: sets.map(([A, B]) => ({ A, B })),
});

/** Plays a group's fixtures with results chosen by the pair of entries. */
function play(draw: Draw, pick: (a: string, b: string) => Outcome | null) {
  const t0 = new Tournament(draw, { matches: new Map(), walkoverSets: WO });
  const matches = new Map<string, MatchOutcome>();
  for (const f of draw.fixtures.filter((x) => x.stage === "group")) {
    const o = pick(t0.side(f, "A") ?? "", t0.side(f, "B") ?? "");
    if (o) matches.set(f.id, o);
  }
  return matches;
}

/** An outcome where `winner` (an entry id) beats the other, from fixture side order. */
const beat =
  (results: Record<string, [number, number][]>) =>
  (a: string, b: string): Outcome | null => {
    const ab = results[`${a}>${b}`];
    if (ab) return won("A", ...ab);
    const ba = results[`${b}>${a}`];
    if (ba) return won("B", ...ba.map(([x, y]) => [y, x] as [number, number]));
    return null;
  };

describe("standings (S8 D4)", () => {
  const draw = createDraw({ format: "round_robin", entries: entries(4) });

  it("orders by matches won first", () => {
    const m = play(
      draw,
      beat({
        "e1>e2": [
          [6, 0],
          [6, 0],
        ],
        "e1>e3": [
          [6, 0],
          [6, 0],
        ],
        "e1>e4": [
          [6, 0],
          [6, 0],
        ],
        "e2>e3": [
          [6, 4],
          [6, 4],
        ],
        "e2>e4": [
          [6, 4],
          [6, 4],
        ],
        "e3>e4": [
          [6, 4],
          [6, 4],
        ],
      }),
    );
    const t = new Tournament(draw, { matches: m, walkoverSets: WO });
    expect(t.standings("gA").map((r) => r.entryId)).toEqual(["e1", "e2", "e3", "e4"]);
    expect(t.standings("gA")[0]).toMatchObject({
      played: 3,
      won: 3,
      setsFor: 6,
      gamesFor: 36,
      gamesAgainst: 0,
    });
    expect(t.champion()).toBe("e1");
  });

  it("breaks a two-way tie by head to head", () => {
    // e3 and e4 both win 2, e3 beat e4 despite a worse game difference.
    const m = play(
      draw,
      beat({
        "e3>e4": [
          [7, 6],
          [7, 6],
        ],
        "e3>e1": [
          [7, 6],
          [7, 6],
        ],
        "e2>e3": [
          [6, 0],
          [6, 0],
        ],
        "e4>e1": [
          [6, 0],
          [6, 0],
        ],
        "e4>e2": [
          [6, 0],
          [6, 0],
        ],
        "e1>e2": [
          [6, 0],
          [6, 0],
        ],
      }),
    );
    const t = new Tournament(draw, { matches: m, walkoverSets: WO });
    const order = t.standings("gA").map((r) => r.entryId);
    expect(order.slice(0, 2)).toEqual(["e3", "e4"]);
  });

  it("uses set, then game difference, then games won in a three-way tie", () => {
    // e1, e2, e3 each win 2; e4 wins none. Set differences differ.
    const m = play(
      draw,
      beat({
        "e1>e2": [
          [6, 4],
          [6, 4],
        ],
        "e2>e3": [
          [6, 4],
          [6, 4],
        ],
        "e3>e1": [
          [4, 6],
          [6, 4],
          [6, 4],
        ],
        "e1>e4": [
          [6, 0],
          [6, 0],
        ],
        "e2>e4": [
          [6, 0],
          [6, 0],
        ],
        "e3>e4": [
          [6, 0],
          [4, 6],
          [6, 0],
        ],
      }),
    );
    const t = new Tournament(draw, { matches: m, walkoverSets: WO });
    const rows = t.standings("gA");
    // e1: sets 5-2 (+3); e2: 4-2 (+2); e3: 4-3 (+1)
    expect(rows.map((r) => r.entryId)).toEqual(["e1", "e2", "e3", "e4"]);
  });

  it("falls back to game difference, games won, then the recorded lot, then seeds", () => {
    const same = (x: Draw, lots?: string[]) =>
      new Tournament(lots ? { ...x, groups: x.groups.map((g) => ({ ...g, lots })) } : x, {
        matches: play(
          x,
          beat({
            "e1>e2": [
              [6, 4],
              [6, 4],
            ],
            "e2>e3": [
              [6, 4],
              [6, 4],
            ],
            "e3>e1": [
              [6, 4],
              [6, 4],
            ],
            "e1>e4": [
              [6, 1],
              [6, 1],
            ],
            "e2>e4": [
              [6, 2],
              [6, 2],
            ],
            "e3>e4": [
              [6, 1],
              [6, 1],
            ],
          }),
        ),
        walkoverSets: WO,
      });
    // e1: games 12+8+12 = 32 for, 8+12+2 = 22 against (+10); e3: 12+8+12=32, 8+12+2 (+10); e2: 12+8+12, 8+12+4 (+8)
    const plain = same(draw)
      .standings("gA")
      .map((r) => r.entryId);
    expect(plain[2]).toBe("e2");
    expect(plain.slice(0, 2)).toEqual(["e1", "e3"]); // tied on everything: seeds
    expect(
      same(draw, ["e3", "e1"])
        .standings("gA")
        .map((r) => r.entryId)
        .slice(0, 2),
    ).toEqual(["e3", "e1"]);
  });
});

describe("standings while a group is played", () => {
  it("leaves a two-way tie to the next tie-breaks when the pair hasn't met yet", () => {
    const draw = createDraw({ format: "round_robin", entries: entries(4) });
    // e1 and e2 have each won one, against e3 and e4; they haven't played each other.
    const m = play(
      draw,
      beat({
        "e1>e3": [
          [6, 0],
          [6, 0],
        ],
        "e2>e4": [
          [6, 1],
          [6, 1],
        ],
      }),
    );
    const t = new Tournament(draw, { matches: m, walkoverSets: WO });
    expect(
      t
        .standings("gA")
        .map((r) => r.entryId)
        .slice(0, 2),
    ).toEqual(["e1", "e2"]);
    expect(t.groupComplete("gA")).toBe(false);
    expect(t.champion()).toBeNull();
  });
});

describe("results", () => {
  it("takes a result-only score until a match is started on the fixture (S8 D7)", () => {
    const draw = createDraw({ format: "single_elim", entries: entries(2) });
    const f = draw.fixtures[0];
    if (!f) throw new Error("no fixture");
    const withResult: Draw = { ...draw, fixtures: [{ ...f, result: won("B", [6, 3], [6, 3]) }] };
    expect(new Tournament(withResult, { matches: new Map(), walkoverSets: WO }).champion()).toBe(
      f.b.kind === "entry" ? f.b.entryId : "",
    );
    const live = new Tournament(withResult, {
      matches: new Map([[f.id, "live"]]),
      walkoverSets: WO,
    });
    expect(live.outcome(f)).toBeNull();
    expect(live.status(f)).toBe("live");
  });

  it("gives walkovers against a withdrawn entry, and its opponent advances (S8 D10)", () => {
    const draw = createDraw({
      format: "groups_knockout",
      entries: entries(8, ["e8"]),
      groupCount: 2,
    });
    const t = new Tournament(draw, { matches: new Map(), walkoverSets: WO });
    const vsE8 = draw.fixtures.filter((f) => t.side(f, "A") === "e8" || t.side(f, "B") === "e8");
    expect(vsE8).toHaveLength(3);
    for (const f of vsE8) {
      const o = t.outcome(f);
      expect(o?.walkover).toBe(true);
      expect(t.side(f, o?.winner ?? "A")).not.toBe("e8");
      expect(o?.sets[0]?.A === 6 || o?.sets[0]?.B === 6).toBe(true);
    }
  });

  it("fills the knockout from the groups and the best of the next place, then crowns a champion", () => {
    const draw = createDraw({ format: "groups_knockout", entries: entries(12), groupCount: 3 });
    // Lower id always wins.
    const lower = (a: string, b: string) =>
      Number(a.slice(1)) < Number(b.slice(1)) ? won("A", [6, 2], [6, 2]) : won("B", [2, 6], [2, 6]);
    const matches = play(draw, lower);
    let t = new Tournament(draw, { matches, walkoverSets: WO });
    const ko = draw.fixtures.filter((f) => f.stage === "knockout");
    const first = ko.filter((f) => f.round === 1);
    expect(first.every((f) => t.status(f) === "ready")).toBe(true);
    expect(t.bestOfPlace(3)).toHaveLength(3);
    // Play the knockout round by round.
    for (let round = 1; round <= 3; round++) {
      for (const f of ko.filter((x) => x.round === round)) {
        matches.set(f.id, lower(t.side(f, "A") ?? "", t.side(f, "B") ?? ""));
      }
      t = new Tournament(draw, { matches, walkoverSets: WO });
    }
    expect(t.champion()).toBe("e1");
    // A semi-final's result can't change once the final has a match.
    const semi = ko.find((f) => f.round === 2);
    expect(semi && t.canChange(semi.id)).toBe(false);
    expect(t.canChange(ko.find((f) => f.round === 3)?.id ?? "")).toBe(true);
  });

  it("waits for complete groups before naming qualifiers", () => {
    const draw = createDraw({ format: "groups_knockout", entries: entries(8), groupCount: 2 });
    const t = new Tournament(draw, { matches: new Map(), walkoverSets: WO });
    const f = draw.fixtures.find((x) => x.stage === "knockout" && x.round === 1);
    expect(f && t.status(f)).toBe("waiting");
    expect(t.bestOfPlace(3)).toBeNull();
    expect(t.champion()).toBeNull();
  });

  it("reads a match's sets, counting a super tie-break as one game", () => {
    expect(
      outcomeFromSets(
        [
          { games: { A: 6, B: 4 }, matchTieBreak: null, winner: "A" },
          { games: { A: 3, B: 6 }, matchTieBreak: null, winner: "B" },
          { games: { A: 0, B: 0 }, matchTieBreak: { A: 10, B: 7 }, winner: "A" },
          { games: { A: 0, B: 0 }, matchTieBreak: null, winner: null },
        ],
        "A",
      ),
    ).toEqual(won("A", [6, 4], [3, 6], [1, 0]));
  });
});

describe("edge cases", () => {
  it("gives the walkover to side B when side A withdrew, and head to head to either side", () => {
    const draw = createDraw({ format: "round_robin", entries: entries(3, ["e1"]) });
    const t = new Tournament(draw, { matches: new Map(), walkoverSets: WO });
    const f = draw.fixtures.find((x) => t.side(x, "A") === "e1");
    expect(f && t.outcome(f)).toMatchObject({
      winner: "B",
      walkover: true,
      sets: [
        { A: 0, B: 6 },
        { A: 0, B: 6 },
      ],
    });

    const four = createDraw({ format: "round_robin", entries: entries(4) });
    // e2 beats e1 head to head; both win two.
    const m = play(
      four,
      beat({
        "e2>e1": [
          [6, 4],
          [6, 4],
        ],
        "e1>e3": [
          [6, 0],
          [6, 0],
        ],
        "e1>e4": [
          [6, 0],
          [6, 0],
        ],
        "e3>e2": [
          [6, 0],
          [6, 0],
        ],
        "e2>e4": [
          [6, 0],
          [6, 0],
        ],
        "e4>e3": [
          [6, 4],
          [6, 4],
        ],
      }),
    );
    const order = new Tournament(four, { matches: m, walkoverSets: WO })
      .standings("gA")
      .map((r) => r.entryId);
    expect(order.slice(0, 2)).toEqual(["e2", "e1"]);
  });

  it("locks a fixture once the next one has a result-only score, and reads a super tie-break won by B", () => {
    const draw = createDraw({ format: "single_elim", entries: entries(4) });
    const final = draw.fixtures.find((f) => f.round === 2);
    const semi = draw.fixtures.find((f) => f.round === 1);
    if (!final || !semi) throw new Error("no fixtures");
    const withFinal: Draw = {
      ...draw,
      fixtures: draw.fixtures.map((f) =>
        f.id === final.id ? { ...f, result: won("A", [6, 0], [6, 0]) } : f,
      ),
    };
    expect(
      new Tournament(withFinal, { matches: new Map(), walkoverSets: WO }).canChange(semi.id),
    ).toBe(false);
    expect(
      outcomeFromSets([{ games: { A: 0, B: 0 }, matchTieBreak: { A: 5, B: 10 }, winner: "B" }], "B")
        .sets,
    ).toEqual([{ A: 0, B: 1 }]);
  });
});
