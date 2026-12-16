// The outbox sync (ADR-004; S3 §3): players, then matches, then each match's pending events in
// order and in batches. Nothing is ever dropped: an event leaves `pending` only when the server
// acknowledges or rejects it, and rejected events are kept for review (S3b).
import {
  ApiError,
  EventAck,
  MAX_PUSH_BATCH,
  MatchSaved,
  PlayerSaved,
  TournamentSaved,
} from "@padel-coach-mgmt/contracts";
import type { AppDB, LocalEvent, LocalMatch, Rejection } from "@/db/db";
import { deviceId } from "@/db/repo";
import type { ApiCall } from "./api";
import { PullFailed, pull } from "./pull";

/**
 * `done`: nothing left that can be sent now. `unauthenticated`: paused until the owner signs in
 * again (queued events are kept). `offline`: the network failed. `retry`: try again later.
 */
export type SyncOutcome = "done" | "unauthenticated" | "offline" | "retry";

class Stop extends Error {
  constructor(readonly outcome: Exclude<SyncOutcome, "done">) {
    super(outcome);
  }
}

const errorCode = (body: unknown) => {
  const r = ApiError.safeParse(body);
  return r.success ? r.data : null;
};

/** Turns a non-200 answer that no step handles into a pause or a retry. */
function stopFor(status: number): never {
  if (status === 401) throw new Stop("unauthenticated");
  throw new Stop("retry");
}

async function send(api: ApiCall, ...args: Parameters<ApiCall>) {
  try {
    return await api(...args);
  } catch {
    throw new Stop("offline");
  }
}

async function syncPlayers(db: AppDB, api: ApiCall, device: string) {
  const dirty = (await db.players.toArray()).filter((p) => p.uploadedVersion !== p.updatedAt);
  for (const p of dirty) {
    const res = await send(
      api,
      "PUT",
      `/players/${p.id}`,
      {
        displayName: p.displayName,
        isGuest: p.isGuest,
        // Every profile field is sent, null when not set, so clearing one reaches the server.
        fullName: p.fullName ?? null,
        level: p.level ?? null,
        preferredSide: p.preferredSide ?? null,
        dominantHand: p.dominantHand ?? null,
        club: p.club ?? null,
        mergedInto: p.mergedInto ?? null,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        deletedAt: p.deletedAt ?? null,
      },
      device,
    );
    if (res.status !== 200 || !PlayerSaved.safeParse(res.body).success) stopFor(res.status);
    // Only if nobody edited the player meanwhile.
    await db.players
      .where("id")
      .equals(p.id)
      .and((x) => x.updatedAt === p.updatedAt)
      .modify({ uploadedVersion: p.updatedAt });
  }
}

/** Tournaments go up whole, last write wins (S8 D2); before their matches, like players. */
async function syncTournaments(db: AppDB, api: ApiCall, device: string) {
  const dirty = (await db.tournaments.toArray()).filter((t) => t.uploadedVersion !== t.updatedAt);
  for (const t of dirty) {
    const res = await send(
      api,
      "PUT",
      `/tournaments/${t.id}`,
      {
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
        deletedAt: t.deletedAt ?? null,
      },
      device,
    );
    if (res.status !== 200 || !TournamentSaved.safeParse(res.body).success) stopFor(res.status);
    await db.tournaments
      .where("id")
      .equals(t.id)
      .and((x) => x.updatedAt === t.updatedAt)
      .modify({ uploadedVersion: t.updatedAt });
  }
}

/** Marks every pending event of a match rejected, e.g. when its lease is lost (ADR-004). */
async function rejectPending(db: AppDB, matchId: string, rejection: Rejection) {
  await db.events
    .where("matchId")
    .equals(matchId)
    .and((e) => e.sync === "pending")
    .modify({ sync: "rejected", rejection });
}

async function syncMatch(db: AppDB, api: ApiCall, device: string, m: LocalMatch) {
  const res = await send(
    api,
    "PUT",
    `/matches/${m.id}`,
    {
      format: m.format,
      pairA: m.pairA,
      pairB: m.pairB,
      context: m.context,
      venue: m.venue,
      court: m.court,
      scheduledAt: m.scheduledAt,
      captureLevel: m.captureLevel ?? "L1",
      ...(m.tournamentId ? { tournamentId: m.tournamentId, fixtureId: m.fixtureId } : {}),
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      deletedAt: m.deletedAt ?? null,
    },
    device,
  );
  if (res.status === 409 && errorCode(res.body)?.code === "LEASE_LOST") {
    await db.matches.update(m.id, { leaseLost: true });
    await rejectPending(db, m.id, {
      code: "LEASE_LOST",
      message: "Another device scores this match",
    });
    return;
  }
  const saved = MatchSaved.safeParse(res.body);
  if (res.status !== 200 || !saved.success) stopFor(res.status);
  const lease = saved.data.lease;
  await db.transaction("rw", db.matches, async () => {
    const now = await db.matches.get(m.id);
    if (!now) return;
    // Mark it uploaded only if nobody edited the match meanwhile.
    await db.matches.update(m.id, {
      leaseEpoch: lease.epoch,
      ...(now.updatedAt === m.updatedAt ? { uploadedVersion: m.updatedAt } : {}),
    });
  });
}

async function pushEvents(db: AppDB, api: ApiCall, device: string, m: LocalMatch) {
  for (;;) {
    const all = await db.events.where("matchId").equals(m.id).sortBy("seq");
    // A rejected event blocks the rest of its match until it's reviewed (S3b).
    if (all.some((e) => e.sync === "rejected")) return;
    const batch = all.filter((e) => e.sync === "pending").slice(0, MAX_PUSH_BATCH);
    if (batch.length === 0) return;

    const res = await send(
      api,
      "POST",
      `/matches/${m.id}/events`,
      {
        leaseEpoch: m.leaseEpoch,
        events: batch.map((e) => ({ clientSeq: e.seq, createdAt: e.createdAt, event: e.event })),
      },
      device,
    );
    const err = errorCode(res.body);
    if (res.status === 409 && (err?.code === "LEASE_LOST" || err?.code === "STALE_EPOCH")) {
      await db.matches.update(m.id, { leaseLost: true });
      await rejectPending(db, m.id, { code: err.code, message: err.message });
      return;
    }
    if (res.status === 409 && err?.code === "OUT_OF_ORDER" && err.expectedClientSeq) {
      // The server is missing events this device thought were synced: send them again.
      const from = err.expectedClientSeq;
      await db.events
        .where("matchId")
        .equals(m.id)
        .and((e) => e.seq >= from && e.sync === "synced")
        .modify({ sync: "pending" });
      throw new Stop("retry");
    }
    if (res.status === 404 && err?.code === "MATCH_NOT_FOUND") {
      // The server lost the match (e.g. a restore): upload it again on the next run.
      await db.matches.update(m.id, { uploadedVersion: undefined });
      throw new Stop("retry");
    }
    if (res.status !== 200) stopFor(res.status);

    const acks = EventAck.array().safeParse((res.body as { results?: unknown })?.results);
    if (!acks.success) throw new Stop("retry");
    const byId = new Map(acks.data.map((a) => [a.eventId, a]));
    await db.transaction("rw", db.events, async () => {
      for (const e of batch) {
        const ack = byId.get(e.event.id);
        if (!ack) continue;
        const update: Partial<LocalEvent> =
          ack.status === "accepted"
            ? { sync: "synced", serverSeq: ack.seq }
            : { sync: "rejected", rejection: { code: ack.code, message: ack.message } };
        await db.events.update([e.matchId, e.seq], update);
      }
    });
    if (acks.data.some((a) => a.status === "rejected")) return;
  }
}

let running: Promise<SyncOutcome> | null = null;
let queued: Promise<SyncOutcome> | null = null;

/**
 * One pass of the outbox. A call while a pass is in flight gets one more pass after it (shared
 * by every call meanwhile), since the running pass may have read the data before the change
 * that asked for it.
 */
export function syncOnce(db: AppDB, api: ApiCall): Promise<SyncOutcome> {
  if (running) {
    queued ??= running.then(() => {
      queued = null;
      return syncOnce(db, api);
    });
    return queued;
  }
  running = (async () => {
    try {
      const device = await deviceId(db);
      await syncPlayers(db, api, device);
      await syncTournaments(db, api, device);
      const matches = (await db.matches.toArray()).filter((m) => !m.localOnly && !m.leaseLost);
      for (const m of matches) {
        if (m.uploadedVersion !== m.updatedAt || m.leaseEpoch === undefined) {
          await syncMatch(db, api, device, m);
        }
      }
      for (const m of await db.matches.toArray()) {
        if (m.localOnly || m.leaseLost || m.leaseEpoch === undefined || !m.uploadedVersion)
          continue;
        await pushEvents(db, api, device, m);
      }
      // What other devices changed: players, matches, leases, and events scored elsewhere.
      await pull(db, api, device).catch((e: unknown) => {
        if (!(e instanceof PullFailed)) throw e;
        if (!e.response) throw new Stop("offline");
        stopFor(e.response.status);
      });
      return "done";
    } catch (e) {
      if (e instanceof Stop) return e.outcome;
      throw e;
    } finally {
      running = null;
    }
  })();
  return running;
}

/**
 * Counts for the "N changes not synced" indicator (ADR-004). Pending covers events, and players
 * and matches edited since their last upload (S3c: a profile edit alone must start a sync too).
 * Matches waiting for the owner's OK (S3 D6) or scored elsewhere are not counted.
 */
export async function outboxCounts(db: AppDB) {
  const [events, rejected, players, matches, tournaments] = await Promise.all([
    db.events.where("sync").equals("pending").count(),
    db.events.where("sync").equals("rejected").count(),
    db.players.filter((p) => p.uploadedVersion !== p.updatedAt).count(),
    db.matches
      .filter((m) => !m.localOnly && !m.leaseLost && m.uploadedVersion !== m.updatedAt)
      .count(),
    db.tournaments.filter((t) => t.uploadedVersion !== t.updatedAt).count(),
  ]);
  return { pending: events + players + matches + tournaments, rejected };
}

/**
 * What is waiting to be sent, as a string that changes whenever the outbox does: a new event, or
 * a player or match edited again, even while a pass is uploading its previous version (the count
 * alone stays the same then).
 */
export async function outboxSignature(db: AppDB): Promise<string> {
  const [pendingKeys, players, matches, tournaments] = await Promise.all([
    // The keys, not a count: a pass can ack one event while another is added in the same tick,
    // and an unchanged count would leave the new one waiting for the 30 s timer.
    db.events.where("sync").equals("pending").primaryKeys(),
    db.players.filter((p) => p.uploadedVersion !== p.updatedAt).toArray(),
    db.matches
      .filter((m) => !m.localOnly && !m.leaseLost && m.uploadedVersion !== m.updatedAt)
      .toArray(),
    db.tournaments.filter((t) => t.uploadedVersion !== t.updatedAt).toArray(),
  ]);
  if (pendingKeys.length + players.length + matches.length + tournaments.length === 0) return "";
  const events = pendingKeys.map((k) => (Array.isArray(k) ? k.join(":") : String(k))).join(",");
  const edits = [...players, ...matches, ...tournaments]
    .map((x) => `${x.id}@${x.updatedAt}`)
    .sort();
  return `${events}|${edits.join(",")}`;
}
