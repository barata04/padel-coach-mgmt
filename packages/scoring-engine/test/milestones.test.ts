import { describe, expect, it } from "vitest";
import { apply } from "../src/index.ts";
import { fmt, log, ofType, run, stateOf } from "./helpers.ts";

const f = fmt();
const types = (ms: readonly { type: string }[]) => ms.map((m) => m.type);

describe("milestones", () => {
  it("GameWon: held vs broken", () => {
    const r = run(f, log().start().games("A B B A"));
    expect(ofType(r.milestones, "GameWon").map((m) => [m.team, m.how, m.gameIndex])).toEqual([
      ["A", "held", 0],
      ["B", "held", 1],
      ["B", "broken", 2],
      ["A", "broken", 3],
    ]);
  });

  it("TieBreakStarted once per tiebreak, and no GameWon for the tiebreak", () => {
    const r = run(f, log().start().games("AAAAABBBBB AB").points("AAAAAAA"));
    expect(ofType(r.milestones, "TieBreakStarted")).toEqual([
      { type: "TieBreakStarted", setIndex: 0 },
    ]);
    expect(ofType(r.milestones, "GameWon")).toHaveLength(12);
  });

  it("MatchTieBreakStarted once, at the start of the deciding set", () => {
    const mtb = fmt({ finalSet: { kind: "match_tiebreak", points: 10 } });
    const r = run(mtb, log().start().games("AAAAAA BBBBBB").points("AAAAAAAAAA"));
    expect(ofType(r.milestones, "MatchTieBreakStarted")).toEqual([
      { type: "MatchTieBreakStarted", setIndex: 2 },
    ]);
    expect(ofType(r.milestones, "TieBreakStarted")).toEqual([]);
  });

  it("DecisivePointPlayed only for decisive points", () => {
    expect(
      ofType(run(f, log().start().points("AAABBB AA")).milestones, "DecisivePointPlayed"),
    ).toEqual([]);
  });

  it("SidesChanged carries the new sides", () => {
    expect(ofType(run(f, log().start().games("A")).milestones, "SidesChanged")).toEqual([
      { type: "SidesChanged", sides: { A: "right" } },
    ]);
  });

  it("SetWon carries the final set score", () => {
    expect(ofType(run(f, log().start().games("AAAABBBB AA")).milestones, "SetWon")).toEqual([
      {
        type: "SetWon",
        team: "A",
        setIndex: 0,
        score: { games: { A: 6, B: 4 }, tieBreak: null, matchTieBreak: null, winner: "A" },
      },
    ]);
  });

  it("MatchWon is emitted exactly once", () => {
    const r = run(f, log().start().games("AAAAAA BBBBBB AAAAAA"));
    expect(ofType(r.milestones, "MatchWon")).toEqual([
      { type: "MatchWon", team: "A", reason: "played" },
    ]);
  });

  describe("order within one point", () => {
    it("set won on an odd game total: GameWon, SetWon, SidesChanged", () => {
      const before = stateOf(f, log().start().games("AAABBB AA").points("AAA"));
      const r = apply(before, { type: "PointPlayed", id: "x", winner: "A" });
      expect(r.ok && types(r.milestones)).toEqual(["GameWon", "SetWon", "SidesChanged"]);
    });

    it("6-6: GameWon, TieBreakStarted", () => {
      const before = stateOf(f, log().start().games("AAAAABBBBB A").points("BBB"));
      const r = apply(before, { type: "PointPlayed", id: "x", winner: "B" });
      expect(r.ok && types(r.milestones)).toEqual(["GameWon", "TieBreakStarted"]);
    });

    it("match point won: GameWon, SetWon, MatchWon (no SidesChanged)", () => {
      const before = stateOf(f, log().start().games("AAAAAA AAAAA").points("AAA"));
      const r = apply(before, { type: "PointPlayed", id: "x", winner: "A" });
      expect(r.ok && types(r.milestones)).toEqual(["GameWon", "SetWon", "MatchWon"]);
    });

    it("decisive point: DecisivePointPlayed first", () => {
      const golden = fmt({ deuceMode: "golden_point" });
      const before = stateOf(golden, log().start().points("AAABBB"));
      const r = apply(before, { type: "PointPlayed", id: "x", winner: "B" });
      expect(r.ok && types(r.milestones)).toEqual([
        "DecisivePointPlayed",
        "GameWon",
        "SidesChanged",
      ]);
    });

    it("set won before a match tiebreak: GameWon, SetWon, MatchTieBreakStarted", () => {
      const mtb = fmt({ finalSet: { kind: "match_tiebreak", points: 10 } });
      const before = stateOf(mtb, log().start().games("AAAAAA BBBBB").points("BBB"));
      const r = apply(before, { type: "PointPlayed", id: "x", winner: "B" });
      expect(r.ok && types(r.milestones)).toEqual(["GameWon", "SetWon", "MatchTieBreakStarted"]);
    });
  });

  it("apply(PointPlayed) returns the PointRecord", () => {
    const before = stateOf(f, log().start().points("AB"));
    const r = apply(before, {
      type: "PointPlayed",
      id: "p",
      winner: "A",
      detail: { outcome: "ace" },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.point).toEqual({
      eventId: "p",
      index: 2,
      setIndex: 0,
      gameIndex: 0,
      pointIndex: 2,
      server: "A1",
      receiver: null,
      isTieBreak: false,
      isMatchTieBreak: false,
      scoreBefore: {
        setsWon: { A: 0, B: 0 },
        games: { A: 0, B: 0 },
        points: { A: 1, B: 1 },
        display: { A: "15", B: "15" },
      },
      winner: "A",
      flags: before.flags,
      detail: { outcome: "ace" },
    });
  });
});
