// Live broadcast (S5 §2): what public viewers and the overlay receive. Derived from the
// scoring engine's state; never names beyond the pairs' display names (S5 D2), never ids of
// devices, users or the match.
import type { MatchState, PlayerRef, Team } from "@padel-coach-mgmt/scoring-engine";
import { z } from "zod";

const TeamNum = z.object({ A: z.number().int().min(0), B: z.number().int().min(0) });
const TeamSide = z.enum(["A", "B"]);
const Ref = z.enum(["A1", "A2", "B1", "B2"]);

export const LiveSet = z.object({
  A: z.number().int().min(0),
  B: z.number().int().min(0),
  /** Tie-break points of this set, or of the match tie-break that replaced it. */
  tieBreak: TeamNum.nullable(),
  matchTieBreak: z.boolean(),
  winner: TeamSide.nullable(),
  /** Pair-level numbers of an ended set (S6 D9); never per player. Absent while it's played. */
  stats: z.object({ pointsWon: TeamNum, breaks: TeamNum }).optional(),
});
export type LiveSetStats = NonNullable<z.infer<typeof LiveSet>["stats"]>;

/**
 * The match so far in pair-level numbers, for venue displays (S10 D5, D6): never per player.
 * `shots` only when some point is tagged (L2 or L3); errors include double faults.
 */
export const LiveStats = z.object({
  pointsWon: TeamNum,
  servicePoints: TeamNum,
  servicePointsWon: TeamNum,
  breakPoints: TeamNum,
  breakPointsWon: TeamNum,
  longestRun: TeamNum,
  shots: z.object({ winners: TeamNum, errors: TeamNum }).nullable(),
});
export type LiveStats = z.infer<typeof LiveStats>;

export const LivePressure = z.object({
  /** The biggest thing on the next point, as the scorer's status line shows it. */
  kind: z.enum(["match", "set", "break"]).nullable(),
  /** Who would get it by winning the point; "both" at a decisive point. */
  team: z.enum(["A", "B", "both"]).nullable(),
  /** A Golden point, or a Star Point (the 3rd deuce in star_point mode). */
  decisive: z.enum(["golden", "star"]).nullable(),
});

export const LiveSnapshot = z.object({
  status: z.enum(["scheduled", "live", "finished"]),
  /** Each pair's display names, e.g. "Ana / Rui". */
  pairs: z.object({ A: z.string(), B: z.string() }),
  /** Every set so far, the current one last. */
  sets: z.array(LiveSet),
  setsWon: TeamNum,
  /** The current set's games. */
  games: TeamNum,
  /** The current game's points as shown: 0 15 30 40 AD, or tie-break numbers. */
  points: z.object({ A: z.string(), B: z.string() }),
  isTieBreak: z.boolean(),
  isMatchTieBreak: z.boolean(),
  server: Ref.nullable(),
  serverTeam: TeamSide.nullable(),
  /** Pair A's side of the court; pair B is on the other. */
  sideA: z.enum(["left", "right"]).nullable(),
  pressure: LivePressure,
  winner: TeamSide.nullable(),
  endReason: z.enum(["played", "retired", "walkover", "abandoned", "time_limit"]).nullable(),
  scheduledAt: z.string().nullable(),
  /** The seq of the last event in this snapshot; 0 before the first. */
  lastSeq: z.number().int().min(0),
  /** When the last event reached the server; null before the first. */
  updatedAt: z.string().nullable(),
  /** The live pair stats (S10 D5); absent from servers before S10. */
  stats: LiveStats.optional(),
});
export type LiveSnapshot = z.infer<typeof LiveSnapshot>;

/** One SSE `message`: an event (type only) and the snapshot after it. `id:` is its seq. */
export const LiveMessage = z.object({
  seq: z.number().int().min(1),
  event: z.object({ type: z.string() }),
  snapshot: LiveSnapshot,
});
export type LiveMessage = z.infer<typeof LiveMessage>;

/** `event: lease` on the owner's stream (S5 D6): the match's scorer changed. */
export const LeaseNotice = z.object({
  epoch: z.number().int().min(1),
  deviceId: z.string(),
});
export type LeaseNotice = z.infer<typeof LeaseNotice>;

/** `PUT /api/matches/:id/share` body and `GET`/`PUT` response (ADR-026). */
export const ShareRequest = z.object({ enabled: z.boolean() });
export const ShareState = z.object({ shareId: z.string().nullable() });
export type ShareState = z.infer<typeof ShareState>;

export interface LiveMeta {
  readonly pairs: { readonly A: string; readonly B: string };
  readonly scheduledAt: string | null;
  readonly lastSeq: number;
  readonly updatedAt: string | null;
  /** Each ended set's pair-level numbers, by set index (S6 D9). */
  readonly setStats?: readonly (LiveSetStats | null | undefined)[];
  /** The match's live pair stats (S10 D5). */
  readonly stats?: LiveStats;
}

function pressureOf(state: MatchState): z.infer<typeof LivePressure> {
  const none = { kind: null, team: null, decisive: null } as const;
  if (state.status !== "in_progress") return none;
  const { flags } = state;
  const decisive = flags.isDecisivePoint
    ? state.format.deuceMode === "star_point"
      ? "star"
      : "golden"
    : null;
  const who = (teams: readonly Team[]) =>
    teams.length === 2 ? "both" : teams.length === 1 ? (teams[0] ?? null) : null;
  // The same order as the scorer's status line: match point, else set point; then break point.
  for (const [kind, teams] of [
    ["match", flags.isMatchPoint],
    ["set", flags.isSetPoint],
    ["break", flags.isBreakPoint],
  ] as const) {
    if (teams.length > 0) return { kind, team: who(teams), decisive };
  }
  return { ...none, decisive };
}

const teamOf = (ref: PlayerRef | null): Team | null => (ref ? (ref[0] as Team) : null);

/** The public snapshot of a match state (S5 §3). Pure: the API derives it per stream. */
export function liveSnapshot(state: MatchState, meta: LiveMeta): LiveSnapshot {
  const current = state.sets.at(-1);
  return {
    status:
      state.status === "not_started"
        ? "scheduled"
        : state.status === "in_progress"
          ? "live"
          : "finished",
    pairs: { A: meta.pairs.A, B: meta.pairs.B },
    sets: state.sets.map((s, i) => {
      const stats = s.winner !== null ? meta.setStats?.[i] : null;
      return {
        A: s.matchTieBreak ? s.matchTieBreak.A : s.games.A,
        B: s.matchTieBreak ? s.matchTieBreak.B : s.games.B,
        tieBreak: s.matchTieBreak ?? s.tieBreak,
        matchTieBreak: s.matchTieBreak !== null,
        winner: s.winner,
        ...(stats ? { stats } : {}),
      };
    }),
    setsWon: { A: state.setsWon.A, B: state.setsWon.B },
    games: { A: current?.games.A ?? 0, B: current?.games.B ?? 0 },
    points: { A: state.game.display.A, B: state.game.display.B },
    isTieBreak: state.isTieBreak,
    isMatchTieBreak: state.isMatchTieBreak,
    server: state.status === "in_progress" ? state.server : null,
    serverTeam: state.status === "in_progress" ? teamOf(state.server) : null,
    sideA: state.sides?.A ?? null,
    pressure: pressureOf(state),
    winner: state.winner,
    endReason: state.endReason,
    scheduledAt: meta.scheduledAt,
    lastSeq: meta.lastSeq,
    updatedAt: meta.updatedAt,
    ...(meta.stats ? { stats: meta.stats } : {}),
  };
}
