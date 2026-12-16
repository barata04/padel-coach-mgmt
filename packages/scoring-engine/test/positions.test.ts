// S9a (D2, domain model Q1): who receives each point, derived from each pair's positions. The
// point is served to the right (drive) side when the points played in the game or tie-break are
// even, so the receiving pair's drive player receives then and the revés player otherwise. A
// decisive point's chosen receiver still wins. Written before the engine change (CLAUDE.md).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { raceFormat, replay } from "../src/index.ts";
import { expectError, fmt, log, run, stateOf } from "./helpers.ts";

const f = fmt();
// A drive A2, revés A1; B drive B1, revés B2. A1 serves first.
const positioned = () => log().start().positions("A", "A2", "A1").positions("B", "B1", "B2");
const receivers = (l: ReturnType<typeof log>, format = f) =>
  run(format, l).points.map((p) => p.receiver);

describe("positions and the receiver (S9 D2)", () => {
  it("leaves the receiver unknown without positions", () => {
    expect(receivers(log().start().points("AAAA"))).toEqual([null, null, null, null]);
  });

  it("alternates drive and revés of the receiving pair within a game", () => {
    // Game 1, A1 serves: B1 (drive) receives on even points, B2 (revés) on odd ones.
    expect(receivers(positioned().points("ABABAA"))).toEqual(["B1", "B2", "B1", "B2", "B1", "B2"]);
    // Game 2, B1 serves: A2 (drive), then A1 (revés).
    expect(receivers(positioned().games("A").points("BB")).slice(4)).toEqual(["A2", "A1"]);
  });

  it("keeps a pair's receiver unknown until its positions are set", () => {
    const l = log().start().positions("A", "A2", "A1").points("AAAA BB");
    expect(receivers(l)).toEqual([null, null, null, null, "A2", "A1"]);
  });

  it("follows the tie-break's alternation as the server changes", () => {
    // 6-6 (A won the even games served by A, B the odd ones), then a tie-break.
    const l = positioned().games("AB AB AB AB AB AB").points("ABBA");
    const tb = run(f, l).points.slice(-4);
    expect(tb.map((p) => p.isTieBreak)).toEqual([true, true, true, true]);
    // A1 serves point 0 (to the right: B1), B1 serves 1 and 2, A2 serves 3.
    expect(tb.map((p) => [p.server, p.receiver])).toEqual([
      ["A1", "B1"],
      ["B1", "A1"],
      ["B1", "A2"],
      ["A2", "B2"],
    ]);
  });

  it("works in a match tie-break", () => {
    const mtb = fmt({ bestOf: 3, finalSet: { kind: "match_tiebreak", points: 10 } });
    const l = positioned().games("AAAAAA").games("BBBBBB").points("AB");
    const pts = run(mtb, l).points.slice(-2);
    expect(pts.map((p) => p.isMatchTieBreak)).toEqual([true, true]);
    expect(pts.every((p) => p.receiver !== null && p.receiver[0] !== p.server[0])).toBe(true);
  });

  it("lets a decisive point's chosen receiver win over the derived one", () => {
    const golden = fmt({ deuceMode: "golden_point" });
    const l = positioned().points("ABABAB").point("A", { receiver: "B2" });
    const last = run(golden, l).points.at(-1);
    expect(last?.receiver).toBe("B2"); // derived would be B1 (6 points played)
  });

  it("can change at a set's start, and keeps working after a serve order change", () => {
    const l = positioned()
      .games("AAAAAA")
      .positions("B", "B2", "B1")
      .serveOrder(["A1", "B2", "A2", "B1"])
      .points("A");
    // Set 2, A1 serves first: B's new drive, B2, receives.
    expect(receivers(l).at(-1)).toBe("B2");
    const next = positioned().games("AAAAAA").positions("B", "B2", "B1").points("BB");
    // Set 2 starts with A2 serving (the rotation continues): B2 (drive), then B1 (revés).
    expect(receivers(next).slice(-2)).toEqual(["B2", "B1"]);
    expect(stateOf(f, next).positions.B).toEqual({ drive: "B2", reves: "B1" });
  });

  it("refuses positions mid-set, before the start, or with the wrong players", () => {
    expectError(f, positioned().points("A").positions("A", "A1", "A2"), "POSITIONS_MID_SET");
    expectError(f, log().positions("A", "A1", "A2"), "MATCH_NOT_STARTED");
    expectError(f, log().start().positions("A", "A1", "A1"), "INVALID_POSITIONS");
    expectError(f, log().start().positions("A", "B1", "A1"), "INVALID_POSITIONS");
  });

  it("is undone like a correction", () => {
    const l = positioned();
    const undone = l.undo().points("AA");
    expect(receivers(undone)).toEqual([null, null]);
    expect(stateOf(f, undone).positions).toEqual({ A: { drive: "A2", reves: "A1" } });
  });

  it("alternates by points played in a race", () => {
    const race = raceFormat(16);
    expect(receivers(positioned().points("ABAB AB"), race)).toEqual([
      "B1",
      "B2",
      "B1",
      "B2",
      "A2",
      "A1",
    ]);
  });

  it("always names a player of the receiving pair (property)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("A" as const, "B" as const), { minLength: 1, maxLength: 200 }),
        fc.constantFrom("advantage" as const, "golden_point" as const, "star_point" as const),
        (winners, deuceMode) => {
          const format = fmt({ deuceMode });
          const l = positioned();
          for (const w of winners) {
            if (stateOf(format, l).status === "finished") break;
            l.point(w);
          }
          const r = replay(format, l.events);
          if (!r.ok) return false;
          return r.points.every((p) => p.receiver !== null && p.receiver[0] !== p.server[0]);
        },
      ),
      { numRuns: 150 },
    );
  });
});
