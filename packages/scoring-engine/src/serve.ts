import type { PlayerRef, ServeOrder, Team } from "./types.ts";

export const teamOf = (p: PlayerRef): Team => (p.startsWith("A") ? "A" : "B");

/** Four distinct players, teams alternating (e.g. A1 B1 A2 B2). */
export function isValidServeOrder(order: ServeOrder): boolean {
  const [p0, p1, p2, p3] = order;
  return (
    new Set(order).size === 4 &&
    teamOf(p0) === teamOf(p2) &&
    teamOf(p1) === teamOf(p3) &&
    teamOf(p0) !== teamOf(p1)
  );
}

/**
 * Rotation slot offset for the k-th point (0-based) of a tiebreak: the first point is
 * served once, then each player serves two points (offsets 0, 1, 1, 2, 2, 3, 3, 0, 0…).
 */
export const tieBreakServeOffset = (k: number): number => (k + 1) >> 1;

export function serverAt(order: ServeOrder, slot: number): PlayerRef {
  return order[slot % 4] as PlayerRef;
}
