// The app's tables (S3 spec §2). The match event log is append-only (ADR-001): rows in
// `match_events` are never updated or deleted. Scores are never stored; they are derived.
import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });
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
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index("players_owner_idx").on(t.ownerId)],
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
  },
  (t) => [index("matches_owner_idx").on(t.ownerId)],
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
