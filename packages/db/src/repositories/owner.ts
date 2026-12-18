// The owner account and its one-time setup token (S3 D2, D9).
import { randomUUID } from "node:crypto";
import { count, eq, gt, lt, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { magicLinkSend, ownerSetupToken } from "../schema/app.ts";
import { passkey, session, user } from "../schema/auth.ts";

export async function countUsers(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(user);
  return row?.n ?? 0;
}

export async function findUserByEmail(db: Db, email: string) {
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return row ?? null;
}

/** The account when there is exactly one, else null (local development without sign-in). */
export async function soleUser(db: Db) {
  const rows = await db.select().from(user).limit(2);
  return rows.length === 1 ? (rows[0] ?? null) : null;
}

/**
 * The owner's account, created ahead of the first passkey when demo data needs an owner (S7).
 * Passkey setup then finds it by email instead of creating one.
 */
export async function ensureOwner(db: Db, email: string): Promise<string> {
  await db
    .insert(user)
    .values({ id: randomUUID(), email, name: email, emailVerified: true })
    .onConflictDoNothing({ target: user.email });
  const row = await findUserByEmail(db, email);
  if (!row) throw new Error("owner account missing after insert");
  return row.id;
}

/** Stores a session for a user with a known token (the S7 load test's scorers). */
export async function putSession(
  db: Db,
  userId: string,
  token: string,
  expiresAt: Date,
): Promise<void> {
  await db
    .insert(session)
    .values({ id: randomUUID(), userId, token, expiresAt, userAgent: "padel-loadtest" })
    .onConflictDoUpdate({ target: session.token, set: { expiresAt } });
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

/** Serialises the check-and-record below across API instances. */
const MAGIC_LINK_LOCK = 4_015_001;

/**
 * Records a magic-link email if fewer than `max` were sent in the last `windowMinutes`, in one
 * transaction under an advisory lock, so concurrent requests on any instance can't exceed it.
 * Returns false when the limit is reached (nothing is recorded, nothing should be sent).
 */
export async function tryRecordMagicLinkSend(
  db: Db,
  limit: { max: number; windowMinutes: number },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${MAGIC_LINK_LOCK})`);
    await tx.delete(magicLinkSend).where(lt(magicLinkSend.sentAt, sql`now() - interval '1 day'`));
    const [row] = await tx
      .select({ n: count() })
      .from(magicLinkSend)
      .where(gt(magicLinkSend.sentAt, sql`now() - make_interval(mins => ${limit.windowMinutes})`));
    if ((row?.n ?? 0) >= limit.max) return false;
    await tx.insert(magicLinkSend).values({});
    return true;
  });
}
