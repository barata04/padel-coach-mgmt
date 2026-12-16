// S8a: tournaments sync last-write-wins, pull by cursor, share with their matches, and give the
// public page what it needs.
import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { user } from "../schema/auth.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/index.ts";
import { saveMatch } from "./matches.ts";
import { savePlayer } from "./players.ts";
import {
  findSharedTournament,
  getTournamentShare,
  saveTournament,
  setTournamentShare,
  type TournamentInput,
  tournamentOfMatch,
  tournamentsChangedSince,
} from "./tournaments.ts";

const FORMAT: MatchFormat = {
  bestOf: 3,
  gamesPerSet: 6,
  tieBreakAt: 6,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "match_tiebreak", points: 10 },
};
const T0 = "2026-12-16T10:00:00.000Z";
const T1 = "2026-12-16T11:00:00.000Z";

let t: TestDatabase;
const run = hasTestDatabase() ? describe : describe.skip;

run("tournaments against Postgres", () => {
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.drop();
  });

  async function setup(prefix: string) {
    const ownerId = `${prefix}-owner`;
    await t.db.insert(user).values({ id: ownerId, name: "O", email: `${prefix}@example.test` });
    const ids = [1, 2, 3, 4].map((i) => `${prefix}-p${i}`) as [string, string, string, string];
    for (const id of ids) {
      await savePlayer(t.db, ownerId, {
        id,
        displayName: `Name ${id.slice(-1)}`,
        isGuest: true,
        createdAt: T0,
        updatedAt: T0,
      });
    }
    const tour: TournamentInput = {
      id: `${prefix}-t`,
      name: "Club cup",
      format: "single_elim",
      matchFormat: FORMAT,
      courts: ["1"],
      status: "running",
      draw: {
        entries: [
          { id: "e1", players: [ids[0], ids[1]], seed: 1 },
          { id: "e2", players: [ids[2], ids[3]], seed: 2 },
        ],
      },
      createdAt: T0,
      updatedAt: T0,
    };
    return { ownerId, ids, tour };
  }

  it("saves last-write-wins, refuses other owners and pulls by cursor", async () => {
    const { ownerId, tour } = await setup("tw");
    expect(await saveTournament(t.db, ownerId, tour)).toBe("applied");
    expect(await saveTournament(t.db, ownerId, { ...tour, name: "Old" })).toBe("stale");
    expect(await saveTournament(t.db, ownerId, { ...tour, name: "New", updatedAt: T1 })).toBe(
      "applied",
    );
    const other = await setup("tx");
    expect(
      await saveTournament(t.db, other.ownerId, { ...tour, updatedAt: "2026-12-17T00:00:00Z" }),
    ).toBe("forbidden");
    // Rows show once every older transaction has ended; other test files' databases run in
    // parallel, so poll like a client's next pass would (as in pull.test.ts).
    await expect
      .poll(async () => (await tournamentsChangedSince(t.db, ownerId, null)).items.length, {
        timeout: 5000,
      })
      .toBe(1);
    const page = await tournamentsChangedSince(t.db, ownerId, null);
    expect(page.items[0]).toMatchObject({
      name: "New",
      courts: ["1"],
      startsOn: null,
      deletedAt: null,
    });
    expect((await tournamentsChangedSince(t.db, ownerId, page.cursor)).items).toHaveLength(0);
  });

  it("shares with its matches, and reads back the public view", async () => {
    const { ownerId, ids, tour } = await setup("ts");
    await saveTournament(t.db, ownerId, tour);
    const m = {
      id: "ts-m1",
      format: FORMAT,
      players: ids,
      context: "tournament",
      tournamentId: tour.id,
      fixtureId: "ko-r1-1",
      createdAt: T0,
      updatedAt: T0,
    };
    await saveMatch(t.db, ownerId, "dev", m);
    expect(await tournamentOfMatch(t.db, m.id)).toBe(tour.id);
    expect(await getTournamentShare(t.db, ownerId, tour.id)).toEqual({ kind: "ok", shareId: null });
    expect(await getTournamentShare(t.db, "nobody", tour.id)).toEqual({ kind: "not_found" });

    const on = await setTournamentShare(t.db, ownerId, tour.id, true);
    if (on.kind !== "ok" || !on.shareId) throw new Error("not shared");
    expect(await setTournamentShare(t.db, ownerId, tour.id, true)).toEqual(on);
    const view = await findSharedTournament(t.db, on.shareId);
    expect(view?.name).toBe("Club cup");
    expect(view?.playerNames.get(ids[0])).toBe("Name 1");
    expect(view?.matches).toEqual([
      expect.objectContaining({ fixtureId: "ko-r1-1", shareId: expect.any(String), events: [] }),
    ]);

    // A match created while shared gets its own link.
    await saveMatch(t.db, ownerId, "dev", { ...m, id: "ts-m2", fixtureId: "x" });
    const again = await findSharedTournament(t.db, on.shareId);
    expect(again?.matches.find((x) => x.matchId === "ts-m2")?.shareId).toEqual(expect.any(String));

    expect(await setTournamentShare(t.db, ownerId, tour.id, false)).toEqual({
      kind: "ok",
      shareId: null,
    });
    expect(await findSharedTournament(t.db, on.shareId)).toBeNull();
    expect(await setTournamentShare(t.db, "nobody", tour.id, true)).toEqual({ kind: "not_found" });
  });
});
