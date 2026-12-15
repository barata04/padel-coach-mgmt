import { describe, expect, it } from "vitest";
import { display, fmt, games, log, ofType, run, stateOf, states } from "./helpers.ts";

const advantage = fmt({ deuceMode: "advantage" });
const golden = fmt({ deuceMode: "golden_point" });
const star = fmt({ deuceMode: "star_point" });

describe("game, advantage", () => {
  it("love game", () => {
    const s = stateOf(advantage, log().start().points("AAAA"));
    expect(games(s)).toEqual({ A: 1, B: 0 });
    expect(s.game).toEqual({ pointsA: 0, pointsB: 0, display: { A: "0", B: "0" } });
  });

  it("40-30 hold", () => {
    const r = run(advantage, log().start().points("AAABB A"));
    expect(games(r.state)).toEqual({ A: 1, B: 0 });
    expect(ofType(r.milestones, "GameWon")).toEqual([
      { type: "GameWon", team: "A", how: "held", setIndex: 0, gameIndex: 0 },
    ]);
  });

  it("deuce → AD → game", () => {
    const s = stateOf(advantage, log().start().points("AAABBB AA"));
    expect(games(s)).toEqual({ A: 1, B: 0 });
  });

  it("deuce → AD → deuce (×5) → game", () => {
    const l = log()
      .start()
      .points(`AAABBB ${"AB".repeat(5)}`);
    const atDeuce = stateOf(advantage, l);
    expect(display(atDeuce)).toBe("40-40");
    expect(atDeuce.deuceCount).toBe(6);
    expect(games(atDeuce)).toEqual({ A: 0, B: 0 });
    const s = stateOf(advantage, l.points("BB"));
    expect(games(s)).toEqual({ A: 0, B: 1 });
  });

  it("display strings", () => {
    const shown = states(advantage, log().start().points("AAABBB A B B A A")).slice(1).map(display);
    expect(shown).toEqual([
      "15-0",
      "30-0",
      "40-0",
      "40-15",
      "40-30",
      "40-40",
      "AD-40",
      "40-40",
      "40-AD",
      "40-40",
      "AD-40",
    ]);
  });

  it("counts deuces in advantage mode too", () => {
    const deuces = states(advantage, log().start().points("AAABBB AB AB"))
      .slice(1)
      .map((s) => s.deuceCount);
    expect(deuces).toEqual([0, 0, 0, 0, 0, 1, 1, 2, 2, 3]);
  });
});

describe("game, golden point", () => {
  it.each([
    ["A", { A: 1, B: 0 }],
    ["B", { A: 0, B: 1 }],
  ] as const)("first 40-40 → the next point wins the game for %s", (team, expected) => {
    const s = stateOf(golden, log().start().points(`AAABBB ${team}`));
    expect(games(s)).toEqual(expected);
  });

  it("flags the point at 40-40 as decisive", () => {
    const s = stateOf(golden, log().start().points("AAABBB"));
    expect(display(s)).toBe("40-40");
    expect(s.flags.isDecisivePoint).toBe(true);
    expect(s.deuceCount).toBe(1);
  });

  it("never displays AD (every game of up to 7 points)", () => {
    for (let n = 0; n < 2 ** 7; n++) {
      const seq = [...n.toString(2).padStart(7, "0")].map((b) => (b === "0" ? "A" : "B")).join("");
      for (const s of states(golden, log().start().points(seq))) {
        expect(s.game.display.A).not.toBe("AD");
        expect(s.game.display.B).not.toBe("AD");
      }
    }
  });

  it("emits DecisivePointPlayed", () => {
    const r = run(golden, log().start().points("AAABBB B"));
    expect(ofType(r.milestones, "DecisivePointPlayed")).toEqual([
      { type: "DecisivePointPlayed", kind: "golden_point", winner: "B", setIndex: 0, gameIndex: 0 },
    ]);
  });
});

describe("game, star point", () => {
  it("win at the 1st AD", () => {
    const s = stateOf(star, log().start().points("AAABBB AA"));
    expect(games(s)).toEqual({ A: 1, B: 0 });
  });

  it("lose AD → deuce 2 → win at the 2nd AD", () => {
    const l = log().start().points("AAABBB AB");
    const deuce2 = stateOf(star, l);
    expect(deuce2.deuceCount).toBe(2);
    expect(display(deuce2)).toBe("40-40");
    expect(deuce2.flags.isDecisivePoint).toBe(false);
    expect(games(stateOf(star, l.points("AA")))).toEqual({ A: 1, B: 0 });
  });

  it("deuce 3 → Star Point won by the server", () => {
    const l = log().start().points("AAABBB AB BA");
    const deuce3 = stateOf(star, l);
    expect(deuce3.deuceCount).toBe(3);
    expect(display(deuce3)).toBe("40-40");
    expect(deuce3.flags.isDecisivePoint).toBe(true);
    const r = run(star, l.point("A"));
    expect(games(r.state)).toEqual({ A: 1, B: 0 });
    expect(ofType(r.milestones, "GameWon")[0]?.how).toBe("held");
    expect(ofType(r.milestones, "DecisivePointPlayed")).toEqual([
      { type: "DecisivePointPlayed", kind: "star_point", winner: "A", setIndex: 0, gameIndex: 0 },
    ]);
  });

  it("deuce 3 → Star Point won by the receiver", () => {
    const r = run(star, log().start().points("AAABBB AB BA B"));
    expect(games(r.state)).toEqual({ A: 0, B: 1 });
    expect(ofType(r.milestones, "GameWon")[0]?.how).toBe("broken");
  });

  it("deuceCount values, display and decisive flag through a full star-point game", () => {
    const trace = states(star, log().start().points("AAABBB A B B A"))
      .slice(1)
      .map((s) => [s.deuceCount, display(s), s.flags.isDecisivePoint]);
    expect(trace).toEqual([
      [0, "15-0", false],
      [0, "30-0", false],
      [0, "40-0", false],
      [0, "40-15", false],
      [0, "40-30", false],
      [1, "40-40", false],
      [1, "AD-40", false],
      [2, "40-40", false],
      [2, "40-AD", false],
      [3, "40-40", true],
    ]);
  });

  it("a star-point game lasts at most 11 points", () => {
    const s = stateOf(star, log().start().points("AAABBB AB BA B"));
    expect(s.pointCount).toBe(11);
    expect(games(s)).toEqual({ A: 0, B: 1 });
  });
});
