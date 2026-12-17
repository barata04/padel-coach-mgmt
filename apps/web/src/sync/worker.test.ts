import { CLUB_STANDARD } from "@padel-coach-mgmt/scoring-engine";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppDB } from "@/db/db";
import {
  addPlayer,
  createMatch,
  createPlayer,
  deleteMatch,
  deviceId,
  discardRejected,
  MatchReadOnly,
  renamePlayer,
  scorePoint,
  startMatch,
  updatePlayer,
} from "@/db/repo";
import type { ApiCall } from "./api";
import { FakeServer } from "./fake-server";
import { checkLease, takeOver } from "./lease";
import { applyLease } from "./pull";
import { outboxCounts, outboxSignature, syncOnce } from "./worker";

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
    const writes = server.calls.filter((c) => c.method !== "GET");
    expect(writes.map((c) => `${c.method} ${c.path.split("/")[1]}`)).toEqual([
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
    // 450 events through fake IndexedDB and the fake server's replays: well under a second on a
    // laptop, but slow CI runners have taken over 5 s.
  }, 30_000);

  it("sends nothing twice: a second pass is a no-op", async () => {
    await newMatch(3);
    await syncOnce(db, server.api);
    const writes = () => server.calls.filter((c) => c.method !== "GET").length;
    const before = writes();
    expect(await syncOnce(db, server.api)).toBe("done");
    expect(writes()).toBe(before);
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
    // 3 events, and the match and its 4 players not uploaded yet.
    expect(await outboxCounts(db)).toEqual({ pending: 8, rejected: 0 });
    server.status = "up";
    expect(await syncOnce(db, server.api)).toBe("done");
    expect(serverIds(m.id)).toHaveLength(3);
  });

  it("marks pending events rejected when another device holds the lease, and stops pushing", async () => {
    const m = await newMatch(2);
    server.matches.set(m.id, { change: 0, lease: { deviceId: "someone-else", epoch: 1 } });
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
    // Frozen until reviewed (S3 D5): nothing new is recorded or sent.
    await expect(scorePoint(db, m.id, "A")).rejects.toBeInstanceOf(MatchReadOnly);
    await syncOnce(db, server.api);
    expect(serverIds(m.id)).toHaveLength(1);
    expect(await outboxCounts(db)).toEqual({ pending: 0, rejected: 3 });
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
    expect(server.players.get(p.id)?.displayName).toBe("Ana R");
  });

  it("counts a player edited since its upload as a pending change (S3c)", async () => {
    const p = await addPlayer(db, "Ana");
    expect(await outboxCounts(db)).toEqual({ pending: 1, rejected: 0 });
    await syncOnce(db, server.api);
    expect(await outboxCounts(db)).toEqual({ pending: 0, rejected: 0 });
    await updatePlayer(db, p.id, { displayName: "Ana", isGuest: false, level: 4 });
    expect(await outboxCounts(db)).toEqual({ pending: 1, rejected: 0 });
    await syncOnce(db, server.api);
    expect(await outboxCounts(db)).toEqual({ pending: 0, rejected: 0 });
  });

  it("changes the outbox signature when a player is edited again before its upload", async () => {
    expect(await outboxSignature(db)).toBe("");
    const p = await addPlayer(db, "Ana");
    const first = await outboxSignature(db);
    await updatePlayer(db, p.id, { displayName: "Ana", isGuest: false, level: 4 });
    // Still one pending change, but a different one: the sync hook must start another pass.
    expect(await outboxCounts(db)).toEqual({ pending: 1, rejected: 0 });
    expect(await outboxSignature(db)).not.toBe(first);
    await syncOnce(db, server.api);
    expect(await outboxSignature(db)).toBe("");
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

  it("runs one more pass when asked during a pass, so a change made meanwhile is sent", async () => {
    const m = await newMatch(1);
    await db.matches.update(m.id, { localOnly: true });
    // Hold the first pass at its pull: by then it has chosen what to push.
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let held = false;
    let reached = () => {};
    const atPull = new Promise<void>((r) => {
      reached = r;
    });
    const api: ApiCall = async (...args) => {
      if (args[0] === "GET" && !held) {
        held = true;
        reached();
        await gate;
      }
      return server.api(...args);
    };
    const first = syncOnce(db, api);
    await atPull;
    await db.matches.update(m.id, { localOnly: false }); // the owner agrees meanwhile (S3 D6)
    const later = [syncOnce(db, api), syncOnce(db, api)];
    release();
    expect(await Promise.all([first, ...later])).toEqual(["done", "done", "done"]);
    expect(serverIds(m.id)).toHaveLength(2);
    const matchPuts = server.calls.filter(
      (x) => x.method === "PUT" && x.path.startsWith("/matches"),
    );
    expect(matchPuts).toHaveLength(1);
  });

  describe("a second device (S3b)", () => {
    let other: AppDB;
    beforeEach(() => {
      other = new AppDB(`sync-test-${n}-other`);
    });
    afterEach(async () => {
      await other.delete();
    });

    const otherEvents = (matchId: string) =>
      other.events.where("matchId").equals(matchId).sortBy("seq");

    it("carries a player's profile to the other device, and clearing a field (S3c D2)", async () => {
      const p = await createPlayer(db, {
        displayName: "Ana",
        isGuest: false,
        fullName: "Ana Costa",
        level: 4.5,
        preferredSide: "reves",
        dominantHand: "left",
        club: "Norte",
      });
      await syncOnce(db, server.api);
      await syncOnce(other, server.api);
      expect(await other.players.get(p.id)).toMatchObject({
        fullName: "Ana Costa",
        level: 4.5,
        preferredSide: "reves",
        dominantHand: "left",
        club: "Norte",
      });

      await updatePlayer(db, p.id, { displayName: "Ana", isGuest: false, level: 5, club: " " });
      await syncOnce(db, server.api);
      await syncOnce(other, server.api);
      const after = await other.players.get(p.id);
      expect(after).toMatchObject({ level: 5 });
      expect(after).not.toHaveProperty("club");
      expect(after).not.toHaveProperty("fullName");
    });

    it("pulls players, the match read-only, and its events; then keeps up", async () => {
      const m = await newMatch(3);
      await syncOnce(db, server.api);
      expect(await syncOnce(other, server.api)).toBe("done");

      const pulled = await other.matches.get(m.id);
      expect(pulled).toMatchObject({ pairA: m.pairA, pairB: m.pairB, leaseLost: true });
      expect(await other.players.count()).toBe(4);
      expect((await otherEvents(m.id)).map((e) => [e.event.id, e.sync])).toEqual(
        (await local(m.id)).map((e) => [e.event.id, "synced"]),
      );
      await expect(scorePoint(other, m.id, "A")).rejects.toBeInstanceOf(MatchReadOnly);

      await scorePoint(db, m.id, "B");
      await syncOnce(db, server.api);
      await syncOnce(other, server.api);
      expect((await otherEvents(m.id)).map((e) => e.event.id)).toEqual(
        (await local(m.id)).map((e) => e.event.id),
      );
    });

    it("takes over: pulls the whole log first, then continues; the old device freezes", async () => {
      const m = await newMatch(3);
      await syncOnce(db, server.api);
      await syncOnce(other, server.api);
      await scorePoint(db, m.id, "A"); // synced before the takeover
      await syncOnce(db, server.api);
      await scorePoint(db, m.id, "B"); // still pending on the old device

      expect(await takeOver(other, server.api, m.id)).toBe("ok");
      expect(await other.matches.get(m.id)).toMatchObject({ leaseLost: false, leaseEpoch: 2 });
      expect((await otherEvents(m.id)).length).toBe(5); // the server's log, complete
      await scorePoint(other, m.id, "B");
      await syncOnce(other, server.api);
      expect(serverIds(m.id)).toEqual((await otherEvents(m.id)).map((e) => e.event.id));

      // The old device learns from its lease check; its pending point is kept, never merged.
      expect(await checkLease(db, server.api, m.id)).toBe("lost");
      expect((await local(m.id)).map((e) => e.sync)).toEqual([
        ...Array(5).fill("synced"),
        "rejected",
      ]);
      await expect(scorePoint(db, m.id, "A")).rejects.toBeInstanceOf(MatchReadOnly);
      await syncOnce(db, server.api);
      expect(serverIds(m.id)).toHaveLength(6);
    });

    it("ignores a lease older than the one it took over, as from a pull already under way", async () => {
      const m = await newMatch(2);
      await syncOnce(db, server.api);
      await syncOnce(other, server.api);
      expect(await takeOver(other, server.api, m.id)).toBe("ok");
      await scorePoint(other, m.id, "B"); // pending on the new scorer
      // A pull that started before the takeover lands after it, with the old scorer's lease.
      await applyLease(
        other,
        m.id,
        { deviceId: await deviceId(db), epoch: 1 },
        await deviceId(other),
      );
      expect(await other.matches.get(m.id)).toMatchObject({ leaseLost: false, leaseEpoch: 2 });
      expect(await outboxCounts(other)).toEqual({ pending: 1, rejected: 0 });
      await scorePoint(other, m.id, "A"); // still the scorer
    });

    it("learns of a takeover on its next push when it has not checked the lease", async () => {
      const m = await newMatch(2);
      await syncOnce(db, server.api);
      server.takeOverAs(m.id, "device-b");
      await scorePoint(db, m.id, "A");
      expect(await syncOnce(db, server.api)).toBe("done");
      expect(await db.matches.get(m.id)).toMatchObject({ leaseLost: true });
      expect(await outboxCounts(db)).toEqual({ pending: 0, rejected: 1 });
    });

    it("after a discard, the old device pulls the new scorer's events", async () => {
      const m = await newMatch(2);
      await syncOnce(db, server.api);
      await syncOnce(other, server.api);
      await scorePoint(db, m.id, "A"); // offline point, about to be refused
      await takeOver(other, server.api, m.id);
      await scorePoint(other, m.id, "B");
      await syncOnce(other, server.api);
      await syncOnce(db, server.api);
      expect(await outboxCounts(db)).toEqual({ pending: 0, rejected: 1 });

      expect(await discardRejected(db, m.id)).toBe(1);
      await syncOnce(db, server.api);
      expect((await local(m.id)).map((e) => e.event.id)).toEqual(serverIds(m.id));
      expect(await outboxCounts(db)).toEqual({ pending: 0, rejected: 0 });
    });

    it("pulls a newer edit of a scheduled match and soft deletes (S3 D8)", async () => {
      const ps = await Promise.all(["Ana", "Bea", "Carla", "Dina"].map((x) => addPlayer(db, x)));
      const m = await createMatch(db, {
        format: CLUB_STANDARD,
        pairA: [ps[0]?.id ?? "", ps[1]?.id ?? ""],
        pairB: [ps[2]?.id ?? "", ps[3]?.id ?? ""],
        context: "friendly",
      });
      await syncOnce(db, server.api);
      await syncOnce(other, server.api);
      await renamePlayer(other, ps[0]?.id ?? "", "Ana R");
      await syncOnce(other, server.api);
      await deleteMatch(db, m.id);
      await syncOnce(db, server.api);

      await syncOnce(db, server.api);
      await syncOnce(other, server.api);
      expect((await db.players.get(ps[0]?.id ?? ""))?.displayName).toBe("Ana R");
      expect((await other.matches.get(m.id))?.deletedAt).toBeDefined();
    });
  });
});
