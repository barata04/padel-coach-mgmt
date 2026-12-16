// S8b (D11): the points_race format, for Americano and Mexicano. A match is a race to a number
// of points played; the serve passes every `servesPerTurn` points; ends never change. Written
// before the engine change (CLAUDE.md: scoring rules need tests first).
import { describe, expect, it } from "vitest";
import { initialState, raceFormat } from "../src/index.ts";
import { expectError, log, ofType, run, stateOf } from "./helpers.ts";

const f21 = raceFormat(21);
const f16 = raceFormat(16);
const alternate = (n: number, first = "A") =>
  Array.from({ length: n }, (_, i) => (i % 2 === 0 ? first : first === "A" ? "B" : "A")).join("");

describe("points_race (S8 D11)", () => {
  it("offers the common club totals, 21 by default", () => {
    expect(raceFormat().race).toEqual({ totalPoints: 21, servesPerTurn: 4 });
    expect([16, 24, 32].map((n) => raceFormat(n).race?.totalPoints)).toEqual([16, 24, 32]);
  });

  it("counts points for each pair in one score and ends exactly at the total", () => {
    const l = log().start().points(alternate(20));
    const before = stateOf(f21, l);
    expect(before.status).toBe("in_progress");
    expect(before.sets).toHaveLength(1);
    expect(before.sets[0]?.games).toEqual({ A: 10, B: 10 });
    expect(before.game.display).toEqual({ A: "0", B: "0" });

    const r = run(f21, l.point("B"));
    expect(r.state).toMatchObject({ status: "finished", winner: "B", endReason: "played" });
    expect(r.state.sets[0]).toMatchObject({ games: { A: 10, B: 11 }, winner: "B" });
    expect(r.state.setsWon).toEqual({ A: 0, B: 1 });
    expect(ofType(r.milestones, "MatchWon")).toEqual([
      { type: "MatchWon", team: "B", reason: "played" },
    ]);
    expect(ofType(r.milestones, "GameWon")).toHaveLength(0);
    expect(ofType(r.milestones, "SetWon")).toHaveLength(0);
    expect(r.points).toHaveLength(21);
    expectError(f21, l.point("A"), "MATCH_FINISHED");
  });

  it("ends level at an even total: finished with no winner", () => {
    const r = run(f16, log().start().points(alternate(16)));
    expect(r.state).toMatchObject({ status: "finished", winner: null, endReason: "played" });
    expect(r.state.sets[0]).toMatchObject({ games: { A: 8, B: 8 }, winner: null });
    expect(ofType(r.milestones, "MatchWon")).toHaveLength(0);
  });

  it("passes the serve every four points in the usual rotation, and never changes ends", () => {
    const r = run(f21, log().start().points("A".repeat(21)));
    const servers = r.points.map((p) => p.server);
    expect(servers.slice(0, 20)).toEqual(
      ["A1", "B1", "A2", "B2", "A1"].flatMap((s) => [s, s, s, s]),
    );
    expect(servers[20]).toBe("B1");
    expect(ofType(r.milestones, "SidesChanged")).toHaveLength(0);
    expect(r.state.sides).toEqual({ A: "left" });
    const two = run(
      raceFormat(21, 2),
      log()
        .start({ firstServer: "B1", serveOrder: ["B1", "A1", "B2", "A2"] })
        .points("ABAB AB"),
    );
    expect(two.points.map((p) => p.server)).toEqual(["B1", "B1", "A1", "A1", "B2", "B2"]);
  });

  it("asks no server choice and has no game, set, break or decisive points", () => {
    const s = stateOf(f21, log().start());
    expect(s.serverChoiceDue).toBeNull();
    expect(s.flags).toEqual({
      isGamePoint: [],
      isBreakPoint: [],
      isSetPoint: [],
      isMatchPoint: [],
      isDecisivePoint: false,
    });
  });

  it("flags the last point for the pairs who would win with it", () => {
    expect(stateOf(f21, log().start().points(alternate(20))).flags.isMatchPoint).toEqual([
      "A",
      "B",
    ]);
    // 8-7 of 16: A wins 9-7 with it; B only levels at 8-8.
    expect(stateOf(f16, log().start().points("AAAAAAAA BBBBBBB")).flags.isMatchPoint).toEqual([
      "A",
    ]);
    expect(stateOf(f16, log().start().points("AAAAAAA BBBBBBB")).flags.isMatchPoint).toEqual([]);
  });

  it("undo across the last point reopens the match", () => {
    const l = log().start().points("A".repeat(21));
    expect(stateOf(f21, l).status).toBe("finished");
    const reopened = stateOf(f21, l.void());
    expect(reopened).toMatchObject({ status: "in_progress", winner: null });
    expect(reopened.sets[0]?.games).toEqual({ A: 20, B: 0 });
    expect(reopened.server).toBe("B1");
    expect(stateOf(f21, l.point("B")).winner).toBe("A");
  });

  it("ends early by retirement like any match", () => {
    const s = stateOf(f21, log().start().points("AB").end("retired", "B"));
    expect(s).toMatchObject({ status: "finished", winner: "B", endReason: "retired" });
  });

  it("refuses an invalid race", () => {
    for (const race of [
      { totalPoints: 0, servesPerTurn: 4 },
      { totalPoints: 100, servesPerTurn: 4 },
      { totalPoints: 21, servesPerTurn: 0 },
      { totalPoints: 21.5, servesPerTurn: 4 },
    ]) {
      expect(() => initialState({ ...f21, race })).toThrow(/race/);
    }
  });
});
