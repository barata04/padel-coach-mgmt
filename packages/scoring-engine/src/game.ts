import type { DeuceMode, Team, TeamScore } from "./types.ts";

const LABELS = ["0", "15", "30", "40"] as const;
const label = (points: number): string => LABELS[points] ?? "40";

/** Display strings for a regular game ("0"…"40", "AD") or a tiebreak (plain numbers). */
export function gameDisplay(a: number, b: number, isTieBreak: boolean): { A: string; B: string } {
  if (isTieBreak) return { A: String(a), B: String(b) };
  if (a >= 3 && b >= 3) {
    if (a === b) return { A: "40", B: "40" };
    return a > b ? { A: "AD", B: "40" } : { A: "40", B: "AD" };
  }
  return { A: label(a), B: label(b) };
}

/** Is the next point decisive (golden point, or Star Point on the 3rd deuce)? */
export function isDecisivePoint(
  a: number,
  b: number,
  deuceCount: number,
  mode: DeuceMode,
): boolean {
  if (a !== b || a < 3) return false;
  if (mode === "golden_point") return true;
  return mode === "star_point" && deuceCount >= 3;
}

/** Winner of a regular game after a point, or null if the game goes on. */
export function regularGameWinner(after: TeamScore, winner: Team, decisive: boolean): Team | null {
  if (decisive) return winner;
  const loser: Team = winner === "A" ? "B" : "A";
  return after[winner] >= 4 && after[winner] - after[loser] >= 2 ? winner : null;
}

/** Winner of a tiebreak (or match tiebreak) to `target` points, win by 2. */
export function tieBreakWinner(after: TeamScore, winner: Team, target: number): Team | null {
  const loser: Team = winner === "A" ? "B" : "A";
  return after[winner] >= target && after[winner] - after[loser] >= 2 ? winner : null;
}
