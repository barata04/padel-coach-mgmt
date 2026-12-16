import type { MatchFormat } from "./types.ts";

const isPositiveInt = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1;

/**
 * Throws on an invalid format. Formats are validated (Zod) before they reach the
 * engine, so an invalid one here is a programmer error, not a domain error.
 */
export function assertValidFormat(f: MatchFormat): void {
  const fail = (why: string): never => {
    throw new Error(`Invalid MatchFormat: ${why}`);
  };
  if (f.bestOf !== 1 && f.bestOf !== 3 && f.bestOf !== 5) fail("bestOf must be 1, 3 or 5");
  if (!isPositiveInt(f.gamesPerSet)) fail("gamesPerSet must be a positive integer");
  if (f.tieBreakAt !== null && (!isPositiveInt(f.tieBreakAt) || f.tieBreakAt > f.gamesPerSet)) {
    fail("tieBreakAt must be null or an integer from 1 to gamesPerSet");
  }
  if (!isPositiveInt(f.tieBreakPoints)) fail("tieBreakPoints must be a positive integer");
  if (!["advantage", "golden_point", "star_point"].includes(f.deuceMode)) fail("unknown deuceMode");
  if (f.race !== undefined) {
    const { totalPoints, servesPerTurn } = f.race;
    if (!isPositiveInt(totalPoints) || totalPoints > 99) fail("race totalPoints must be 1 to 99");
    if (!isPositiveInt(servesPerTurn) || servesPerTurn > 8) {
      fail("race servesPerTurn must be 1 to 8");
    }
  }
  switch (f.finalSet.kind) {
    case "standard":
    case "advantage_set":
      break;
    case "match_tiebreak":
      if (f.finalSet.points !== 7 && f.finalSet.points !== 10) {
        fail("a match tiebreak is played to 7 or 10 points");
      }
      break;
    default:
      fail("unknown finalSet kind");
  }
}

/** Sets a team needs to win the match. */
export const setsToWin = (f: MatchFormat): number => (f.bestOf + 1) / 2;

/** Points needed to win a match tiebreak (0 if the format has none). */
export const matchTieBreakPoints = (f: MatchFormat): number =>
  f.finalSet.kind === "match_tiebreak" ? f.finalSet.points : 0;

/** Whether a set (deciding or not) is decided by a tiebreak at tieBreakAt-all. */
export const setHasTieBreak = (f: MatchFormat, deciding: boolean): boolean =>
  f.tieBreakAt !== null && !(deciding && f.finalSet.kind === "advantage_set");
