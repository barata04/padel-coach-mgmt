// S6 §6: invariants over random matches, formats and tags.
import {
  type MatchEvent,
  type MatchFormat,
  type PlayerRef,
  replay,
} from "@padel-coach-mgmt/scoring-engine";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { matchReport } from "../src/index.ts";

const formatArb: fc.Arbitrary<MatchFormat> = fc
  .record({
    bestOf: fc.constantFrom(1 as const, 3 as const),
    gamesPerSet: fc.integer({ min: 2, max: 6 }),
    tieBreakAt: fc.constant(null as number | null),
    tieBreakPoints: fc.constantFrom(5, 7),
    deuceMode: fc.constantFrom(
      "advantage" as const,
      "golden_point" as const,
      "star_point" as const,
    ),
    finalSet: fc.constantFrom(
      { kind: "standard" as const },
      { kind: "match_tiebreak" as const, points: 10 },
    ),
  })
  .chain((f) => fc.integer({ min: 1, max: f.gamesPerSet }).map((t) => ({ ...f, tieBreakAt: t })));

const PAIRS = { A: ["A1", "A2"], B: ["B1", "B2"] } as const;

/** Random winners; each point tagged with a valid outcome, or not, by `tags`. */
function buildLog(format: MatchFormat, winners: boolean[], tags: number[]): MatchEvent[] {
  const events: MatchEvent[] = [
    {
      type: "MatchStarted",
      id: "s",
      firstServer: "A1",
      serveOrder: ["A1", "B1", "A2", "B2"],
      startSide: { A: "left" },
    },
  ];
  for (const [i, w] of winners.entries()) {
    const probe = replay(format, events);
    if (!probe.ok || probe.state.status === "finished") break;
    const server = probe.state.server as PlayerRef;
    const winner = w ? "A" : "B";
    events.push({ type: "PointPlayed", id: `p${i}`, winner });
    const t = tags[i % Math.max(1, tags.length)] ?? 0;
    const served = server.startsWith(winner);
    const loser = winner === "A" ? "B" : "A";
    const options: MatchEvent[] = [
      {
        type: "PointAnnotated",
        id: `t${i}`,
        targetEventId: `p${i}`,
        outcome: "winner",
        byPlayer: PAIRS[winner][t % 2],
      },
      {
        type: "PointAnnotated",
        id: `t${i}`,
        targetEventId: `p${i}`,
        outcome: "unforced_error",
        byPlayer: PAIRS[loser][t % 2],
      },
      { type: "PointAnnotated", id: `t${i}`, targetEventId: `p${i}`, outcome: "forced_error" },
      {
        type: "PointAnnotated",
        id: `t${i}`,
        targetEventId: `p${i}`,
        outcome: served ? "ace" : "double_fault",
      },
    ];
    const pick = options[t % 6]; // 4 and 5: untagged
    if (pick) events.push(pick);
  }
  return events;
}

const matchArb = fc
  .tuple(
    formatArb,
    fc.array(fc.boolean(), { maxLength: 250 }),
    fc.array(fc.nat(), { minLength: 1, maxLength: 40 }),
  )
  .map(([format, winners, tags]) => ({ format, events: buildLog(format, winners, tags) }));

describe("analytics invariants", () => {
  it("points won add up to the points played, in every set and the match", () => {
    fc.assert(
      fc.property(matchArb, ({ format, events }) => {
        const r = matchReport(format, events);
        for (const s of [r.match, ...r.sets]) {
          expect(s.pairs.A.pointsWon + s.pairs.B.pointsWon).toBe(s.points);
          expect(s.pairs.A.servicePoints + s.pairs.B.servicePoints).toBe(s.points);
        }
        expect(r.sets.reduce((n, s) => n + s.points, 0)).toBe(r.match.points);
      }),
    );
  });

  it("holds plus breaks equal the regular games played", () => {
    fc.assert(
      fc.property(matchArb, ({ format, events }) => {
        const r = replay(format, events);
        if (!r.ok) throw new Error(r.error.code);
        const games = r.milestones.filter((m) => m.type === "GameWon").length;
        const { A, B } = matchReport(format, events).match.pairs;
        expect(A.serviceGames + B.serviceGames).toBe(games);
        const breaks = A.serviceGames - A.serviceGamesHeld + (B.serviceGames - B.serviceGamesHeld);
        expect(A.serviceGamesHeld + B.serviceGamesHeld + breaks).toBe(games);
        expect(A.breakPointsWon).toBe(B.serviceGames - B.serviceGamesHeld);
        expect(B.breakPointsWon).toBe(A.serviceGames - A.serviceGamesHeld);
      }),
    );
  });

  it("L2 counts never exceed the tagged points, and players add up within their pair", () => {
    fc.assert(
      fc.property(matchArb, ({ format, events }) => {
        const { match } = matchReport(format, events);
        const total = (s: typeof match.pairs.A) =>
          s.winners + s.forcedErrors + s.unforcedErrors + s.aces + s.doubleFaults;
        expect(total(match.pairs.A) + total(match.pairs.B)).toBe(match.annotated);
        expect(match.annotated).toBeLessThanOrEqual(match.points);
        for (const t of ["A", "B"] as const) {
          const players = PAIRS[t].map((p) => match.players[p]);
          const sum = players.reduce(
            (n, p) => n + p.winners + p.unforcedErrors + p.aces + p.doubleFaults,
            0,
          );
          expect(sum).toBeLessThanOrEqual(total(match.pairs[t]));
        }
      }),
    );
  });

  it("the momentum curve ends at the points difference", () => {
    fc.assert(
      fc.property(matchArb, ({ format, events }) => {
        const { match, momentum } = matchReport(format, events);
        expect(momentum).toHaveLength(match.points);
        expect(momentum.at(-1)?.diff ?? 0).toBe(match.pairs.A.pointsWon - match.pairs.B.pointsWon);
      }),
    );
  });
});
