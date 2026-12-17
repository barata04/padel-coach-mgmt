// S5 §6: snapshots from the engine show what the scorer's scoreboard shows, for each deuce
// mode, tie-breaks, the super tie-break and undo.
import {
  CLUB_STANDARD,
  FIP_PRO_2026,
  type MatchEvent,
  type MatchFormat,
  replay,
  type Team,
} from "@padel-coach-mgmt/scoring-engine";
import { describe, expect, it } from "vitest";
import { LiveMessage, LiveSnapshot, type LiveStats, liveSnapshot } from "./live.ts";

const META = {
  pairs: { A: "Ana / Rui", B: "Eva / Luís" },
  scheduledAt: null,
  lastSeq: 0,
  updatedAt: null,
};

let n = 0;
const start: MatchEvent = {
  type: "MatchStarted",
  id: "start",
  firstServer: "A1",
  serveOrder: ["A1", "B1", "A2", "B2"],
  startSide: { A: "left" },
};
const point = (winner: Team): MatchEvent => ({ type: "PointPlayed", id: `p${++n}`, winner });
const points = (pattern: string) => [...pattern].map((c) => point(c as Team));
/** A game won by `team` to love. */
const game = (team: Team) => points(team.repeat(4));

function snap(format: MatchFormat, events: MatchEvent[]) {
  const r = replay(format, events);
  if (!r.ok) throw new Error(r.error.code);
  return liveSnapshot(r.state, { ...META, lastSeq: events.length });
}

describe("liveSnapshot", () => {
  it("is scheduled before the start and parses as a contract", () => {
    const s = snap(CLUB_STANDARD, []);
    expect(s).toMatchObject({ status: "scheduled", server: null, points: { A: "0", B: "0" } });
    expect(LiveSnapshot.parse(s)).toEqual(s);
    expect(LiveMessage.parse({ seq: 1, event: { type: "PointPlayed" }, snapshot: s })).toBeTruthy();
  });

  it("shows points, the server and the golden point", () => {
    const s = snap(CLUB_STANDARD, [start, ...points("AABBAB")]);
    expect(s.status).toBe("live");
    expect(s.points).toEqual({ A: "40", B: "40" });
    expect(s.server).toBe("A1");
    expect(s.serverTeam).toBe("A");
    expect(s.sideA).toBe("left");
    expect(s.pressure.decisive).toBe("golden");
  });

  it("carries the live pair stats it is given, and none otherwise (S10 D5, D6)", () => {
    const r = replay(CLUB_STANDARD, [start, ...points("AAB")]);
    if (!r.ok) throw new Error(r.error.code);
    const both = (A: number, B: number) => ({ A, B });
    const stats: LiveStats = {
      pointsWon: both(2, 1),
      servicePoints: both(3, 0),
      servicePointsWon: both(2, 0),
      breakPoints: both(0, 0),
      breakPointsWon: both(0, 0),
      longestRun: both(2, 1),
      shots: null,
    };
    const s = liveSnapshot(r.state, { ...META, stats });
    expect(s.stats).toEqual(stats);
    expect(LiveSnapshot.parse(s)).toEqual(s);
    expect(liveSnapshot(r.state, META)).not.toHaveProperty("stats");
    const tagged = { ...stats, shots: { winners: both(1, 0), errors: both(0, 1) } };
    expect(LiveSnapshot.parse(liveSnapshot(r.state, { ...META, stats: tagged })).stats).toEqual(
      tagged,
    );
  });

  it("shows advantage, and the star point on the third deuce", () => {
    const adv = snap({ ...CLUB_STANDARD, deuceMode: "advantage" }, [start, ...points("AAABBBA")]);
    expect(adv.points).toEqual({ A: "AD", B: "40" });
    expect(adv.pressure.decisive).toBeNull();
    const star = snap(FIP_PRO_2026, [start, ...points("AAABBB"), ...points("AB"), ...points("AB")]);
    expect(star.points).toEqual({ A: "40", B: "40" });
    expect(star.pressure.decisive).toBe("star");
  });

  it("flags break and set points like the scoreboard", () => {
    // B receives first; 0-40 on A's serve is a break point for B.
    const s = snap(CLUB_STANDARD, [start, ...points("BBB")]);
    expect(s.pressure).toMatchObject({ kind: "break", team: "B" });
  });

  it("uses tie-break numbers, and lists the super tie-break as a set", () => {
    const toSixAll: MatchEvent[] = [];
    for (let i = 0; i < 6; i++)
      toSixAll.push(...game(i % 2 ? "B" : "A"), ...game(i % 2 ? "A" : "B"));
    const tb = snap(CLUB_STANDARD, [start, ...toSixAll, ...points("AB")]);
    expect(tb.isTieBreak).toBe(true);
    expect(tb.games).toEqual({ A: 6, B: 6 });
    expect(tb.points).toEqual({ A: "1", B: "1" });

    const sets: MatchEvent[] = [];
    for (let i = 0; i < 6; i++) sets.push(...game("A"));
    for (let i = 0; i < 6; i++) sets.push(...game("B"));
    const stb = snap(CLUB_STANDARD, [start, ...sets, ...points("AAB")]);
    expect(stb.isMatchTieBreak).toBe(true);
    expect(stb.setsWon).toEqual({ A: 1, B: 1 });
    expect(stb.sets).toHaveLength(3);
    expect(stb.sets[2]).toMatchObject({ matchTieBreak: true, A: 2, B: 1 });
  });

  it("puts pair-level stats on ended sets only (S6 D9)", () => {
    const sets: MatchEvent[] = [];
    for (let i = 0; i < 6; i++) sets.push(...game("A"));
    const r = replay(CLUB_STANDARD, [start, ...sets, ...points("A")]);
    if (!r.ok) throw new Error(r.error.code);
    const stats = { pointsWon: { A: 24, B: 0 }, breaks: { A: 3, B: 0 } };
    const s = liveSnapshot(r.state, { ...META, setStats: [stats, stats] });
    expect(s.sets[0]?.stats).toEqual(stats);
    expect(s.sets[1]?.stats).toBeUndefined();
    expect(LiveSnapshot.parse(s)).toEqual(s);
  });

  it("reverts an undone point", () => {
    const last = point("A");
    const before = snap(CLUB_STANDARD, [start, ...points("AB")]);
    const undone = snap(CLUB_STANDARD, [
      start,
      ...points("AB"),
      last,
      { type: "PointVoided", id: "v1", targetEventId: last.id },
    ]);
    expect(undone.points).toEqual(before.points);
  });

  it("carries no ids", () => {
    const s = JSON.stringify(snap(CLUB_STANDARD, [start, ...points("AB")]));
    expect(s).not.toMatch(/"(id|matchId|deviceId|userId|ownerId)"/);
  });
});
