// Live view of one match: its stored events, replayed through the scoring engine on every
// change. The score is always derived, never stored (ADR-001).
import type { MatchRecord, StoredEvent } from "@padel-coach-mgmt/contracts";
import { type PlayerRef, replay } from "@padel-coach-mgmt/scoring-engine";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import type { LocalEvent, LocalPlayer } from "@/db/db";
import { db } from "@/db/db";
import { isScoredHere } from "@/db/repo";
import { type MatchStatus, playerIdsBySlot, replayStored, statusOf } from "@/domain/match";

export interface MatchView {
  readonly match: MatchRecord;
  readonly events: readonly StoredEvent[];
  readonly status: MatchStatus;
  readonly replayed: ReturnType<typeof replayStored>;
  /** Display name per engine slot. */
  readonly names: Record<PlayerRef, string>;
  /** The latest effective point changed ends (S1 §4.5), so the scorer should be told. */
  readonly endsChangedByLastPoint: boolean;
  /** New events can be recorded here: this device holds the lease and nothing awaits review. */
  readonly scoredHere: boolean;
  /** Another device holds the lease (ADR-004). */
  readonly leaseLost: boolean;
  /** Events the server refused, waiting for review (S3 D5). */
  readonly rejected: number;
}

async function load(matchId: string) {
  const match = await db.matches.get(matchId);
  if (!match) return null;
  const [events, players] = await Promise.all([
    db.events.where("matchId").equals(matchId).sortBy("seq"),
    db.players.bulkGet([...match.pairA, ...match.pairB]),
  ]);
  return { match, events, players: players.filter((p): p is LocalPlayer => !!p) };
}

/** Whether the latest effective point changed ends (false before any point). */
function lastPointChangedEnds(m: MatchRecord, replayed: ReturnType<typeof replayStored>) {
  const log = replayed.state.engine.log;
  const last = log.findLastIndex((e) => e.type === "PointPlayed");
  if (last < 0) return false;
  const before = replay(m.format, log.slice(0, last));
  const after = replay(m.format, log.slice(0, last + 1));
  return before.ok && after.ok && before.state.sides?.A !== after.state.sides?.A;
}

/** `undefined` while loading, `null` if the match does not exist. */
export function useMatch(matchId: string): MatchView | null | undefined {
  const data = useLiveQuery(() => load(matchId), [matchId]);
  return useMemo(() => {
    if (data === undefined) return undefined;
    if (data === null) return null;
    const { match, events, players } = data;
    const replayed = replayStored(match, events);
    const byId = new Map(players.map((p) => [p.id, p.displayName]));
    const ids = playerIdsBySlot(match);
    const names = {
      A1: byId.get(ids.A1) ?? "?",
      A2: byId.get(ids.A2) ?? "?",
      B1: byId.get(ids.B1) ?? "?",
      B2: byId.get(ids.B2) ?? "?",
    };
    const status = statusOf(events, replayed.state);
    const endsChangedByLastPoint = status === "live" && lastPointChangedEnds(match, replayed);
    return {
      match,
      events,
      status,
      replayed,
      names,
      endsChangedByLastPoint,
      scoredHere: isScoredHere(match, events),
      leaseLost: !!match.leaseLost,
      rejected: events.filter((e: LocalEvent) => e.sync === "rejected").length,
    };
  }, [data]);
}
