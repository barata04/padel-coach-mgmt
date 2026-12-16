// The match detail's point log and one-line description (S3c §3.3). Both are worked out from
// the event log by fixed rules, never generated text, and never stored.
import {
  apply,
  initialState,
  type MatchEndReason,
  type MatchEvent,
  type MatchFormat,
  type MatchState,
  type Team,
  type TeamScore,
} from "@padel-coach-mgmt/scoring-engine";

export type PointTag =
  | "breakPoint"
  | "setPoint"
  | "matchPoint"
  | "goldenPoint"
  | "starPoint"
  | "tieBreak"
  | "matchTieBreak"
  | "changeEnds";

export interface LoggedPoint {
  readonly eventId: string;
  /** 1-based, among the match's effective points. */
  readonly number: number;
  readonly setIndex: number;
  readonly winner: Team;
  /** The score after the point: games of the set, then the game's points while it goes on. */
  readonly games: TeamScore;
  readonly points: { readonly A: string; readonly B: string } | null;
  /** The pressure the point was played under, and a change of ends right after it. */
  readonly tags: readonly PointTag[];
}

export interface PointLog {
  readonly points: readonly LoggedPoint[];
  readonly won: TeamScore;
  /** Games won against serve. */
  readonly breaks: TeamScore;
  /** Golden or Star Points played, and won by each pair. */
  readonly decisive: { readonly played: number; readonly won: TeamScore };
}

const has = (teams: readonly Team[]) => teams.length > 0;

/** Plays the effective log again, point by point. */
export function pointLog(format: MatchFormat, effective: readonly MatchEvent[]): PointLog {
  let state = initialState(format);
  const points: LoggedPoint[] = [];
  const won = { A: 0, B: 0 };
  const breaks = { A: 0, B: 0 };
  const decisive = { played: 0, won: { A: 0, B: 0 } };
  for (const event of effective) {
    const r = apply(state, event);
    if (!r.ok) break;
    state = r.state;
    const p = r.point;
    for (const m of r.milestones) {
      if (m.type === "GameWon" && m.how === "broken") breaks[m.team] += 1;
      if (m.type === "DecisivePointPlayed") {
        decisive.played += 1;
        decisive.won[m.winner] += 1;
      }
    }
    if (!p) continue;
    won[p.winner] += 1;
    const tags: PointTag[] = [];
    if (has(p.flags.isMatchPoint)) tags.push("matchPoint");
    else if (has(p.flags.isSetPoint)) tags.push("setPoint");
    if (has(p.flags.isBreakPoint)) tags.push("breakPoint");
    if (p.flags.isDecisivePoint) {
      tags.push(format.deuceMode === "star_point" ? "starPoint" : "goldenPoint");
    }
    if (p.isMatchTieBreak) tags.push("matchTieBreak");
    else if (p.isTieBreak) tags.push("tieBreak");
    if (r.milestones.some((m) => m.type === "SidesChanged")) tags.push("changeEnds");
    const set = state.sets[p.setIndex];
    const gameOn =
      state.status === "in_progress" &&
      state.sets.length - 1 === p.setIndex &&
      (state.game.pointsA > 0 || state.game.pointsB > 0);
    points.push({
      eventId: p.eventId,
      number: p.index + 1,
      setIndex: p.setIndex,
      winner: p.winner,
      games: set?.matchTieBreak ?? set?.games ?? { A: 0, B: 0 },
      points: gameOn ? state.game.display : null,
      tags,
    });
  }
  return { points, won, breaks, decisive };
}

/** How the match went, as an i18n key and its values (S3c §3.3). */
export type Description =
  | { readonly kind: "notStarted" }
  | { readonly kind: "inProgress"; readonly leader: Team | null }
  | { readonly kind: "ended"; readonly reason: MatchEndReason; readonly winner: Team | null }
  | {
      readonly kind: "straightSets" | "decidingSet" | "superTieBreak" | "comeback";
      readonly winner: Team;
    };

export function describeMatch(state: MatchState): Description {
  if (state.status === "not_started") return { kind: "notStarted" };
  if (state.status === "in_progress") {
    const { A, B } = state.setsWon;
    return { kind: "inProgress", leader: A > B ? "A" : B > A ? "B" : null };
  }
  const winner = state.winner;
  if (state.endReason && state.endReason !== "played") {
    return { kind: "ended", reason: state.endReason, winner };
  }
  if (!winner) return { kind: "ended", reason: "abandoned", winner: null };
  const lost = state.sets.filter((s) => s.winner && s.winner !== winner).length;
  if (lost === 0) return { kind: "straightSets", winner };
  if (state.sets.at(-1)?.matchTieBreak) return { kind: "superTieBreak", winner };
  if (state.sets[0]?.winner !== winner) return { kind: "comeback", winner };
  return { kind: "decidingSet", winner };
}
