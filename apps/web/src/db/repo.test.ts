import { CLUB_STANDARD } from "@padel-coach-mgmt/scoring-engine";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initialServeOrder, replayStored } from "@/domain/match";
import { AppDB } from "./db";
import {
  addPlayer,
  annotatePoint,
  chooseServer,
  createMatch,
  deleteMatch,
  EngineRejected,
  endMatch,
  exportMatch,
  importMatch,
  mergePlayer,
  scorePoint,
  setCaptureLevel,
  startMatch,
  undo,
  updateMatch,
  updatePlayer,
} from "./repo";

let db: AppDB;
let n = 0;

beforeEach(() => {
  n += 1;
  db = new AppDB(`test-${n}`);
});
afterEach(async () => {
  await db.delete();
});

async function newMatch() {
  const [a1, a2, b1, b2] = await Promise.all(
    ["Ana", "Bea", "Carla", "Dina"].map((name) => addPlayer(db, name)),
  );
  return createMatch(db, {
    format: CLUB_STANDARD,
    pairA: [a1?.id ?? "", a2?.id ?? ""],
    pairB: [b1?.id ?? "", b2?.id ?? ""],
    context: "friendly",
  });
}

async function stateOf(matchId: string) {
  const match = await db.matches.get(matchId);
  const events = await db.events.where("matchId").equals(matchId).sortBy("seq");
  if (!match) throw new Error("no match");
  return { events, ...replayStored(match, events) };
}

describe("initialServeOrder", () => {
  it("puts the first server's partner third and the other pair as a placeholder", () => {
    expect(initialServeOrder("A1")).toEqual(["A1", "B1", "A2", "B2"]);
    expect(initialServeOrder("B2")).toEqual(["B2", "A1", "B1", "A2"]);
  });
});

describe("event log", () => {
  it("starts a match and appends points with consecutive seq numbers", async () => {
    const m = await newMatch();
    await startMatch(db, m.id, { firstServer: "B2", startSideA: "right" });
    await scorePoint(db, m.id, "A");
    await scorePoint(db, m.id, "B", { receiver: "A1" });
    const { events, state, points } = await stateOf(m.id);
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(new Set(events.map((e) => e.deviceId)).size).toBe(1);
    expect(state.server).toBe("B2");
    expect(state.sides).toEqual({ A: "right" });
    expect(points.at(-1)?.receiver).toBe("A1");
  });

  it("writes nothing when the engine rejects the event", async () => {
    const m = await newMatch();
    await expect(scorePoint(db, m.id, "A")).rejects.toBeInstanceOf(EngineRejected);
    expect(await db.events.count()).toBe(0);
  });

  it("returns the engine's milestones", async () => {
    const m = await newMatch();
    await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
    for (let i = 0; i < 3; i++) await scorePoint(db, m.id, "A");
    const { milestones } = await scorePoint(db, m.id, "A");
    expect(milestones.map((x) => x.type)).toEqual(["GameWon", "SidesChanged"]);
  });

  it("undo cancels the latest point, then a server choice, in reverse order", async () => {
    const m = await newMatch();
    await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
    for (let i = 0; i < 4; i++) await scorePoint(db, m.id, "A");
    await chooseServer(db, m.id, "B2");
    await scorePoint(db, m.id, "B");

    expect((await undo(db, m.id))?.type).toBe("PointPlayed");
    expect((await undo(db, m.id))?.type).toBe("ServerChosen");
    expect((await stateOf(m.id)).state.serverChoiceDue).toBe("B");
    expect((await undo(db, m.id))?.type).toBe("PointPlayed");
    expect((await stateOf(m.id)).state.game.display).toEqual({ A: "40", B: "0" });
  });

  it("undo with nothing to undo returns null", async () => {
    const m = await newMatch();
    await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
    expect(await undo(db, m.id)).toBeNull();
  });
});

describe("matches", () => {
  it("edits a scheduled match but not a started one", async () => {
    const m = await newMatch();
    const { id: _id, createdAt: _c, updatedAt: _u, ...input } = m;
    await updateMatch(db, m.id, { ...input, court: "3" });
    expect((await db.matches.get(m.id))?.court).toBe("3");
    await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
    await expect(updateMatch(db, m.id, { ...input, court: "4" })).rejects.toThrow();
  });

  it("deletes scheduled and finished matches, not live ones", async () => {
    const scheduled = await newMatch();
    await deleteMatch(db, scheduled.id);
    expect(await db.matches.get(scheduled.id)).toBeUndefined();

    const live = await newMatch();
    await startMatch(db, live.id, { firstServer: "A1", startSideA: "left" });
    await expect(deleteMatch(db, live.id)).rejects.toThrow();

    await endMatch(db, live.id, "abandoned");
    await deleteMatch(db, live.id);
    expect(await db.events.where("matchId").equals(live.id).count()).toBe(0);
  });
});

describe("L2 capture (S6)", () => {
  it("tags a point, lets the latest tag win, and undoes the tag before the point", async () => {
    const m = await newMatch();
    await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
    const { event } = await scorePoint(db, m.id, "A");
    await annotatePoint(db, m.id, event.id, "winner", "A2");
    await annotatePoint(db, m.id, event.id, "ace");
    let s = await stateOf(m.id);
    expect(s.points[0]?.detail).toMatchObject({ outcome: "ace", byPlayer: "A1" });
    expect((await undo(db, m.id))?.type).toBe("PointAnnotated");
    s = await stateOf(m.id);
    expect(s.points[0]?.detail).toMatchObject({ outcome: "winner", byPlayer: "A2" });
    await expect(annotatePoint(db, m.id, event.id, "double_fault")).rejects.toBeInstanceOf(
      EngineRejected,
    );
  });

  it("changes the capture level at any time, as a new version of the match", async () => {
    const m = await newMatch();
    await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
    await setCaptureLevel(db, m.id, "L2");
    const after = await db.matches.get(m.id);
    expect(after?.captureLevel).toBe("L2");
    expect(after?.updatedAt).not.toBe(m.updatedAt);
    await setCaptureLevel(db, m.id, "L2"); // no change, no new version
    expect((await db.matches.get(m.id))?.updatedAt).toBe(after?.updatedAt);
  });
});

describe("export / import", () => {
  async function playedMatch() {
    const m = await newMatch();
    await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
    await scorePoint(db, m.id, "A");
    await scorePoint(db, m.id, "B");
    await undo(db, m.id);
    return m;
  }

  it("re-imports into an empty database with the same ids", async () => {
    const m = await playedMatch();
    const file = JSON.parse(JSON.stringify(await exportMatch(db, m.id)));
    expect(file.summaries.match).toMatchObject({ scope: "match", points: 1 });
    const other = new AppDB(`test-${n}-other`);
    try {
      expect(await importMatch(other, file)).toEqual({ ok: true, matchId: m.id, asCopy: false });
      expect(await other.events.count()).toBe(4);
      expect(await other.players.count()).toBe(4);
    } finally {
      await other.delete();
    }
  });

  it("carries the player profile through export and import (S3c D2)", async () => {
    const m = await playedMatch();
    const profile = {
      fullName: "Ana Costa",
      level: 4.5,
      preferredSide: "reves",
      club: "Norte",
    } as const;
    await updatePlayer(db, m.pairA[0], { displayName: "Ana", isGuest: false, ...profile });
    const file = JSON.parse(JSON.stringify(await exportMatch(db, m.id)));
    expect(file.players.find((p: { id: string }) => p.id === m.pairA[0])).toMatchObject(profile);
    const other = new AppDB(`test-${n}-profile`);
    try {
      expect(await importMatch(other, file)).toMatchObject({ ok: true });
      expect(await other.players.get(m.pairA[0])).toMatchObject(profile);
    } finally {
      await other.delete();
    }
  });

  it("imports as a copy with new ids when the match already exists", async () => {
    const m = await playedMatch();
    const file = await exportMatch(db, m.id);
    const r = await importMatch(db, file);
    expect(r).toMatchObject({ ok: true, asCopy: true });
    if (!r.ok) return;
    expect(r.matchId).not.toBe(m.id);
    const copy = await stateOf(r.matchId);
    const original = await stateOf(m.id);
    expect(copy.state.game).toEqual(original.state.game);
    expect(copy.events.map((e) => e.event.id)).not.toContain(original.events[0]?.event.id);
    expect(await db.players.count()).toBe(4);
  });

  it("rejects an invalid file and a log that does not replay", async () => {
    expect(await importMatch(db, { kind: "nope" })).toEqual({ ok: false, reason: "invalid_file" });
    const m = await playedMatch();
    const file = await exportMatch(db, m.id);
    const broken = { ...file, events: file.events.slice(1).map((e, i) => ({ ...e, seq: i + 1 })) };
    expect(await importMatch(db, broken)).toEqual({ ok: false, reason: "log_does_not_replay" });
  });
});

describe("nextVersion", () => {
  it("is now, or one millisecond after the previous version if that is later", async () => {
    const { nextVersion } = await import("./repo");
    const t = "2026-12-15T10:00:00.000Z";
    expect(nextVersion(t, new Date("2026-12-15T11:00:00.000Z"))).toBe("2026-12-15T11:00:00.000Z");
    expect(nextVersion(t, new Date(t))).toBe("2026-12-15T10:00:00.001Z");
  });
});

describe("merging players (S9 D11)", () => {
  it("stores an alias that syncs, survives an edit, and unmerges", async () => {
    const [guest, member] = await Promise.all([addPlayer(db, "Gus"), addPlayer(db, "Gustavo")]);
    if (!guest || !member) throw new Error("players");
    await mergePlayer(db, guest.id, member.id);
    const merged = await db.players.get(guest.id);
    expect(merged?.mergedInto).toBe(member.id);
    expect(merged?.updatedAt).not.toBe(guest.updatedAt); // so the sync uploads it
    await updatePlayer(db, guest.id, { displayName: "Gus", isGuest: true });
    expect((await db.players.get(guest.id))?.mergedInto).toBe(member.id);
    await mergePlayer(db, guest.id, null);
    expect(await db.players.get(guest.id)).not.toHaveProperty("mergedInto");
    await mergePlayer(db, guest.id, guest.id); // never into itself
    expect(await db.players.get(guest.id)).not.toHaveProperty("mergedInto");
  });
});
