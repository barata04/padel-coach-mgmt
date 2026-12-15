import { describe, expect, it } from "vitest";
import { MATCH_EXPORT_KIND, MatchExportV1 } from "./export.ts";
import { MatchEvent, MatchFormat, MatchRecord } from "./match.ts";

const now = "2026-12-15T10:00:00.000Z";
const players = ["p1", "p2", "p3", "p4"].map((id) => ({
  id,
  displayName: `Player ${id}`,
  isGuest: false,
  createdAt: now,
}));
const match = {
  id: "m1",
  format: {
    bestOf: 3,
    gamesPerSet: 6,
    tieBreakAt: 6,
    tieBreakPoints: 7,
    deuceMode: "golden_point",
    finalSet: { kind: "match_tiebreak", points: 10 },
  },
  pairA: ["p1", "p2"],
  pairB: ["p3", "p4"],
  context: "friendly",
  createdAt: now,
  updatedAt: now,
};
const stored = (seq: number, event: unknown) => ({
  matchId: "m1",
  seq,
  createdAt: now,
  deviceId: "d1",
  event,
});
const file = {
  kind: MATCH_EXPORT_KIND,
  version: 1,
  exportedAt: now,
  match,
  players,
  events: [
    stored(1, {
      type: "MatchStarted",
      id: "e1",
      firstServer: "A1",
      serveOrder: ["A1", "B1", "A2", "B2"],
      startSide: { A: "left" },
    }),
    stored(2, { type: "PointPlayed", id: "e2", winner: "A", detail: { receiver: "B1" } }),
    stored(3, { type: "ServerChosen", id: "e3", player: "B2" }),
    stored(4, { type: "PointVoided", id: "e4", targetEventId: "e3" }),
  ],
};

describe("MatchEvent", () => {
  it("accepts every engine event type", () => {
    for (const e of file.events) expect(MatchEvent.parse(e.event)).toEqual(e.event);
    expect(
      MatchEvent.parse({ type: "MatchEnded", id: "x", reason: "retired", winner: "B" }).type,
    ).toBe("MatchEnded");
  });

  it("rejects unknown types and bad players", () => {
    expect(MatchEvent.safeParse({ type: "Nope", id: "x" }).success).toBe(false);
    expect(MatchEvent.safeParse({ type: "ServerChosen", id: "x", player: "C1" }).success).toBe(
      false,
    );
  });
});

describe("MatchFormat", () => {
  it("rejects a match tiebreak that is not to 7 or 10", () => {
    const bad = { ...match.format, finalSet: { kind: "match_tiebreak", points: 9 } };
    expect(MatchFormat.safeParse(bad).success).toBe(false);
  });

  it("rejects a tiebreak beyond the games per set", () => {
    expect(MatchFormat.safeParse({ ...match.format, tieBreakAt: 7 }).success).toBe(false);
  });
});

describe("MatchRecord", () => {
  it("rejects a player in both pairs", () => {
    expect(MatchRecord.safeParse({ ...match, pairB: ["p1", "p4"] }).success).toBe(false);
  });
});

describe("MatchExportV1", () => {
  it("round-trips a valid file through JSON", () => {
    expect(MatchExportV1.parse(JSON.parse(JSON.stringify(file)))).toEqual(file);
  });

  it.each([
    ["a missing player", { ...file, players: players.slice(0, 3) }],
    ["an unknown version", { ...file, version: 2 }],
    ["a gap in seq", { ...file, events: [file.events[0], { ...file.events[1], seq: 3 }] }],
    ["an event of another match", { ...file, events: [{ ...file.events[0], matchId: "m2" }] }],
    ["a duplicate event id", { ...file, events: [file.events[0], { ...file.events[0], seq: 2 }] }],
  ])("rejects %s", (_name, bad) => {
    expect(MatchExportV1.safeParse(bad).success).toBe(false);
  });
});
