// Public types of the scoring engine (docs/specs/S1-scoring-engine.md §3).

export type Team = "A" | "B";
export type PlayerRef = "A1" | "A2" | "B1" | "B2";
export type DeuceMode = "advantage" | "golden_point" | "star_point";
export type Side = "left" | "right";

/** Which end team A plays from; team B is always on the other end. */
export interface Sides {
  readonly A: Side;
}

/** Serving rotation. Teams must alternate, e.g. `["A1", "B1", "A2", "B2"]`. */
export type ServeOrder = readonly [PlayerRef, PlayerRef, PlayerRef, PlayerRef];

export type FinalSet =
  | { readonly kind: "standard" }
  | { readonly kind: "advantage_set" }
  | { readonly kind: "match_tiebreak"; readonly points: number };

export interface MatchFormat {
  readonly bestOf: 1 | 3 | 5;
  /** 6 standard, 4 short sets. */
  readonly gamesPerSet: number;
  /** Games each at which a tiebreak is played (6 → 6-6); `null` = advantage set. */
  readonly tieBreakAt: number | null;
  readonly tieBreakPoints: number;
  readonly deuceMode: DeuceMode;
  readonly finalSet: FinalSet;
  /**
   * A points race (S8 D11, Americano and Mexicano): the match ends after `totalPoints` points
   * played, each counting once for its pair, with no games, sets, deuce or tiebreaks. The race
   * score is kept as the single set's `games`. The serve passes every `servesPerTurn` points in
   * the serve order; ends never change. The other fields are ignored.
   */
  readonly race?: RaceFormat;
}

export interface RaceFormat {
  readonly totalPoints: number;
  readonly servesPerTurn: number;
}

export type PointOutcomeKind =
  "winner" | "unforced_error" | "forced_error" | "double_fault" | "ace";

export interface PointDetail {
  readonly outcome?: PointOutcomeKind;
  readonly byPlayer?: PlayerRef;
  readonly shotType?: string;
  readonly zone?: string;
  /** Who actually received (decisive-point picker); absent = unknown. */
  readonly receiver?: PlayerRef;
}

export type MatchEndReason = "retired" | "walkover" | "abandoned" | "time_limit";

export type MatchEvent =
  | {
      readonly type: "MatchStarted";
      readonly id: string;
      readonly firstServer: PlayerRef;
      readonly serveOrder: ServeOrder;
      readonly startSide: Sides;
    }
  | {
      readonly type: "PointPlayed";
      readonly id: string;
      readonly winner: Team;
      readonly detail?: PointDetail;
    }
  /**
   * How a point ended and by whom (L2, S6 D1). Never changes the score; the latest annotation
   * of a point wins over earlier ones and over the point's own `detail`.
   */
  | {
      readonly type: "PointAnnotated";
      readonly id: string;
      readonly targetEventId: string;
      readonly outcome: PointOutcomeKind;
      /** Filled in with the server for an ace or a double fault when absent. */
      readonly byPlayer?: PlayerRef;
      /** L3 (S9 D3, D6): the point's last shot, a code from the contracts' shot taxonomy. */
      readonly shotType?: string;
      /** L3 (S9 D4): where that shot was hit from, e.g. "T-R". */
      readonly zone?: string;
    }
  /**
   * Who plays drive (the right side) and who plays revés for a pair (S9 D2), from the start or
   * a set's start. The receiver of each point is derived from it.
   */
  | {
      readonly type: "PositionsSet";
      readonly id: string;
      readonly team: Team;
      readonly drive: PlayerRef;
      readonly reves: PlayerRef;
    }
  /**
   * Undo. The target is a PointPlayed, PointAnnotated, ServerChosen, ServeOrderChanged,
   * SidesCorrected or PositionsSet.
   */
  | { readonly type: "PointVoided"; readonly id: string; readonly targetEventId: string }
  /** Which player of the pair due to serve serves now; only in a server choice window (spec §4.4). */
  | { readonly type: "ServerChosen"; readonly id: string; readonly player: PlayerRef }
  | { readonly type: "ServeOrderChanged"; readonly id: string; readonly serveOrder: ServeOrder }
  | { readonly type: "SidesCorrected"; readonly id: string; readonly sides: Sides }
  | {
      readonly type: "MatchEnded";
      readonly id: string;
      readonly reason: MatchEndReason;
      readonly winner?: Team;
    };

export interface TeamScore {
  readonly A: number;
  readonly B: number;
}

export interface SetScore {
  readonly games: TeamScore;
  /** Points of the set's tiebreak, if one was (or is being) played. */
  readonly tieBreak: TeamScore | null;
  /** Points of the match tiebreak that replaces the deciding set, if any. */
  readonly matchTieBreak: TeamScore | null;
  readonly winner: Team | null;
}

/** The current game (or tiebreak). In a tiebreak, points are the tiebreak points. */
export interface GameScore {
  readonly pointsA: number;
  readonly pointsB: number;
  /** "0" | "15" | "30" | "40" | "AD" in a game; the plain number in a tiebreak. */
  readonly display: { readonly A: string; readonly B: string };
}

/**
 * Flags for the NEXT point. Each lists the teams that would achieve it by winning
 * that point: empty, one team, or both (at a golden/star point both have game point).
 */
export interface PressureFlags {
  readonly isGamePoint: readonly Team[];
  readonly isBreakPoint: readonly Team[];
  readonly isSetPoint: readonly Team[];
  readonly isMatchPoint: readonly Team[];
  /** Golden point, or Star Point (3rd deuce in star_point mode). */
  readonly isDecisivePoint: boolean;
}

export type MatchStatus = "not_started" | "in_progress" | "finished";

/** Bookkeeping the engine needs to keep `apply` pure. Not part of the score. */
export interface EngineInternals {
  /** Index into `serveOrder` of the player serving the current game (or the tiebreak's first point). */
  readonly serverIndex: number;
  /** Effective events applied so far (no voided events, no void markers). */
  readonly log: readonly MatchEvent[];
  /** Every event id seen, with its type (including voided events and void markers). */
  readonly seen: Readonly<Record<string, MatchEvent["type"]>>;
  /** Ids of voided events. */
  readonly voided: readonly string[];
  /** `pointCount` when the server was last chosen (MatchStarted or ServerChosen); -1 = never. */
  readonly serverChosenAt: number;
}

export interface MatchState {
  readonly format: MatchFormat;
  readonly status: MatchStatus;
  readonly winner: Team | null;
  /** How the match ended: `played` to completion, or a `MatchEnded` reason. */
  readonly endReason: "played" | MatchEndReason | null;
  /** Every set so far; while in progress, the last one is the current set. */
  readonly sets: readonly SetScore[];
  readonly setsWon: TeamScore;
  readonly game: GameScore;
  readonly isTieBreak: boolean;
  readonly isMatchTieBreak: boolean;
  /** Times the current game has been level at 40-40 or beyond. */
  readonly deuceCount: number;
  readonly server: PlayerRef | null;
  readonly serveOrder: ServeOrder | null;
  readonly sides: Sides | null;
  /** Each pair's drive and revés players, once set (S9 D2). */
  readonly positions: Positions;
  readonly flags: PressureFlags;
  /**
   * The pair whose server must be chosen now (a server choice window is open and no choice
   * was made in it yet), else `null`. The engine does not enforce it; the UI does (spec §4.4).
   */
  readonly serverChoiceDue: Team | null;
  /** Effective points played in the match. */
  readonly pointCount: number;
  readonly engine: EngineInternals;
}

export interface PairPositions {
  readonly drive: PlayerRef;
  readonly reves: PlayerRef;
}

export type Positions = { readonly [T in Team]?: PairPositions };

export interface ScoreSnapshot {
  readonly setsWon: TeamScore;
  readonly games: TeamScore;
  readonly points: TeamScore;
  readonly display: { readonly A: string; readonly B: string };
}

/** One per effective point: the input for analytics. */
export interface PointRecord {
  readonly eventId: string;
  /** 0-based index among the match's effective points. */
  readonly index: number;
  readonly setIndex: number;
  /** 0-based game number within the set (a tiebreak is the game after the last regular one). */
  readonly gameIndex: number;
  /** 0-based point number within the game (or tiebreak). */
  readonly pointIndex: number;
  readonly server: PlayerRef;
  readonly receiver: PlayerRef | null;
  readonly isTieBreak: boolean;
  readonly isMatchTieBreak: boolean;
  readonly scoreBefore: ScoreSnapshot;
  readonly winner: Team;
  readonly flags: PressureFlags;
  readonly detail: PointDetail | undefined;
}

export type Milestone =
  | {
      readonly type: "GameWon";
      readonly team: Team;
      readonly how: "held" | "broken";
      readonly setIndex: number;
      readonly gameIndex: number;
    }
  | {
      readonly type: "SetWon";
      readonly team: Team;
      readonly setIndex: number;
      readonly score: SetScore;
    }
  | { readonly type: "TieBreakStarted"; readonly setIndex: number }
  | { readonly type: "MatchTieBreakStarted"; readonly setIndex: number }
  | {
      readonly type: "DecisivePointPlayed";
      readonly kind: "golden_point" | "star_point";
      readonly winner: Team;
      readonly setIndex: number;
      readonly gameIndex: number;
    }
  | {
      readonly type: "MatchWon";
      readonly team: Team;
      readonly reason: "played" | MatchEndReason;
    }
  | { readonly type: "SidesChanged"; readonly sides: Sides };

export type ErrorCode =
  | "MATCH_NOT_STARTED"
  | "MATCH_ALREADY_STARTED"
  | "MATCH_FINISHED"
  | "UNKNOWN_VOID_TARGET"
  | "TARGET_ALREADY_VOIDED"
  | "INVALID_VOID_TARGET"
  | "SERVE_ORDER_CHANGE_MID_SET"
  | "POSITIONS_MID_SET"
  | "INVALID_POSITIONS"
  | "INVALID_SERVE_ORDER"
  | "WINNER_REQUIRED"
  | "DUPLICATE_EVENT_ID"
  | "SERVER_CHOICE_CLOSED"
  | "WRONG_PAIR_TO_SERVE"
  | "UNKNOWN_ANNOTATION_TARGET"
  | "INVALID_ANNOTATION_TARGET"
  | "OUTCOME_MISMATCH"
  | "INVALID_ANNOTATION_PLAYER";

export interface EngineError {
  readonly code: ErrorCode;
  readonly message: string;
  /** Id of the event that was rejected. */
  readonly eventId: string;
}

export type Result<T> =
  ({ readonly ok: true } & T) | { readonly ok: false; readonly error: EngineError };

export interface ApplyOutput {
  readonly state: MatchState;
  readonly milestones: readonly Milestone[];
  readonly point?: PointRecord;
  /** For a PointAnnotated: the tagged point's record, with its new detail. */
  readonly annotated?: PointRecord;
}

export interface ReplayOutput {
  readonly state: MatchState;
  readonly milestones: readonly Milestone[];
  readonly points: readonly PointRecord[];
}
