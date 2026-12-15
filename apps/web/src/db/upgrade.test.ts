import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { AppDB } from "./db";

/** The S2 database, as it was before sync (version 1). */
function openV1(name: string) {
  const v1 = new Dexie(name);
  v1.version(1).stores({
    players: "id, displayName",
    matches: "id, createdAt",
    events: "[matchId+seq], matchId, &event.id",
    meta: "key",
  });
  return v1;
}

describe("local database upgrade to version 2 (S3a)", () => {
  it("keeps S2 data, queues its events, and holds its matches for the owner's OK (S3 D6)", async () => {
    const name = "upgrade-test";
    const v1 = openV1(name);
    await v1
      .table("players")
      .add({ id: "p1", displayName: "Ana", isGuest: false, createdAt: "2026-12-01T10:00:00.000Z" });
    await v1.table("matches").add({ id: "m1", createdAt: "2026-12-01T10:00:00.000Z" });
    await v1
      .table("events")
      .add({ matchId: "m1", seq: 1, event: { id: "e1", type: "MatchStarted" } });
    v1.close();

    const db = new AppDB(name);
    expect(await db.players.get("p1")).toMatchObject({
      displayName: "Ana",
      updatedAt: "2026-12-01T10:00:00.000Z",
    });
    expect(await db.matches.get("m1")).toMatchObject({ localOnly: true });
    expect(await db.events.where("sync").equals("pending").count()).toBe(1);
    await db.delete();
  });

  it("doesn't hold back matches created after the upgrade", async () => {
    const db = new AppDB("fresh-test");
    await db.matches.add({ id: "m2" } as never);
    expect((await db.matches.get("m2"))?.localOnly).toBeUndefined();
    await db.delete();
  });
});
