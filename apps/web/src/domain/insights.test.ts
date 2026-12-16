import {
  CLUB_STANDARD,
  type MatchEvent,
  replay,
  type Team,
} from "@padel-coach-mgmt/scoring-engine";
import { describe, expect, it } from "vitest";
import { describeMatch, pointLog } from "./insights";

let n = 0;
const start: MatchEvent = {
  type: "MatchStarted",
  id: "start",
  firstServer: "A1",
  serveOrder: ["A1", "B1", "A2", "B2"],
  startSide: { A: "left" },
};
const point = (winner: Team): MatchEvent => ({ type: "PointPlayed", id: `p${++n}`, winner });
/** One game won by `team` to love. */
const game = (team: Team) => Array.from({ length: 4 }, () => point(team));
const games = (...teams: Team[]) => teams.flatMap(game);
/** A 6-0 set for `team`. */
const set = (team: Team) => games(team, team, team, team, team, team);

const play = (events: MatchEvent[]) => {
  const r = replay(CLUB_STANDARD, [start, ...events]);
  if (!r.ok) throw new Error(r.error.message);
  return r.state;
};

describe("pointLog (S3c §3.3)", () => {
  it("numbers the points with the score after each, and counts points won", () => {
    const log = pointLog(CLUB_STANDARD, [start, point("A"), point("B"), ...game("A").slice(2)]);
    expect(log.points.map((p) => [p.number, p.winner, p.games, p.points])).toEqual([
      [1, "A", { A: 0, B: 0 }, { A: "15", B: "0" }],
      [2, "B", { A: 0, B: 0 }, { A: "15", B: "15" }],
      [3, "A", { A: 0, B: 0 }, { A: "30", B: "15" }],
      [4, "A", { A: 0, B: 0 }, { A: "40", B: "15" }],
    ]);
    expect(log.won).toEqual({ A: 3, B: 1 });
  });

  it("tags break points, a golden point, and the change of ends after game 1", () => {
    // Game 1: A serves, B breaks to love; game 2 goes to deuce, B wins the golden point.
    const events = [...game("B"), point("A"), point("A"), point("A"), point("B"), point("B")];
    events.push(point("B"), point("B"));
    const log = pointLog(CLUB_STANDARD, [start, ...events]);
    expect(log.points[3]?.tags).toEqual(["breakPoint", "changeEnds"]);
    expect(log.points[2]?.tags).toEqual([]);
    expect(log.points.at(-1)?.tags).toContain("goldenPoint");
    expect(log.breaks).toEqual({ A: 0, B: 1 });
    expect(log.decisive).toEqual({ played: 1, won: { A: 0, B: 1 } });
  });

  it("tags set and match points", () => {
    const log = pointLog(CLUB_STANDARD, [start, ...set("A"), ...set("A")]);
    expect(log.points[23]?.tags).toContain("setPoint");
    expect(log.points.at(-1)?.tags).toContain("matchPoint");
    expect(log.points.at(-1)?.points).toBeNull();
  });
});

describe("describeMatch (S3c §3.3)", () => {
  it("names how a finished match was won", () => {
    expect(describeMatch(play([...set("A"), ...set("A")]))).toEqual({
      kind: "straightSets",
      winner: "A",
    });
    const tiebreak = Array.from({ length: 10 }, () => point("B"));
    expect(describeMatch(play([...set("A"), ...set("B"), ...tiebreak]))).toEqual({
      kind: "superTieBreak",
      winner: "B",
    });
  });

  it("reports a retirement, and who leads while in progress", () => {
    const ended: MatchEvent = { type: "MatchEnded", id: "end", reason: "retired", winner: "B" };
    expect(describeMatch(play([...set("A"), ended]))).toEqual({
      kind: "ended",
      reason: "retired",
      winner: "B",
    });
    expect(describeMatch(play([...set("A")]))).toEqual({ kind: "inProgress", leader: "A" });
    expect(describeMatch(play([]))).toEqual({ kind: "inProgress", leader: null });
  });
});
