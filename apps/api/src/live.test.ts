// S5 §6 integration tests: live streams over a real Postgres, through the app's own routes.
import { hasTestDatabase } from "@padel-coach-mgmt/db/testing";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LISTENER_APP_NAME } from "./live/hub.ts";
import { startTestApi, type TestApi } from "./test-support.ts";

const run = hasTestDatabase() ? describe : describe.skip;
const T0 = "2026-12-16T10:00:00.000Z";
const FORMAT = {
  bestOf: 3,
  gamesPerSet: 6,
  tieBreakAt: 6,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "match_tiebreak", points: 10 },
};

interface Sse {
  readonly event: string;
  readonly id: string | null;
  readonly data: string;
}

type App = TestApi["app"];

/** Opens an SSE response and reads it message by message. */
async function openSse(app: App, path: string, headers: Record<string, string> = {}) {
  const res = await app.request(path, { headers });
  const reader = res.body?.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let raw = "";
  const next = async (timeoutMs = 3000): Promise<Sse> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const cut = buffer.indexOf("\n\n");
      if (cut >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        let event = "message";
        let id: string | null = null;
        const data: string[] = [];
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("id:")) id = line.slice(3).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
        }
        if (data.length === 0) continue; // retry:, or a heartbeat comment
        return { event, id, data: data.join("\n") };
      }
      const left = deadline - Date.now();
      if (left <= 0 || !reader) throw new Error(`no SSE message within ${timeoutMs} ms`);
      const chunk = await Promise.race([
        reader.read(),
        new Promise<null>((r) => setTimeout(() => r(null), left)),
      ]);
      if (chunk === null) continue;
      if (chunk.done) throw new Error("stream closed");
      const text = decoder.decode(chunk.value, { stream: true });
      raw += text;
      buffer += text;
    }
  };
  return {
    res,
    next,
    raw: () => raw,
    close: () => reader?.cancel().catch(() => {}),
  };
}

let n = 0;
const uid = (p: string) => `${p}-${++n}`;

async function newMatch(api: TestApi) {
  const players = [uid("lp"), uid("lp"), uid("lp"), uid("lp")];
  for (const p of players) {
    const r = await api.request("PUT", `/api/players/${p}`, {
      displayName: `Name ${p}`,
      isGuest: true,
      createdAt: T0,
      updatedAt: T0,
    });
    expect(r.status).toBe(200);
  }
  const id = uid("lm");
  const r = await api.request("PUT", `/api/matches/${id}`, {
    format: FORMAT,
    pairA: [players[0], players[1]],
    pairB: [players[2], players[3]],
    context: "friendly",
    createdAt: T0,
    updatedAt: T0,
  });
  expect(r.status).toBe(200);
  let clientSeq = 0;
  const push = async (events: Record<string, unknown>[], via = api.request) => {
    const r = await via("POST", `/api/matches/${id}/events`, {
      leaseEpoch: 1,
      events: events.map((event) => ({
        clientSeq: ++clientSeq,
        createdAt: T0,
        event: { id: uid("le"), ...event },
      })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  const start = () =>
    push([
      {
        type: "MatchStarted",
        firstServer: "A1",
        serveOrder: ["A1", "B1", "A2", "B2"],
        startSide: { A: "left" },
      },
    ]);
  const points = (winners: string) =>
    push([...winners].map((w) => ({ type: "PointPlayed", winner: w })));
  const share = async (enabled = true) => {
    const r = await api.request("PUT", `/api/matches/${id}/share`, { enabled });
    expect(r.status).toBe(200);
    return r.body.shareId as string | null;
  };
  return { id, players, push, start, points, share };
}

run("live broadcast (S5)", () => {
  let api: TestApi;
  beforeAll(async () => {
    api = await startTestApi({
      streamSettings: { pageSize: 3, heartbeatMs: 300, endAfterMs: 400 },
    });
  });
  afterAll(async () => {
    await api?.close();
  });

  it("shares, reads the public snapshot, and refuses unknown or revoked links", async () => {
    const m = await newMatch(api);
    expect((await api.request("GET", `/api/matches/${m.id}/share`)).body).toEqual({
      shareId: null,
    });
    const shareId = await m.share();
    expect(shareId).toMatch(/^[\w-]{20,}$/);
    expect(await m.share()).toBe(shareId); // turning it on again keeps the link

    const snap = await api.app.request(`/api/live/${shareId}`);
    expect(snap.status).toBe(200);
    expect(snap.headers.get("x-robots-tag")).toContain("noindex");
    expect(snap.headers.get("cache-control")).toBe("no-store");
    expect(await snap.json()).toMatchObject({ status: "scheduled", lastSeq: 0 });

    expect((await api.app.request("/api/live/not-a-real-share-id")).status).toBe(404);
    expect(await m.share(false)).toBeNull();
    expect((await api.app.request(`/api/live/${shareId}`)).status).toBe(404);
    expect((await api.app.request(`/api/live/${shareId}/stream`)).status).toBe(404);
  });

  it("adds the live pair stats, with shots once a point is tagged (S10 D5, D6)", async () => {
    const m = await newMatch(api);
    const shareId = await m.share();
    const read = async () =>
      (await (await api.app.request(`/api/live/${shareId}`)).json()) as Record<string, unknown>;
    expect(await read()).not.toHaveProperty("stats");
    await m.start();
    const won = uid("pt");
    await m.push([{ type: "PointPlayed", id: won, winner: "A" }]);
    await m.points("AB");
    const live = (await read()).stats;
    expect(live).toEqual({
      pointsWon: { A: 2, B: 1 },
      servicePoints: { A: 3, B: 0 },
      servicePointsWon: { A: 2, B: 0 },
      breakPoints: { A: 0, B: 0 },
      breakPointsWon: { A: 0, B: 0 },
      longestRun: { A: 2, B: 1 },
      shots: null,
    });
    await m.push([
      {
        type: "PointAnnotated",
        id: uid("tag"),
        targetEventId: won,
        outcome: "winner",
        byPlayer: "A2",
      },
    ]);
    const tagged = (await read()).stats as { shots: unknown };
    expect(tagged.shots).toEqual({ winners: { A: 1, B: 0 }, errors: { A: 0, B: 0 } });
    expect(JSON.stringify(tagged)).not.toMatch(/A2|byPlayer/);
  });

  it("adds each ended set's pair-level numbers, and drops them on an undo (S6 D9)", async () => {
    const m = await newMatch(api);
    const shareId = await m.share();
    await m.start();
    await m.points(`${"AAAA".repeat(5)}AAA`); // 6-0 to love: each A game on B's serve is a break
    const setPoint = uid("sp");
    await m.push([{ type: "PointPlayed", id: setPoint, winner: "A" }]);
    const read = async () =>
      (await (await api.app.request(`/api/live/${shareId}`)).json()) as {
        sets: { stats?: unknown }[];
      };
    const ended = await read();
    expect(ended.sets[0]?.stats).toEqual({ pointsWon: { A: 24, B: 0 }, breaks: { A: 3, B: 0 } });
    expect(JSON.stringify(ended)).not.toMatch(/winners|errors|A1|B2/);
    await m.push([{ type: "PointVoided", targetEventId: setPoint }]);
    expect((await read()).sets[0]?.stats).toBeUndefined();
  });

  it("starts a late joiner with one snapshot, then sends each new event in order", async () => {
    const m = await newMatch(api);
    await m.start();
    await m.points("AB");
    const shareId = await m.share();
    const s = await openSse(api.app, `/api/live/${shareId}/stream`);
    expect(s.res.headers.get("content-type")).toContain("text/event-stream");
    expect(s.res.headers.get("x-accel-buffering")).toBe("no");
    const first = await s.next();
    expect(first).toMatchObject({ event: "snapshot", id: "3" });
    expect(JSON.parse(first.data)).toMatchObject({ status: "live", points: { A: "15", B: "15" } });

    await m.points("AA");
    const a = await s.next();
    const b = await s.next();
    expect([a.id, b.id]).toEqual(["4", "5"]);
    expect(JSON.parse(b.data)).toMatchObject({
      seq: 5,
      event: { type: "PointPlayed" },
      snapshot: { points: { A: "40", B: "15" } },
    });
    // Heartbeats keep the connection open.
    await s.next(700).catch(() => {}); // reads (and skips) the heartbeat comments
    expect(s.raw()).toContain(": hb");
    await s.close();
  });

  it("replays exactly the missing events after Last-Event-ID, across pages", async () => {
    const m = await newMatch(api);
    await m.start();
    await m.points("ABABABA"); // seq 2..8; the page size is 3
    const shareId = await m.share();
    const s = await openSse(api.app, `/api/live/${shareId}/stream`, { "last-event-id": "2" });
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push((await s.next()).id ?? "");
    expect(ids).toEqual(["3", "4", "5", "6", "7", "8"]);
    await m.points("B");
    expect((await s.next()).id).toBe("9");
    await s.close();

    // ?after= for clients that can't set the header.
    const q = await openSse(api.app, `/api/live/${shareId}/stream?after=8`);
    expect((await q.next()).id).toBe("9");
    await q.close();
  });

  it("loses nothing when the listener's connection is killed", async () => {
    const m = await newMatch(api);
    await m.start();
    const shareId = await m.share();
    const s = await openSse(api.app, `/api/live/${shareId}/stream`, { "last-event-id": "1" });

    const admin = new pg.Client({ connectionString: api.t.url });
    await admin.connect();
    await admin.query(
      "select pg_terminate_backend(pid) from pg_stat_activity where application_name = $1 and datname = current_database()",
      [LISTENER_APP_NAME],
    );
    await admin.end();
    await m.points("AAB"); // while the listener is down: these notifications are lost

    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await s.next(8000)).id ?? "");
    expect(ids).toEqual(["2", "3", "4"]);
    await m.points("B");
    expect((await s.next()).id).toBe("5");
    await s.close();
  });

  it("delivers events written through one instance to streams on another", async () => {
    const second = await api.secondInstance();
    try {
      const m = await newMatch(api);
      await m.start();
      const shareId = await m.share();
      const s = await openSse(second.app, `/api/live/${shareId}/stream`, { "last-event-id": "1" });
      await m.points("AB");
      expect([(await s.next()).id, (await s.next()).id]).toEqual(["2", "3"]);
      await s.close();
    } finally {
      await second.close();
    }
  });

  it("ends open public streams when sharing is turned off", async () => {
    const m = await newMatch(api);
    const shareId = await m.share();
    const s = await openSse(api.app, `/api/live/${shareId}/stream`);
    expect((await s.next()).event).toBe("snapshot");
    await m.share(false);
    const end = await s.next();
    expect(end.event).toBe("end");
    expect(JSON.parse(end.data)).toEqual({ reason: "revoked" });
  });

  it("closes a finished match's stream after the grace period", async () => {
    const m = await newMatch(api);
    await m.start();
    const shareId = await m.share();
    const s = await openSse(api.app, `/api/live/${shareId}/stream`, { "last-event-id": "1" });
    await m.push([{ type: "MatchEnded", reason: "retired", winner: "A" }]);
    const ended = await s.next();
    expect(JSON.parse(ended.data).snapshot).toMatchObject({ status: "finished", winner: "A" });
    expect((await s.next(2000)).event).toBe("end");
  });

  it("never puts device, user or match ids in public messages", async () => {
    const m = await newMatch(api);
    await m.start();
    const shareId = await m.share();
    const s = await openSse(api.app, `/api/live/${shareId}/stream`, { "last-event-id": "0" });
    await s.next();
    await m.points("A");
    await s.next();
    const text = s.raw();
    expect(text).not.toContain(m.id);
    expect(text).not.toContain("device-1");
    expect(text).not.toMatch(/"(deviceId|userId|ownerId|matchId)"/);
    for (const p of m.players) expect(text).not.toContain(`"${p}"`);
    await s.close();
  });

  it("gives the owner a private stream with lease notices", async () => {
    const m = await newMatch(api);
    await m.start();
    expect((await api.app.request(`/api/matches/${m.id}/stream`)).status).toBe(401);
    const s = await openSse(api.app, `/api/matches/${m.id}/stream`, {
      cookie: api.ownerHeaders().get("cookie") ?? "",
    });
    expect((await s.next()).event).toBe("snapshot");
    const r = await api.request("POST", `/api/matches/${m.id}/lease/takeover`, undefined, {
      device: "device-2",
    });
    expect(r.status).toBe(200);
    const lease = await s.next();
    expect(lease.event).toBe("lease");
    expect(JSON.parse(lease.data)).toEqual({ epoch: 2, deviceId: "device-2" });
    await s.close();
  });
});

run("live stream limits (S5 D7)", () => {
  let api: TestApi;
  beforeAll(async () => {
    api = await startTestApi({ limits: { maxStreams: 3, maxPerClient: 2 } });
  });
  afterAll(async () => {
    await api?.close();
  });

  it("refuses streams above the per-client and per-instance limits with 503", async () => {
    const m = await newMatch(api);
    const shareId = await m.share();
    const path = `/api/live/${shareId}/stream`;
    const ip = (a: string) => ({ "cf-connecting-ip": a });
    const a1 = await openSse(api.app, path, ip("192.0.2.1"));
    const a2 = await openSse(api.app, path, ip("192.0.2.1"));
    const a3 = await api.app.request(path, { headers: ip("192.0.2.1") });
    expect(a3.status).toBe(503);
    expect(a3.headers.get("retry-after")).toBe("10");
    const b1 = await openSse(api.app, path, ip("192.0.2.2"));
    expect(b1.res.status).toBe(200);
    const c1 = await api.app.request(path, { headers: ip("192.0.2.3") });
    expect(c1.status).toBe(503);
    for (const s of [a1, a2, b1]) await s.close();
  });
});
