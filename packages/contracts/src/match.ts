// Zod schemas for the scoring engine's shapes and the locally stored match (S2 D7; S1 §2).
// The compile-time checks at the bottom keep them in step with the engine's types.
import type * as Engine from "@padel-coach-mgmt/scoring-engine";
import { z } from "zod";
import { ShotCode, ZoneCode } from "./shots.ts";

export const Id = z.string().min(1).max(64);
export const IsoDateTime = z.iso.datetime({ offset: true });

export const Team = z.enum(["A", "B"]);
export const PlayerRef = z.enum(["A1", "A2", "B1", "B2"]);
export const Side = z.enum(["left", "right"]);
export const Sides = z.object({ A: Side });
export const ServeOrder = z.tuple([PlayerRef, PlayerRef, PlayerRef, PlayerRef]);
export const DeuceMode = z.enum(["advantage", "golden_point", "star_point"]);

export const FinalSet = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("standard") }),
  z.object({ kind: z.literal("advantage_set") }),
  z.object({ kind: z.literal("match_tiebreak"), points: z.union([z.literal(7), z.literal(10)]) }),
]);

export const MatchFormat = z
  .object({
    bestOf: z.union([z.literal(1), z.literal(3), z.literal(5)]),
    gamesPerSet: z.int().min(1).max(12),
    tieBreakAt: z.int().min(1).max(12).nullable(),
    tieBreakPoints: z.int().min(1).max(21),
    deuceMode: DeuceMode,
    finalSet: FinalSet,
    /** A points race for Americano and Mexicano (S8 D11). */
    race: z
      .object({ totalPoints: z.int().min(1).max(99), servesPerTurn: z.int().min(1).max(8) })
      .optional(),
  })
  .refine((f) => f.tieBreakAt === null || f.tieBreakAt <= f.gamesPerSet, {
    message: "tieBreakAt must not exceed gamesPerSet",
    path: ["tieBreakAt"],
  });

export const PointOutcomeKind = z.enum([
  "winner",
  "unforced_error",
  "forced_error",
  "double_fault",
  "ace",
]);

export const PointDetail = z.object({
  outcome: PointOutcomeKind.optional(),
  byPlayer: PlayerRef.optional(),
  shotType: z.string().max(64).optional(),
  zone: z.string().max(64).optional(),
  receiver: PlayerRef.optional(),
});

export const MatchEndReason = z.enum(["retired", "walkover", "abandoned", "time_limit"]);

export const MatchEvent = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("MatchStarted"),
    id: Id,
    firstServer: PlayerRef,
    serveOrder: ServeOrder,
    startSide: Sides,
  }),
  z.object({
    type: z.literal("PointPlayed"),
    id: Id,
    winner: Team,
    detail: PointDetail.optional(),
  }),
  z.object({ type: z.literal("PointVoided"), id: Id, targetEventId: Id }),
  z.object({
    type: z.literal("PointAnnotated"),
    id: Id,
    targetEventId: Id,
    outcome: PointOutcomeKind,
    byPlayer: PlayerRef.optional(),
    /** L3 (S9 D3): an unknown code is rejected. */
    shotType: ShotCode.optional(),
    zone: ZoneCode.optional(),
  }),
  z.object({
    type: z.literal("PositionsSet"),
    id: Id,
    team: Team,
    drive: PlayerRef,
    reves: PlayerRef,
  }),
  z.object({ type: z.literal("ServerChosen"), id: Id, player: PlayerRef }),
  z.object({ type: z.literal("ServeOrderChanged"), id: Id, serveOrder: ServeOrder }),
  z.object({ type: z.literal("SidesCorrected"), id: Id, sides: Sides }),
  z.object({
    type: z.literal("MatchEnded"),
    id: Id,
    reason: MatchEndReason,
    winner: Team.optional(),
  }),
]);
/** Parsed events are the engine's events (checked below). */
export type MatchEvent = Engine.MatchEvent;
export type MatchFormat = Engine.MatchFormat;

/** `drive` plays the right side, `reves` the left (domain model §2; S3c D2). */
export const PREFERRED_SIDES = ["drive", "reves", "both"] as const;
export const PreferredSide = z.enum(PREFERRED_SIDES);
export type PreferredSide = z.infer<typeof PreferredSide>;
export const DOMINANT_HANDS = ["right", "left"] as const;
export const DominantHand = z.enum(DOMINANT_HANDS);
export type DominantHand = z.infer<typeof DominantHand>;
/** Playing level, 1.0 to 7.0 in steps of 0.5 (S3c §3.5). */
export const PLAYER_LEVELS = Array.from({ length: 13 }, (_, i) => 1 + i / 2);
export const PlayerLevel = z
  .number()
  .min(1)
  .max(7)
  .refine((n) => Number.isInteger(n * 2), { message: "Levels go in steps of 0.5" });

/** The optional profile of a player (S3c D2). A guest can be a name alone. */
export const PlayerProfileFields = {
  fullName: z.string().trim().min(1).max(120),
  level: PlayerLevel,
  preferredSide: PreferredSide,
  dominantHand: DominantHand,
  club: z.string().trim().min(1).max(80),
};
export const PLAYER_PROFILE_KEYS = Object.keys(PlayerProfileFields) as (
  | "fullName"
  | "level"
  | "preferredSide"
  | "dominantHand"
  | "club"
)[];

/** A player in the local players list. */
export const Player = z.object({
  id: Id,
  displayName: z.string().trim().min(1).max(60),
  isGuest: z.boolean(),
  createdAt: IsoDateTime,
  fullName: PlayerProfileFields.fullName.optional(),
  level: PlayerProfileFields.level.optional(),
  preferredSide: PlayerProfileFields.preferredSide.optional(),
  dominantHand: PlayerProfileFields.dominantHand.optional(),
  club: PlayerProfileFields.club.optional(),
  /**
   * Merged into another player (S9 D11): every derived view counts this player as that one.
   * Events and matches keep the original id; removing it unmerges.
   */
  mergedInto: Id.optional(),
});
export type Player = z.infer<typeof Player>;

/** Two player ids: slot 1 and slot 2 of a pair (A1/A2 or B1/B2 in the engine). */
export const PairPlayers = z.tuple([Id, Id]);

/**
 * A match as stored on the device. Its status and score are never stored: they are derived
 * from its events (ADR-001). A match with no events is scheduled and may still be edited.
 */
/** L1 who won, L2 how it ended (S6 D2), L3 also the last shot and its zone (S9a). */
export const CaptureLevel = z.enum(["L1", "L2", "L3"]);
export type CaptureLevel = z.infer<typeof CaptureLevel>;

export const MatchFields = z.object({
  id: Id,
  format: MatchFormat,
  pairA: PairPlayers,
  pairB: PairPlayers,
  context: z.enum(["friendly", "league", "tournament"]),
  venue: z.string().trim().max(80).optional(),
  court: z.string().trim().max(40).optional(),
  scheduledAt: IsoDateTime.optional(),
  /** L1 or L2 capture (S6 D2); absent means L1. Changeable during the match. */
  captureLevel: CaptureLevel.optional(),
  /** A tournament fixture's match (S8a): set when the fixture starts, never changed after. */
  tournamentId: Id.optional(),
  fixtureId: Id.optional(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});

export const fourDifferentPlayers = <
  T extends { pairA: readonly string[]; pairB: readonly string[] },
>(
  m: T,
) => new Set([...m.pairA, ...m.pairB]).size === 4;

export const MatchRecord = MatchFields.refine(fourDifferentPlayers, {
  message: "The four players must be different",
  path: ["pairB"],
});
export type MatchRecord = Omit<z.infer<typeof MatchRecord>, "format"> & {
  readonly format: Engine.MatchFormat;
};

/** One event of a match's append-only log, with its position and origin. */
export const StoredEvent = z.object({
  matchId: Id,
  seq: z.int().min(1),
  createdAt: IsoDateTime,
  deviceId: Id,
  event: MatchEvent,
});
export type StoredEvent = Omit<z.infer<typeof StoredEvent>, "event"> & {
  readonly event: Engine.MatchEvent;
};

// ---------- compile-time checks against the engine's types ----------
type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

const _event: z.ZodType<Engine.MatchEvent> = MatchEvent;
const _format: z.ZodType<Engine.MatchFormat> = MatchFormat;
export type _EventTypesMatch = Expect<
  Equal<z.infer<typeof MatchEvent>["type"], Engine.MatchEvent["type"]>
>;
void _event;
void _format;
