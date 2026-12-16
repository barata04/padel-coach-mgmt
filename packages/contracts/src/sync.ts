// The sync API's request and response shapes (ADR-004; S3 spec §3).
import { z } from "zod";
import {
  fourDifferentPlayers,
  Id,
  IsoDateTime,
  MatchFields,
  PlayerProfileFields,
} from "./match.ts";

/** Every sync request names the sending device (ADR-004, ADR-024). */
export const DEVICE_ID_HEADER = "x-device-id";
/** At most this many events per push (S3 §3). */
export const MAX_PUSH_BATCH = 200;

const DeletedAt = IsoDateTime.nullable().optional();

/** Profile fields on the wire: null clears one; an older app that leaves them out still syncs. */
const ProfileOnWire = {
  fullName: PlayerProfileFields.fullName.nullable().optional(),
  level: PlayerProfileFields.level.nullable().optional(),
  preferredSide: PlayerProfileFields.preferredSide.nullable().optional(),
  dominantHand: PlayerProfileFields.dominantHand.nullable().optional(),
  club: PlayerProfileFields.club.nullable().optional(),
  /** S9 D11: null unmerges. */
  mergedInto: Id.nullable().optional(),
};

export const PlayerUpload = z.object({
  displayName: z.string().trim().min(1).max(60),
  isGuest: z.boolean(),
  ...ProfileOnWire,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  deletedAt: DeletedAt,
});
export type PlayerUpload = z.infer<typeof PlayerUpload>;

export const MatchUpload = MatchFields.omit({ id: true })
  .extend({ deletedAt: DeletedAt })
  .refine(fourDifferentPlayers, { message: "The four players must be different", path: ["pairB"] });
export type MatchUpload = z.infer<typeof MatchUpload>;

export const Lease = z.object({ deviceId: Id, epoch: z.int().min(1) });
export type Lease = z.infer<typeof Lease>;

/** `stale`: the server already has this copy or a newer one (last write wins, S3 D8). */
export const PlayerSaved = z.object({ result: z.enum(["applied", "stale"]) });
export const MatchSaved = z.object({
  result: z.enum(["created", "updated", "stale"]),
  lease: Lease,
});

/**
 * One event to push. The event itself is checked one by one on the server, so a malformed
 * event is rejected on its own (`INVALID_EVENT`) instead of failing the whole batch.
 */
export const PushedEvent = z.object({
  clientSeq: z.int().min(1),
  createdAt: IsoDateTime,
  event: z.looseObject({ id: Id, type: z.string().min(1).max(64) }),
});
export type PushedEvent = z.infer<typeof PushedEvent>;

export const PushRequest = z.object({
  leaseEpoch: z.int().min(1),
  events: z.array(PushedEvent).min(1).max(MAX_PUSH_BATCH),
});
export type PushRequest = z.infer<typeof PushRequest>;

export const EventAck = z.discriminatedUnion("status", [
  z.object({ eventId: Id, status: z.literal("accepted"), seq: z.int().min(1) }),
  z.object({
    eventId: Id,
    status: z.literal("rejected"),
    /** `ENGINE_REJECTED:<engine code>`, `INVALID_EVENT`, `EVENT_ID_CONFLICT`, `SEQ_CONFLICT`, `PRECEDING_EVENT_REJECTED`. */
    code: z.string(),
    message: z.string(),
  }),
]);
export type EventAck = z.infer<typeof EventAck>;

export const PushResponse = z.object({ results: z.array(EventAck) });
export type PushResponse = z.infer<typeof PushResponse>;

/** Errors for a whole request. Rejected events are never retried automatically. */
export const ApiErrorCode = z.enum([
  "UNAUTHENTICATED",
  "DEVICE_ID_REQUIRED",
  "INVALID_REQUEST",
  "MATCH_NOT_FOUND",
  "UNKNOWN_PLAYERS",
  "FORBIDDEN",
  "LEASE_LOST",
  "STALE_EPOCH",
  /** Retryable: resend from `expectedClientSeq`. */
  "OUT_OF_ORDER",
  /** A share link that doesn't exist or was turned off (S5). */
  "NOT_FOUND",
  /** Retryable after `Retry-After`: too many live streams (S5 D7). */
  "BUSY",
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;

export const ApiError = z.object({
  code: ApiErrorCode,
  message: z.string(),
  lease: Lease.optional(),
  expectedClientSeq: z.int().min(1).optional(),
});
export type ApiError = z.infer<typeof ApiError>;

/** The owner's first passkey is registered with the setup token (S3 D2). */
export const SETUP_TOKEN_CONTEXT_PREFIX = "owner-setup:";

// ---------- pull (S3b) ----------

/** Pages of changes since a cursor. Ask again with `cursor` while `more` is true. */
const PageFields = { cursor: z.string().nullable(), more: z.boolean() };

export const PulledPlayer = z.object({
  id: Id,
  displayName: z.string(),
  isGuest: z.boolean(),
  fullName: z.string().nullable(),
  level: z.number().nullable(),
  preferredSide: PlayerProfileFields.preferredSide.nullable(),
  dominantHand: PlayerProfileFields.dominantHand.nullable(),
  club: z.string().nullable(),
  mergedInto: z.string().nullish(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  deletedAt: IsoDateTime.nullable(),
});
export type PulledPlayer = z.infer<typeof PulledPlayer>;
export const PlayersPage = z.object({ items: z.array(PulledPlayer), ...PageFields });
export type PlayersPage = z.infer<typeof PlayersPage>;

export const PulledMatch = MatchFields.extend({
  venue: z.string().nullable(),
  court: z.string().nullable(),
  scheduledAt: IsoDateTime.nullable(),
  deletedAt: IsoDateTime.nullable(),
  /** Absent from servers before S8a. */
  tournamentId: Id.nullish(),
  fixtureId: Id.nullish(),
  /** Who scores it now (ADR-004, ADR-024). */
  lease: Lease,
  /** The server's last event seq (0: none yet). */
  lastSeq: z.int().min(0),
});
export type PulledMatch = z.infer<typeof PulledMatch>;
export const MatchesPage = z.object({ items: z.array(PulledMatch), ...PageFields });
export type MatchesPage = z.infer<typeof MatchesPage>;

export const PulledEvent = z.object({
  seq: z.int().min(1),
  deviceId: Id,
  createdAt: IsoDateTime,
  event: z.looseObject({ id: Id, type: z.string() }),
});
export type PulledEvent = z.infer<typeof PulledEvent>;
export const EventsPage = z.object({ events: z.array(PulledEvent), more: z.boolean() });
export type EventsPage = z.infer<typeof EventsPage>;

export const LeaseResponse = z.object({ lease: Lease });
export type LeaseResponse = z.infer<typeof LeaseResponse>;
