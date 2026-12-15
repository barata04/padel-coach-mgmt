import { describe, expect, it } from "vitest";
import { expectError, fmt, log, ofType, run, stateOf } from "./helpers.ts";

const set = (team: string) => team.repeat(6);

describe("match", () => {
  it("is not started before MatchStarted", () => {
    const s = stateOf(fmt(), log());
    expect(s.status).toBe("not_started");
    expect(s.server).toBeNull();
    expect(s.sides).toBeNull();
    expect(s.sets).toEqual([]);
  });

  it("is in progress after MatchStarted, with an empty first set", () => {
    const s = stateOf(fmt(), log().start());
    expect(s.status).toBe("in_progress");
    expect(s.sets).toEqual([
      { games: { A: 0, B: 0 }, tieBreak: null, matchTieBreak: null, winner: null },
    ]);
  });

  it.each([
    ["best of 1", 1, "A", { A: 1, B: 0 }],
    ["best of 3, straight sets", 3, "AA", { A: 2, B: 0 }],
    ["best of 3, three sets", 3, "ABA", { A: 2, B: 1 }],
    ["best of 5, straight sets", 5, "BBB", { A: 0, B: 3 }],
    ["best of 5, five sets", 5, "ABABA", { A: 3, B: 2 }],
  ] as const)("%s", (_name, bestOf, sets, setsWon) => {
    const r = run(
      fmt({ bestOf }),
      log()
        .start()
        .games([...sets].map(set).join("")),
    );
    expect(r.state.status).toBe("finished");
    expect(r.state.setsWon).toEqual(setsWon);
    expect(r.state.sets).toHaveLength(sets.length);
    expect(r.state.winner).toBe(sets.at(-1));
    expect(r.state.endReason).toBe("played");
    expect(ofType(r.milestones, "MatchWon")).toEqual([
      { type: "MatchWon", team: sets.at(-1), reason: "played" },
    ]);
  });

  it("best of 5 is not over at 2-0", () => {
    expect(
      stateOf(
        fmt({ bestOf: 5 }),
        log()
          .start()
          .games(set("A") + set("A")),
      ).status,
    ).toBe("in_progress");
  });

  it("retirement ends the match and keeps the score", () => {
    const l = log().start().games("AAB").points("AA");
    const before = stateOf(fmt(), l);
    const r = run(fmt(), l.end("retired", "B"));
    expect(r.state.status).toBe("finished");
    expect(r.state.winner).toBe("B");
    expect(r.state.endReason).toBe("retired");
    expect(r.state.sets).toEqual(before.sets);
    expect(r.state.game).toEqual(before.game);
    expect(ofType(r.milestones, "MatchWon")).toEqual([
      { type: "MatchWon", team: "B", reason: "retired" },
    ]);
  });

  it("retirement requires a winner", () => {
    expectError(fmt(), log().start().end("retired"), "WINNER_REQUIRED");
  });

  it("walkover before the match starts (winner required)", () => {
    const s = stateOf(fmt(), log().end("walkover", "A"));
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("A");
    expect(s.endReason).toBe("walkover");
    expect(s.sets).toEqual([]);
    expectError(fmt(), log().end("walkover"), "WINNER_REQUIRED");
  });

  it("abandoned before the match starts, without a winner", () => {
    const r = run(fmt(), log().end("abandoned"));
    expect(r.state.status).toBe("finished");
    expect(r.state.winner).toBeNull();
    expect(ofType(r.milestones, "MatchWon")).toEqual([]);
  });

  it.each(["retired", "time_limit"] as const)(
    "%s before the match starts is rejected",
    (reason) => {
      expectError(fmt(), log().end(reason, "A"), "MATCH_NOT_STARTED");
    },
  );

  it("time limit with a winner", () => {
    const s = stateOf(fmt(), log().start().games("AAA").end("time_limit", "A"));
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("A");
    expect(s.endReason).toBe("time_limit");
  });

  it("time limit without a winner", () => {
    const r = run(fmt(), log().start().games("AAB").end("time_limit"));
    expect(r.state.status).toBe("finished");
    expect(r.state.winner).toBeNull();
    expect(ofType(r.milestones, "MatchWon")).toEqual([]);
  });

  describe("events after the end are rejected", () => {
    const finished = () =>
      log()
        .start()
        .games(set("A") + set("A"));

    it.each([
      ["PointPlayed", (l: ReturnType<typeof log>) => l.point("A")],
      ["ServeOrderChanged", (l: ReturnType<typeof log>) => l.serveOrder(["A1", "B1", "A2", "B2"])],
      ["SidesCorrected", (l: ReturnType<typeof log>) => l.sides("left")],
      ["MatchEnded", (l: ReturnType<typeof log>) => l.end("retired", "B")],
      ["MatchStarted", (l: ReturnType<typeof log>) => l.start()],
    ])("%s", (_name, add) => {
      expectError(fmt(), add(finished()), "MATCH_FINISHED");
    });

    it("also after a MatchEnded", () => {
      expectError(fmt(), log().start().end("retired", "A").point("B"), "MATCH_FINISHED");
    });
  });

  it("rejects a second MatchStarted", () => {
    expectError(fmt(), log().start().point("A").start(), "MATCH_ALREADY_STARTED");
  });

  it("rejects points before MatchStarted", () => {
    expectError(fmt(), log().point("A"), "MATCH_NOT_STARTED");
  });
});
