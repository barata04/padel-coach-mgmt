import { describe, expect, it } from "vitest";
import { MAX_PUSH_BATCH, MatchUpload, PushRequest } from "./sync.ts";

const match = {
  format: {
    bestOf: 3,
    gamesPerSet: 6,
    tieBreakAt: 6,
    tieBreakPoints: 7,
    deuceMode: "golden_point",
    finalSet: { kind: "standard" },
  },
  pairA: ["a1", "a2"],
  pairB: ["b1", "b2"],
  context: "friendly",
  createdAt: "2026-12-15T10:00:00.000Z",
  updatedAt: "2026-12-15T10:00:00.000Z",
};

describe("sync contracts", () => {
  it("accepts a match upload, with or without a soft delete", () => {
    expect(MatchUpload.safeParse(match).success).toBe(true);
    expect(MatchUpload.safeParse({ ...match, deletedAt: match.updatedAt }).success).toBe(true);
  });

  it("refuses a match whose players repeat", () => {
    expect(MatchUpload.safeParse({ ...match, pairB: ["a1", "b2"] }).success).toBe(false);
  });

  it("keeps unknown event fields, so a malformed event is judged on its own", () => {
    const r = PushRequest.parse({
      leaseEpoch: 1,
      events: [
        { clientSeq: 1, createdAt: match.createdAt, event: { id: "e1", type: "Odd", x: 1 } },
      ],
    });
    expect(r.events[0]?.event).toEqual({ id: "e1", type: "Odd", x: 1 });
  });

  it("limits a batch to MAX_PUSH_BATCH events", () => {
    const events = Array.from({ length: MAX_PUSH_BATCH + 1 }, (_, i) => ({
      clientSeq: i + 1,
      createdAt: match.createdAt,
      event: { id: `e${i}`, type: "PointPlayed" },
    }));
    expect(PushRequest.safeParse({ leaseEpoch: 1, events }).success).toBe(false);
  });
});

describe("pull contracts", () => {
  it("parses a pulled match with nulls for empty fields and its lease", async () => {
    const { PulledMatch } = await import("./sync.ts");
    const r = PulledMatch.safeParse({
      ...match,
      id: "m1",
      venue: null,
      court: null,
      scheduledAt: null,
      deletedAt: null,
      lease: { deviceId: "d1", epoch: 2 },
      lastSeq: 0,
    });
    expect(r.success).toBe(true);
  });
});

describe("player profile (S3c D2)", () => {
  it("accepts a full profile, nulls and none; refuses levels off the 0.5 steps", async () => {
    const { PlayerUpload } = await import("./sync.ts");
    const base = {
      displayName: "Ana",
      isGuest: true,
      createdAt: "2026-12-16T10:00:00.000Z",
      updatedAt: "2026-12-16T10:00:00.000Z",
    };
    const full = {
      ...base,
      fullName: "Ana Costa",
      level: 4.5,
      preferredSide: "reves",
      dominantHand: "left",
      club: "Norte",
    };
    expect(PlayerUpload.safeParse(base).success).toBe(true);
    expect(PlayerUpload.safeParse(full).success).toBe(true);
    expect(PlayerUpload.safeParse({ ...full, club: null, level: null }).success).toBe(true);
    for (const level of [0.5, 4.3, 7.5]) {
      expect(PlayerUpload.safeParse({ ...full, level }).success).toBe(false);
    }
    expect(PlayerUpload.safeParse({ ...full, preferredSide: "left" }).success).toBe(false);
  });
});
