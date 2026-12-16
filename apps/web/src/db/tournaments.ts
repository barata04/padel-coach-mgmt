// Tournaments on the device (S8a). The draw is one document, edited offline and synced last-
// write-wins (S8 D2). Results are never stored here, except result-only scores (S8 D7): each
// fixture's outcome is derived from its match's events (ADR-001).
import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import {
  type Context,
  type Draw,
  drawNextRound,
  type MatchOutcome,
  outcomeFromSets,
  type ResultOnly,
  Tournament,
} from "@padel-coach-mgmt/tournaments";
import { newId } from "@/domain/ids";
import { replayStored } from "@/domain/match";
import type { AppDB, LocalMatch, LocalTournament } from "./db";

/** A walkover counts as this score for the winner (S8 D10). */
export const WALKOVER_SETS = [
  { A: 6, B: 0 },
  { A: 6, B: 0 },
] as const;

/** The fixture's result can't change: a later fixture already depends on it (S8 §3). */
export class FixtureLocked extends Error {
  constructor(readonly fixtureId: string) {
    super(`Fixture ${fixtureId} is locked by the next round`);
    this.name = "FixtureLocked";
  }
}

const nowIso = () => new Date().toISOString();
const later = (previous: string) =>
  new Date(Math.max(Date.now(), new Date(previous).getTime() + 1)).toISOString();

export interface NewTournament {
  readonly name: string;
  readonly matchFormat: MatchFormat;
  readonly venue?: string;
  readonly startsOn?: string;
  readonly courts: readonly string[];
  readonly draw: Draw;
}

export async function createTournament(db: AppDB, input: NewTournament): Promise<LocalTournament> {
  const at = nowIso();
  const t: LocalTournament = {
    id: newId(),
    name: input.name.trim(),
    format: input.draw.format,
    matchFormat: input.matchFormat,
    ...(input.venue?.trim() ? { venue: input.venue.trim() } : {}),
    ...(input.startsOn ? { startsOn: input.startsOn } : {}),
    courts: [...input.courts],
    status: "running",
    draw: input.draw,
    createdAt: at,
    updatedAt: at,
  };
  await db.tournaments.add(t);
  return t;
}

/** Applies a change to a tournament's draw as a new version. */
async function editDraw(db: AppDB, id: string, change: (d: Draw) => Draw): Promise<void> {
  await db.transaction("rw", db.tournaments, async () => {
    const t = await db.tournaments.get(id);
    if (!t?.draw) return;
    await db.tournaments.update(id, { draw: change(t.draw), updatedAt: later(t.updatedAt) });
  });
}

export async function deleteTournament(db: AppDB, id: string): Promise<void> {
  await db.transaction("rw", db.tournaments, async () => {
    const t = await db.tournaments.get(id);
    if (!t) return;
    if (!t.uploadedVersion) await db.tournaments.delete(id);
    else await db.tournaments.update(id, { deletedAt: nowIso(), updatedAt: later(t.updatedAt) });
  });
}

/** The tournament's matches on this device, by fixture id (the newest per fixture). */
export async function fixtureMatches(db: AppDB, tournamentId: string) {
  const all = await db.matches
    .filter((m) => m.tournamentId === tournamentId && !m.deletedAt)
    .toArray();
  const byFixture = new Map<string, LocalMatch>();
  for (const m of all.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (m.fixtureId) byFixture.set(m.fixtureId, m);
  }
  return byFixture;
}

/** How each fixture's match stands: its outcome once finished, else "live" (S8 D7). */
export async function tournamentContext(db: AppDB, tournamentId: string): Promise<Context> {
  const matches = new Map<string, MatchOutcome>();
  for (const [fixtureId, m] of await fixtureMatches(db, tournamentId)) {
    const events = await db.events.where("matchId").equals(m.id).sortBy("seq");
    const { state } = replayStored(m, events);
    matches.set(
      fixtureId,
      state.status !== "finished"
        ? "live"
        : state.format.race
          ? outcomeFromSets(state.sets, state.winner, true)
          : state.winner
            ? outcomeFromSets(state.sets, state.winner)
            : "live",
    );
  }
  return { matches, walkoverSets: WALKOVER_SETS };
}

export async function fixtureCanChange(db: AppDB, t: LocalTournament, fixtureId: string) {
  if (!t.draw) return true;
  return new Tournament(t.draw, await tournamentContext(db, t.id)).canChange(fixtureId);
}

/**
 * Starts a fixture: creates its match with the two entries' pairs, the tournament's format and
 * the fixture's court. A fixture that already has a match opens that one.
 */
export async function startFixture(
  db: AppDB,
  tournamentId: string,
  fixtureId: string,
): Promise<LocalMatch> {
  return db.transaction("rw", [db.tournaments, db.matches, db.events], async () => {
    const existing = (await fixtureMatches(db, tournamentId)).get(fixtureId);
    if (existing) return existing;
    const t = await db.tournaments.get(tournamentId);
    const f = t?.draw?.fixtures.find((x) => x.id === fixtureId);
    if (!t?.draw || !f) throw new Error(`No fixture ${fixtureId}`);
    const tour = new Tournament(t.draw, await tournamentContext(db, tournamentId));
    // An entry's pair, or an Americano's or Mexicano's pair for this round (S8b).
    const a = tour.players(f, "A");
    const b = tour.players(f, "B");
    if (!a || !b) throw new Error("Both sides must be known to start a fixture");
    const at = nowIso();
    const m: LocalMatch = {
      id: newId(),
      format: t.matchFormat,
      pairA: [...a],
      pairB: [...b],
      context: "tournament",
      ...(t.venue ? { venue: t.venue } : {}),
      ...(f.court ? { court: f.court } : {}),
      ...(f.time ? { scheduledAt: f.time } : {}),
      tournamentId,
      fixtureId,
      createdAt: at,
      updatedAt: at,
    };
    await db.matches.add(m);
    return m;
  });
}

/** Records or clears a result-only score (S8 D7). Refused once the next round depends on it. */
export async function setResult(
  db: AppDB,
  tournamentId: string,
  fixtureId: string,
  result: ResultOnly | null,
): Promise<void> {
  const t = await db.tournaments.get(tournamentId);
  if (!t) return;
  if (!(await fixtureCanChange(db, t, fixtureId))) throw new FixtureLocked(fixtureId);
  await editDraw(db, tournamentId, (d) => ({
    ...d,
    fixtures: d.fixtures.map((f) => {
      if (f.id !== fixtureId) return f;
      const { result: _r, ...rest } = f;
      return result ? { ...rest, result } : rest;
    }),
  }));
}

export async function setFixtureCourt(
  db: AppDB,
  tournamentId: string,
  fixtureId: string,
  court: string,
): Promise<void> {
  await editDraw(db, tournamentId, (d) => ({
    ...d,
    fixtures: d.fixtures.map((f) => {
      if (f.id !== fixtureId) return f;
      const { court: _c, ...rest } = f;
      return court ? { ...rest, court } : rest;
    }),
  }));
}

/** A fixture's planned start (S8 D6: set by hand); an empty value clears it. */
export async function setFixtureTime(
  db: AppDB,
  tournamentId: string,
  fixtureId: string,
  time: string,
): Promise<void> {
  await editDraw(db, tournamentId, (d) => ({
    ...d,
    fixtures: d.fixtures.map((f) => {
      if (f.id !== fixtureId) return f;
      const { time: _t, ...rest } = f;
      return time ? { ...rest, time } : rest;
    }),
  }));
}

/** Draws Mexicano's next round from the leaderboard (S8 D13), once the last is complete. */
export async function drawNextMexicanoRound(db: AppDB, tournamentId: string): Promise<void> {
  const ctx = await tournamentContext(db, tournamentId);
  await editDraw(db, tournamentId, (d) => {
    const tour = new Tournament(d, ctx);
    return drawNextRound(d, (f) => tour.outcome(f));
  });
}

/** Withdraws an entry: its remaining fixtures become walkovers (S8 D10). */
export async function withdrawEntry(db: AppDB, tournamentId: string, entryId: string) {
  await editDraw(db, tournamentId, (d) => ({
    ...d,
    entries: d.entries.map((e) => (e.id === entryId ? { ...e, withdrawn: true } : e)),
  }));
}

/** The owner's draw by lot for a tie that nothing else breaks (S8 D4), best first. */
export async function setGroupLots(
  db: AppDB,
  tournamentId: string,
  groupId: string,
  lots: readonly string[],
) {
  await editDraw(db, tournamentId, (d) => ({
    ...d,
    groups: d.groups.map((g) => (g.id === groupId ? { ...g, lots: [...lots] } : g)),
  }));
}
