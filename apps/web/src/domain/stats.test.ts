import { describe, expect, it } from "vitest";
import { type MatchFacts, monthCounts, playerStats, statsOf } from "./stats";

let n = 0;
const m = (over: Partial<MatchFacts>): MatchFacts => ({
  id: `m${++n}`,
  when: "2026-12-10T18:00:00",
  status: "finished",
  winner: "A",
  pairA: ["ana", "bea"],
  pairB: ["carla", "dina"],
  points: 100,
  ...over,
});

describe("playerStats (S3c D2)", () => {
  it("counts decided matches, the win rate and the last five results, oldest first", () => {
    const stats = playerStats([
      m({ when: "2026-12-01T10:00:00", winner: "B" }),
      m({ when: "2026-12-03T10:00:00" }),
      m({ when: "2026-12-02T10:00:00" }),
      m({ when: "2026-12-04T10:00:00", winner: "B" }),
      m({ when: "2026-12-05T10:00:00" }),
      m({ when: "2026-12-06T10:00:00" }),
    ]);
    expect(statsOf(stats, "ana")).toEqual({
      played: 6,
      won: 4,
      winRate: 4 / 6,
      form: ["W", "W", "L", "W", "W"],
    });
    expect(statsOf(stats, "dina").form).toEqual(["L", "L", "W", "L", "L"]);
  });

  it("ignores live, scheduled and undecided matches", () => {
    const stats = playerStats([
      m({ status: "live", winner: null }),
      m({ status: "scheduled", winner: null }),
      m({ winner: null }),
    ]);
    expect(statsOf(stats, "ana")).toEqual({ played: 0, won: 0, winRate: null, form: [] });
  });
});

describe("monthCounts (S3c D4)", () => {
  it("compares this month with the last, counting started matches only", () => {
    const now = new Date(2026, 11, 16, 12);
    const counts = monthCounts(
      [
        m({ when: new Date(2026, 11, 2).toISOString(), points: 120 }),
        m({
          when: new Date(2026, 11, 15).toISOString(),
          status: "live",
          points: 30,
          pairB: ["eva", "filipa"],
        }),
        m({ when: new Date(2026, 11, 20).toISOString(), status: "scheduled", points: 0 }),
        m({ when: new Date(2026, 10, 30).toISOString(), points: 90 }),
        m({ when: new Date(2026, 9, 30).toISOString(), points: 90 }),
      ],
      now,
    );
    expect(counts.current).toEqual({ matches: 2, points: 150, players: 6 });
    expect(counts.previous).toEqual({ matches: 1, points: 90, players: 4 });
  });

  it("rolls back across the new year", () => {
    const counts = monthCounts(
      [m({ when: new Date(2026, 11, 31).toISOString() })],
      new Date(2027, 0, 5),
    );
    expect(counts.previous.matches).toBe(1);
    expect(counts.current.matches).toBe(0);
  });
});
