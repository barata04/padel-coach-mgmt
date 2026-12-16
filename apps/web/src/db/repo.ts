// All reads and writes of the local database. Every event is checked by the scoring engine
// before it is appended, so a stored log always replays (S2 §5.4).
import {
  type CaptureLevel,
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
  type PointOutcomeKind,
  replay,
  type Side,
  type Team,
} from "@padel-coach-mgmt/scoring-engine";
import { newId } from "@/domain/ids";
import {
  initialServeOrder,
  latestUndoable,
  positionsFromSides,
  replayStored,
  statusOf,
} from "@/domain/match";
import { reportOf } from "@/domain/report";
import type { AppDB, LocalEvent, LocalMatch, LocalPlayer } from "./db";
import { FixtureLocked, fixtureCanChange } from "./tournaments";

/** The engine refused an event; nothing was written. */
/**
 * The match can't be scored on this device: another device holds its lease, or some of its
 * events were rejected and wait for review (ADR-004, S3 D5).
 */
export class MatchReadOnly extends Error {
  constructor(readonly matchId: string) {
    super(`Match ${matchId} is read-only on this device`);
    this.name = "MatchReadOnly";
  }
}

/** Whether new events can be recorded for this match on this device. */
export function isScoredHere(match: LocalMatch, events: readonly LocalEvent[]) {
  return !match.leaseLost && !events.some((e) => e.sync === "rejected");
}

export class EngineRejected extends Error {
  constructor(readonly error: EngineError) {
    super(error.message);
    this.name = "EngineRejected";
  }
}

const nowIso = () => new Date().toISOString();

/**
 * The next `updatedAt` for an edited record: now, but always later than the previous one, so
 * an edit made in the same millisecond as an upload is still seen as unsynced (S3 D8).
 */
export function nextVersion(previous: string, now = new Date()): string {
  const after = new Date(previous).getTime() + 1;
  return new Date(Math.max(now.getTime(), after)).toISOString();
}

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

export async function addPlayer(
  db: AppDB,
  displayName: string,
  isGuest = false,
): Promise<LocalPlayer> {
  const at = nowIso();
  const player: LocalPlayer = {
    id: newId(),
    displayName: displayName.trim(),
    isGuest,
    createdAt: at,
    updatedAt: at,
  };
  await db.players.add(player);
  return player;
}

/** What the player form edits: the name, the guest flag and the optional profile (S3c D2). */
export type PlayerDetails = Pick<
  LocalPlayer,
  "displayName" | "isGuest" | "fullName" | "level" | "preferredSide" | "dominantHand" | "club"
>;

/** Drops empty profile fields, so "not set" is always a missing key. */
function cleanDetails(d: PlayerDetails): PlayerDetails {
  const text = (s: string | undefined) => (s?.trim() ? s.trim() : undefined);
  return {
    displayName: d.displayName.trim(),
    isGuest: d.isGuest,
    ...(text(d.fullName) ? { fullName: text(d.fullName) } : {}),
    ...(d.level !== undefined ? { level: d.level } : {}),
    ...(d.preferredSide ? { preferredSide: d.preferredSide } : {}),
    ...(d.dominantHand ? { dominantHand: d.dominantHand } : {}),
    ...(text(d.club) ? { club: text(d.club) } : {}),
  };
}

export async function createPlayer(db: AppDB, details: PlayerDetails): Promise<LocalPlayer> {
  const at = nowIso();
  const player: LocalPlayer = {
    id: newId(),
    ...cleanDetails(details),
    createdAt: at,
    updatedAt: at,
  };
  await db.players.add(player);
  return player;
}

/**
 * Merges a player into another (S9 D11): an alias that every derived view resolves. Matches and
 * events keep the original id, so unmerging restores everything. Syncs like any player edit.
 */
export async function mergePlayer(db: AppDB, id: string, into: string | null): Promise<void> {
  if (id === into) return;
  await db.transaction("rw", db.players, async () => {
    const p = await db.players.get(id);
    if (!p) return;
    const { mergedInto: _m, ...rest } = p;
    await db.players.put({
      ...rest,
      ...(into ? { mergedInto: into } : {}),
      updatedAt: nextVersion(p.updatedAt),
    });
  });
}

/** Replaces a player's name, guest flag and profile; a field left empty is cleared. */
export async function updatePlayer(db: AppDB, id: string, details: PlayerDetails): Promise<void> {
  await db.transaction("rw", db.players, async () => {
    const p = await db.players.get(id);
    if (!p) return;
    const { fullName, level, preferredSide, dominantHand, club, ...rest } = p;
    await db.players.put({
      ...rest,
      ...cleanDetails(details),
      updatedAt: nextVersion(p.updatedAt),
    });
  });
}

export async function renamePlayer(db: AppDB, id: string, displayName: string): Promise<void> {
  await db.transaction("rw", db.players, async () => {
    const p = await db.players.get(id);
    if (!p) return;
    await db.players.update(id, {
      displayName: displayName.trim(),
      updatedAt: nextVersion(p.updatedAt),
    });
  });
}

// ---------- matches ----------

export type MatchInput = Omit<MatchRecord, "id" | "createdAt" | "updatedAt">;

export async function createMatch(db: AppDB, input: MatchInput): Promise<LocalMatch> {
  const at = nowIso();
  const match: LocalMatch = { ...input, id: newId(), createdAt: at, updatedAt: at };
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
    const m = await db.matches.get(id);
    if (!m) return;
    await db.matches.update(id, { ...input, updatedAt: nextVersion(m.updatedAt) });
  });
}

/** L1 or L2 capture (S6 D2): a UI choice, so it can change at any time, also mid-match. */
export async function setCaptureLevel(db: AppDB, id: string, level: CaptureLevel): Promise<void> {
  await db.transaction("rw", db.matches, async () => {
    const m = await db.matches.get(id);
    if (!m || (m.captureLevel ?? "L1") === level) return;
    await db.matches.update(id, { captureLevel: level, updatedAt: nextVersion(m.updatedAt) });
  });
}

/**
 * Scheduled and finished matches can be deleted; a live one can't. A match the server has seen
 * is soft-deleted, so the delete syncs (S3 D8); one it never saw is removed outright.
 */
export async function deleteMatch(db: AppDB, id: string): Promise<void> {
  await db.transaction("rw", db.matches, db.events, async () => {
    const match = await db.matches.get(id);
    if (!match) return;
    const events = await eventsOf(db, id);
    if (statusOf(events, replayStored(match, events).state) === "live") {
      throw new Error("A live match can't be deleted");
    }
    if (match.uploadedVersion) {
      const at = nextVersion(match.updatedAt);
      await db.matches.update(id, { deletedAt: at, updatedAt: at });
      return;
    }
    await db.events.where("matchId").equals(id).delete();
    await db.matches.delete(id);
  });
}

// ---------- the event log ----------

/**
 * Deletes a match's rejected events from this device, once the owner has reviewed them (S3 D5).
 * The one exception to the append-only log: these events never reached the server and never
 * will. Returns how many were discarded.
 */
export async function discardRejected(db: AppDB, matchId: string): Promise<number> {
  return db.transaction("rw", db.events, db.matches, async () => {
    const rejected = await db.events
      .where("matchId")
      .equals(matchId)
      .and((e) => e.sync === "rejected")
      .primaryKeys();
    await db.events.bulkDelete(rejected);
    return rejected.length;
  });
}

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
    if (!isScoredHere(match, events)) throw new MatchReadOnly(matchId);
    const r = apply(replayStored(match, events).state, event);
    if (!r.ok) throw new EngineRejected(r.error);
    await db.events.add({
      matchId,
      seq: (events.at(-1)?.seq ?? 0) + 1,
      createdAt: nowIso(),
      deviceId: device,
      event,
      sync: "pending",
    });
    return { event, milestones: r.milestones };
  });
}

export async function startMatch(
  db: AppDB,
  matchId: string,
  start: { firstServer: PlayerRef; startSideA: Side },
): Promise<Appended> {
  const started = await append(db, matchId, {
    type: "MatchStarted",
    id: newId(),
    firstServer: start.firstServer,
    serveOrder: initialServeOrder(start.firstServer),
    startSide: { A: start.startSideA },
  });
  // Positions from the players' preferred sides, where they tell (S9 D2): the receiver of
  // every point is derived from them.
  const m = await db.matches.get(matchId);
  if (m) {
    for (const team of ["A", "B"] as const) {
      const ids = team === "A" ? m.pairA : m.pairB;
      const [a, b] = await Promise.all(ids.map((id) => db.players.get(id)));
      const pos = positionsFromSides(team, a?.preferredSide, b?.preferredSide);
      if (pos) await setPositions(db, matchId, team, pos.drive, pos.reves);
    }
  }
  return started;
}

/** Who plays drive and revés for a pair; only at a set's start (S9 D2). */
export function setPositions(
  db: AppDB,
  matchId: string,
  team: Team,
  drive: PlayerRef,
  reves: PlayerRef,
): Promise<Appended> {
  return append(db, matchId, { type: "PositionsSet", id: newId(), team, drive, reves });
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

/** Tags a point with how it ended (S6 D1); the latest tag of a point wins. */
export function annotatePoint(
  db: AppDB,
  matchId: string,
  targetEventId: string,
  outcome: PointOutcomeKind,
  byPlayer?: PlayerRef,
  /** L3 (S9a): the last shot and where it was hit from. */
  l3: { shotType?: string | undefined; zone?: string | undefined } = {},
): Promise<Appended> {
  return append(db, matchId, {
    type: "PointAnnotated",
    id: newId(),
    targetEventId,
    outcome,
    ...(byPlayer ? { byPlayer } : {}),
    ...(l3.shotType ? { shotType: l3.shotType } : {}),
    ...(l3.zone ? { zone: l3.zone } : {}),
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
  if (match.tournamentId && match.fixtureId) {
    // A result the next round already depends on can't change (S8 §3).
    const t = await db.tournaments.get(match.tournamentId);
    if (t && !(await fixtureCanChange(db, t, match.fixtureId))) {
      throw new FixtureLocked(match.fixtureId);
    }
  }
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
    const players = (await db.players.bulkGet(ids)).filter((p): p is LocalPlayer => !!p);
    // The file carries the match itself, not this device's sync bookkeeping.
    const {
      deletedAt,
      localOnly,
      uploadedVersion,
      leaseEpoch,
      leaseLost,
      serverLastSeq,
      ...record
    } = match;
    const events = (await eventsOf(db, matchId)).map(({ sync, serverSeq, rejection, ...e }) => e);
    return {
      kind: MATCH_EXPORT_KIND,
      version: 1,
      exportedAt: nowIso(),
      match: record,
      players: players.map(({ updatedAt, deletedAt, uploadedVersion, ...p }): Player => p),
      events,
      summaries: reportOf(record, events),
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

    let match: LocalMatch = file.match;
    let events: LocalEvent[] = file.events.map((e) => ({ ...e, sync: "pending" }));
    if (clash) {
      const idMap = new Map(eventIds.map((id) => [id, newId()]));
      const mapId = (id: string) => idMap.get(id) ?? id;
      match = { ...file.match, id: newId(), updatedAt: nowIso() };
      events = file.events.map((e) => ({
        ...e,
        sync: "pending",
        matchId: match.id,
        event:
          e.event.type === "PointVoided" || e.event.type === "PointAnnotated"
            ? { ...e.event, id: mapId(e.event.id), targetEventId: mapId(e.event.targetEventId) }
            : { ...e.event, id: mapId(e.event.id) },
      }));
    }

    const existing = new Set(
      (await db.players.bulkGet(file.players.map((p) => p.id))).flatMap((p) => (p ? [p.id] : [])),
    );
    await db.players.bulkAdd(
      file.players
        .filter((p) => !existing.has(p.id))
        .map((p): LocalPlayer => ({ ...p, updatedAt: p.createdAt })),
    );
    await db.matches.add(match);
    await db.events.bulkAdd(events);
    return { ok: true, matchId: match.id, asCopy: clash };
  });
}
