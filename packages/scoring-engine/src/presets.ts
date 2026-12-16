import type { MatchFormat } from "./types.ts";

/** FIP professional format (2026): best of 3, tiebreak at 6-6, Star Point. */
export const FIP_PRO_2026: MatchFormat = {
  bestOf: 3,
  gamesPerSet: 6,
  tieBreakAt: 6,
  tieBreakPoints: 7,
  deuceMode: "star_point",
  finalSet: { kind: "standard" },
};

/** Typical club match: golden point, super tiebreak to 10 instead of a third set. */
export const CLUB_STANDARD: MatchFormat = {
  bestOf: 3,
  gamesPerSet: 6,
  tieBreakAt: 6,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "match_tiebreak", points: 10 },
};

/** Short sets to 4 (tiebreak at 4-4), golden point, super tiebreak to 10. */
export const MINI_SETS: MatchFormat = {
  bestOf: 3,
  gamesPerSet: 4,
  tieBreakAt: 4,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "match_tiebreak", points: 10 },
};

/** One set to 6 with a tiebreak at 6-6, golden point. */
export const SINGLE_SET: MatchFormat = {
  bestOf: 1,
  gamesPerSet: 6,
  tieBreakAt: 6,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "standard" },
};

/**
 * A points race to `totalPoints` (S8 D11): 16, 21, 24 or 32 are the common club totals; 21 is
 * the default. Not a preset of the match form: races are for Americano and Mexicano rounds.
 */
export function raceFormat(totalPoints = 21, servesPerTurn = 4): MatchFormat {
  return { ...SINGLE_SET, race: { totalPoints, servesPerTurn } };
}

export const RACE_TOTALS = [16, 21, 24, 32] as const;

export const PRESETS = {
  FIP_PRO_2026,
  CLUB_STANDARD,
  MINI_SETS,
  SINGLE_SET,
} as const satisfies Record<string, MatchFormat>;

export type PresetId = keyof typeof PRESETS;
