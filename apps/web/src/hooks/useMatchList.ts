// All local matches with their derived status and score, newest first.
import type { MatchRecord, Player } from "@padel-coach-mgmt/contracts";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { db, type LocalEvent } from "@/db/db";
import { type MatchStatus, replayStored, statusOf } from "@/domain/match";
import type { MatchFacts } from "@/domain/stats";

export interface MatchListItem {
  readonly match: MatchRecord;
  readonly status: MatchStatus;
  readonly state: ReturnType<typeof replayStored>["state"];
  readonly pairNames: { readonly A: string; readonly B: string };
  /** Another device scores it (ADR-004): read-only here until a takeover. */
  readonly elsewhere: boolean;
  /** Some of its events were refused by the server and wait for review (S3 D5). */
  readonly needsReview: boolean;
  /** When it is planned or was played: the schedule, else the first event, else creation. */
  readonly when: string;
  /** Minutes from the first to the last event, once finished. */
  readonly minutes: number | null;
  /** What the counts and player stats need (S3c D2, D4). */
  readonly facts: MatchFacts;
}

const minutesBetween = (from: string, to: string) =>
  Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000));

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
      const status = statusOf(events, state);
      const first = events[0]?.createdAt;
      const last = events.at(-1)?.createdAt;
      const when = match.scheduledAt ?? first ?? match.createdAt;
      return {
        match,
        status,
        state,
        pairNames: { A: pair(match.pairA), B: pair(match.pairB) },
        elsewhere: !!match.leaseLost,
        needsReview: events.some((e) => e.sync === "rejected"),
        when,
        minutes: status === "finished" && first && last ? minutesBetween(first, last) : null,
        facts: {
          id: match.id,
          when,
          status,
          winner: state.winner,
          pairA: match.pairA,
          pairB: match.pairB,
          points: state.pointCount,
        },
      };
    });
  }, [data]);
}
