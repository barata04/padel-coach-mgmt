import { describe, expect, it } from "vitest";
import type { PressureFlags } from "../src/index.ts";
import { fmt, log, run, stateOf, states } from "./helpers.ts";

const none: PressureFlags = {
  isGamePoint: [],
  isBreakPoint: [],
  isSetPoint: [],
  isMatchPoint: [],
  isDecisivePoint: false,
};
const flags = (p: Partial<PressureFlags>): PressureFlags => ({ ...none, ...p });

describe("pressure flags (for the next point)", () => {
  it("none at the start of a game", () => {
    expect(stateOf(fmt(), log().start()).flags).toEqual(none);
  });

  it("game point for the server is not a break point", () => {
    expect(stateOf(fmt(), log().start().points("AAA")).flags).toEqual(
      flags({ isGamePoint: ["A"] }),
    );
  });

  it("break point: the receiver can win the game", () => {
    expect(stateOf(fmt(), log().start().points("BBB")).flags).toEqual(
      flags({ isGamePoint: ["B"], isBreakPoint: ["B"] }),
    );
  });

  it("set point for the serving team", () => {
    // 5-2 with A2 serving game 8 (index 7 → slot 3 = B2? no: 7 games played → slot 3 = B2).
    // Use 5-1 instead: 6 games played → slot 2 = A2 serves.
    const s = stateOf(fmt(), log().start().games("AAAAAB").points("AAA"));
    expect(s.server).toBe("A2");
    expect(s.flags).toEqual(flags({ isGamePoint: ["A"], isSetPoint: ["A"] }));
  });

  it("set point that is also a break point", () => {
    // 5-0, game 6 served by B1 (5 games played → slot 1).
    const s = stateOf(fmt(), log().start().games("AAAAA").points("AAA"));
    expect(s.server).toBe("B1");
    expect(s.flags).toEqual(flags({ isGamePoint: ["A"], isBreakPoint: ["A"], isSetPoint: ["A"] }));
  });

  it("match point is also a set point", () => {
    const s = stateOf(fmt(), log().start().games("AAAAAA AAAAA").points("AAA"));
    expect(s.flags.isSetPoint).toEqual(["A"]);
    expect(s.flags.isMatchPoint).toEqual(["A"]);
  });

  it("no match point in a set that cannot decide the match", () => {
    const s = stateOf(fmt(), log().start().games("AAAAA").points("AAA"));
    expect(s.flags.isMatchPoint).toEqual([]);
  });

  describe("at deuce, per deuce mode", () => {
    it("advantage: no game point at 40-40, game point at AD", () => {
      const l = log().start().points("AAABBB");
      expect(stateOf(fmt(), l).flags).toEqual(none);
      expect(stateOf(fmt(), l.point("A")).flags).toEqual(flags({ isGamePoint: ["A"] }));
    });

    it("golden point: decisive, game point for both, break point for the receiver", () => {
      const s = stateOf(fmt({ deuceMode: "golden_point" }), log().start().points("AAABBB"));
      expect(s.flags).toEqual(
        flags({ isGamePoint: ["A", "B"], isBreakPoint: ["B"], isDecisivePoint: true }),
      );
    });

    it("star point: no game point at deuce 1 and 2; decisive at deuce 3", () => {
      const star = fmt({ deuceMode: "star_point" });
      const l = log().start().points("AAABBB");
      expect(stateOf(star, l).flags).toEqual(none);
      expect(stateOf(star, l.points("AB")).flags).toEqual(none);
      expect(stateOf(star, l.points("AB")).flags).toEqual(
        flags({ isGamePoint: ["A", "B"], isBreakPoint: ["B"], isDecisivePoint: true }),
      );
    });

    it("golden point at 5-5 games: set point for neither (6-5 is not a set)", () => {
      const s = stateOf(
        fmt({ deuceMode: "golden_point" }),
        log().start().games("AAAAABBBBB").points("AAABBB"),
      );
      expect(s.flags.isSetPoint).toEqual([]);
      expect(s.flags.isGamePoint).toEqual(["A", "B"]);
    });

    it("golden point at 5-4: set point only for the team that leads", () => {
      const s = stateOf(
        fmt({ deuceMode: "golden_point" }),
        log().start().games("AAAABBBB A").points("AAABBB"),
      );
      expect(s.flags.isSetPoint).toEqual(["A"]);
    });
  });

  describe("tiebreaks", () => {
    const at66 = () => log().start().games("AAAAABBBBB AB");

    it("game point and set point in a tiebreak, but never a break point", () => {
      const s = stateOf(fmt(), at66().points("AAAAABBBBB A"));
      expect(s.flags).toEqual(flags({ isGamePoint: ["A"], isSetPoint: ["A"] }));
    });

    it("nothing at 6-6 in a tiebreak", () => {
      expect(stateOf(fmt(), at66().points("AAAAAABBBBBB")).flags).toEqual(none);
    });

    it("match point in a match tiebreak", () => {
      const f = fmt({ finalSet: { kind: "match_tiebreak", points: 10 } });
      const s = stateOf(f, log().start().games("AAAAAA BBBBBB").points("AAAAAAAAA BBBBBBBB"));
      expect(s.flags).toEqual(
        flags({ isGamePoint: ["A"], isSetPoint: ["A"], isMatchPoint: ["A"] }),
      );
    });
  });

  it("none once the match is finished", () => {
    expect(stateOf(fmt(), log().start().games("AAAAAA AAAAAA")).flags).toEqual(none);
  });

  it("each PointRecord carries the flags that held before the point", () => {
    const l = log().start().points("AAABBB A A BBB");
    const before = states(fmt(), l);
    const r = run(fmt(), l);
    r.points.forEach((p, i) => {
      expect(p.flags).toEqual(before[i]?.flags);
    });
  });
});
