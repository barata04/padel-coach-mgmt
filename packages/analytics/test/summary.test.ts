import { describe, expect, it } from "vitest";
import { endedSets, matchReport, matchSummary, setSummary } from "../src/index.ts";
import { format, Log } from "./fixtures.ts";

describe("advantage deuce, one set to 2 games, with L2 tags", () => {
  // Game 1, A1 serves: A B A B A A → A holds (4-2).
  // Game 2, B1 serves: A A A B B B A A → deuce, then A breaks on its 4th break point.
  const f = format();
  const l = new Log();
  const g1 = l.points("ABABAA");
  const g2 = l.points("AAABBBAA");
  l.tag(g1[0] as string, "ace") // A1's ace
    .tag(g1[1] as string, "double_fault") // A1's double fault
    .tag(g1[2] as string, "winner", "A2")
    .tag(g1[3] as string, "unforced_error", "A2")
    .tag(g2[0] as string, "forced_error", "B2");
  const times = {
    [g1[0] as string]: "2026-12-16T10:00:00Z",
    [g2[7] as string]: "2026-12-16T10:12:20Z",
  };
  const report = matchReport(f, l.events, times);

  it("counts the score and the points", () => {
    const set = report.sets[0];
    expect(set).toMatchObject({ scope: "set", setIndex: 0, score: { A: 2, B: 0 }, ended: true });
    expect(set?.points).toBe(14);
    expect(set?.pairs.A.pointsWon).toBe(9);
    expect(set?.pairs.B.pointsWon).toBe(5);
    expect(report.match).toMatchObject({ scope: "match", score: { A: 1, B: 0 }, ended: true });
    expect(set?.durationMinutes).toBe(12);
  });

  it("gives the match summary alone, for live views (S10 D5)", () => {
    expect(matchSummary(f, l.events)).toEqual(matchReport(f, l.events).match);
    // Mid-match: only the points so far (the log starts with MatchStarted, then 2 points).
    const partial = matchSummary(f, l.events.slice(0, 3));
    expect(partial).toMatchObject({ ended: false, points: 2, score: { A: 0, B: 0 } });
  });

  it("counts serve, holds and breaks", () => {
    const { A, B } = report.match.pairs;
    expect(A).toMatchObject({
      servicePoints: 6,
      servicePointsWon: 4,
      serviceGames: 1,
      serviceGamesHeld: 1,
    });
    expect(B).toMatchObject({
      servicePoints: 8,
      servicePointsWon: 3,
      serviceGames: 1,
      serviceGamesHeld: 0,
    });
    expect(A).toMatchObject({ breakPoints: 4, breakPointsWon: 1, breakPointsFaced: 0 });
    expect(B).toMatchObject({ breakPoints: 0, breakPointsFaced: 4, breakPointsSaved: 3 });
  });

  it("counts deuce games, runs and leads", () => {
    expect(report.match.deuceGames).toBe(1);
    expect(report.match.decisivePoints).toBe(0);
    expect(report.match.pairs.A).toMatchObject({ longestRun: 5, biggestGameLead: 2 });
    expect(report.match.pairs.B).toMatchObject({ longestRun: 3, biggestGameLead: 0 });
  });

  it("credits L2 outcomes to the pair and player that ended the point", () => {
    const { A, B } = report.match.pairs;
    expect(A).toMatchObject({
      aces: 1,
      doubleFaults: 1,
      winners: 1,
      unforcedErrors: 1,
      forcedErrors: 0,
    });
    expect(B).toMatchObject({
      aces: 0,
      doubleFaults: 0,
      winners: 0,
      unforcedErrors: 0,
      forcedErrors: 1,
    });
    expect(report.match.players.A1).toEqual({
      winners: 0,
      forcedErrors: 0,
      unforcedErrors: 0,
      aces: 1,
      doubleFaults: 1,
    });
    expect(report.match.players.A2).toMatchObject({ winners: 1, unforcedErrors: 1 });
    expect(report.match.players.B2).toMatchObject({ forcedErrors: 1 });
    expect(report.match.annotated).toBe(5);
  });

  it("draws the momentum curve with game and set ends", () => {
    expect(report.momentum).toHaveLength(14);
    expect(report.momentum.at(-1)).toMatchObject({ diff: 4, gameEnd: true, setEnd: true });
    expect(report.momentum.filter((m) => m.gameEnd).map((m) => m.index)).toEqual([5, 13]);
  });

  it("setSummary gives the same set", () => {
    expect(setSummary(f, l.events, 0, times)).toEqual(report.sets[0]);
    expect(() => setSummary(f, l.events, 3)).toThrow(RangeError);
  });
});

describe("golden point and a tie-break", () => {
  // Tie-break at 1-1, to 3. Game 1 (A1): A A A B B B, golden point to B: broken.
  // Game 2 (B1): A A A A: broken. Tie-break: A B A B A A → A wins the set 2-1.
  const f = format({ deuceMode: "golden_point", tieBreakAt: 1, tieBreakPoints: 3 });
  const l = new Log();
  l.points("AAABBB B  AAAA  ABABAA");
  const { match, sets } = matchReport(f, l.events);

  it("counts the decisive point and the tie-break points", () => {
    expect(sets[0]).toMatchObject({ score: { A: 2, B: 1 }, ended: true, points: 17 });
    expect(match.decisivePoints).toBe(1);
    expect(match.pairs.B.decisivePointsWon).toBe(1);
    expect(match.pairs.A.tieBreakPointsWon).toBe(4);
    expect(match.pairs.B.tieBreakPointsWon).toBe(2);
    expect(match.deuceGames).toBe(1);
  });

  it("never counts tie-break points as break points or the tie-break as a service game", () => {
    expect(match.pairs.A).toMatchObject({
      breakPoints: 1,
      breakPointsWon: 1,
      serviceGames: 1,
      serviceGamesHeld: 0,
    });
    expect(match.pairs.B).toMatchObject({
      breakPoints: 1,
      breakPointsWon: 1,
      serviceGames: 1,
      serviceGamesHeld: 0,
    });
    expect(match.pairs.A.longestRun).toBe(5);
    expect(match.pairs.B.longestRun).toBe(4);
    expect(match.pairs.A.biggestGameLead).toBe(1);
    expect(match.pairs.B.biggestGameLead).toBe(1);
  });
});

describe("star point", () => {
  // A1 serves: deuce three times, then the Star Point, won by A.
  const f = format({ deuceMode: "star_point" });
  const l = new Log();
  l.points("AAABBB ABAB A");
  const report = matchReport(f, l.events);

  it("plays two advantages, then one decisive point", () => {
    expect(report.match.decisivePoints).toBe(1);
    expect(report.match.pairs.A.decisivePointsWon).toBe(1);
    expect(report.match.deuceGames).toBe(1);
    expect(report.sets[0]).toMatchObject({ ended: false, score: { A: 1, B: 0 } });
    expect(report.momentum.at(-1)).toMatchObject({ gameEnd: true, setEnd: false });
  });
});

describe("a super tie-break instead of the third set", () => {
  const f = format({ bestOf: 3, finalSet: { kind: "match_tiebreak", points: 10 } });
  const l = new Log();
  l.points("AAAA AAAA  BBBB BBBB  AAAAAAAAAA");
  const { match, sets } = matchReport(f, l.events);

  it("scores the deciding set by its points and counts every set", () => {
    expect(sets.map((s) => s.score)).toEqual([
      { A: 2, B: 0 },
      { A: 0, B: 2 },
      { A: 10, B: 0 },
    ]);
    expect(match).toMatchObject({ score: { A: 2, B: 1 }, ended: true, points: 26 });
    expect(match.pairs.A).toMatchObject({ pointsWon: 18, tieBreakPointsWon: 10, longestRun: 10 });
    expect(match.pairs.A).toMatchObject({
      serviceGames: 2,
      serviceGamesHeld: 1,
      breakPointsWon: 1,
    });
    expect(match.pairs.B).toMatchObject({
      serviceGames: 2,
      serviceGamesHeld: 1,
      breakPointsWon: 1,
    });
    expect(match.pairs.B.biggestGameLead).toBe(2);
  });
});

describe("undo across a set end", () => {
  const f = format({ bestOf: 3 });
  const l = new Log();
  const ids = l.points("AAAA AAAA B");

  it("reopens the set: it's no longer ended", () => {
    expect(endedSets(f, l.events)).toEqual([0]);
    l.void(ids.at(-1) as string).void(ids.at(-2) as string);
    expect(endedSets(f, l.events)).toEqual([]);
    const report = matchReport(f, l.events);
    expect(report.sets).toHaveLength(1);
    expect(report.sets[0]).toMatchObject({ ended: false, score: { A: 1, B: 0 }, points: 7 });
  });

  it("throws on an invalid log", () => {
    expect(() => matchReport(f, [{ type: "PointPlayed", id: "x", winner: "A" }])).toThrow(
      /MATCH_NOT_STARTED/,
    );
  });
});
