import { and, eq, lt, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { players } from "../schema/app.ts";

export interface PlayerInput {
  readonly id: string;
  readonly displayName: string;
  readonly isGuest: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt?: string | null;
}

/** `applied`: written. `stale`: the server copy is as new or newer (last write wins, S3 D8). */
export type SaveResult = "applied" | "stale" | "forbidden";

export async function savePlayer(db: Db, ownerId: string, p: PlayerInput): Promise<SaveResult> {
  const values = {
    id: p.id,
    ownerId,
    displayName: p.displayName,
    isGuest: p.isGuest,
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
