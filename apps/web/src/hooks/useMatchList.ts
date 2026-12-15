// All local matches with their derived status and score, newest first.
import type { MatchRecord, Player } from "@padel-coach-mgmt/contracts";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { db, type LocalEvent } from "@/db/db";
import { type MatchStatus, replayStored, statusOf } from "@/domain/match";

export interface MatchListItem {
  readonly match: MatchRecord;
  readonly status: MatchStatus;
  readonly state: ReturnType<typeof replayStored>["state"];
  readonly pairNames: { readonly A: string; readonly B: string };
  /** Another device scores it (ADR-004): read-only here until a takeover. */
  readonly elsewhere: boolean;
  /** Some of its events were refused by the server and wait for review (S3 D5). */
  readonly needsReview: boolean;
}

export function useMatchList(): MatchListItem[] | undefined {
  const data = useLiveQuery(async () => {
    const [matches, events, players] = await Promise.all([
      db.matches
        .orderBy("createdAt")
        .reverse()
        .filter((m) => !m.deletedAt)
        .toArray(),
      db.events.toArray(),
      db.players.toArray(),
    ]);
    return { matches, events, players };
  });
  return useMemo(() => {
    if (!data) return undefined;
    const byMatch = new Map<string, LocalEvent[]>();
    for (const e of data.events) byMatch.set(e.matchId, [...(byMatch.get(e.matchId) ?? []), e]);
    const names = new Map(data.players.map((p: Player) => [p.id, p.displayName]));
    const pair = (ids: readonly string[]) => ids.map((id) => names.get(id) ?? "?").join(" / ");
    return data.matches.map((match) => {
      const events = (byMatch.get(match.id) ?? []).sort((a, b) => a.seq - b.seq);
      const { state } = replayStored(match, events);
      return {
        match,
        status: statusOf(events, state),
        state,
        pairNames: { A: pair(match.pairA), B: pair(match.pairB) },
        elsewhere: !!match.leaseLost,
        needsReview: events.some((e) => e.sync === "rejected"),
      };
    });
  }, [data]);
}
