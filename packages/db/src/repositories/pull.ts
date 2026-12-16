// What changed since a cursor (S3b): players and matches, including soft deletes. The cursor is
// (change_xid, id). Only rows written by transactions older than every running one are returned,
// so a transaction that commits late can never fall behind a cursor already handed out.
import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { type AnyColumn, and, asc, eq, max, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { matchEvents, matches, matchScorerLease, players } from "../schema/app.ts";
import { isoTimestamp, isoTimestampOrNull } from "./iso.ts";

export interface Page<T> {
  readonly items: readonly T[];
  /** Pass back as `after`; unchanged when nothing new. */
  readonly cursor: string | null;
  /** More items are waiting: ask again now. */
  readonly more: boolean;
}

const parseCursor = (cursor: string | null) => {
  if (!cursor) return null;
  const at = cursor.indexOf(":");
  const xid = cursor.slice(0, at);
  if (at < 1 || !/^\d+$/.test(xid)) return null;
  return { xid, id: cursor.slice(at + 1) };
};

export const visible = (column: AnyColumn) =>
  sql`${column} < pg_snapshot_xmin(pg_current_snapshot())`;

export const after = (xidColumn: AnyColumn, idColumn: AnyColumn, cursor: string | null) => {
  const c = parseCursor(cursor);
  return c ? sql`(${xidColumn}, ${idColumn}) > (${c.xid}::xid8, ${c.id})` : sql`true`;
};

export function page<T extends { cursor: string }>(
  rows: T[],
  limit: number,
  previous: string | null,
) {
  const more = rows.length > limit;
  const items = rows.slice(0, limit);
  return {
    items: items.map(({ cursor: _c, ...rest }) => rest),
    cursor: items.at(-1)?.cursor ?? previous,
    more,
  };
}

export interface PlayerChange {
  readonly id: string;
  readonly displayName: string;
  readonly isGuest: boolean;
  readonly fullName: string | null;
  readonly level: number | null;
  readonly preferredSide: "drive" | "reves" | "both" | null;
  readonly dominantHand: "right" | "left" | null;
  readonly club: string | null;
  readonly mergedInto: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}

export async function playersChangedSince(
  db: Db,
  ownerId: string,
  cursor: string | null,
  limit = 500,
): Promise<Page<PlayerChange>> {
  const rows = await db
    .select({
      id: players.id,
      displayName: players.displayName,
      isGuest: players.isGuest,
      fullName: players.fullName,
      level: players.level,
      preferredSide: sql<PlayerChange["preferredSide"]>`${players.preferredSide}`,
      dominantHand: sql<PlayerChange["dominantHand"]>`${players.dominantHand}`,
      club: players.club,
      mergedInto: players.mergedInto,
      createdAt: isoTimestamp(players.createdAt),
      updatedAt: isoTimestamp(players.updatedAt),
      deletedAt: isoTimestampOrNull(players.deletedAt),
      cursor: sql<string>`${players.changeXid}::text || ':' || ${players.id}`,
    })
    .from(players)
    .where(
      and(
        eq(players.ownerId, ownerId),
        after(players.changeXid, players.id, cursor),
        visible(players.changeXid),
      ),
    )
    .orderBy(asc(players.changeXid), asc(players.id))
    .limit(limit + 1);
  return page(rows, limit, cursor);
}

export interface MatchChange {
  readonly id: string;
  readonly format: MatchFormat;
  readonly players: readonly [string, string, string, string];
  readonly context: string;
  readonly venue: string | null;
  readonly court: string | null;
  readonly scheduledAt: string | null;
  readonly captureLevel: string;
  readonly tournamentId: string | null;
  readonly fixtureId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
  readonly lease: { readonly deviceId: string; readonly epoch: number };
  /** The server's last event seq for this match (0 if none). */
  readonly lastSeq: number;
}

export async function matchesChangedSince(
  db: Db,
  ownerId: string,
  cursor: string | null,
  limit = 200,
): Promise<Page<MatchChange>> {
  const lastSeq = db
    .select({ matchId: matchEvents.matchId, lastSeq: max(matchEvents.seq).as("last_seq") })
    .from(matchEvents)
    .groupBy(matchEvents.matchId)
    .as("last");
  const rows = await db
    .select({
      id: matches.id,
      format: matches.format,
      a1: matches.playerA1,
      a2: matches.playerA2,
      b1: matches.playerB1,
      b2: matches.playerB2,
      context: matches.context,
      venue: matches.venue,
      court: matches.court,
      scheduledAt: isoTimestampOrNull(matches.scheduledAt),
      captureLevel: matches.captureLevel,
      tournamentId: matches.tournamentId,
      fixtureId: matches.fixtureId,
      createdAt: isoTimestamp(matches.createdAt),
      updatedAt: isoTimestamp(matches.updatedAt),
      deletedAt: isoTimestampOrNull(matches.deletedAt),
      leaseDeviceId: matchScorerLease.deviceId,
      leaseEpoch: matchScorerLease.epoch,
      lastSeq: sql<number>`coalesce(${lastSeq.lastSeq}, 0)::int`,
      cursor: sql<string>`${matches.changeXid}::text || ':' || ${matches.id}`,
    })
    .from(matches)
    .innerJoin(matchScorerLease, eq(matchScorerLease.matchId, matches.id))
    .leftJoin(lastSeq, eq(lastSeq.matchId, matches.id))
    .where(
      and(
        eq(matches.ownerId, ownerId),
        after(matches.changeXid, matches.id, cursor),
        visible(matches.changeXid),
      ),
    )
    .orderBy(asc(matches.changeXid), asc(matches.id))
    .limit(limit + 1);
  const p = page(rows, limit, cursor);
  return {
    ...p,
    items: p.items.map(({ a1, a2, b1, b2, leaseDeviceId, leaseEpoch, ...m }) => ({
      ...m,
      players: [a1, a2, b1, b2] as const,
      lease: { deviceId: leaseDeviceId, epoch: leaseEpoch },
    })),
  };
}
