import { and, eq, lt, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { players } from "../schema/app.ts";

/**
 * The optional profile (S3c D2). `null` clears a field; a field left out keeps what is stored,
 * so an app version that predates the profile can't wipe it.
 */
export interface PlayerProfileInput {
  readonly fullName?: string | null;
  readonly level?: number | null;
  readonly preferredSide?: "drive" | "reves" | "both" | null;
  readonly dominantHand?: "right" | "left" | null;
  readonly club?: string | null;
  readonly mergedInto?: string | null;
}

export interface PlayerInput extends PlayerProfileInput {
  readonly id: string;
  readonly displayName: string;
  readonly isGuest: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt?: string | null;
}

/** `applied`: written. `stale`: the server copy is as new or newer (last write wins, S3 D8). */
export type SaveResult = "applied" | "stale" | "forbidden";

const PROFILE_KEYS = [
  "fullName",
  "level",
  "preferredSide",
  "dominantHand",
  "club",
  "mergedInto",
] as const;

/** The profile fields the input names, for an update. */
function profileUpdate(p: PlayerProfileInput): PlayerProfileInput {
  return Object.fromEntries(
    PROFILE_KEYS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]),
  ) as PlayerProfileInput;
}

export async function savePlayer(db: Db, ownerId: string, p: PlayerInput): Promise<SaveResult> {
  const values = {
    id: p.id,
    ownerId,
    displayName: p.displayName,
    isGuest: p.isGuest,
    fullName: p.fullName ?? null,
    level: p.level ?? null,
    preferredSide: p.preferredSide ?? null,
    dominantHand: p.dominantHand ?? null,
    club: p.club ?? null,
    mergedInto: p.mergedInto ?? null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    deletedAt: p.deletedAt ?? null,
  };
  const written = await db
    .insert(players)
    .values(values)
    .onConflictDoUpdate({
      target: players.id,
      set: {
        displayName: values.displayName,
        isGuest: values.isGuest,
        ...profileUpdate(p),
        updatedAt: values.updatedAt,
        deletedAt: values.deletedAt,
        changeXid: sql`pg_current_xact_id()`,
      },
      setWhere: and(eq(players.ownerId, ownerId), lt(players.updatedAt, values.updatedAt)),
    })
    .returning({ id: players.id });
  if (written.length > 0) return "applied";
  const [existing] = await db
    .select({ ownerId: players.ownerId })
    .from(players)
    .where(eq(players.id, p.id));
  return existing?.ownerId === ownerId ? "stale" : "forbidden";
}
