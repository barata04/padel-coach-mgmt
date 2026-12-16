// Pure helpers that map the stored match to the engine's slots and derived status.
import type { MatchRecord, StoredEvent } from "@padel-coach-mgmt/contracts";
import {
  type MatchEvent,
  type MatchState,
  type PlayerRef,
  type ReplayOutput,
  replay,
  type ServeOrder,
  type Team,
} from "@padel-coach-mgmt/scoring-engine";

export type MatchStatus = "scheduled" | "live" | "finished";

export const PLAYER_REFS: readonly PlayerRef[] = ["A1", "A2", "B1", "B2"];
export const other = (t: Team): Team => (t === "A" ? "B" : "A");
export const teamOf = (p: PlayerRef): Team => (p.startsWith("A") ? "A" : "B");
export const pairOf = (t: Team): readonly [PlayerRef, PlayerRef] =>
  t === "A" ? ["A1", "A2"] : ["B1", "B2"];

type Side = "drive" | "reves" | "both" | undefined;

/**
 * A pair's positions from its players' preferred sides (S9 D2): known when one prefers drive
 * and the other doesn't, or one prefers revés and the other doesn't; else unknown (null).
 */
export function positionsFromSides(
  team: Team,
  first: Side,
  second: Side,
): { drive: PlayerRef; reves: PlayerRef } | null {
  const [p1, p2] = pairOf(team);
  if (first === "drive" && second !== "drive") return { drive: p1, reves: p2 };
  if (second === "drive" && first !== "drive") return { drive: p2, reves: p1 };
  if (first === "reves" && second !== "reves") return { drive: p2, reves: p1 };
  if (second === "reves" && first !== "reves") return { drive: p1, reves: p2 };
  return null;
}

/** Player id in each engine slot: A1/A2 = pair A's form slots 1/2, B1/B2 likewise. */
export function playerIdsBySlot(m: MatchRecord): Record<PlayerRef, string> {
  return { A1: m.pairA[0], A2: m.pairA[1], B1: m.pairB[0], B2: m.pairB[1] };
}

/**
 * The serve order for MatchStarted. Only the first server is known at the start (S1 §4.4):
 * the first server's partner serves game 3; the other pair's order is a placeholder until its
 * player is chosen at game 2.
 */
export function initialServeOrder(firstServer: PlayerRef): ServeOrder {
  const [p1, p2] = pairOf(teamOf(firstServer));
  const partner = firstServer === p1 ? p2 : p1;
  const [o1, o2] = pairOf(other(teamOf(firstServer)));
  return [firstServer, o1, partner, o2];
}

export function statusOf(events: readonly StoredEvent[], state: MatchState | null): MatchStatus {
  if (events.length === 0 || !state || state.status === "not_started") return "scheduled";
  return state.status === "finished" ? "finished" : "live";
}

/** Replays a match's stored events. A stored log always replays (it is validated on write). */
export function replayStored(m: MatchRecord, events: readonly StoredEvent[]): ReplayOutput {
  const r = replay(
    m.format,
    events.map((e) => e.event),
  );
  if (!r.ok) throw new Error(`Stored log of match ${m.id} does not replay: ${r.error.message}`);
  return r;
}

/** Event types the UI's undo can cancel (S1 §4.7); a tag is undone before its point (S6). */
export const UNDOABLE_TYPES: ReadonlySet<MatchEvent["type"]> = new Set([
  "PointPlayed",
  "PointAnnotated",
  "ServerChosen",
  "ServeOrderChanged",
  "SidesCorrected",
]);

/** The latest effective event that undo would cancel, if any. */
export function latestUndoable(state: MatchState): MatchEvent | undefined {
  return state.engine.log.findLast((e) => UNDOABLE_TYPES.has(e.type));
}
