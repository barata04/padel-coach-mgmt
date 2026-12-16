// The app's tables (S3 spec §2). The match event log is append-only (ADR-001): rows in
// `match_events` are never updated or deleted. Scores are never stored; they are derived.
import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });
/**
 * The id of the transaction that last wrote a row (S3b pull). A pull returns only rows written by
 * transactions older than every one still running, so a late commit is never skipped.
 */
const xid8 = customType<{ data: string; driverData: string }>({ dataType: () => "xid8" });
export const changeXid = () => xid8("change_xid").notNull().default(sql`pg_current_xact_id()`);

const owner = () =>
  text("owner_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

/** Players are global to the account (S3 D7). Ids are client-generated UUIDv7 (ADR-004). */
export const players = pgTable(
  "players",
  {
    id: text("id").primaryKey(),
    ownerId: owner(),
    displayName: text("display_name").notNull(),
    isGuest: boolean("is_guest").notNull(),
    // The optional profile (S3c D2): validated by the contracts' schemas.
    fullName: text("full_name"),
    level: real("level"),
    preferredSide: text("preferred_side"),
    dominantHand: text("dominant_hand"),
    club: text("club"),
    // S9 D11: an alias to the player this one was merged into; derived views resolve it.
    mergedInto: text("merged_into"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
    deletedAt: ts("deleted_at"),
    changeXid: changeXid(),
  },
  (t) => [
    index("players_owner_idx").on(t.ownerId),
    index("players_owner_change_idx").on(t.ownerId, t.changeXid, t.id),
  ],
);

/** A pair, unique per unordered pair of players; derived when a match is saved (S3 D7). */
export const pairs = pgTable(
  "pairs",
  {
    id: text("id").primaryKey(),
    ownerId: owner(),
    playerLow: text("player_low")
      .notNull()
      .references(() => players.id),
    playerHigh: text("player_high")
      .notNull()
      .references(() => players.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("pairs_players_uq").on(t.ownerId, t.playerLow, t.playerHigh),
    check("pairs_ordered", sql`${t.playerLow} < ${t.playerHigh}`),
  ],
);

export const matches = pgTable(
  "matches",
  {
    id: text("id").primaryKey(),
    ownerId: owner(),
    format: jsonb("format").$type<MatchFormat>().notNull(),
    playerA1: text("player_a1")
      .notNull()
      .references(() => players.id),
    playerA2: text("player_a2")
      .notNull()
      .references(() => players.id),
    playerB1: text("player_b1")
      .notNull()
      .references(() => players.id),
    playerB2: text("player_b2")
      .notNull()
      .references(() => players.id),
    pairAId: text("pair_a_id")
      .notNull()
      .references(() => pairs.id),
    pairBId: text("pair_b_id")
      .notNull()
      .references(() => pairs.id),
    context: text("context").notNull(),
    venue: text("venue"),
    court: text("court"),
    scheduledAt: ts("scheduled_at"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
    deletedAt: ts("deleted_at"),
    /** The public link's id while the match is shared (ADR-026, S5); null when not shared. */
    shareId: text("share_id").unique(),
    /** L1 (who won the point) or L2 (also how it ended), S6 D2. A UI choice: the log is the same. */
    captureLevel: text("capture_level").notNull().default("L1"),
    /**
     * The tournament fixture this match plays (S8a). No foreign key: a device may sync the match
     * before the tournament, and both are owned by the same account.
     */
    tournamentId: text("tournament_id"),
    fixtureId: text("fixture_id"),
    changeXid: changeXid(),
  },
  (t) => [
    index("matches_owner_idx").on(t.ownerId),
    index("matches_owner_change_idx").on(t.ownerId, t.changeXid, t.id),
    index("matches_tournament_idx").on(t.tournamentId),
  ],
);

/**
 * A tournament and its draw (S8a): one synced document, last write wins like players (S8 B2).
 * Results are never stored: they come from the fixtures' matches, except result-only scores.
 */
export const tournaments = pgTable(
  "tournaments",
  {
    id: text("id").primaryKey(),
    ownerId: owner(),
    name: text("name").notNull(),
    format: text("format").notNull(),
    matchFormat: jsonb("match_format").$type<MatchFormat>().notNull(),
    startsOn: date("starts_on", { mode: "string" }),
    endsOn: date("ends_on", { mode: "string" }),
    venue: text("venue"),
    courts: jsonb("courts").$type<string[]>().notNull(),
    status: text("status").notNull(),
    /** The contracts' TournamentDraw, validated on the way in. */
    draw: jsonb("draw").$type<unknown>(),
    /** The public link's id while shared (S8 D9); null when not shared. */
    shareId: text("share_id").unique(),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
    deletedAt: ts("deleted_at"),
    changeXid: changeXid(),
  },
  (t) => [index("tournaments_owner_change_idx").on(t.ownerId, t.changeXid, t.id)],
);

/** Append-only. `seq` is assigned by the server; `client_seq` is the device's position. */
export const matchEvents = pgTable(
  "match_events",
  {
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id),
    seq: integer("seq").notNull(),
    eventId: text("event_id").notNull().unique(),
    clientSeq: integer("client_seq").notNull(),
    deviceId: text("device_id").notNull(),
    leaseEpoch: integer("lease_epoch").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull(),
    clientCreatedAt: ts("client_created_at").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.seq] }),
    unique("match_events_client_seq_uq").on(t.matchId, t.clientSeq),
  ],
);

/**
 * Derived set and match summaries (S6 §3), written only by the `match-summaries` job from the
 * event log; never the truth (ADR-001). `set_index` is null for the match's row.
 */
export const matchSummaries = pgTable(
  "match_summaries",
  {
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id),
    scope: text("scope").notNull(),
    setIndex: integer("set_index"),
    basedOnSeq: integer("based_on_seq").notNull(),
    data: jsonb("data").notNull(),
    computedAt: ts("computed_at").notNull().defaultNow(),
  },
  (t) => [
    unique("match_summaries_key").on(t.matchId, t.scope, t.setIndex).nullsNotDistinct(),
    check("match_summaries_scope", sql`${t.scope} in ('set', 'match')`),
  ],
);

/** The single-writer scorer lease (ADR-004), claimed by the device that creates the match (ADR-024). */
export const matchScorerLease = pgTable("match_scorer_lease", {
  matchId: text("match_id")
    .primaryKey()
    .references(() => matches.id),
  deviceId: text("device_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  claimedAt: ts("claimed_at").notNull().defaultNow(),
  epoch: integer("epoch").notNull(),
});

/** The one-time owner setup token (S3 D2), stored hashed. At most one row. */
export const ownerSetupToken = pgTable("owner_setup_token", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: ts("expires_at").notNull(),
});

/**
 * Magic links emailed to the owner (S4 §3.6), for the per-address limit. Better Auth deletes a
 * link's verification row when it is used, so the limit keeps its own record. Rows older than a
 * day are pruned as new ones are written. No address is stored: only the owner gets links.
 */
export const magicLinkSend = pgTable(
  "magic_link_send",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    sentAt: ts("sent_at").notNull().defaultNow(),
  },
  (t) => [index("magic_link_send_sent_at_idx").on(t.sentAt)],
);
