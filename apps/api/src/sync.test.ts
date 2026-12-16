import { hasTestDatabase } from "@padel-coach-mgmt/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApi, type TestApi } from "./test-support.ts";

/** The serve order for a first server of A1 (S1 §4.3). */
const SERVE_ORDER = ["A1", "B1", "A2", "B2"];
const T0 = "2026-12-15T10:00:00.000Z";
/** A pull holds back rows while other test files' transactions are open: give it time. */
const POLL = { timeout: 10_000 };
const T1 = "2026-12-15T11:00:00.000Z";
const FORMAT = {
  bestOf: 3,
  gamesPerSet: 6,
  tieBreakAt: 6,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "match_tiebreak", points: 10 },
};

let api: TestApi;
let n = 0;
const id = (p: string) => `${p}-${++n}`;

async function newMatch(device = "device-1") {
  const players = [id("p"), id("p"), id("p"), id("p")];
  for (const p of players) {
    const r = await api.request(
      "PUT",
      `/api/players/${p}`,
      { displayName: p, isGuest: true, createdAt: T0, updatedAt: T0 },
      { device },
    );
    expect(r.status).toBe(200);
  }
  const matchId = id("m");
  const body = {
    format: FORMAT,
    pairA: [players[0], players[1]],
    pairB: [players[2], players[3]],
    context: "friendly",
    createdAt: T0,
    updatedAt: T0,
  };
  const r = await api.request("PUT", `/api/matches/${matchId}`, body, { device });
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ result: "created", lease: { deviceId: device, epoch: 1 } });
  return { matchId, body };
}

/** MatchStarted, then `points` points alternating between the pairs. */
function log(points: number) {
  const events: { clientSeq: number; createdAt: string; event: Record<string, unknown> }[] = [];
  const push = (event: Record<string, unknown>) =>
    events.push({ clientSeq: events.length + 1, createdAt: T0, event: { id: id("e"), ...event } });
  push({
    type: "MatchStarted",
    firstServer: "A1",
    serveOrder: SERVE_ORDER,
    startSide: { A: "left" },
  });
  for (let i = 0; i < points; i++) push({ type: "PointPlayed", winner: i % 2 ? "B" : "A" });
  return events;
}

const push = (matchId: string, events: unknown[], opts: { device?: string; epoch?: number } = {}) =>
  api.request(
    "POST",
    `/api/matches/${matchId}/events`,
    { leaseEpoch: opts.epoch ?? 1, events },
    { device: opts.device ?? "device-1" },
  );

const stored = async (matchId: string) =>
  (
    await api.t.pool.query(
      "select seq, event_id from match_events where match_id = $1 order by seq",
      [matchId],
    )
  ).rows as { seq: number; event_id: string }[];

const run = hasTestDatabase() ? describe : describe.skip;

run("sync API against Postgres", () => {
  beforeAll(async () => {
    api = await startTestApi();
  });
  afterAll(async () => {
    await api?.close();
  });

  describe("access", () => {
    it("needs a session, the owner, and a device id", async () => {
      const signedOut = await api.request("PUT", "/api/players/x", {}, { headers: new Headers() });
      expect(signedOut).toMatchObject({ status: 401, body: { code: "UNAUTHENTICATED" } });

      const stranger = await api.signIn("someone@example.test");
      const r = await api.request("PUT", "/api/players/x", {}, { headers: stranger });
      expect(r).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });

      const noDevice = await api.request("PUT", "/api/players/x", {}, { device: null });
      expect(noDevice).toMatchObject({ status: 400, body: { code: "DEVICE_ID_REQUIRED" } });
    });

    it("answers a malformed body with INVALID_REQUEST", async () => {
      const r = await api.request("PUT", "/api/players/x", { displayName: "" });
      expect(r).toMatchObject({ status: 400, body: { code: "INVALID_REQUEST" } });
    });

    it("reports ready when the database answers", async () => {
      expect((await api.request("GET", "/readyz")).status).toBe(200);
    });
  });

  describe("players and matches", () => {
    it("applies newer player copies only (last write wins)", async () => {
      const p = id("p");
      const v1 = { displayName: "Ana", isGuest: true, createdAt: T0, updatedAt: T0 };
      expect((await api.request("PUT", `/api/players/${p}`, v1)).body).toEqual({
        result: "applied",
      });
      expect((await api.request("PUT", `/api/players/${p}`, v1)).body).toEqual({ result: "stale" });
      const v2 = { ...v1, displayName: "Ana R", updatedAt: T1 };
      expect((await api.request("PUT", `/api/players/${p}`, v2)).body).toEqual({
        result: "applied",
      });
    });

    it("needs the players first", async () => {
      const r = await api.request("PUT", `/api/matches/${id("m")}`, {
        format: FORMAT,
        pairA: ["u1", "u2"],
        pairB: ["u3", "u4"],
        context: "friendly",
        createdAt: T0,
        updatedAt: T0,
      });
      expect(r).toMatchObject({ status: 400, body: { code: "UNKNOWN_PLAYERS" } });
    });

    it("keeps the lease with the creating device (ADR-024)", async () => {
      const { matchId, body } = await newMatch("device-1");
      const r = await api.request(
        "PUT",
        `/api/matches/${matchId}`,
        { ...body, updatedAt: T1 },
        { device: "device-2" },
      );
      expect(r).toMatchObject({
        status: 409,
        body: { code: "LEASE_LOST", lease: { deviceId: "device-1", epoch: 1 } },
      });
    });
  });

  describe("event push", () => {
    it("syncs a whole match exactly once, however often batches are resent", async () => {
      const { matchId } = await newMatch();
      const events = log(150); // 151 events, in two batches
      const [b1, b2] = [events.slice(0, 100), events.slice(100)];
      const first = await push(matchId, b1);
      expect(first.status).toBe(200);
      expect(first.body.results.every((r: { status: string }) => r.status === "accepted")).toBe(
        true,
      );
      // The response was lost: the device resends b1, then b1 and b2 together.
      expect((await push(matchId, b1)).body).toEqual(first.body);
      const both = await push(matchId, [...b1, ...b2]);
      expect(both.body.results.map((r: { seq: number }) => r.seq)).toEqual(
        events.map((_, i) => i + 1),
      );
      const rows = await stored(matchId);
      expect(rows.map((r) => r.event_id)).toEqual(events.map((e) => e.event.id));
    });

    it("asks for the missing events when a batch arrives early", async () => {
      const { matchId } = await newMatch();
      const events = log(5);
      await push(matchId, events.slice(0, 2));
      const r = await push(matchId, events.slice(4));
      expect(r).toMatchObject({
        status: 409,
        body: { code: "OUT_OF_ORDER", expectedClientSeq: 3 },
      });
      expect(await stored(matchId)).toHaveLength(2);
    });

    it("rejects what the scoring engine rejects, and everything after it", async () => {
      const { matchId } = await newMatch();
      const [start, p1] = log(1);
      const early = { clientSeq: 1, createdAt: T0, event: { ...p1?.event, id: id("e") } };
      const r = await push(matchId, [early, { ...start, clientSeq: 2 }]);
      expect(r.body.results).toMatchObject([
        { status: "rejected", code: "ENGINE_REJECTED:MATCH_NOT_STARTED" },
        { status: "rejected", code: "PRECEDING_EVENT_REJECTED" },
      ]);
      expect(await stored(matchId)).toHaveLength(0);
    });

    it("rejects a malformed event on its own terms", async () => {
      const { matchId } = await newMatch();
      const bad = {
        clientSeq: 1,
        createdAt: T0,
        event: { id: id("e"), type: "PointPlayed", winner: "C" },
      };
      const r = await push(matchId, [bad]);
      expect(r.body.results).toMatchObject([{ status: "rejected", code: "INVALID_EVENT" }]);
    });

    it("refuses events from a device without the lease, or with a stale epoch", async () => {
      const { matchId } = await newMatch("device-1");
      expect(await push(matchId, log(1), { device: "device-2" })).toMatchObject({
        status: 409,
        body: { code: "LEASE_LOST" },
      });
      expect(await push(matchId, log(1), { epoch: 2 })).toMatchObject({
        status: 409,
        body: { code: "STALE_EPOCH" },
      });
    });

    it("answers MATCH_NOT_FOUND for a match the server doesn't have", async () => {
      expect(await push(id("m"), log(1))).toMatchObject({
        status: 404,
        body: { code: "MATCH_NOT_FOUND" },
      });
    });

    it("behaves the same across two API instances (stateless)", async () => {
      const second = await api.secondInstance();
      try {
        const { matchId } = await newMatch();
        const events = log(40);
        const batches = [0, 10, 20, 30, 40].map((s) => events.slice(s, s + 10));
        // Each batch goes to both instances at once.
        for (const b of batches) {
          const body = { leaseEpoch: 1, events: b };
          const [x, y] = await Promise.all([
            api.request("POST", `/api/matches/${matchId}/events`, body),
            second.request("POST", `/api/matches/${matchId}/events`, body),
          ]);
          expect(x.status).toBe(200);
          expect(y.body).toEqual(x.body);
        }
        expect((await stored(matchId)).map((r) => r.seq)).toEqual(events.map((_, i) => i + 1));
      } finally {
        await second.close();
      }
    });
  });

  it("stores a player's profile and pulls it on another device; refuses a bad level (S3c D2)", async () => {
    const pid = id("p");
    const body = {
      displayName: "Bea",
      isGuest: false,
      createdAt: T0,
      updatedAt: T0,
      fullName: "Bea Santos",
      level: 4.5,
      preferredSide: "drive",
      dominantHand: "right",
      club: null,
    };
    expect((await api.request("PUT", `/api/players/${pid}`, body)).status).toBe(200);
    await expect
      .poll(async () => {
        const r = await api.request("GET", "/api/players", undefined, { device: "device-2" });
        return r.body.items.find((x: { id: string }) => x.id === pid);
      }, POLL)
      .toMatchObject({ fullName: "Bea Santos", level: 4.5, preferredSide: "drive", club: null });

    // S9 D11: a merge alias syncs like any edit, and null unmerges.
    const into = id("p");
    const merged = { ...body, mergedInto: into, updatedAt: "2026-12-16T10:00:00.000Z" };
    expect((await api.request("PUT", `/api/players/${pid}`, merged)).status).toBe(200);
    await expect
      .poll(async () => {
        const r = await api.request("GET", "/api/players", undefined, { device: "device-2" });
        return r.body.items.find((x: { id: string }) => x.id === pid)?.mergedInto;
      }, POLL)
      .toBe(into);

    const bad = await api.request("PUT", `/api/players/${id("p")}`, { ...body, level: 4.3 });
    expect(bad).toMatchObject({ status: 400, body: { code: "INVALID_REQUEST" } });
  });

  describe("pull and takeover (S3b)", () => {
    const get = (path: string, device = "device-2") =>
      api.request("GET", path, undefined, { device });

    async function pullAll(path: "/api/players" | "/api/matches") {
      const items: { id: string }[] = [];
      let cursor: string | null = null;
      for (;;) {
        const r = await get(`${path}${cursor ? `?after=${encodeURIComponent(cursor)}` : ""}`);
        expect(r.status).toBe(200);
        items.push(...r.body.items);
        cursor = r.body.cursor;
        if (!r.body.more) return { items, cursor };
      }
    }

    it("lets a second device pull players, matches and events", async () => {
      const { matchId, body } = await newMatch("device-1");
      const events = log(4);
      await push(matchId, events);

      // A pull holds back rows while any older transaction on the server is still open (other
      // test files run in parallel), so poll the way the client does on its next pass.
      await expect
        .poll(async () => (await pullAll("/api/players")).items.map((p) => p.id))
        .toEqual(expect.arrayContaining([...body.pairA, ...body.pairB]));
      let matches: Awaited<ReturnType<typeof pullAll>> = { items: [], cursor: null };
      await expect
        .poll(async () => {
          matches = await pullAll("/api/matches");
          return matches.items.some((m) => m.id === matchId);
        })
        .toBe(true);
      expect(matches.items.find((m) => m.id === matchId)).toMatchObject({
        pairA: body.pairA,
        pairB: body.pairB,
        format: FORMAT,
        venue: null,
        deletedAt: null,
        lease: { deviceId: "device-1", epoch: 1 },
        lastSeq: 5,
      });

      const page = await get(`/api/matches/${matchId}/events?afterSeq=2`);
      expect(page.body.more).toBe(false);
      expect(page.body.events.map((e: { seq: number }) => e.seq)).toEqual([3, 4, 5]);
      expect(page.body.events[0].event).toEqual(events[2]?.event);
      expect((await get(`/api/matches/${id("m")}/events`)).status).toBe(404);
    });

    it("hands scoring over: the old device's pending events are refused, the new one continues", async () => {
      const { matchId } = await newMatch("device-1");
      const events = log(5);
      await push(matchId, events.slice(0, 3));

      const takeover = await api.request(
        "POST",
        `/api/matches/${matchId}/lease/takeover`,
        undefined,
        {
          device: "device-2",
        },
      );
      expect(takeover).toMatchObject({
        status: 200,
        body: { lease: { deviceId: "device-2", epoch: 2 } },
      });

      // The old device learns of it from the lease check (S3 D4), or from its next push.
      expect((await get(`/api/matches/${matchId}/lease`, "device-1")).body).toEqual({
        lease: { deviceId: "device-2", epoch: 2 },
      });
      expect(await push(matchId, events.slice(3), { device: "device-1" })).toMatchObject({
        status: 409,
        body: { code: "LEASE_LOST" },
      });

      // The new device continues from the server's log with the new epoch.
      const next = {
        clientSeq: 4,
        createdAt: T0,
        event: { id: id("e"), type: "PointPlayed", winner: "B" },
      };
      const r = await push(matchId, [next], { device: "device-2", epoch: 2 });
      expect(r.body.results).toMatchObject([{ status: "accepted", seq: 4 }]);
      expect((await stored(matchId)).map((e) => e.event_id)).toEqual([
        ...events.slice(0, 3).map((e) => e.event.id),
        next.event.id,
      ]);
    });

    it("answers MATCH_NOT_FOUND for the lease and takeover of an unknown match", async () => {
      expect((await get(`/api/matches/${id("m")}/lease`)).status).toBe(404);
      const r = await api.request("POST", `/api/matches/${id("m")}/lease/takeover`, undefined);
      expect(r).toMatchObject({ status: 404, body: { code: "MATCH_NOT_FOUND" } });
    });
  });

  it("documents every sync and live route in the OpenAPI document", async () => {
    const doc = (await api.request("GET", "/api/openapi.json")).body as {
      paths: Record<string, object>;
    };
    expect(Object.keys(doc.paths).sort()).toEqual([
      "/api/live/{shareId}",
      "/api/matches",
      "/api/matches/{id}",
      "/api/matches/{id}/events",
      "/api/matches/{id}/lease",
      "/api/matches/{id}/lease/takeover",
      "/api/matches/{id}/share",
      "/api/matches/{id}/summaries",
      "/api/players",
      "/api/players/{id}",
      "/api/t/{shareId}",
      "/api/tournaments",
      "/api/tournaments/{id}",
      "/api/tournaments/{id}/share",
    ]);
  });
});
