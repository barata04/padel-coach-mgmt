// Writes the demo data through the repositories, as the owner (S7 §2). Safe to run again.
import {
  type Db,
  ensureOwner,
  pushEvents,
  putSession,
  saveMatch,
  savePlayer,
} from "@padel-coach-mgmt/db";
import { validateWithEngine } from "../engine-check.ts";
import { demoData } from "./demo.ts";

/** The device the demo was "scored" on; it holds the demo matches' leases. */
export const DEMO_DEVICE = "demo-seed";

export interface SeedOptions {
  /** A session token for the load test's scorers, valid for `hours` (S7 B-row). */
  readonly loadTestSession?: { readonly token: string; readonly hours: number };
}

export async function seedDemo(
  db: Db,
  ownerEmail: string,
  now = new Date(),
  opts: SeedOptions = {},
) {
  const ownerId = await ensureOwner(db, ownerEmail);
  if (opts.loadTestSession) {
    const { token, hours } = opts.loadTestSession;
    if (token.length < 32) throw new Error("the load test session token is too short");
    await putSession(db, ownerId, token, new Date(now.getTime() + hours * 3_600_000));
  }
  const demo = demoData(now);
  for (const p of demo.players) {
    if ((await savePlayer(db, ownerId, p)) === "forbidden") throw new Error("player id taken");
  }
  let events = 0;
  for (const { match, events: log } of demo.matches) {
    const saved = await saveMatch(db, ownerId, DEMO_DEVICE, match);
    if (saved.kind === "unknown_players" || saved.kind === "not_found") {
      throw new Error(`demo match not saved: ${saved.kind}`);
    }
    if (log.length === 0) continue;
    const out = await pushEvents(db, {
      ownerId,
      matchId: match.id,
      deviceId: DEMO_DEVICE,
      leaseEpoch: 1,
      events: log,
      validate: validateWithEngine,
    });
    if (out.kind !== "done" || out.results.some((r) => r.status !== "accepted")) {
      throw new Error(`demo events not accepted: ${out.kind}`);
    }
    events += log.length;
  }
  return { players: demo.players.length, matches: demo.matches.length, events };
}
