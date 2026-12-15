import { CLUB_STANDARD } from "@padel-coach-mgmt/scoring-engine";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppDB } from "@/db/db";
import { addPlayer, createMatch, deviceId, renamePlayer, scorePoint, startMatch } from "@/db/repo";
import { FakeServer } from "./fake-server";
import { outboxCounts, syncOnce } from "./worker";

let db: AppDB;
let server: FakeServer;
let n = 0;

beforeEach(() => {
  n += 1;
  db = new AppDB(`sync-test-${n}`);
  server = new FakeServer();
});
afterEach(async () => {
  await db.delete();
});

async function newMatch(points = 0) {
  const ps = await Promise.all(["Ana", "Bea", "Carla", "Dina"].map((name) => addPlayer(db, name)));
  const m = await createMatch(db, {
    format: CLUB_STANDARD,
    pairA: [ps[0]?.id ?? "", ps[1]?.id ?? ""],
    pairB: [ps[2]?.id ?? "", ps[3]?.id ?? ""],
    context: "friendly",
  });
  await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
  for (let i = 0; i < points; i++) await scorePoint(db, m.id, i % 2 ? "B" : "A");
  return m;
}

const local = (matchId: string) => db.events.where("matchId").equals(matchId).sortBy("seq");
const serverIds = (matchId: string) => (server.events.get(matchId) ?? []).map((e) => e.eventId);

describe("sync worker (ADR-004)", () => {
  it("uploads players, then the match, then its events in order", async () => {
    const m = await newMatch(5);
    expect(await syncOnce(db, server.api)).toBe("done");
    expect(server.calls.map((c) => `${c.method} ${c.path.split("/")[1]}`)).toEqual([
      "PUT players",
      "PUT players",
      "PUT players",
      "PUT players",
      "PUT matches",
      "POST matches",
    ]);
    const events = await local(m.id);
    expect(serverIds(m.id)).toEqual(events.map((e) => e.event.id));
    expect(events.every((e) => e.sync === "synced")).toBe(true);
    expect(events.map((e) => e.serverSeq)).toEqual(events.map((e) => e.seq));
    expect(await outboxCounts(db)).toEqual({ pending: 0, rejected: 0 });
    expect((await db.matches.get(m.id))?.leaseEpoch).toBe(1);
  });

  it("sends at most 200 events per batch", async () => {
    const m = await newMatch(449);
    await syncOnce(db, server.api);
    expect(server.calls.filter((c) => c.method === "POST").map((c) => c.count)).toEqual([
      200, 200, 50,
    ]);
    expect(serverIds(m.id)).toHaveLength(450);
  });

  it("sends nothing twice: a second pass is a no-op", async () => {
    await newMatch(3);
    await syncOnce(db, server.api);
    const before = server.calls.length;
    expect(await syncOnce(db, server.api)).toBe("done");
    expect(server.calls.length).toBe(before);
  });

  it("recovers from a crash mid-sync without duplicates (the server applied, the device never heard)", async () => {
    const m = await newMatch(4);
    server.loseNextPushResponse = true;
    expect(await syncOnce(db, server.api)).toBe("offline");
    expect((await local(m.id)).every((e) => e.sync === "pending")).toBe(true);
    expect(await syncOnce(db, server.api)).toBe("done");
    expect(serverIds(m.id)).toEqual((await local(m.id)).map((e) => e.event.id));
    expect((await local(m.id)).every((e) => e.sync === "synced")).toBe(true);
  });

  it("keeps the queue when offline, and when the session expires, then resumes", async () => {
    const m = await newMatch(2);
    server.status = "down";
    expect(await syncOnce(db, server.api)).toBe("offline");
    server.status = "signed_out";
    expect(await syncOnce(db, server.api)).toBe("unauthenticated");
    expect(await outboxCounts(db)).toEqual({ pending: 3, rejected: 0 });
    server.status = "up";
    expect(await syncOnce(db, server.api)).toBe("done");
    expect(serverIds(m.id)).toHaveLength(3);
  });

  it("marks pending events rejected when another device holds the lease, and stops pushing", async () => {
    const m = await newMatch(2);
    server.matches.set(m.id, { lease: { deviceId: "someone-else", epoch: 1 } });
    expect(await syncOnce(db, server.api)).toBe("done");
    expect((await db.matches.get(m.id))?.leaseLost).toBe(true);
    const events = await local(m.id);
    expect(events.every((e) => e.sync === "rejected" && e.rejection?.code === "LEASE_LOST")).toBe(
      true,
    );
    await scorePoint(db, m.id, "A").catch(() => undefined);
    const calls = server.calls.length;
    await syncOnce(db, server.api);
    expect(server.calls.filter((c) => c.path.includes(m.id)).length).toBe(
      server.calls.slice(0, calls).filter((c) => c.path.includes(m.id)).length,
    );
  });

  it("keeps a rejected event and blocks the rest of its match until reviewed", async () => {
    const m = await newMatch(3);
    const [, second] = await local(m.id);
    server.engineRejects.add(second?.event.id ?? "");
    expect(await syncOnce(db, server.api)).toBe("done");
    expect((await local(m.id)).map((e) => e.sync)).toEqual([
      "synced",
      "rejected",
      "rejected",
      "rejected",
    ]);
    await scorePoint(db, m.id, "A");
    await syncOnce(db, server.api);
    expect(serverIds(m.id)).toHaveLength(1);
    expect(await outboxCounts(db)).toEqual({ pending: 1, rejected: 3 });
  });

  it("resends events the server is missing when it asks for them", async () => {
    const m = await newMatch(3);
    await syncOnce(db, server.api);
    server.events.set(m.id, (server.events.get(m.id) ?? []).slice(0, 2)); // e.g. a restore
    await scorePoint(db, m.id, "A");
    expect(await syncOnce(db, server.api)).toBe("retry");
    expect(await syncOnce(db, server.api)).toBe("done");
    expect(serverIds(m.id)).toEqual((await local(m.id)).map((e) => e.event.id));
  });

  it("holds S2 matches until the owner agrees to upload them (S3 D6)", async () => {
    const m = await newMatch(2);
    await db.matches.update(m.id, { localOnly: true });
    await syncOnce(db, server.api);
    expect(server.matches.has(m.id)).toBe(false);
    await db.matches.update(m.id, { localOnly: false });
    await syncOnce(db, server.api);
    expect(serverIds(m.id)).toHaveLength(3);
  });

  it("re-uploads a player renamed while its upload was in flight", async () => {
    const p = await addPlayer(db, "Ana");
    const api = server.api;
    let renamed = false;
    server.api = async (...args) => {
      const r = await api(...args);
      if (!renamed) {
        renamed = true;
        await renamePlayer(db, p.id, "Ana R");
      }
      return r;
    };
    await syncOnce(db, server.api);
    const after = await db.players.get(p.id);
    expect(after?.uploadedVersion).not.toBe(after?.updatedAt);
    await syncOnce(db, server.api);
    expect((server.players.get(p.id) as { displayName: string }).displayName).toBe("Ana R");
  });

  it("names the device in every request", async () => {
    await newMatch(0);
    const seen = new Set<string>();
    const api = server.api;
    server.api = (m, p, b, d) => {
      seen.add(d);
      return api(m, p, b, d);
    };
    await syncOnce(db, server.api);
    expect([...seen]).toEqual([await deviceId(db)]);
  });
});
