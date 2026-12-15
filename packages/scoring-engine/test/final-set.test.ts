import { describe, expect, it } from "vitest";
import { fmt, log, ofType, run, stateOf } from "./helpers.ts";

/** Start a match and split the first two sets 6-0 / 0-6. */
const oneSetAll = () => log().start().games("AAAAAA BBBBBB");

describe("final set: match tiebreak to 10", () => {
  const f = fmt({ finalSet: { kind: "match_tiebreak", points: 10 } });

  it("replaces the deciding set", () => {
    const r = run(f, oneSetAll());
    expect(r.state.isMatchTieBreak).toBe(true);
    expect(r.state.isTieBreak).toBe(true);
    expect(r.state.sets[2]).toEqual({
      games: { A: 0, B: 0 },
      tieBreak: null,
      matchTieBreak: { A: 0, B: 0 },
      winner: null,
    });
    expect(ofType(r.milestones, "MatchTieBreakStarted")).toEqual([
      { type: "MatchTieBreakStarted", setIndex: 2 },
    ]);
  });

  it("10-8", () => {
    const s = stateOf(f, oneSetAll().points("BBBBBBBB AAAAAAAAAA"));
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("A");
    expect(s.sets[2]?.matchTieBreak).toEqual({ A: 10, B: 8 });
    expect(s.sets).toHaveLength(3);
  });

  it("9-9 → 10-9 is not over → 11-9", () => {
    const l = oneSetAll().points("AAAAAAAAA BBBBBBBBB A");
    expect(stateOf(f, l).status).toBe("in_progress");
    const s = stateOf(f, l.point("A"));
    expect(s.sets[2]?.matchTieBreak).toEqual({ A: 11, B: 9 });
    expect(s.winner).toBe("A");
  });
});

describe("final set: match tiebreak to 7", () => {
  const f = fmt({ finalSet: { kind: "match_tiebreak", points: 7 } });

  it("7-5", () => {
    const s = stateOf(f, oneSetAll().points("BBBBB AAAAAAA"));
    expect(s.sets[2]?.matchTieBreak).toEqual({ A: 7, B: 5 });
    expect(s.winner).toBe("A");
  });

  it("6-6 → 8-6", () => {
    const l = oneSetAll().points("AAAAAABBBBBB A");
    expect(stateOf(f, l).status).toBe("in_progress");
    const s = stateOf(f, l.point("A"));
    expect(s.sets[2]?.matchTieBreak).toEqual({ A: 8, B: 6 });
  });
});

describe("final set: advantage set", () => {
  const f = fmt({ finalSet: { kind: "advantage_set" } });

  it("6-6 has no tiebreak in the deciding set; 8-6 wins", () => {
    const l = oneSetAll().games("AAAAABBBBB AB");
    const at66 = stateOf(f, l);
    expect(at66.isTieBreak).toBe(false);
    expect(at66.sets[2]?.games).toEqual({ A: 6, B: 6 });
    const s = stateOf(f, l.games("BB"));
    expect(s.sets[2]).toEqual({
      games: { A: 6, B: 8 },
      tieBreak: null,
      matchTieBreak: null,
      winner: "B",
    });
    expect(s.winner).toBe("B");
  });

  it("still plays tiebreaks in the other sets", () => {
    expect(stateOf(f, log().start().games("AAAAABBBBB AB")).isTieBreak).toBe(true);
  });
});

describe("final set: standard", () => {
  it("is played like the other sets, with a tiebreak at 6-6", () => {
    const f = fmt();
    const l = oneSetAll().games("AAAAABBBBB AB");
    const at66 = stateOf(f, l);
    expect(at66.isTieBreak).toBe(true);
    expect(at66.isMatchTieBreak).toBe(false);
    const s = stateOf(f, l.points("AAAAAAA"));
    expect(s.sets[2]?.games).toEqual({ A: 7, B: 6 });
    expect(s.winner).toBe("A");
  });
});

describe("best of 1 with a match tiebreak", () => {
  it("is a single match tiebreak", () => {
    const f = fmt({ bestOf: 1, finalSet: { kind: "match_tiebreak", points: 10 } });
    const started = stateOf(f, log().start());
    expect(started.isMatchTieBreak).toBe(true);
    const s = stateOf(f, log().start().points("AAAAAAAAAA"));
    expect(s.winner).toBe("A");
    expect(s.sets[0]?.matchTieBreak).toEqual({ A: 10, B: 0 });
  });
});
