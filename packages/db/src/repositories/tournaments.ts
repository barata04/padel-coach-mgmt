// Tournaments (S8a): one synced document per tournament, last write wins (S8 B2), its pull, its
// share link, and what the public page reads. Saves signal `tournament_changes` (ADR-007: a
// signal only; readers fetch the tournament again).
import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { and, asc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { matchEvents, matches, players, tournaments } from "../schema/app.ts";
import { isoTimestamp, isoTimestampOrNull } from "./iso.ts";
import { newShareId, touched } from "./matches.ts";
import type { SaveResult } from "./players.ts";
import { after, type Page, page, visible } from "./pull.ts";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface TournamentInput {
  readonly id: string;
  readonly name: string;
  readonly format: string;
  readonly matchFormat: MatchFormat;
  readonly startsOn?: string | null;
  readonly endsOn?: string | null;
  readonly venue?: string | null;
  readonly courts: readonly string[];
  readonly status: string;
  readonly draw: unknown;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt?: string | null;
}

export interface TournamentChange extends Omit<TournamentInput, "courts"> {
  readonly courts: string[];
  readonly startsOn: string | null;
  readonly endsOn: string | null;
  readonly venue: string | null;
  readonly deletedAt: string | null;
}

async function notifyTournament(tx: Tx | Db, tournamentId: string): Promise<void> {
  await tx.execute(
    sql`select pg_notify('tournament_changes', ${JSON.stringify({ tournamentId })})`,
  );
}

export async function saveTournament(
  db: Db,
  ownerId: string,
  t: TournamentInput,
): Promise<SaveResult> {
  return db.transaction(async (tx) => {
    const values = {
      name: t.name,
      format: t.format,
      matchFormat: t.matchFormat,
      startsOn: t.startsOn ?? null,
      endsOn: t.endsOn ?? null,
      venue: t.venue ?? null,
      courts: [...t.courts],
      status: t.status,
      draw: t.draw,
      updatedAt: t.updatedAt,
      deletedAt: t.deletedAt ?? null,
    };
    const written = await tx
      .insert(tournaments)
      .values({ id: t.id, ownerId, createdAt: t.createdAt, ...values })
      .onConflictDoUpdate({
        target: tournaments.id,
        set: { ...values, changeXid: touched },
        setWhere: and(eq(tournaments.ownerId, ownerId), lt(tournaments.updatedAt, t.updatedAt)),
      })
      .returning({ id: tournaments.id });
    if (written.length > 0) {
      await notifyTournament(tx, t.id);
      return "applied";
    }
    const [existing] = await tx
      .select({ ownerId: tournaments.ownerId })
      .from(tournaments)
      .where(eq(tournaments.id, t.id));
    return existing?.ownerId === ownerId ? "stale" : "forbidden";
  });
}

export async function tournamentsChangedSince(
  db: Db,
  ownerId: string,
  cursor: string | null,
  limit = 100,
): Promise<Page<TournamentChange>> {
  const rows = await db
    .select({
      id: tournaments.id,
      name: tournaments.name,
      format: tournaments.format,
      matchFormat: tournaments.matchFormat,
      startsOn: tournaments.startsOn,
      endsOn: tournaments.endsOn,
      venue: tournaments.venue,
      courts: tournaments.courts,
      status: tournaments.status,
      draw: tournaments.draw,
      createdAt: isoTimestamp(tournaments.createdAt),
      updatedAt: isoTimestamp(tournaments.updatedAt),
      deletedAt: isoTimestampOrNull(tournaments.deletedAt),
      cursor: sql<string>`${tournaments.changeXid}::text || ':' || ${tournaments.id}`,
    })
    .from(tournaments)
    .where(
      and(
        eq(tournaments.ownerId, ownerId),
        after(tournaments.changeXid, tournaments.id, cursor),
        visible(tournaments.changeXid),
      ),
    )
    .orderBy(asc(tournaments.changeXid), asc(tournaments.id))
    .limit(limit + 1);
  return page(rows, limit, cursor);
}

export type TournamentShareResult =
  { readonly kind: "ok"; readonly shareId: string | null } | { readonly kind: "not_found" };

export async function getTournamentShare(
  db: Db,
  ownerId: string,
  id: string,
): Promise<TournamentShareResult> {
  const [row] = await db
    .select({ shareId: tournaments.shareId })
    .from(tournaments)
    .where(
      and(eq(tournaments.id, id), eq(tournaments.ownerId, ownerId), isNull(tournaments.deletedAt)),
    );
  return row ? { kind: "ok", shareId: row.shareId } : { kind: "not_found" };
}

/**
 * Turns the public link on or off (S8 D9). Turning it on also shares the tournament's matches,
 * so each fixture links to its live page; turning it off leaves the matches' own links alone.
 */
export async function setTournamentShare(
  db: Db,
  ownerId: string,
  id: string,
  enabled: boolean,
): Promise<TournamentShareResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ shareId: tournaments.shareId })
      .from(tournaments)
      .where(
        and(
          eq(tournaments.id, id),
          eq(tournaments.ownerId, ownerId),
          isNull(tournaments.deletedAt),
        ),
      )
      .for("update");
    if (!row) return { kind: "not_found" };
    if (enabled) await shareLinkedMatches(tx, ownerId, id);
    if (enabled === Boolean(row.shareId)) return { kind: "ok", shareId: row.shareId };
    const shareId = enabled ? newShareId() : null;
    await tx.update(tournaments).set({ shareId }).where(eq(tournaments.id, id));
    await notifyTournament(tx, id);
    return { kind: "ok", shareId };
  });
}

/** Gives every not-yet-shared match of a tournament a public link. */
async function shareLinkedMatches(tx: Tx | Db, ownerId: string, tournamentId: string) {
  const unshared = await tx
    .select({ id: matches.id })
    .from(matches)
    .where(
      and(
        eq(matches.ownerId, ownerId),
        eq(matches.tournamentId, tournamentId),
        isNull(matches.shareId),
        isNull(matches.deletedAt),
      ),
    );
  for (const m of unshared) {
    await tx
      .update(matches)
      .set({ shareId: newShareId(), changeXid: touched })
      .where(eq(matches.id, m.id));
  }
}

export interface SharedTournament {
  readonly id: string;
  readonly name: string;
  readonly format: string;
  readonly status: string;
  readonly venue: string | null;
  readonly startsOn: string | null;
  readonly matchFormat: MatchFormat;
  readonly draw: unknown;
  /** Display names, by player id, for the entries' players. */
  readonly playerNames: ReadonlyMap<string, string>;
  readonly matches: readonly {
    readonly matchId: string;
    readonly fixtureId: string;
    readonly shareId: string | null;
    readonly format: MatchFormat;
    readonly events: readonly unknown[];
  }[];
}

/** Everything the public page shows, for a live share id; null when not shared (S8 D9). */
export async function findSharedTournament(
  db: Db,
  shareId: string,
): Promise<SharedTournament | null> {
  const [t] = await db
    .select()
    .from(tournaments)
    .where(and(eq(tournaments.shareId, shareId), isNull(tournaments.deletedAt)));
  if (!t) return null;
  const linked = await db
    .select({
      matchId: matches.id,
      fixtureId: matches.fixtureId,
      shareId: matches.shareId,
      format: matches.format,
    })
    .from(matches)
    .where(
      and(
        eq(matches.ownerId, t.ownerId),
        eq(matches.tournamentId, t.id),
        isNull(matches.deletedAt),
      ),
    );
  const ids = linked.map((m) => m.matchId);
  const events = ids.length
    ? await db
        .select({ matchId: matchEvents.matchId, payload: matchEvents.payload })
        .from(matchEvents)
        .where(inArray(matchEvents.matchId, ids))
        .orderBy(asc(matchEvents.matchId), asc(matchEvents.seq))
    : [];
  const byMatch = new Map<string, unknown[]>();
  for (const e of events) byMatch.set(e.matchId, [...(byMatch.get(e.matchId) ?? []), e.payload]);
  const stored = t.draw as {
    entries?: { players: string[] }[];
    social?: { players: { id: string }[] };
  } | null;
  // Entries' players, and an Americano's or Mexicano's players (S8b).
  const playerIds = [
    ...new Set([
      ...(stored?.entries ?? []).flatMap((e) => e.players),
      ...(stored?.social?.players ?? []).map((p) => p.id),
    ]),
  ];
  const names = playerIds.length
    ? await db
        .select({ id: players.id, name: players.displayName })
        .from(players)
        .where(and(eq(players.ownerId, t.ownerId), inArray(players.id, playerIds)))
    : [];
  return {
    id: t.id,
    name: t.name,
    format: t.format,
    status: t.status,
    venue: t.venue,
    startsOn: t.startsOn,
    matchFormat: t.matchFormat,
    draw: t.draw,
    playerNames: new Map(names.map((n) => [n.id, n.name])),
    matches: linked.flatMap((m) =>
      m.fixtureId
        ? [
            {
              matchId: m.matchId,
              fixtureId: m.fixtureId,
              shareId: m.shareId,
              format: m.format,
              events: byMatch.get(m.matchId) ?? [],
            },
          ]
        : [],
    ),
  };
}

/** The tournament a match belongs to, for the stream's change signal. */
export async function tournamentOfMatch(db: Db, matchId: string): Promise<string | null> {
  const [row] = await db
    .select({ tournamentId: matches.tournamentId })
    .from(matches)
    .where(eq(matches.id, matchId));
  return row?.tournamentId ?? null;
}

/** Whether a share id still names a shared tournament, and which (for open streams). */
export async function sharedTournamentId(db: Db, shareId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(and(eq(tournaments.shareId, shareId), isNull(tournaments.deletedAt)));
  return row?.id ?? null;
}
