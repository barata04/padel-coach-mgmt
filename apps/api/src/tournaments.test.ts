// S8a integration tests: tournaments sync like players, their fixtures' matches link back, and
// the public page and stream show the draw with names and live scores (S8 D9).
import { hasTestDatabase } from "@padel-coach-mgmt/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApi, type TestApi } from "./test-support.ts";

const run = hasTestDatabase() ? describe : describe.skip;
const T0 = "2026-12-16T10:00:00.000Z";
const T1 = "2026-12-16T11:00:00.000Z";
const FORMAT = {
  bestOf: 3,
  gamesPerSet: 6,
  tieBreakAt: 6,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "match_tiebreak", points: 10 },
};

/** Reads `event: tournament` messages from an SSE response. */
function sseReader(res: Response) {
  const reader = res.body?.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return async (timeoutMs = 4000): Promise<{ event: string; data: string }> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const cut = buffer.indexOf("\n\n");
      if (cut >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const event = /^event: ?(.*)$/m.exec(block)?.[1] ?? "message";
        const data = /^data: ?(.*)$/m.exec(block)?.[1];
        if (data !== undefined) return { event, data };
        continue;
      }
      const left = deadline - Date.now();
      if (left <= 0 || !reader) throw new Error("no SSE message in time");
      const chunk = await Promise.race([
        reader.read(),
        new Promise<null>((r) => setTimeout(() => r(null), left)),
      ]);
      if (chunk === null) continue;
      if (chunk.done) throw new Error("stream closed");
      buffer += decoder.decode(chunk.value, { stream: true });
    }
  };
}

run("tournaments (S8a)", () => {
  let api: TestApi;
  beforeAll(async () => {
    api = await startTestApi({ tournamentStream: { heartbeatMs: 300, debounceMs: 50 } });
  });
  afterAll(async () => {
    await api?.close();
  });

  const players = ["tp1", "tp2", "tp3", "tp4"];
  const tournament = (over: Record<string, unknown> = {}) => ({
    name: "Club cup",
    format: "single_elim",
    matchFormat: FORMAT,
    courts: ["Court 1"],
    status: "running",
    draw: {
      format: "single_elim",
      entries: [
        { id: "e1", players: ["tp1", "tp2"], seed: 1 },
        { id: "e2", players: ["tp3", "tp4"], seed: 2 },
      ],
      groups: [],
      fixtures: [
        {
          id: "ko-r1-1",
          stage: "knockout",
          round: 1,
          slot: 0,
          a: { kind: "entry", entryId: "e1" },
          b: { kind: "entry", entryId: "e2" },
        },
      ],
      qualifiersPerGroup: 0,
      bestOfNext: 0,
      tieBreaks: ["won", "head_to_head", "set_diff", "game_diff", "games_won", "lot"],
    },
    createdAt: T0,
    updatedAt: T0,
    ...over,
  });

  it("syncs last-write-wins, pulls, refuses bad drafts, and shows a public page", async () => {
    for (const p of players) {
      const r = await api.request("PUT", `/api/players/${p}`, {
        displayName: `Name ${p.slice(-1)}`,
        isGuest: true,
        createdAt: T0,
        updatedAt: T0,
      });
      expect(r.status).toBe(200);
    }
    expect((await api.request("PUT", "/api/tournaments/t1", tournament())).body).toEqual({
      result: "applied",
    });
    expect((await api.request("PUT", "/api/tournaments/t1", tournament())).body).toEqual({
      result: "stale",
    });
    const bad = tournament({ draw: { format: "single_elim", entries: [] } });
    expect((await api.request("PUT", "/api/tournaments/t1", bad)).status).toBe(400);
    // Pulls show a row once every older transaction has ended (S3b); other test files run in
    // parallel, so poll like a client's next pass would.
    await expect
      .poll(async () => (await api.request("GET", "/api/tournaments")).body.items, {
        timeout: 5000,
      })
      .toEqual([
        expect.objectContaining({ id: "t1", name: "Club cup", venue: null, startsOn: null }),
      ]);

    // Not shared yet.
    expect((await api.request("GET", "/api/tournaments/t1/share")).body).toEqual({ shareId: null });
    const on = await api.request("PUT", "/api/tournaments/t1/share", { enabled: true });
    const shareId = on.body.shareId as string;
    expect(shareId).toEqual(expect.any(String));
    const view = await api.app.request(`/api/t/${shareId}`);
    expect(view.headers.get("x-robots-tag")).toContain("noindex");
    const body = (await view.json()) as { entries: unknown };
    expect(body.entries).toEqual([
      { id: "e1", name: "Name 1 / Name 2", seed: 1, withdrawn: false },
      { id: "e2", name: "Name 3 / Name 4", seed: 2, withdrawn: false },
    ]);
    expect(JSON.stringify(body)).not.toContain("tp1"); // no player ids in public

    // The stream sends the view, then again when the fixture's match starts and scores.
    const stream = await api.app.request(`/api/t/${shareId}/stream`);
    const next = sseReader(stream);
    expect((await next()).event).toBe("tournament");
    const m = await api.request("PUT", "/api/matches/tm1", {
      format: FORMAT,
      pairA: ["tp1", "tp2"],
      pairB: ["tp3", "tp4"],
      context: "tournament",
      tournamentId: "t1",
      fixtureId: "ko-r1-1",
      createdAt: T0,
      updatedAt: T0,
    });
    expect(m.status).toBe(200);
    await next(); // the new match
    const r = await api.request("POST", "/api/matches/tm1/events", {
      leaseEpoch: 1,
      events: [
        {
          clientSeq: 1,
          createdAt: T0,
          event: {
            id: "tev1",
            type: "MatchStarted",
            firstServer: "A1",
            serveOrder: ["A1", "B1", "A2", "B2"],
            startSide: { A: "left" },
          },
        },
        { clientSeq: 2, createdAt: T0, event: { id: "tev2", type: "PointPlayed", winner: "A" } },
      ],
    });
    expect(r.status).toBe(200);
    let live = JSON.parse((await next()).data);
    while (live.matches["ko-r1-1"]?.points?.A !== "15") {
      live = JSON.parse((await next()).data);
    }
    expect(live.matches["ko-r1-1"]).toMatchObject({
      status: "live",
      winner: null,
      liveShareId: expect.any(String),
      serverTeam: "A", // for the TV court board (S10a)
    });

    // A pulled match carries its fixture.
    await expect
      .poll(
        async () =>
          (await api.request("GET", "/api/matches")).body.items.find(
            (x: { id: string }) => x.id === "tm1",
          ),
        { timeout: 5000 },
      )
      .toMatchObject({ tournamentId: "t1", fixtureId: "ko-r1-1" });

    // Turning sharing off ends the stream and the page.
    await api.request("PUT", "/api/tournaments/t1", tournament({ name: "Renamed", updatedAt: T1 }));
    await api.request("PUT", "/api/tournaments/t1/share", { enabled: false });
    for (;;) {
      const msg = await next();
      if (msg.event === "ended") break;
    }
    expect((await api.app.request(`/api/t/${shareId}`)).status).toBe(404);
    expect((await api.app.request(`/api/t/${shareId}/stream`)).status).toBe(404);
    expect((await api.request("GET", "/api/tournaments/nope/share")).status).toBe(404);
  });

  it("syncs an Americano and shows its players by name, without ids or levels (S8b)", async () => {
    const race = { ...FORMAT, race: { totalPoints: 16, servesPerTurn: 4 } };
    const americano = tournament({
      name: "Friday Americano",
      format: "americano",
      matchFormat: race,
      draw: {
        format: "americano",
        entries: [],
        groups: [],
        fixtures: [
          {
            id: "r1-c1",
            stage: "round",
            round: 1,
            slot: 0,
            a: { kind: "pair", players: ["tp1", "tp4"] },
            b: { kind: "pair", players: ["tp2", "tp3"] },
            result: { sets: [{ A: 8, B: 8 }], winner: null },
          },
        ],
        qualifiersPerGroup: 0,
        bestOfNext: 0,
        tieBreaks: ["won"],
        social: { players: players.map((id) => ({ id, level: 4.5 })), rounds: 3 },
      },
    });
    expect((await api.request("PUT", "/api/tournaments/t2", americano)).body).toEqual({
      result: "applied",
    });
    const on = await api.request("PUT", "/api/tournaments/t2/share", { enabled: true });
    const body = (await (await api.app.request(`/api/t/${on.body.shareId}`)).json()) as {
      players: Record<string, string>;
      draw: { fixtures: { a: unknown }[] };
      matchFormat: unknown;
    };
    expect(body.players).toEqual({ p1: "Name 1", p2: "Name 2", p3: "Name 3", p4: "Name 4" });
    expect(body.draw.fixtures[0]?.a).toEqual({ kind: "pair", players: ["p1", "p4"] });
    expect(body.matchFormat).toEqual(race);
    expect(JSON.stringify(body)).not.toContain("tp1");
    expect(JSON.stringify(body)).not.toContain("level");
  });
});
