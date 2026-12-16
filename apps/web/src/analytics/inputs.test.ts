// S9b: the worker's inputs come from the store; rejected events and deleted matches stay out,
// and merge aliases resolve (S9 D11).
import { CLUB_STANDARD } from "@padel-coach-mgmt/scoring-engine";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppDB } from "@/db/db";
import {
  addPlayer,
  createMatch,
  deleteMatch,
  mergePlayer,
  scorePoint,
  startMatch,
} from "@/db/repo";
import { computeFacts } from "./career.worker";
import { aliasesOf, careerInputs } from "./inputs";

let db: AppDB;
let n = 0;
beforeEach(() => {
  n += 1;
  db = new AppDB(`inputs-${n}`);
});
afterEach(async () => {
  await db.delete();
});

describe("career inputs", () => {
  it("replays each started match once, resolving merged players", async () => {
    const ps = await Promise.all(
      ["Ana", "Bea", "Carla", "Dina", "Gus"].map((x) => addPlayer(db, x)),
    );
    const [a, b, c, d, g] = ps.map((p) => p?.id ?? "") as [string, string, string, string, string];
    const m = await createMatch(db, {
      format: CLUB_STANDARD,
      pairA: [g, b],
      pairB: [c, d],
      context: "friendly",
    });
    await startMatch(db, m.id, { firstServer: "A1", startSideA: "left" });
    await scorePoint(db, m.id, "A");
    // Never started, and started then deleted: both left out.
    await createMatch(db, {
      format: CLUB_STANDARD,
      pairA: [a, b],
      pairB: [c, d],
      context: "friendly",
    });
    const gone = await createMatch(db, {
      format: CLUB_STANDARD,
      pairA: [a, b],
      pairB: [c, d],
      context: "friendly",
    });
    await db.matches.update(gone.id, { deletedAt: new Date().toISOString() });
    await mergePlayer(db, g, a);

    const inputs = careerInputs(await db.matches.toArray(), await db.events.toArray());
    expect(inputs.map((x) => x.id)).toEqual([m.id]);
    const facts = computeFacts({ matches: inputs, aliases: aliasesOf(await db.players.toArray()) });
    expect(facts[0]?.sides.A.players).toEqual([a, b]);
    expect(facts[0]?.sides.A.pointsWon).toBe(1);
  });
});
