// The owner account and its one-time setup token (S3 D2, D9).
import { count, eq, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { ownerSetupToken } from "../schema/app.ts";
import { passkey, user } from "../schema/auth.ts";

export async function countUsers(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(user);
  return row?.n ?? 0;
}

export async function findUserByEmail(db: Db, email: string) {
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return row ?? null;
}

/** Replaces any earlier token: only the latest printed one is valid. */
export async function putSetupToken(db: Db, tokenHash: string, expiresAt: Date): Promise<void> {
  await db
    .insert(ownerSetupToken)
    .values({ id: 1, tokenHash, expiresAt: expiresAt.toISOString() })
    .onConflictDoUpdate({
      target: ownerSetupToken.id,
      set: { tokenHash, expiresAt: expiresAt.toISOString() },
    });
}

export async function getSetupToken(db: Db) {
  const [row] = await db.select().from(ownerSetupToken).where(eq(ownerSetupToken.id, 1));
  return row ? { tokenHash: row.tokenHash, expiresAt: new Date(row.expiresAt) } : null;
}

export async function deleteSetupToken(db: Db): Promise<void> {
  await db.delete(ownerSetupToken);
}

/** No passkey at all means the owner can't sign in yet, so a setup token is offered (S3 D2). */
export async function countPasskeys(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(passkey);
  return row?.n ?? 0;
}

/** Readiness: the database answers. */
export async function ping(db: Db): Promise<void> {
  await db.execute(sql`select 1`);
}
