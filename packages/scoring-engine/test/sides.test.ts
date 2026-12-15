import { describe, expect, it } from "vitest";
import { expectError, fmt, log, ofType, run, stateOf, states } from "./helpers.ts";

const f = fmt();

/** Side of team A after each completed love game. */
const sidesAfterGames = (seq: string) =>
  states(f, log().start().games(seq))
    .filter((_, i) => i > 0 && i % 4 === 0)
    .map((s) => s.sides?.A);

describe("sides", () => {
  it("start where MatchStarted says", () => {
    expect(stateOf(f, log().start({ startSide: "right" })).sides).toEqual({ A: "right" });
  });

  it("change after games 1, 3, 5… of a set", () => {
    expect(sidesAfterGames("ABABA")).toEqual(["right", "right", "left", "left", "right"]);
  });

  it("a set ending 6-4 (even) has no change at the end; the next set changes after game 1", () => {
    const r = run(f, log().start().games("AAAABBBB AA"));
    expect(ofType(r.milestones, "SidesChanged")).toHaveLength(5);
    expect(r.state.sides).toEqual({ A: "right" });
    const next = run(f, log().start().games("AAAABBBB AA A"));
    expect(next.state.sides).toEqual({ A: "left" });
  });

  it("a set ending 6-3 (odd) ends with a change; the next set changes again after game 1", () => {
    const l = log().start().games("AAABBB AAA");
    const r = run(f, l);
    expect(ofType(r.milestones, "SidesChanged")).toHaveLength(5);
    expect(r.state.sides).toEqual({ A: "right" });
    expect(stateOf(f, l.games("A")).sides).toEqual({ A: "left" });
  });

  it("a tiebreak set: 13 games, so it ends with a change", () => {
    const r = run(f, log().start().games("AAAAABBBBB AB").points("AAAAAAA"));
    // 6 changes in the 12 games + 1 in the tiebreak (after point 6) + 1 at set end.
    expect(ofType(r.milestones, "SidesChanged")).toHaveLength(8);
  });

  it("a tiebreak ending on a multiple of 6 points (7-5) changes ends once, not twice", () => {
    const r = run(f, log().start().games("AAAAABBBBB AB").points("AAAAABBBBB AA"));
    // 6 changes in the 12 games + 1 after tiebreak point 6 + 1 at set end (none extra at point 12).
    expect(r.state.sets[0]?.tieBreak).toEqual({ A: 7, B: 5 });
    expect(ofType(r.milestones, "SidesChanged")).toHaveLength(8);
  });

  it("change every 6 points of a match tiebreak", () => {
    const mtb = fmt({ finalSet: { kind: "match_tiebreak", points: 10 } });
    const l = log().start().games("AAAAAA BBBBBB");
    const before = stateOf(mtb, l).sides?.A;
    const trace = states(mtb, l.points("AAAAAABBBBBB"))
      .slice(-12)
      .map((s) => s.sides?.A);
    const other = before === "left" ? "right" : "left";
    expect(trace).toEqual([...Array(5).fill(before), ...Array(6).fill(other), before]);
  });

  it("do not change after the match is won", () => {
    // Best of 1, 6-3: 9 games is odd, but the match is over, so no change after game 9.
    const r = run(fmt({ bestOf: 1 }), log().start().games("AAABBB AAA"));
    expect(r.state.status).toBe("finished");
    expect(ofType(r.milestones, "SidesChanged")).toHaveLength(4);
  });

  it("SidesCorrected keeps the score; later changes follow from the corrected sides", () => {
    const l = log().start().games("AB");
    const before = stateOf(f, l);
    expect(before.sides).toEqual({ A: "right" });
    const corrected = stateOf(f, l.sides("left"));
    expect(corrected.sides).toEqual({ A: "left" });
    expect(corrected.sets).toEqual(before.sets);
    expect(corrected.game).toEqual(before.game);
    expect(corrected.server).toBe(before.server);
    expect(stateOf(f, l.games("A")).sides).toEqual({ A: "right" });
  });

  it("SidesCorrected is rejected before the match starts", () => {
    expectError(f, log().sides("left"), "MATCH_NOT_STARTED");
  });
});
