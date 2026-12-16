import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { user } from "../schema/auth.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/index.ts";
import { listEvents, pushEvents, type ValidateEvents } from "./events.ts";
import { getLease, type MatchInput, saveMatch, takeOver } from "./matches.ts";
import { savePlayer } from "./players.ts";
import { matchesChangedSince, playersChangedSince } from "./pull.ts";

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
const acceptAll: ValidateEvents = (_f, _s, incoming) => ({ valid: incoming.length });

let t: TestDatabase;
let n = 0;
const uid = (p: string) => `${p}-${++n}`;

async function owner() {
  const id = uid("user");
  await t.db.insert(user).values({ id, name: id, email: `${id}@example.test` });
  return id;
}

const player = (id: string, updatedAt = T0) => ({
  id,
  displayName: id,
  isGuest: false,
  createdAt: T0,
  updatedAt,
});

async function match(ownerId: string, device = "dev-1") {
  const ids = [uid("p"), uid("p"), uid("p"), uid("p")] as const;
  for (const id of ids) await savePlayer(t.db, ownerId, player(id));
  const m: MatchInput = {
    id: uid("m"),
    format: FORMAT,
    players: ids,
    context: "friendly",
    createdAt: T0,
    updatedAt: T0,
  };
  await saveMatch(t.db, ownerId, device, m);
  return m;
}

const ev = (clientSeq: number) => ({
  eventId: uid("e"),
  clientSeq,
  type: "PointPlayed",
  payload: { type: "PointPlayed", winner: "A" },
  clientCreatedAt: T0,
});

async function drainPlayers(ownerId: string, cursor: string | null, limit = 500) {
  const ids: string[] = [];
  let c = cursor;
  for (;;) {
    const p = await playersChangedSince(t.db, ownerId, c, limit);
    ids.push(...p.items.map((i) => i.id));
    c = p.cursor;
    if (!p.more) return { ids, cursor: c };
  }
}

/**
 * A pull holds back rows while any older transaction on the server is open, including ones in
 * other test files' databases running in parallel; poll like a client's next pass would.
 */
const eventually = <T>(read: () => Promise<T>) => expect.poll(read, { timeout: 5000 });

async function drainAll(ownerId: string) {
  const items = [];
  let c: string | null = null;
  for (;;) {
    const p = await playersChangedSince(t.db, ownerId, c);
    items.push(...p.items);
    c = p.cursor;
    if (!p.more) return items;
  }
}

const run = hasTestDatabase() ? describe : describe.skip;

run("pull and takeover against Postgres (S3b)", () => {
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.drop();
  });

  it("returns players changed since the cursor, including edits and soft deletes", async () => {
    const a = await owner();
    const [p1, p2] = [uid("p"), uid("p")];
    await savePlayer(t.db, a, player(p1));
    await savePlayer(t.db, a, player(p2));
    await eventually(async () => (await drainPlayers(a, null)).ids).toEqual([p1, p2]);
    const first = await drainPlayers(a, null);
    expect((await drainPlayers(a, first.cursor)).ids).toEqual([]);

    await savePlayer(t.db, a, { ...player(p1, T1), deletedAt: T1 });
    await eventually(async () => (await playersChangedSince(t.db, a, first.cursor)).items).toEqual([
      {
        id: p1,
        displayName: p1,
        isGuest: false,
        fullName: null,
        level: null,
        preferredSide: null,
        dominantHand: null,
        club: null,
        mergedInto: null,
        createdAt: T0,
        updatedAt: T1,
        deletedAt: T1,
      },
    ]);
  });

  it("stores the player profile, clears a field on null and keeps fields left out (S3c D2)", async () => {
    const a = await owner();
    const id = uid("p");
    const profile = {
      fullName: "Ana Costa",
      level: 4.5,
      preferredSide: "reves",
      dominantHand: "left",
      club: "Club Norte",
    } as const;
    await savePlayer(t.db, a, { ...player(id), ...profile });
    const pulled = async () =>
      (await drainAll(a)).find((p) => p.id === id) as Record<string, unknown> | undefined;
    await eventually(pulled).toMatchObject(profile);

    // An older app version renames the player without knowing the profile: it is kept.
    await savePlayer(t.db, a, { ...player(id, T1), displayName: "Ana C" });
    await eventually(pulled).toMatchObject({ displayName: "Ana C", ...profile });

    // null clears one field.
    await savePlayer(t.db, a, { ...player(id, "2026-12-15T12:00:00.000Z"), club: null });
    await eventually(pulled).toMatchObject({ club: null, level: 4.5 });
  });

  it("only returns the owner's rows", async () => {
    const a = await owner();
    const b = await owner();
    await savePlayer(t.db, a, player(uid("p")));
    expect((await drainPlayers(b, null)).ids).toEqual([]);
  });

  it("pages through rows written by one transaction without skipping any", async () => {
    const a = await owner();
    const ids = [uid("p"), uid("p"), uid("p"), uid("p"), uid("p")].sort();
    await t.db.transaction(async (tx) => {
      for (const id of ids) await savePlayer(tx as never, a, player(id));
    });
    await eventually(async () => (await drainPlayers(a, null, 2)).ids).toEqual(ids);
  });

  it("never skips a transaction that commits after a later one", async () => {
    const a = await owner();
    const { cursor } = await drainPlayers(a, null);
    const early = new pg.Client({ connectionString: t.url });
    await early.connect();
    const slow = uid("p");
    const fast = uid("p");
    try {
      await early.query("begin");
      await early.query(
        `insert into players (id, owner_id, display_name, is_guest, created_at, updated_at)
         values ($1, $2, $1, false, $3, $3)`,
        [slow, a, T0],
      );
      await savePlayer(t.db, a, player(fast)); // commits while `slow` is still open
      const during = await drainPlayers(a, cursor);
      expect(during.ids).toEqual([]); // held back until the older transaction ends
      await early.query("commit");
      await eventually(async () => (await drainPlayers(a, during.cursor)).ids).toEqual([
        slow,
        fast,
      ]);
    } finally {
      await early.end();
    }
  });

  it("lists matches with their lease and last seq, and updates them on new events", async () => {
    const a = await owner();
    const m = await match(a);
    await eventually(async () =>
      (await matchesChangedSince(t.db, a, null)).items.map((x) => [x.id, x.lease, x.lastSeq]),
    ).toEqual([[m.id, { deviceId: "dev-1", epoch: 1 }, 0]]);
    const first = await matchesChangedSince(t.db, a, null);
    expect(first.items[0]).toMatchObject({ players: m.players, createdAt: T0, deletedAt: null });

    await pushEvents(t.db, {
      ownerId: a,
      matchId: m.id,
      deviceId: "dev-1",
      leaseEpoch: 1,
      events: [ev(1), ev(2)],
      validate: acceptAll,
    });
    await eventually(async () =>
      (await matchesChangedSince(t.db, a, first.cursor)).items.map((x) => x.lastSeq),
    ).toEqual([2]);
  });

  it("pages a match's events after a seq", async () => {
    const a = await owner();
    const m = await match(a);
    const events = [ev(1), ev(2), ev(3)];
    await pushEvents(t.db, {
      ownerId: a,
      matchId: m.id,
      deviceId: "dev-1",
      leaseEpoch: 1,
      events,
      validate: acceptAll,
    });
    const page = await listEvents(t.db, a, m.id, 1, 1);
    expect(page).toEqual([
      {
        seq: 2,
        eventId: events[1]?.eventId,
        deviceId: "dev-1",
        payload: events[1]?.payload,
        createdAt: T0,
      },
    ]);
    expect(await listEvents(t.db, await owner(), m.id)).toBeNull();
  });

  describe("takeover (ADR-004)", () => {
    it("moves the lease and bumps the epoch; the old device's pending events are refused", async () => {
      const a = await owner();
      const m = await match(a, "dev-1");
      await pushEvents(t.db, {
        ownerId: a,
        matchId: m.id,
        deviceId: "dev-1",
        leaseEpoch: 1,
        events: [ev(1)],
        validate: acceptAll,
      });
      const { cursor } = await matchesChangedSince(t.db, a, null);

      expect(await takeOver(t.db, a, m.id, "dev-2")).toEqual({
        kind: "ok",
        lease: { deviceId: "dev-2", epoch: 2 },
      });
      expect(await getLease(t.db, a, m.id)).toEqual({
        kind: "ok",
        lease: { deviceId: "dev-2", epoch: 2 },
      });

      // dev-1 scored offline meanwhile: its events are refused, never merged.
      const old = await pushEvents(t.db, {
        ownerId: a,
        matchId: m.id,
        deviceId: "dev-1",
        leaseEpoch: 1,
        events: [ev(2)],
        validate: acceptAll,
      });
      expect(old).toMatchObject({ kind: "lease_lost", lease: { deviceId: "dev-2", epoch: 2 } });

      // dev-2 continues the log from the server's position.
      const next = await pushEvents(t.db, {
        ownerId: a,
        matchId: m.id,
        deviceId: "dev-2",
        leaseEpoch: 2,
        events: [ev(2)],
        validate: acceptAll,
      });
      expect(next).toMatchObject({ kind: "done", results: [{ status: "accepted", seq: 2 }] });

      // Other devices see the new scorer in their next pull.
      await eventually(async () =>
        (await matchesChangedSince(t.db, a, cursor)).items.map((x) => x.lease),
      ).toEqual([{ deviceId: "dev-2", epoch: 2 }]);
    });

    it("is a no-op for the device that already scores, and hides other owners' matches", async () => {
      const a = await owner();
      const m = await match(a, "dev-1");
      expect(await takeOver(t.db, a, m.id, "dev-1")).toEqual({
        kind: "ok",
        lease: { deviceId: "dev-1", epoch: 1 },
      });
      expect(await takeOver(t.db, await owner(), m.id, "dev-9")).toEqual({ kind: "not_found" });
      expect(await getLease(t.db, await owner(), m.id)).toEqual({ kind: "not_found" });
    });
  });
});
