// The owner's one-time setup token (S3 D2): it registers the first passkey, and only for
// OWNER_EMAIL. It is stored hashed, so every instance can check it (stateless API).
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  countPasskeys,
  type Db,
  deleteSetupToken,
  getSetupToken,
  putSetupToken,
} from "@padel-coach-mgmt/db";
import type { Env } from "./env.ts";

export const SETUP_TOKEN_TTL_MS = 60 * 60 * 1000;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * While no passkey exists, issues a new token and returns it, so the caller can log it.
 * Each call replaces the previous token. Returns null once the owner can sign in.
 */
export async function issueSetupTokenIfNeeded(
  db: Db,
  env: Pick<Env, "OWNER_SETUP_TOKEN">,
  now = new Date(),
): Promise<string | null> {
  if ((await countPasskeys(db)) > 0) {
    await deleteSetupToken(db);
    return null;
  }
  const token = env.OWNER_SETUP_TOKEN ?? randomBytes(24).toString("base64url");
  await putSetupToken(db, hash(token), new Date(now.getTime() + SETUP_TOKEN_TTL_MS));
  return token;
}

export async function isValidSetupToken(db: Db, token: string, now = new Date()): Promise<boolean> {
  const row = await getSetupToken(db);
  if (!row || row.expiresAt <= now) return false;
  const a = Buffer.from(hash(token), "hex");
  const b = Buffer.from(row.tokenHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export const consumeSetupToken = (db: Db) => deleteSetupToken(db);
