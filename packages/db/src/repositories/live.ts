// Reads and writes for live broadcast (S5, ADR-026): share links, and what a stream needs.
import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../client.ts";
import { matchEvents, matches, players } from "../schema/app.ts";
import { isoTimestamp, isoTimestampOrNull } from "./iso.ts";
import { touched } from "./matches.ts";

export type ShareResult =
  { readonly kind: "ok"; readonly shareId: string | null } | { readonly kind: "not_found" };

/** 128 random bits, base64url: unguessable, and not derived from the match id. */
function newShareId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Buffer.from(bytes).toString("base64url");
}

export async function getShare(db: Db, ownerId: string, matchId: string): Promise<ShareResult> {
  const [row] = await db
    .select({ shareId: matches.shareId })
    .from(matches)
    .where(and(eq(matches.id, matchId), eq(matches.ownerId, ownerId), isNull(matches.deletedAt)));
  return row ? { kind: "ok", shareId: row.shareId } : { kind: "not_found" };
}

/**
 * Turns sharing on (keeping an existing link) or off (the link stops working). Turning it off
 * signals `match_shares`, so open public streams end (S5 §3, revocation).
 */
export async function setShare(
  db: Db,
  ownerId: string,
  matchId: string,
  enabled: boolean,
): Promise<ShareResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ shareId: matches.shareId })
      .from(matches)
      .where(and(eq(matches.id, matchId), eq(matches.ownerId, ownerId), isNull(matches.deletedAt)))
      .for("update");
    if (!row) return { kind: "not_found" };
    if (enabled && row.shareId) return { kind: "ok", shareId: row.shareId };
    if (!enabled && !row.shareId) return { kind: "ok", shareId: null };
    const shareId = enabled ? newShareId() : null;
    await tx.update(matches).set({ shareId, changeXid: touched }).where(eq(matches.id, matchId));
    await tx.execute(sql`select pg_notify('match_shares', ${JSON.stringify({ matchId })})`);
    return { kind: "ok", shareId };
  });
}

/** What a stream needs to derive snapshots: the format and the pairs' display names. */
export interface StreamMatch {
  readonly matchId: string;
  readonly format: MatchFormat;
  readonly pairs: { readonly A: string; readonly B: string };
  readonly scheduledAt: string | null;
}

function streamMatchQuery(db: Db) {
  const a1 = alias(players, "a1");
  const a2 = alias(players, "a2");
  const b1 = alias(players, "b1");
  const b2 = alias(players, "b2");
  return db
    .select({
      matchId: matches.id,
      format: matches.format,
      a1: a1.displayName,
      a2: a2.displayName,
      b1: b1.displayName,
      b2: b2.displayName,
      scheduledAt: isoTimestampOrNull(matches.scheduledAt),
    })
    .from(matches)
    .innerJoin(a1, eq(a1.id, matches.playerA1))
    .innerJoin(a2, eq(a2.id, matches.playerA2))
    .innerJoin(b1, eq(b1.id, matches.playerB1))
    .innerJoin(b2, eq(b2.id, matches.playerB2));
}

type Row = Awaited<ReturnType<ReturnType<typeof streamMatchQuery>["where"]>>[number];
const toStreamMatch = (r: Row): StreamMatch => ({
  matchId: r.matchId,
  format: r.format,
  pairs: { A: `${r.a1} / ${r.a2}`, B: `${r.b1} / ${r.b2}` },
  scheduledAt: r.scheduledAt,
});

/** A shared, not deleted match by its public share id; null for unknown or revoked ids. */
export async function findSharedMatch(db: Db, shareId: string): Promise<StreamMatch | null> {
  const [row] = await streamMatchQuery(db).where(
    and(eq(matches.shareId, shareId), isNull(matches.deletedAt)),
  );
  return row ? toStreamMatch(row) : null;
}

/** One of the owner's matches, shared or not, for the owner's stream. */
export async function findOwnedMatch(
  db: Db,
  ownerId: string,
  matchId: string,
): Promise<StreamMatch | null> {
  const [row] = await streamMatchQuery(db).where(
    and(eq(matches.id, matchId), eq(matches.ownerId, ownerId), isNull(matches.deletedAt)),
  );
  return row ? toStreamMatch(row) : null;
}

/** Whether a share id still names this match (a stream re-checks after `match_shares`). */
export async function isStillShared(db: Db, matchId: string, shareId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: matches.id })
    .from(matches)
    .where(and(eq(matches.id, matchId), eq(matches.shareId, shareId), isNull(matches.deletedAt)));
  return Boolean(row);
}

/** A page of a match's events after a seq, for streams (no owner check: callers resolve it). */
export async function eventsAfter(db: Db, matchId: string, afterSeq: number, limit: number) {
  return db
    .select({
      seq: matchEvents.seq,
      payload: matchEvents.payload,
      receivedAt: isoTimestamp(matchEvents.receivedAt),
    })
    .from(matchEvents)
    .where(and(eq(matchEvents.matchId, matchId), gt(matchEvents.seq, afterSeq)))
    .orderBy(asc(matchEvents.seq))
    .limit(limit);
}
