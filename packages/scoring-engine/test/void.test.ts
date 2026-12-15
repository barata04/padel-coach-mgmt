import { describe, expect, it } from "vitest";
import { apply, effectiveEvents } from "../src/index.ts";
import { expectError, fmt, games, log, ofType, run, score, stateOf } from "./helpers.ts";

const f = fmt();

describe("void / undo", () => {
  it("undoing a normal point", () => {
    const s = stateOf(f, log().start().points("AA").void());
    expect(score(s)).toEqual(score(stateOf(f, log().start().points("A"))));
    expect(s.game.display).toEqual({ A: "15", B: "0" });
  });

  it("undoing a game-winning point reopens the game", () => {
    const s = stateOf(f, log().start().points("AAAA").void());
    expect(games(s)).toEqual({ A: 0, B: 0 });
    expect(s.game.display).toEqual({ A: "40", B: "0" });
    expect(s.server).toBe("A1");
  });

  it("undoing a set point reopens the set", () => {
    const s = stateOf(f, log().start().games("AAAAAA").void());
    expect(s.sets).toHaveLength(1);
    expect(s.sets[0]?.games).toEqual({ A: 5, B: 0 });
    expect(s.sets[0]?.winner).toBeNull();
    expect(s.setsWon).toEqual({ A: 0, B: 0 });
  });

  it("undoing the match point reopens the match; MatchWon is emitted once afterwards", () => {
    const l = log().start().games("AAAAAA AAAAAA");
    expect(stateOf(f, l).status).toBe("finished");
    const reopened = stateOf(f, l.void());
    expect(reopened.status).toBe("in_progress");
    expect(reopened.winner).toBeNull();
    const r = run(f, l.point("A"));
    expect(r.state.winner).toBe("A");
    expect(ofType(r.milestones, "MatchWon")).toHaveLength(1);
    expect(r.points).toHaveLength(48);
  });

  it("apply(PointVoided) returns the recomputed state and no milestones", () => {
    const before = stateOf(f, log().start().points("AAAA"));
    const r = apply(before, { type: "PointVoided", id: "v1", targetEventId: "e5" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.milestones).toEqual([]);
      expect(r.point).toBeUndefined();
      expect(games(r.state)).toEqual({ A: 0, B: 0 });
    }
  });

  it("voiding an earlier point replays the rest", () => {
    // A A B → void the first A → A B = 15-15.
    const l = log().start().points("AAB");
    const s = stateOf(f, l.void("e2"));
    expect(s.game.display).toEqual({ A: "15", B: "15" });
    expect(s.pointCount).toBe(2);
  });

  it("rejects voiding an earlier point when the rest no longer replays (order change now mid-set)", () => {
    const l = log().start().games("AAAAAA").serveOrder(["A1", "B2", "A2", "B1"]).void("e2");
    expectError(f, l, "SERVE_ORDER_CHANGE_MID_SET");
  });

  it("rejects voiding an earlier point when later points would fall after the end", () => {
    // Best of 1: 4-0, game 5 won via deuce (AAABBBAA: five A points), then a love game →
    // 6-0. Voiding one B point means game 5 ends at 40-30 → game with an A point to spare,
    // which spills into game 6; the match then ends one point early and the last A point
    // would come after the end.
    const l = log().start().games("AAAA").points("AAABBBAA").games("A");
    const bPoint = l.events.at(-7)?.id;
    expectError(fmt({ bestOf: 1 }), l.void(bPoint), "MATCH_FINISHED");
  });

  it("rejects an unknown target", () => {
    expectError(f, log().start().point("A").void("nope"), "UNKNOWN_VOID_TARGET");
  });

  it("rejects voiding the same point twice", () => {
    expectError(f, log().start().point("A").void("e2").void("e2"), "TARGET_ALREADY_VOIDED");
  });

  it("rejects voiding a void", () => {
    expectError(f, log().start().points("AA").void("e3").void("e4"), "INVALID_VOID_TARGET");
  });

  it("rejects voiding something that is not a point", () => {
    expectError(f, log().start().point("A").void("e1"), "INVALID_VOID_TARGET");
  });

  it("effectiveEvents strips voided events and the void markers", () => {
    const l = log().start().points("AB").void("e2").point("B");
    expect(effectiveEvents(l.events).map((e) => e.id)).toEqual(["e1", "e3", "e5"]);
  });

  it("replay ignores the milestones of voided points", () => {
    // After the void it is 40-0; B wins the next five points (deuce, AD, game).
    const r = run(f, log().start().points("AAAA").void().points("BBBBB"));
    expect(ofType(r.milestones, "GameWon")).toEqual([
      { type: "GameWon", team: "B", how: "broken", setIndex: 0, gameIndex: 0 },
    ]);
    expect(r.points.map((p) => p.eventId)).toEqual([
      "e2",
      "e3",
      "e4",
      "e7",
      "e8",
      "e9",
      "e10",
      "e11",
    ]);
  });
});
