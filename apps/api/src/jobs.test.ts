// S6 §6 integration tests: the match-summaries job over a real Postgres (ADR-021).
import { pushEvents } from "@padel-coach-mgmt/db";
import { hasTestDatabase } from "@padel-coach-mgmt/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateWithEngine } from "./engine-check.ts";
import { computeSummaries, SUMMARIES_QUEUE } from "./jobs/summaries.ts";
import { startTestApi, type TestApi } from "./test-support.ts";

const run = hasTestDatabase() ? describe : describe.skip;
const T0 = "2026-12-16T10:00:00.000Z";
/** Short sets: four games to love make a set (16 points). */
const FORMAT = {
  bestOf: 3,
  gamesPerSet: 4,
  tieBreakAt: 4,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "match_tiebreak", points: 10 },
};
const SET_A = "A".repeat(16);

let n = 0;
const uid = (p: string) => `${p}-${++n}`;

async function newMatch(api: TestApi) {
  const players = [uid("jp"), uid("jp"), uid("jp"), uid("jp")];
  for (const p of players) {
    await api.request("PUT", `/api/players/${p}`, {
      displayName: `Name ${p}`,
      isGuest: true,
      createdAt: T0,
      updatedAt: T0,
    });
  }
  const id = uid("jm");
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
  const ids: string[] = [];
  const push = async (events: Record<string, unknown>[]) => {
    const body = events.map((event) => {
      const eventId = (event.id as string | undefined) ?? uid("je");
      ids.push(eventId);
      return { clientSeq: ++clientSeq, createdAt: T0, event: { ...event, id: eventId } };
    });
    const r = await api.request("POST", `/api/matches/${id}/events`, {
      leaseEpoch: 1,
      events: body,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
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
  return { id, ids, push, start, points };
}

async function jobsFor(api: TestApi, matchId: string) {
  const r = await api.t.pool.query(
    `select state from pgboss.job where name = $1 and singleton_key = $2`,
    [SUMMARIES_QUEUE, matchId],
  );
  return r.rows.map((x: { state: string }) => x.state);
}

async function rows(api: TestApi, matchId: string) {
  const r = await api.t.pool.query(
    `select scope, set_index, based_on_seq, data from match_summaries where match_id = $1
     order by scope, set_index`,
    [matchId],
  );
  return r.rows;
}

run("match summaries job (S6)", () => {
  describe("enqueueing", () => {
    let api: TestApi;
    beforeAll(async () => {
      api = await startTestApi({ jobs: "enqueue" });
    });
    afterAll(async () => {
      await api?.close();
    });

    it("the migrate step created the pgboss schema and the queue", async () => {
      const r = await api.t.pool.query(`select policy from pgboss.queue where name = $1`, [
        SUMMARIES_QUEUE,
      ]);
      expect(r.rows).toEqual([{ policy: "stately" }]);
    });

    it("a batch ending a set enqueues one job; points inside a set enqueue none", async () => {
      const m = await newMatch(api);
      await m.start();
      await m.points("AAAA AAAA".replace(/ /g, ""));
      expect(await jobsFor(api, m.id)).toEqual([]);
      await m.points("AAAA AAAA".replace(/ /g, ""));
      expect(await jobsFor(api, m.id)).toEqual(["created"]);
      // A burst while one waits gives no second job (stately, singleton key).
      await m.push([{ type: "PointVoided", targetEventId: m.ids.at(-1) }]);
      expect(await jobsFor(api, m.id)).toEqual(["created"]);
    });

    it("a rolled-back batch enqueues nothing", async () => {
      const m = await newMatch(api);
      await m.start();
      await m.points("A".repeat(15));
      const owner = await api.t.pool.query(`select owner_id from matches where id = $1`, [m.id]);
      const before = await api.t.pool.query(
        `select count(*)::int as n from match_events where match_id = $1`,
        [m.id],
      );
      await expect(
        pushEvents(api.t.db, {
          ownerId: owner.rows[0].owner_id,
          matchId: m.id,
          deviceId: "device-1",
          leaseEpoch: 1,
          events: [
            {
              eventId: "x-last",
              clientSeq: 17,
              type: "PointPlayed",
              payload: { type: "PointPlayed", id: "x-last", winner: "A" },
              clientCreatedAt: T0,
            },
          ],
          validate: validateWithEngine,
          afterAccept: async ({ exec }) => {
            await api.jobs?.enqueueSummaries(exec, m.id);
            throw new Error("boom after enqueue");
          },
        }),
      ).rejects.toThrow("boom");
      expect(await jobsFor(api, m.id)).toEqual([]);
      const after = await api.t.pool.query(
        `select count(*)::int as n from match_events where match_id = $1`,
        [m.id],
      );
      expect(after.rows[0].n).toBe(before.rows[0].n);
    });
  });

  describe("the job", () => {
    let api: TestApi;
    beforeAll(async () => {
      api = await startTestApi({ jobs: "enqueue" });
    });
    afterAll(async () => {
      await api?.close();
    });

    it("is idempotent, and an undo across a set end removes that set's summary", async () => {
      const m = await newMatch(api);
      await m.start();
      await m.points(SET_A);
      await computeSummaries(api.t.db, m.id);
      const once = await rows(api, m.id);
      expect(once).toHaveLength(1);
      expect(once[0]).toMatchObject({ scope: "set", set_index: 0, based_on_seq: 17 });
      expect(once[0].data).toMatchObject({ v: 1, score: { A: 4, B: 0 }, points: 16, ended: true });
      await computeSummaries(api.t.db, m.id);
      expect(await rows(api, m.id)).toEqual(once);

      await m.push([{ type: "PointVoided", targetEventId: m.ids.at(-1) }]);
      await computeSummaries(api.t.db, m.id);
      expect(await rows(api, m.id)).toEqual([]);
    });

    it("writes the match row once it's over, and the owner reads them", async () => {
      const m = await newMatch(api);
      await m.start();
      await m.points(SET_A + SET_A);
      await computeSummaries(api.t.db, m.id);
      const r = await api.request("GET", `/api/matches/${m.id}/summaries`);
      expect(r.status).toBe(200);
      expect(
        r.body.items.map((i: { scope: string; setIndex: number | null }) => [i.scope, i.setIndex]),
      ).toEqual([
        ["match", null],
        ["set", 0],
        ["set", 1],
      ]);
      expect(r.body.items[0].data).toMatchObject({ score: { A: 2, B: 0 }, ended: true });
      expect((await api.request("GET", "/api/matches/nope/summaries")).status).toBe(404);
    });
  });

  describe("two instances working the queue", () => {
    let api: TestApi;
    let second: Awaited<ReturnType<TestApi["secondInstance"]>>;
    beforeAll(async () => {
      api = await startTestApi({ jobs: true });
      second = await api.secondInstance();
    });
    afterAll(async () => {
      await second?.close();
      await api?.close();
    });

    it("compute each match's summaries once, without duplicate rows", async () => {
      const matches = await Promise.all([1, 2, 3, 4].map(() => newMatch(api)));
      for (const m of matches) {
        await m.start();
        await m.points(SET_A);
      }
      await expect
        .poll(
          async () => (await Promise.all(matches.map((m) => rows(api, m.id)))).map((r) => r.length),
          {
            timeout: 15_000,
            interval: 200,
          },
        )
        .toEqual([1, 1, 1, 1]);
      const states = (await Promise.all(matches.map((m) => jobsFor(api, m.id)))).flat();
      expect(states.every((s) => s === "completed")).toBe(true);
    });
  });
});
