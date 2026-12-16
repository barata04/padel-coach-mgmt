// S8a on the device: starting fixtures links matches, result-only scores and live matches both
// advance the bracket, a fixture the next round depends on is locked (S8 §3), withdrawals give
// walkovers (D10), and a tournament syncs to a second device (D2).
import { CLUB_STANDARD } from "@padel-coach-mgmt/scoring-engine";
import { createDraw, Tournament } from "@padel-coach-mgmt/tournaments";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeServer } from "@/sync/fake-server";
import { syncOnce } from "@/sync/worker";
import { AppDB } from "./db";
import { addPlayer, endMatch, scorePoint, startMatch, undo } from "./repo";
import {
  createTournament,
  deleteTournament,
  FixtureLocked,
  setFixtureCourt,
  setGroupLots,
  setResult,
  startFixture,
  tournamentContext,
  withdrawEntry,
} from "./tournaments";

let db: AppDB;
let n = 0;
beforeEach(() => {
  n += 1;
  db = new AppDB(`tournament-test-${n}`);
});
afterEach(async () => {
  await db.delete();
});

async function fourPairs() {
  const names = ["Ana", "Bea", "Carla", "Dina", "Eva", "Filipa", "Gil", "Hugo"];
  const ps = await Promise.all(names.map((x) => addPlayer(db, x)));
  const entries = [0, 1, 2, 3].map((i) => ({
    id: `e${i + 1}`,
    players: [ps[2 * i]?.id ?? "", ps[2 * i + 1]?.id ?? ""] as const,
    seed: i + 1,
  }));
  return createTournament(db, {
    name: "Cup",
    matchFormat: CLUB_STANDARD,
    courts: ["1", "2"],
    draw: createDraw({ format: "single_elim", entries }),
  });
}

const tourOf = async (id: string) => {
  const t = await db.tournaments.get(id);
  if (!t?.draw) throw new Error("no draw");
  return new Tournament(t.draw, await tournamentContext(db, id));
};

describe("tournaments on the device (S8a)", () => {
  it("runs a knockout with a result-only semi, a live semi and a live final", async () => {
    const t = await fourPairs();
    const [semi1, semi2] = t.draw?.fixtures.filter((f) => f.round === 1) ?? [];
    const final = t.draw?.fixtures.find((f) => f.round === 2);
    if (!semi1 || !semi2 || !final) throw new Error("fixtures");

    // Result only (D7), then a live match on the other semi.
    await setResult(db, t.id, semi1.id, {
      sets: [
        { A: 6, B: 3 },
        { A: 6, B: 4 },
      ],
      winner: "A",
    });
    await setFixtureCourt(db, t.id, semi2.id, "2");
    const m = await startFixture(db, t.id, semi2.id);
    expect(m).toMatchObject({
      context: "tournament",
      tournamentId: t.id,
      fixtureId: semi2.id,
      court: "2",
    });
    expect((await startFixture(db, t.id, semi2.id)).id).toBe(m.id); // opens the same match
    await expect(startFixture(db, t.id, final.id)).rejects.toThrow();
    expect((await tourOf(t.id)).status(semi2)).toBe("live");

    await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
    await scorePoint(db, m.id, "B");
    await endMatch(db, m.id, "retired", "B");
    let tour = await tourOf(t.id);
    expect(tour.side(final, "A")).toBe("e1");
    expect(tour.side(final, "B")).toBe(tour.side(semi2, "B"));

    // Once the final has a match, the semis are locked.
    const fm = await startFixture(db, t.id, final.id);
    await expect(undo(db, m.id)).rejects.toBeInstanceOf(FixtureLocked);
    await expect(setResult(db, t.id, semi1.id, null)).rejects.toBeInstanceOf(FixtureLocked);

    await startMatch(db, fm.id, { firstServer: "A1", startSideA: "left" });
    await endMatch(db, fm.id, "retired", "A");
    tour = await tourOf(t.id);
    expect(tour.champion()).toBe("e1");
    // The final itself can still change: nothing depends on it.
    expect(await undo(db, fm.id)).toBeNull(); // nothing undoable but no lock either
  });

  it("withdraws a pair, records lots, and deletes an unplayed tournament", async () => {
    const t = await fourPairs();
    await withdrawEntry(db, t.id, "e4");
    const tour = await tourOf(t.id);
    const vsE4 = t.draw?.fixtures.find(
      (f) => tour.side(f, "B") === "e4" || tour.side(f, "A") === "e4",
    );
    expect(vsE4 && tour.outcome(vsE4)?.walkover).toBe(true);
    await setGroupLots(db, t.id, "none", ["e1"]); // no such group: nothing changes
    const after = await db.tournaments.get(t.id);
    expect((after?.updatedAt ?? "") > t.updatedAt).toBe(true);
    await deleteTournament(db, t.id);
    expect(await db.tournaments.get(t.id)).toBeUndefined();
  });

  it("syncs to a second device, with its fixture matches", async () => {
    const server = new FakeServer();
    const t = await fourPairs();
    const semi = t.draw?.fixtures[0];
    if (!semi) throw new Error("fixture");
    const m = await startFixture(db, t.id, semi.id);
    expect(await syncOnce(db, server.api)).toBe("done");
    const writes = server.calls.filter((c) => c.method !== "GET").map((c) => c.path.split("/")[1]);
    expect(writes.indexOf("tournaments")).toBeLessThan(writes.indexOf("matches"));

    const other = new AppDB(`tournament-other-${n}`);
    try {
      expect(await syncOnce(other, server.api)).toBe("done");
      expect(await other.tournaments.get(t.id)).toMatchObject({
        name: "Cup",
        uploadedVersion: t.updatedAt,
      });
      expect(await other.matches.get(m.id)).toMatchObject({
        tournamentId: t.id,
        fixtureId: semi.id,
      });
      // Deleting after upload is a soft delete that syncs.
      await deleteTournament(db, t.id);
      expect((await db.tournaments.get(t.id))?.deletedAt).toEqual(expect.any(String));
      await syncOnce(db, server.api);
      await syncOnce(other, server.api);
      expect((await other.tournaments.get(t.id))?.deletedAt).toEqual(expect.any(String));
    } finally {
      await other.delete();
    }
  });
});
