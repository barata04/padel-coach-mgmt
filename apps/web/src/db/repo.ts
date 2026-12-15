// All reads and writes of the local database. Every event is checked by the scoring engine
// before it is appended, so a stored log always replays (S2 §5.4).
import {
  MATCH_EXPORT_KIND,
  MatchExportV1,
  type MatchRecord,
  type Player,
} from "@padel-coach-mgmt/contracts";
import {
  apply,
  type EngineError,
  type MatchEndReason,
  type MatchEvent,
  type Milestone,
  type PlayerRef,
  type PointDetail,
  replay,
  type Side,
  type Team,
} from "@padel-coach-mgmt/scoring-engine";
import { newId } from "@/domain/ids";
import { initialServeOrder, latestUndoable, replayStored, statusOf } from "@/domain/match";
import type { AppDB } from "./db";

/** The engine refused an event; nothing was written. */
export class EngineRejected extends Error {
  constructor(readonly error: EngineError) {
    super(error.message);
    this.name = "EngineRejected";
  }
}

const nowIso = () => new Date().toISOString();

// ---------- device ----------

export async function deviceId(db: AppDB): Promise<string> {
  return db.transaction("rw", db.meta, async () => {
    const row = await db.meta.get("deviceId");
    if (row) return row.value;
    const value = newId();
    await db.meta.put({ key: "deviceId", value });
    return value;
  });
}

// ---------- players ----------

export async function addPlayer(db: AppDB, displayName: string, isGuest = false): Promise<Player> {
  const player: Player = {
    id: newId(),
    displayName: displayName.trim(),
    isGuest,
    createdAt: nowIso(),
  };
  await db.players.add(player);
  return player;
}

export async function renamePlayer(db: AppDB, id: string, displayName: string): Promise<void> {
  await db.players.update(id, { displayName: displayName.trim() });
}

// ---------- matches ----------

export type MatchInput = Omit<MatchRecord, "id" | "createdAt" | "updatedAt">;

export async function createMatch(db: AppDB, input: MatchInput): Promise<MatchRecord> {
  const at = nowIso();
  const match: MatchRecord = { ...input, id: newId(), createdAt: at, updatedAt: at };
  await db.matches.add(match);
  return match;
}

const eventsOf = (db: AppDB, matchId: string) =>
  db.events.where("matchId").equals(matchId).sortBy("seq");

/** A scheduled match (no events yet) can be edited; a started one is locked (S2 D6). */
export async function updateMatch(db: AppDB, id: string, input: MatchInput): Promise<void> {
  await db.transaction("rw", db.matches, db.events, async () => {
    if ((await db.events.where("matchId").equals(id).count()) > 0) {
      throw new Error("A started match can't be edited");
    }
    await db.matches.update(id, { ...input, updatedAt: nowIso() });
  });
}

/** Scheduled and finished matches can be deleted; a live one can't. */
export async function deleteMatch(db: AppDB, id: string): Promise<void> {
  await db.transaction("rw", db.matches, db.events, async () => {
    const match = await db.matches.get(id);
    if (!match) return;
    const events = await eventsOf(db, id);
    if (statusOf(events, replayStored(match, events).state) === "live") {
      throw new Error("A live match can't be deleted");
    }
    await db.events.where("matchId").equals(id).delete();
    await db.matches.delete(id);
  });
}

// ---------- the event log ----------

export interface Appended {
  readonly event: MatchEvent;
  readonly milestones: readonly Milestone[];
}

/** Appends one event after the engine has accepted it, in one transaction. */
export async function append(db: AppDB, matchId: string, event: MatchEvent): Promise<Appended> {
  const device = await deviceId(db);
  return db.transaction("rw", db.matches, db.events, async () => {
    const match = await db.matches.get(matchId);
    if (!match) throw new Error(`No match ${matchId}`);
    const events = await eventsOf(db, matchId);
    const r = apply(replayStored(match, events).state, event);
    if (!r.ok) throw new EngineRejected(r.error);
    await db.events.add({
      matchId,
      seq: (events.at(-1)?.seq ?? 0) + 1,
      createdAt: nowIso(),
      deviceId: device,
      event,
    });
    return { event, milestones: r.milestones };
  });
}

export function startMatch(
  db: AppDB,
  matchId: string,
  start: { firstServer: PlayerRef; startSideA: Side },
): Promise<Appended> {
  return append(db, matchId, {
    type: "MatchStarted",
    id: newId(),
    firstServer: start.firstServer,
    serveOrder: initialServeOrder(start.firstServer),
    startSide: { A: start.startSideA },
  });
}

export function scorePoint(
  db: AppDB,
  matchId: string,
  winner: Team,
  detail?: PointDetail,
): Promise<Appended> {
  return append(db, matchId, {
    type: "PointPlayed",
    id: newId(),
    winner,
    ...(detail ? { detail } : {}),
  });
}

export function chooseServer(db: AppDB, matchId: string, player: PlayerRef): Promise<Appended> {
  return append(db, matchId, { type: "ServerChosen", id: newId(), player });
}

export function correctSides(db: AppDB, matchId: string, sideA: Side): Promise<Appended> {
  return append(db, matchId, { type: "SidesCorrected", id: newId(), sides: { A: sideA } });
}

export function endMatch(
  db: AppDB,
  matchId: string,
  reason: MatchEndReason,
  winner?: Team,
): Promise<Appended> {
  return append(db, matchId, {
    type: "MatchEnded",
    id: newId(),
    reason,
    ...(winner ? { winner } : {}),
  });
}

/**
 * Undo: voids the latest effective point or correction (S1 §4.7, decision 14).
 * Returns the cancelled event, or `null` if there is nothing to undo.
 */
export async function undo(db: AppDB, matchId: string): Promise<MatchEvent | null> {
  const match = await db.matches.get(matchId);
  if (!match) return null;
  const target = latestUndoable(replayStored(match, await eventsOf(db, matchId)).state);
  if (!target) return null;
  await append(db, matchId, { type: "PointVoided", id: newId(), targetEventId: target.id });
  return target;
}

// ---------- export / import (S2 D7) ----------

export async function exportMatch(db: AppDB, matchId: string): Promise<MatchExportV1> {
  return db.transaction("r", db.matches, db.events, db.players, async () => {
    const match = await db.matches.get(matchId);
    if (!match) throw new Error(`No match ${matchId}`);
    const ids = [...match.pairA, ...match.pairB];
    const players = (await db.players.bulkGet(ids)).filter((p): p is Player => !!p);
    return {
      kind: MATCH_EXPORT_KIND,
      version: 1,
      exportedAt: nowIso(),
      match,
      players,
      events: await eventsOf(db, matchId),
    };
  });
}

export type ImportResult =
  | { readonly ok: true; readonly matchId: string; readonly asCopy: boolean }
  | { readonly ok: false; readonly reason: "invalid_file" | "log_does_not_replay" };

/**
 * Imports an export file. A match whose id (or any event id) already exists is imported as a
 * copy with new ids. Players are matched by id and added when missing.
 */
export async function importMatch(db: AppDB, data: unknown): Promise<ImportResult> {
  const parsed = MatchExportV1.safeParse(data);
  if (!parsed.success) return { ok: false, reason: "invalid_file" };
  const file = parsed.data;
  if (
    !replay(
      file.match.format,
      file.events.map((e) => e.event),
    ).ok
  ) {
    return { ok: false, reason: "log_does_not_replay" };
  }

  return db.transaction("rw", db.matches, db.events, db.players, async () => {
    const eventIds = file.events.map((e) => e.event.id);
    const clash =
      (await db.matches.get(file.match.id)) !== undefined ||
      (await db.events.where("event.id").anyOf(eventIds).count()) > 0;

    let match = file.match;
    let events = file.events;
    if (clash) {
      const idMap = new Map(eventIds.map((id) => [id, newId()]));
      const mapId = (id: string) => idMap.get(id) ?? id;
      match = { ...file.match, id: newId(), updatedAt: nowIso() };
      events = file.events.map((e) => ({
        ...e,
        matchId: match.id,
        event:
          e.event.type === "PointVoided"
            ? { ...e.event, id: mapId(e.event.id), targetEventId: mapId(e.event.targetEventId) }
            : { ...e.event, id: mapId(e.event.id) },
      }));
    }

    const existing = new Set(
      (await db.players.bulkGet(file.players.map((p) => p.id))).flatMap((p) => (p ? [p.id] : [])),
    );
    await db.players.bulkAdd(file.players.filter((p) => !existing.has(p.id)));
    await db.matches.add(match);
    await db.events.bulkAdd(events);
    return { ok: true, matchId: match.id, asCopy: clash };
  });
}
