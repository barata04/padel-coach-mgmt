// Derived summaries (S6 §3) and what the `match-summaries` job needs: the whole log of a match,
// and a way for the job's queue to write inside the event transaction (ADR-021).

import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { and, asc, eq, isNotNull, notInArray, type SQL, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { matchEvents, matches, matchSummaries } from "../schema/app.ts";
import { isoTimestamp } from "./iso.ts";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Runs SQL with `$n` placeholders on a Drizzle database or transaction, returning its rows. The
 * shape pg-boss takes as `db`, so a job is enqueued in the caller's transaction (ADR-021).
 */
export interface SqlExecutor {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

export function sqlExecutor(db: Db | Tx): SqlExecutor {
  return {
    async executeSql(text, values = []) {
      const parts = text.split(/\$(\d+)/);
      const chunks: SQL[] = parts.map((part, i) =>
        i % 2 === 0 ? sql.raw(part) : sql`${values[Number(part) - 1]}`,
      );
      const result = await db.execute(sql.join(chunks));
      return { rows: result.rows };
    },
  };
}

export interface MatchLog {
  readonly format: MatchFormat;
  readonly events: readonly {
    readonly seq: number;
    readonly payload: unknown;
    readonly at: string;
  }[];
  readonly lastSeq: number;
}

/** Every stored event of a match, in order, with when the device recorded it. */
export async function matchLog(db: Db, matchId: string): Promise<MatchLog | null> {
  const [match] = await db
    .select({ format: matches.format })
    .from(matches)
    .where(eq(matches.id, matchId));
  if (!match) return null;
  const events = await db
    .select({
      seq: matchEvents.seq,
      payload: matchEvents.payload,
      at: isoTimestamp(matchEvents.clientCreatedAt),
    })
    .from(matchEvents)
    .where(eq(matchEvents.matchId, matchId))
    .orderBy(asc(matchEvents.seq));
  return { format: match.format, events, lastSeq: events.at(-1)?.seq ?? 0 };
}

export interface SummaryRow {
  readonly scope: "set" | "match";
  readonly setIndex: number | null;
  readonly data: unknown;
}

/**
 * Replaces a match's summaries with `rows`, all based on `basedOnSeq`: upserts each, and deletes
 * set rows not among them (a set reopened by an undo). Running it twice changes nothing.
 * A row based on a later seq is never overwritten by an older computation.
 */
export async function replaceSummaries(
  db: Db,
  matchId: string,
  basedOnSeq: number,
  rows: readonly SummaryRow[],
): Promise<void> {
  await db.transaction(async (tx) => {
    // One writer per match at a time, so two instances never interleave.
    await tx.select({ id: matches.id }).from(matches).where(eq(matches.id, matchId)).for("update");
    const [newer] = await tx
      .select({ seq: matchSummaries.basedOnSeq })
      .from(matchSummaries)
      .where(
        and(eq(matchSummaries.matchId, matchId), sql`${matchSummaries.basedOnSeq} > ${basedOnSeq}`),
      )
      .limit(1);
    if (newer) return;
    const sets = rows.flatMap((r) =>
      r.scope === "set" && r.setIndex !== null ? [r.setIndex] : [],
    );
    await tx
      .delete(matchSummaries)
      .where(
        and(
          eq(matchSummaries.matchId, matchId),
          eq(matchSummaries.scope, "set"),
          isNotNull(matchSummaries.setIndex),
          ...(sets.length ? [notInArray(matchSummaries.setIndex, sets)] : []),
        ),
      );
    if (!rows.some((r) => r.scope === "match")) {
      await tx
        .delete(matchSummaries)
        .where(and(eq(matchSummaries.matchId, matchId), eq(matchSummaries.scope, "match")));
    }
    for (const r of rows) {
      await tx
        .insert(matchSummaries)
        .values({ matchId, scope: r.scope, setIndex: r.setIndex, basedOnSeq, data: r.data })
        .onConflictDoUpdate({
          target: [matchSummaries.matchId, matchSummaries.scope, matchSummaries.setIndex],
          set: { basedOnSeq, data: r.data, computedAt: sql`now()` },
        });
    }
  });
}

export interface StoredSummary {
  readonly scope: "set" | "match";
  readonly setIndex: number | null;
  readonly basedOnSeq: number;
  readonly data: unknown;
  readonly computedAt: string;
}

/** The owner's summaries of a match, or null if it isn't theirs. */
export async function listSummaries(
  db: Db,
  ownerId: string,
  matchId: string,
): Promise<StoredSummary[] | null> {
  const [match] = await db
    .select({ ownerId: matches.ownerId })
    .from(matches)
    .where(eq(matches.id, matchId));
  if (!match || match.ownerId !== ownerId) return null;
  const rows = await db
    .select({
      scope: matchSummaries.scope,
      setIndex: matchSummaries.setIndex,
      basedOnSeq: matchSummaries.basedOnSeq,
      data: matchSummaries.data,
      computedAt: isoTimestamp(matchSummaries.computedAt),
    })
    .from(matchSummaries)
    .where(eq(matchSummaries.matchId, matchId))
    .orderBy(asc(matchSummaries.scope), asc(matchSummaries.setIndex));
  return rows.map((r) => ({ ...r, scope: r.scope as "set" | "match" }));
}
