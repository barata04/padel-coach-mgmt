// Presets and display helpers for match formats and scores.
import {
  type MatchFormat,
  type MatchState,
  PRESETS,
  type PresetId,
  type SetScore,
} from "@padel-coach-mgmt/scoring-engine";

export const PRESET_IDS = Object.keys(PRESETS) as PresetId[];

const sameFormat = (a: MatchFormat, b: MatchFormat) => JSON.stringify(a) === JSON.stringify(b);

/** The preset a format matches, or "custom". */
export function presetOf(format: MatchFormat): PresetId | "custom" {
  return PRESET_IDS.find((id) => sameFormat(PRESETS[id], format)) ?? "custom";
}

/** One set as text: "6-4", "7-6 (7-5)", or a match tiebreak as "[10-8]". */
export function setText(set: SetScore): string {
  if (set.matchTieBreak) return `[${set.matchTieBreak.A}-${set.matchTieBreak.B}]`;
  const games = `${set.games.A}-${set.games.B}`;
  return set.tieBreak && set.winner ? `${games} (${set.tieBreak.A}-${set.tieBreak.B})` : games;
}

/**
 * What the live score shows for each pair: the current game ("30", "AD"), or a points race's
 * running score (S8 D11), which has no games.
 */
export function currentPoints(state: MatchState): { A: string; B: string } {
  if (state.format.race) {
    const g = state.sets[0]?.games ?? { A: 0, B: 0 };
    return { A: String(g.A), B: String(g.B) };
  }
  return state.game.display;
}

/** Every set played or in progress, e.g. "6-4 3-2". */
export function scoreText(state: MatchState): string {
  return state.sets.map(setText).join("  ");
}
