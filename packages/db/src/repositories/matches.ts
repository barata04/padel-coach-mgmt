import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import {
  matchEvents,
  matches,
  matchScorerLease,
  pairs,
  players,
  tournaments,
} from "../schema/app.ts";

/** 128 random bits, base64url: unguessable, and not derived from any id (ADR-026). */
export const newShareId = () =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface MatchInput {
  readonly id: string;
  readonly format: MatchFormat;
  /** Slots A1, A2, B1, B2. */
  readonly players: readonly [string, string, string, string];
  readonly context: string;
  readonly venue?: string | null;
  readonly court?: string | null;
  readonly scheduledAt?: string | null;
  readonly captureLevel?: string;
  /** A tournament fixture's match (S8a): kept from creation, never changed after. */
  readonly tournamentId?: string | null;
  readonly fixtureId?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt?: string | null;
}

export interface Lease {
  readonly deviceId: string;
  readonly epoch: number;
}

/**
 * Signals a lease change to the owner's open streams (S5 D6), in the same transaction, so it is
 * sent only if the change commits (ADR-007: a signal; the stream reads the lease itself).
 */
async function notifyLease(tx: Tx, matchId: string, lease: Lease): Promise<void> {
  await tx.execute(sql`select pg_notify('match_leases', ${JSON.stringify({ matchId, ...lease })})`);
}

/** Marks a row as written by the current transaction, for pulls (S3b). */
export const touched = sql`pg_current_xact_id()`;

export type SaveMatchResult =
  | { readonly kind: "created" | "updated" | "stale"; readonly lease: Lease }
  | { readonly kind: "lease_lost"; readonly lease: Lease }
  | { readonly kind: "not_found" | "unknown_players" };

/** Finds or creates the pair for two players (S3 D7: unique per unordered pair). */
async function pairId(tx: Tx, ownerId: string, x: string, y: string): Promise<string> {
  const [low, high] = x < y ? [x, y] : [y, x];
  await tx
    .insert(pairs)
    .values({ id: crypto.randomUUID(), ownerId, playerLow: low, playerHigh: high })
    .onConflictDoNothing();
  const [row] = await tx
    .select({ id: pairs.id })
    .from(pairs)
    .where(and(eq(pairs.ownerId, ownerId), eq(pairs.playerLow, low), eq(pairs.playerHigh, high)));
  if (!row) throw new Error("pair upsert failed");
  return row.id;
}

async function lineup(tx: Tx, ownerId: string, m: MatchInput) {
  const [a1, a2, b1, b2] = m.players;
  return {
    playerA1: a1,
    playerA2: a2,
    playerB1: b1,
    playerB2: b2,
    pairAId: await pairId(tx, ownerId, a1, a2),
    pairBId: await pairId(tx, ownerId, b1, b2),
  };
}

/**
 * Creates a match, or applies a newer copy of it (last write wins, S3 D8). The device that
 * creates a match holds its scorer lease (ADR-024). A started match only takes soft deletes.
 */
export async function saveMatch(
  db: Db,
  ownerId: string,
  deviceId: string,
  m: MatchInput,
): Promise<SaveMatchResult> {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(matches).where(eq(matches.id, m.id)).for("update");

    if (!existing) {
      const known = await tx
        .select({ n: count() })
        .from(players)
        .where(and(eq(players.ownerId, ownerId), inArray(players.id, [...m.players])));
      if ((known[0]?.n ?? 0) !== 4) return { kind: "unknown_players" };
      // A shared tournament's new match is shared too, so its fixture links to it (S8 D9).
      const [tournament] = m.tournamentId
        ? await tx
            .select({ shareId: tournaments.shareId })
            .from(tournaments)
            .where(and(eq(tournaments.id, m.tournamentId), eq(tournaments.ownerId, ownerId)))
        : [];
      await tx.insert(matches).values({
        id: m.id,
        ownerId,
        format: m.format,
        ...(await lineup(tx, ownerId, m)),
        context: m.context,
        venue: m.venue ?? null,
        court: m.court ?? null,
        scheduledAt: m.scheduledAt ?? null,
        captureLevel: m.captureLevel ?? "L1",
        tournamentId: m.tournamentId ?? null,
        fixtureId: m.fixtureId ?? null,
        shareId: tournament?.shareId ? newShareId() : null,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
        deletedAt: m.deletedAt ?? null,
      });
      await tx
        .insert(matchScorerLease)
        .values({ matchId: m.id, deviceId, userId: ownerId, epoch: 1 });
      await notifyLease(tx, m.id, { deviceId, epoch: 1 });
      if (m.tournamentId) {
        const signal = JSON.stringify({ tournamentId: m.tournamentId });
        await tx.execute(sql`select pg_notify('tournament_changes', ${signal})`);
      }
      return { kind: "created", lease: { deviceId, epoch: 1 } };
    }

    if (existing.ownerId !== ownerId) return { kind: "not_found" };
    const [leaseRow] = await tx
      .select()
      .from(matchScorerLease)
      .where(eq(matchScorerLease.matchId, m.id));
    if (!leaseRow) throw new Error(`match ${m.id} has no lease`);
    const lease = { deviceId: leaseRow.deviceId, epoch: leaseRow.epoch };
    if (lease.deviceId !== deviceId) return { kind: "lease_lost", lease };
    if (new Date(m.updatedAt) <= new Date(existing.updatedAt)) return { kind: "stale", lease };

    const [events] = await tx
      .select({ n: count() })
      .from(matchEvents)
      .where(eq(matchEvents.matchId, m.id));
    const started = (events?.n ?? 0) > 0;
    await tx
      .update(matches)
      .set(
        started
          ? {
              // Only the capture level changes once a match has started (S6 D2).
              captureLevel: m.captureLevel ?? "L1",
              updatedAt: m.updatedAt,
              deletedAt: m.deletedAt ?? null,
              changeXid: touched,
            }
          : {
              format: m.format,
              ...(await lineup(tx, ownerId, m)),
              context: m.context,
              venue: m.venue ?? null,
              court: m.court ?? null,
              scheduledAt: m.scheduledAt ?? null,
              captureLevel: m.captureLevel ?? "L1",
              updatedAt: m.updatedAt,
              deletedAt: m.deletedAt ?? null,
              changeXid: touched,
            },
      )
      .where(eq(matches.id, m.id));
    return { kind: "updated", lease };
  });
}

export type LeaseResult =
  { readonly kind: "ok"; readonly lease: Lease } | { readonly kind: "not_found" };

/** The current scorer of a match (ADR-004), for the old device's 30-second check (S3 D4). */
export async function getLease(db: Db, ownerId: string, matchId: string): Promise<LeaseResult> {
  const [row] = await db
    .select({ deviceId: matchScorerLease.deviceId, epoch: matchScorerLease.epoch })
    .from(matchScorerLease)
    .innerJoin(matches, eq(matches.id, matchScorerLease.matchId))
    .where(and(eq(matchScorerLease.matchId, matchId), eq(matches.ownerId, ownerId)));
  return row ? { kind: "ok", lease: row } : { kind: "not_found" };
}

/**
 * Explicit takeover (ADR-004): the calling device becomes the scorer and the epoch goes up, so
 * the previous device's pending events are refused. Taking over a match this device already
 * scores changes nothing.
 */
export async function takeOver(
  db: Db,
  ownerId: string,
  matchId: string,
  deviceId: string,
): Promise<LeaseResult> {
  return db.transaction(async (tx) => {
    const [match] = await tx
      .select({ ownerId: matches.ownerId })
      .from(matches)
      .where(eq(matches.id, matchId))
      .for("update");
    if (!match || match.ownerId !== ownerId) return { kind: "not_found" };
    const [current] = await tx
      .select()
      .from(matchScorerLease)
      .where(eq(matchScorerLease.matchId, matchId));
    if (!current) throw new Error(`match ${matchId} has no lease`);
    if (current.deviceId === deviceId) {
      return { kind: "ok", lease: { deviceId, epoch: current.epoch } };
    }
    const epoch = current.epoch + 1;
    await tx
      .update(matchScorerLease)
      .set({ deviceId, userId: ownerId, epoch, claimedAt: sql`now()` })
      .where(eq(matchScorerLease.matchId, matchId));
    await tx.update(matches).set({ changeXid: touched }).where(eq(matches.id, matchId));
    await notifyLease(tx, matchId, { deviceId, epoch });
    return { kind: "ok", lease: { deviceId, epoch } };
  });
}
