// Pulling from the server (S3b): players and matches changed since this device's cursors, then
// the new events of matches scored elsewhere. Local edits not yet uploaded win only when newer
// (last write wins, S3 D8). Events are never merged: a match is only pulled into while it has
// nothing pending or rejected here (ADR-004).
import {
  EventsPage,
  type Lease,
  MatchesPage,
  PlayersPage,
  type PulledMatch,
  type PulledPlayer,
  type PulledTournament,
  TournamentsPage,
} from "@padel-coach-mgmt/contracts";
import type { AppDB, LocalEvent, LocalMatch, LocalPlayer, LocalTournament } from "@/db/db";
import type { ApiCall, ApiResponse } from "./api";

/** Why a pull stopped; the worker turns it into a pause or a retry. */
export class PullFailed extends Error {
  constructor(readonly response: ApiResponse | null) {
    super(response ? `pull failed: ${response.status}` : "pull failed: offline");
  }
}

async function get<T>(
  api: ApiCall,
  path: string,
  device: string,
  schema: { safeParse: (x: unknown) => { success: true; data: T } | { success: false } },
) {
  let res: ApiResponse;
  try {
    res = await api("GET", path, undefined, device);
  } catch {
    throw new PullFailed(null);
  }
  const parsed = res.status === 200 ? schema.safeParse(res.body) : null;
  if (!parsed?.success) throw new PullFailed(res);
  return parsed.data;
}

type Kind = "players" | "matches" | "tournaments";
const cursorKey = (kind: Kind) => `pull.${kind}.cursor`;

async function pullPages<T>(
  db: AppDB,
  api: ApiCall,
  device: string,
  kind: Kind,
  schema: Parameters<typeof get<{ items: T[]; cursor: string | null; more: boolean }>>[3],
  apply: (items: readonly T[]) => Promise<void>,
) {
  for (;;) {
    const cursor = (await db.meta.get(cursorKey(kind)))?.value;
    const page = await get(
      api,
      `/${kind}${cursor ? `?after=${encodeURIComponent(cursor)}` : ""}`,
      device,
      schema,
    );
    const tables = [db.players, db.matches, db.events, db.meta, db.tournaments];
    await db.transaction("rw", tables, async () => {
      await apply(page.items);
      if (page.cursor) await db.meta.put({ key: cursorKey(kind), value: page.cursor });
    });
    if (!page.more) return;
  }
}

/** Keeps a local edit that is newer than the server's copy and not uploaded yet. */
const localWins = (
  local: { updatedAt: string; uploadedVersion?: string } | undefined,
  remote: string,
) => !!local && local.uploadedVersion !== local.updatedAt && local.updatedAt > remote;

async function applyPlayers(db: AppDB, items: readonly PulledPlayer[]) {
  for (const p of items) {
    const local = await db.players.get(p.id);
    if (localWins(local, p.updatedAt)) continue;
    const next: LocalPlayer = {
      id: p.id,
      displayName: p.displayName,
      isGuest: p.isGuest,
      ...(p.fullName ? { fullName: p.fullName } : {}),
      ...(p.level !== null ? { level: p.level } : {}),
      ...(p.preferredSide ? { preferredSide: p.preferredSide } : {}),
      ...(p.dominantHand ? { dominantHand: p.dominantHand } : {}),
      ...(p.club ? { club: p.club } : {}),
      ...(p.mergedInto ? { mergedInto: p.mergedInto } : {}),
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      ...(p.deletedAt ? { deletedAt: p.deletedAt } : {}),
      uploadedVersion: p.updatedAt,
    };
    await db.players.put(next);
  }
}

/** Marks every pending event of a match rejected because another device scores it. */
export async function rejectPendingForLease(db: AppDB, matchId: string) {
  await db.events
    .where("matchId")
    .equals(matchId)
    .and((e) => e.sync === "pending")
    .modify({
      sync: "rejected",
      rejection: { code: "LEASE_LOST", message: "Another device scores this match" },
    });
}

/** Records who scores the match now; a lost lease freezes it here (ADR-004). */
export async function applyLease(db: AppDB, matchId: string, lease: Lease, device: string) {
  // Epochs only grow with each takeover (ADR-004). A lease older than the one this device holds
  // comes from a pull that started before its takeover: applying it would undo the takeover and
  // refuse the new scorer's pending points.
  const known = (await db.matches.get(matchId))?.leaseEpoch;
  if (known !== undefined && lease.epoch < known) return;
  if (lease.deviceId === device) {
    const rejected = await db.events
      .where("matchId")
      .equals(matchId)
      .and((e) => e.sync === "rejected")
      .count();
    // Rejected events still wait for review: stay frozen until they are dealt with.
    if (rejected === 0)
      await db.matches.update(matchId, { leaseLost: false, leaseEpoch: lease.epoch });
    return;
  }
  await db.matches.update(matchId, { leaseLost: true });
  await rejectPendingForLease(db, matchId);
}

function fromServer(m: PulledMatch): LocalMatch {
  return {
    id: m.id,
    format: m.format,
    pairA: m.pairA,
    pairB: m.pairB,
    context: m.context,
    ...(m.venue ? { venue: m.venue } : {}),
    ...(m.court ? { court: m.court } : {}),
    ...(m.scheduledAt ? { scheduledAt: m.scheduledAt } : {}),
    ...(m.captureLevel && m.captureLevel !== "L1" ? { captureLevel: m.captureLevel } : {}),
    ...(m.tournamentId && m.fixtureId
      ? { tournamentId: m.tournamentId, fixtureId: m.fixtureId }
      : {}),
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
    ...(m.deletedAt ? { deletedAt: m.deletedAt } : {}),
    uploadedVersion: m.updatedAt,
  };
}

async function applyMatches(db: AppDB, device: string, items: readonly PulledMatch[]) {
  for (const m of items) {
    const local = await db.matches.get(m.id);
    if (!local) {
      const holder = m.lease.deviceId === device;
      await db.matches.add({
        ...fromServer(m),
        leaseLost: !holder,
        ...(holder ? { leaseEpoch: m.lease.epoch } : {}),
        serverLastSeq: m.lastSeq,
      });
      continue;
    }
    if (local.localOnly) continue; // never uploaded from here: the owner decides first (S3 D6)
    if (!localWins(local, m.updatedAt)) {
      const {
        uploadedVersion: _u,
        deletedAt: _d,
        venue: _v,
        court: _c,
        scheduledAt: _s,
        captureLevel: _l,
        ...keep
      } = local;
      await db.matches.put({ ...keep, ...fromServer(m) });
    }
    await db.matches.update(m.id, { serverLastSeq: m.lastSeq });
    await applyLease(db, m.id, m.lease, device);
  }
}

async function applyTournaments(db: AppDB, items: readonly PulledTournament[]) {
  for (const t of items) {
    if (localWins(await db.tournaments.get(t.id), t.updatedAt)) continue;
    const next: LocalTournament = {
      id: t.id,
      name: t.name,
      format: t.format,
      matchFormat: t.matchFormat,
      ...(t.startsOn ? { startsOn: t.startsOn } : {}),
      ...(t.endsOn ? { endsOn: t.endsOn } : {}),
      ...(t.venue ? { venue: t.venue } : {}),
      courts: t.courts,
      status: t.status,
      draw: t.draw,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      ...(t.deletedAt ? { deletedAt: t.deletedAt } : {}),
      uploadedVersion: t.updatedAt,
    };
    await db.tournaments.put(next);
  }
}

/** Pulls a match's events after the last one here, page by page. */
export async function pullEvents(db: AppDB, api: ApiCall, device: string, matchId: string) {
  for (;;) {
    const last = (await db.events.where("matchId").equals(matchId).sortBy("seq")).at(-1);
    const page = await get(
      api,
      `/matches/${matchId}/events?afterSeq=${last?.seq ?? 0}`,
      device,
      EventsPage,
    );
    const rows: LocalEvent[] = page.events.map((e) => ({
      matchId,
      seq: e.seq,
      createdAt: e.createdAt,
      deviceId: e.deviceId,
      event: e.event as unknown as LocalEvent["event"],
      sync: "synced",
      serverSeq: e.seq,
    }));
    await db.transaction("rw", db.events, db.matches, async () => {
      if (rows.length > 0) await db.events.bulkAdd(rows);
      const top = rows.at(-1)?.seq;
      const match = await db.matches.get(matchId);
      if (top && match && (match.serverLastSeq ?? 0) < top) {
        await db.matches.update(matchId, { serverLastSeq: top });
      }
    });
    if (!page.more) return;
  }
}

/** Whether the server has events for this match that this device can take as they are. */
async function needsEvents(db: AppDB, m: LocalMatch) {
  if (!m.leaseLost || m.localOnly) return false;
  const events = await db.events.where("matchId").equals(m.id).sortBy("seq");
  if (events.some((e) => e.sync !== "synced")) return false; // frozen until reviewed
  return (m.serverLastSeq ?? 0) > (events.at(-1)?.seq ?? 0);
}

export async function pull(db: AppDB, api: ApiCall, device: string) {
  await pullPages<PulledPlayer>(db, api, device, "players", PlayersPage, (items) =>
    applyPlayers(db, items),
  );
  await pullPages<PulledTournament>(db, api, device, "tournaments", TournamentsPage, (items) =>
    applyTournaments(db, items),
  );
  await pullPages<PulledMatch>(db, api, device, "matches", MatchesPage, (items) =>
    applyMatches(db, device, items),
  );
  for (const m of await db.matches.toArray()) {
    if (await needsEvents(db, m)) await pullEvents(db, api, device, m.id);
  }
}
