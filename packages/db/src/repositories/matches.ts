import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { and, count, eq, inArray } from "drizzle-orm";
import type { Db } from "../client.ts";
import { matchEvents, matches, matchScorerLease, pairs, players } from "../schema/app.ts";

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
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt?: string | null;
}

export interface Lease {
  readonly deviceId: string;
  readonly epoch: number;
}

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
      await tx.insert(matches).values({
        id: m.id,
        ownerId,
        format: m.format,
        ...(await lineup(tx, ownerId, m)),
        context: m.context,
        venue: m.venue ?? null,
        court: m.court ?? null,
        scheduledAt: m.scheduledAt ?? null,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
        deletedAt: m.deletedAt ?? null,
      });
      await tx
        .insert(matchScorerLease)
        .values({ matchId: m.id, deviceId, userId: ownerId, epoch: 1 });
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
          ? { updatedAt: m.updatedAt, deletedAt: m.deletedAt ?? null }
          : {
              format: m.format,
              ...(await lineup(tx, ownerId, m)),
              context: m.context,
              venue: m.venue ?? null,
              court: m.court ?? null,
              scheduledAt: m.scheduledAt ?? null,
              updatedAt: m.updatedAt,
              deletedAt: m.deletedAt ?? null,
            },
      )
      .where(eq(matches.id, m.id));
    return { kind: "updated", lease };
  });
}
