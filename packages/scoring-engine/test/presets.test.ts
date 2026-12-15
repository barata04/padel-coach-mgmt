import { describe, expect, it } from "vitest";
import {
  apply,
  CLUB_STANDARD,
  FIP_PRO_2026,
  initialState,
  type MatchFormat,
  type MatchState,
  MINI_SETS,
  PRESETS,
  SINGLE_SET,
} from "../src/index.ts";
import { pseudoRandomWinners } from "./helpers.ts";

describe("presets (spec §8)", () => {
  it("match the table", () => {
    expect(PRESETS).toEqual({
      FIP_PRO_2026: {
        bestOf: 3,
        gamesPerSet: 6,
        tieBreakAt: 6,
        tieBreakPoints: 7,
        deuceMode: "star_point",
        finalSet: { kind: "standard" },
      },
      CLUB_STANDARD: {
        bestOf: 3,
        gamesPerSet: 6,
        tieBreakAt: 6,
        tieBreakPoints: 7,
        deuceMode: "golden_point",
        finalSet: { kind: "match_tiebreak", points: 10 },
      },
      MINI_SETS: {
        bestOf: 3,
        gamesPerSet: 4,
        tieBreakAt: 4,
        tieBreakPoints: 7,
        deuceMode: "golden_point",
        finalSet: { kind: "match_tiebreak", points: 10 },
      },
      SINGLE_SET: {
        bestOf: 1,
        gamesPerSet: 6,
        tieBreakAt: 6,
        tieBreakPoints: 7,
        deuceMode: "golden_point",
        finalSet: { kind: "standard" },
      },
    });
  });

  /** Play a match to the end with the given point winners; returns the final state. */
  function simulate(
    format: MatchFormat,
    winners: Iterator<"A" | "B">,
    maxPoints = 5000,
  ): MatchState {
    const started = apply(initialState(format), {
      type: "MatchStarted",
      id: "start",
      firstServer: "A1",
      serveOrder: ["A1", "B1", "A2", "B2"],
      startSide: { A: "left" },
    });
    if (!started.ok) throw new Error("start failed");
    let s = started.state;
    for (let i = 0; i < maxPoints && s.status !== "finished"; i++) {
      const r = apply(s, {
        type: "PointPlayed",
        id: `p${i}`,
        winner: winners.next().value as "A" | "B",
      });
      if (!r.ok) throw new Error(r.error.code);
      s = r.state;
    }
    return s;
  }

  const allA = function* () {
    for (;;) yield "A" as const;
  };

  it.each([
    ["FIP_PRO_2026", FIP_PRO_2026, 48],
    ["CLUB_STANDARD", CLUB_STANDARD, 48],
    ["MINI_SETS", MINI_SETS, 32],
    ["SINGLE_SET", SINGLE_SET, 24],
  ] as const)("%s: a whitewash takes the minimum number of points", (_id, format, points) => {
    const s = simulate(format, allA());
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("A");
    expect(s.pointCount).toBe(points);
  });

  it.each(Object.entries(PRESETS))("%s: simulated matches complete", (_id, format) => {
    for (const seed of [1, 2, 3, 42, 2026]) {
      const s = simulate(format, pseudoRandomWinners(seed, 0.5));
      expect(s.status).toBe("finished");
      expect(s.winner).not.toBeNull();
    }
  });
});
