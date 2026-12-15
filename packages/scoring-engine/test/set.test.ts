import { describe, expect, it } from "vitest";
import { fmt, games, log, ofType, run, stateOf } from "./helpers.ts";

const f = fmt();

describe("set", () => {
  it("6-0", () => {
    const r = run(f, log().start().games("AAAAAA"));
    expect(r.state.sets[0]).toEqual({
      games: { A: 6, B: 0 },
      tieBreak: null,
      matchTieBreak: null,
      winner: "A",
    });
    expect(r.state.setsWon).toEqual({ A: 1, B: 0 });
    expect(r.state.sets).toHaveLength(2);
    expect(games(r.state)).toEqual({ A: 0, B: 0 });
    expect(ofType(r.milestones, "SetWon")).toHaveLength(1);
  });

  it("6-4", () => {
    const s = stateOf(f, log().start().games("AAAABBBB AA"));
    expect(s.sets[0]?.games).toEqual({ A: 6, B: 4 });
    expect(s.sets[0]?.winner).toBe("A");
  });

  it("6-5 is not over; 7-5 is", () => {
    const l = log().start().games("AAAAABBBBB A");
    const at65 = stateOf(f, l);
    expect(at65.sets).toHaveLength(1);
    expect(games(at65)).toEqual({ A: 6, B: 5 });
    expect(at65.sets[0]?.winner).toBeNull();
    const s = stateOf(f, l.games("A"));
    expect(s.sets[0]?.games).toEqual({ A: 7, B: 5 });
    expect(s.sets[0]?.winner).toBe("A");
  });

  it("5-5 → 7-5 for the other team", () => {
    const s = stateOf(f, log().start().games("AAAAABBBBB BB"));
    expect(s.sets[0]?.games).toEqual({ A: 5, B: 7 });
    expect(s.sets[0]?.winner).toBe("B");
  });

  it("6-6 → tiebreak → 7-6", () => {
    const l = log().start().games("AAAAABBBBB AB");
    const at66 = run(f, l);
    expect(games(at66.state)).toEqual({ A: 6, B: 6 });
    expect(at66.state.isTieBreak).toBe(true);
    expect(at66.state.sets[0]?.tieBreak).toEqual({ A: 0, B: 0 });
    expect(ofType(at66.milestones, "TieBreakStarted")).toEqual([
      { type: "TieBreakStarted", setIndex: 0 },
    ]);
    const s = stateOf(f, l.points("AAAAAAA"));
    expect(s.sets[0]).toEqual({
      games: { A: 7, B: 6 },
      tieBreak: { A: 7, B: 0 },
      matchTieBreak: null,
      winner: "A",
    });
    expect(s.isTieBreak).toBe(false);
  });

  it("advantage set (tieBreakAt null): 6-6 has no tiebreak, 8-6 wins", () => {
    const adv = fmt({ tieBreakAt: null });
    const l = log().start().games("AAAAABBBBB AB");
    const at66 = stateOf(adv, l);
    expect(at66.isTieBreak).toBe(false);
    expect(games(at66)).toEqual({ A: 6, B: 6 });
    expect(stateOf(adv, l.games("A")).sets[0]?.winner).toBeNull();
    const s = stateOf(adv, l.games("A"));
    expect(s.sets[0]).toEqual({
      games: { A: 8, B: 6 },
      tieBreak: null,
      matchTieBreak: null,
      winner: "A",
    });
  });

  describe("mini sets (4 games, tiebreak at 4-4)", () => {
    const mini = fmt({ gamesPerSet: 4, tieBreakAt: 4 });

    it("4-0", () => {
      expect(stateOf(mini, log().start().games("AAAA")).sets[0]?.games).toEqual({ A: 4, B: 0 });
    });

    it("4-3 is not over; 5-3 is", () => {
      const l = log().start().games("AAABBB A");
      expect(stateOf(mini, l).sets[0]?.winner).toBeNull();
      expect(stateOf(mini, l.games("A")).sets[0]?.games).toEqual({ A: 5, B: 3 });
    });

    it("4-4 → tiebreak → 5-4", () => {
      const l = log().start().games("AAABBB AB");
      expect(stateOf(mini, l).isTieBreak).toBe(true);
      const s = stateOf(mini, l.points("BBBBBBB"));
      expect(s.sets[0]?.games).toEqual({ A: 4, B: 5 });
      expect(s.sets[0]?.tieBreak).toEqual({ A: 0, B: 7 });
      expect(s.sets[0]?.winner).toBe("B");
    });
  });
});
