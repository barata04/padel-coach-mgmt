import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { user } from "../schema/auth.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/index.ts";
import { type IncomingEvent, pushEvents, type ValidateEvents } from "./events.ts";
import { type MatchInput, saveMatch } from "./matches.ts";
import { savePlayer } from "./players.ts";

const FORMAT: MatchFormat = {
  bestOf: 3,
  gamesPerSet: 6,
  tieBreakAt: 6,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "standard" },
};
const T0 = "2026-12-15T10:00:00.000Z";
const T1 = "2026-12-15T11:00:00.000Z";

/** Accepts every payload except `{ bad: true }`. */
const validate: ValidateEvents = (_format, _stored, incoming) => {
  const i = incoming.findIndex((p) => (p as { bad?: boolean }).bad);
  return i === -1
    ? { valid: incoming.length }
    : { valid: i, error: { code: "ENGINE_REJECTED:X", message: "bad" } };
};

let t: TestDatabase;
let n = 0;
const uid = (prefix: string) => `${prefix}-${++n}`;

async function owner() {
  const id = uid("user");
  await t.db.insert(user).values({ id, name: "Owner", email: `${id}@example.test` });
  return id;
}

async function matchWithPlayers(ownerId: string, device = "dev-1"): Promise<MatchInput> {
  const ids = [uid("p"), uid("p"), uid("p"), uid("p")] as const;
  for (const id of ids) {
    await savePlayer(t.db, ownerId, {
      id,
      displayName: id,
      isGuest: false,
      createdAt: T0,
      updatedAt: T0,
    });
  }
  const m: MatchInput = {
    id: uid("m"),
    format: FORMAT,
    players: ids,
    context: "friendly",
    createdAt: T0,
    updatedAt: T0,
  };
  expect((await saveMatch(t.db, ownerId, device, m)).kind).toBe("created");
  return m;
}

const ev = (clientSeq: number, extra: Record<string, unknown> = {}): IncomingEvent => ({
  eventId: `e-${clientSeq}-${n}`,
  clientSeq,
  type: "PointPlayed",
  payload: { type: "PointPlayed", winner: "A", ...extra },
  clientCreatedAt: T0,
});

const run = hasTestDatabase() ? describe : describe.skip;

run("repositories against Postgres", () => {
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.drop();
  });
  beforeEach(() => {
    n += 100;
  });

  describe("players", () => {
    it("applies newer copies only, and refuses another owner's player", async () => {
      const a = await owner();
      const b = await owner();
      const p = { id: uid("p"), displayName: "Ana", isGuest: true, createdAt: T0, updatedAt: T0 };
      expect(await savePlayer(t.db, a, p)).toBe("applied");
      expect(await savePlayer(t.db, a, p)).toBe("stale");
      expect(await savePlayer(t.db, a, { ...p, displayName: "Ana R", updatedAt: T1 })).toBe(
        "applied",
      );
      expect(await savePlayer(t.db, a, { ...p, displayName: "Old", updatedAt: T0 })).toBe("stale");
      expect(await savePlayer(t.db, b, { ...p, updatedAt: "2027-01-01T00:00:00Z" })).toBe(
        "forbidden",
      );
    });
  });

  describe("matches", () => {
    it("needs its four players first", async () => {
      const a = await owner();
      const m: MatchInput = {
        id: uid("m"),
        format: FORMAT,
        players: ["x1", "x2", "x3", "x4"],
        context: "friendly",
        createdAt: T0,
        updatedAt: T0,
      };
      expect((await saveMatch(t.db, a, "dev-1", m)).kind).toBe("unknown_players");
    });

    it("gives the lease to the creating device; other devices get lease_lost", async () => {
      const a = await owner();
      const m = await matchWithPlayers(a, "dev-1");
      const again = await saveMatch(t.db, a, "dev-2", { ...m, updatedAt: T1 });
      expect(again).toEqual({ kind: "lease_lost", lease: { deviceId: "dev-1", epoch: 1 } });
    });

    it("hides a match from another owner", async () => {
      const a = await owner();
      const b = await owner();
      const m = await matchWithPlayers(a);
      expect((await saveMatch(t.db, b, "dev-1", { ...m, updatedAt: T1 })).kind).toBe("not_found");
    });

    it("last write wins before the start; after it only a soft delete applies", async () => {
      const a = await owner();
      const m = await matchWithPlayers(a);
      expect((await saveMatch(t.db, a, "dev-1", m)).kind).toBe("stale");
      expect((await saveMatch(t.db, a, "dev-1", { ...m, venue: "Club", updatedAt: T1 })).kind).toBe(
        "updated",
      );
      await pushEvents(t.db, {
        ownerId: a,
        matchId: m.id,
        deviceId: "dev-1",
        leaseEpoch: 1,
        events: [ev(1)],
        validate,
      });
      const later = "2026-12-15T12:00:00.000Z";
      await saveMatch(t.db, a, "dev-1", {
        ...m,
        venue: "Other",
        updatedAt: later,
        deletedAt: later,
      });
      const { rows } = await t.pool.query("select venue, deleted_at from matches where id = $1", [
        m.id,
      ]);
      expect(rows[0].venue).toBe("Club");
      expect(rows[0].deleted_at).not.toBeNull();
    });

    it("derives one pair per unordered pair of players", async () => {
      const a = await owner();
      const m = await matchWithPlayers(a);
      const [p1, p2, p3, p4] = m.players;
      const swapped: MatchInput = { ...m, id: uid("m"), players: [p2, p1, p4, p3] };
      await saveMatch(t.db, a, "dev-1", swapped);
      const { rows } = await t.pool.query(
        "select pair_a_id, pair_b_id from matches where id = any($1) order by id",
        [[m.id, swapped.id]],
      );
      expect(rows[0].pair_a_id).toBe(rows[1].pair_a_id);
      expect(rows[0].pair_b_id).toBe(rows[1].pair_b_id);
    });
  });

  describe("event push", () => {
    async function setup() {
      const ownerId = await owner();
      const m = await matchWithPlayers(ownerId);
      const push = (
        events: IncomingEvent[],
        over: Partial<{ deviceId: string; leaseEpoch: number }> = {},
      ) =>
        pushEvents(t.db, {
          ownerId,
          matchId: m.id,
          deviceId: "dev-1",
          leaseEpoch: 1,
          events,
          validate,
          ...over,
        });
      const count = async () =>
        Number(
          (await t.pool.query("select count(*) from match_events where match_id = $1", [m.id]))
            .rows[0].count,
        );
      return { ownerId, m, push, count };
    }

    it("assigns seq in device order and acknowledges a repeated batch identically", async () => {
      const { push, count } = await setup();
      const batch = [ev(2), ev(1), ev(3)];
      const first = await push(batch);
      expect(first).toEqual({
        kind: "done",
        results: [
          { eventId: batch[1]?.eventId, status: "accepted", seq: 1 },
          { eventId: batch[0]?.eventId, status: "accepted", seq: 2 },
          { eventId: batch[2]?.eventId, status: "accepted", seq: 3 },
        ],
      });
      expect(await push(batch)).toEqual(first);
      expect(await count()).toBe(3);
    });

    it("acknowledges stored events and appends the new ones in a retried, overlapping batch", async () => {
      const { push, count } = await setup();
      const a = [ev(1), ev(2)];
      await push(a);
      const r = await push([...a, ev(3)]);
      expect(r.kind === "done" && r.results.map((x) => x.status === "accepted" && x.seq)).toEqual([
        1, 2, 3,
      ]);
      expect(await count()).toBe(3);
    });

    it("reports a gap as out of order and writes nothing", async () => {
      const { push, count } = await setup();
      await push([ev(1)]);
      expect(await push([ev(3), ev(4)])).toEqual({ kind: "out_of_order", expectedClientSeq: 2 });
      expect(await count()).toBe(1);
    });

    it("rejects the same id with a different payload, and everything after it", async () => {
      const { push, count } = await setup();
      const e1 = ev(1);
      await push([e1]);
      const r = await push([{ ...e1, payload: { type: "PointPlayed", winner: "B" } }, ev(2)]);
      expect(r).toMatchObject({
        kind: "done",
        results: [
          { status: "rejected", code: "EVENT_ID_CONFLICT" },
          { status: "rejected", code: "PRECEDING_EVENT_REJECTED" },
        ],
      });
      expect(await count()).toBe(1);
    });

    it("rejects a different event at a position the server already has", async () => {
      const { push } = await setup();
      await push([ev(1)]);
      const other = { ...ev(1), eventId: "another-id" };
      expect(await push([other])).toMatchObject({
        results: [{ status: "rejected", code: "SEQ_CONFLICT" }],
      });
    });

    it("accepts up to the first event the engine rejects", async () => {
      const { push, count } = await setup();
      const r = await push([ev(1), ev(2, { bad: true }), ev(3)]);
      expect(r).toMatchObject({
        kind: "done",
        results: [
          { status: "accepted", seq: 1 },
          { status: "rejected", code: "ENGINE_REJECTED:X" },
          { status: "rejected", code: "PRECEDING_EVENT_REJECTED" },
        ],
      });
      expect(await count()).toBe(1);
    });

    it("refuses a device without the lease, a stale epoch, and another owner", async () => {
      const { push } = await setup();
      expect(await push([ev(1)], { deviceId: "dev-2" })).toMatchObject({ kind: "lease_lost" });
      expect(await push([ev(1)], { leaseEpoch: 0 })).toMatchObject({ kind: "stale_epoch" });
      const other = await owner();
      const { m } = await setup();
      const r = await pushEvents(t.db, {
        ownerId: other,
        matchId: m.id,
        deviceId: "dev-1",
        leaseEpoch: 1,
        events: [ev(1)],
        validate,
      });
      expect(r).toEqual({ kind: "match_not_found" });
    });

    it("rejects an event id that belongs to another match", async () => {
      const a = await setup();
      const b = await setup();
      const e = ev(1);
      await a.push([e]);
      expect(await b.push([e])).toMatchObject({
        results: [{ status: "rejected", code: "EVENT_ID_CONFLICT" }],
      });
    });

    it("stores each event exactly once when the same batch arrives concurrently", async () => {
      // Warm the pool so the pushes really overlap instead of waiting for new connections.
      await Promise.all(Array.from({ length: 5 }, () => t.pool.query("select 1")));
      for (let round = 0; round < 10; round++) {
        const { push, count } = await setup();
        const batch = [ev(1), ev(2), ev(3)];
        const results = await Promise.all(Array.from({ length: 5 }, () => push(batch)));
        expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
        expect(await count()).toBe(3);
      }
    });

    it("signals the match and its last seq with NOTIFY", async () => {
      const { push, m } = await setup();
      const listener = new pg.Client({ connectionString: t.url });
      await listener.connect();
      await listener.query("listen match_events");
      const got = new Promise<string | undefined>((resolve) =>
        listener.on("notification", (msg) => resolve(msg.payload)),
      );
      await push([ev(1), ev(2)]);
      expect(JSON.parse((await got) ?? "{}")).toEqual({ matchId: m.id, seq: 2 });
      await listener.end();
    });
  });
});
