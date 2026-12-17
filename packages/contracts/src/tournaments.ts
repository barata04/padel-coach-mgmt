// Tournaments on the wire and on the device (S8a). The draw is one document per tournament
// (S8 B-row): its shape is @padel-coach-mgmt/tournaments' Draw, checked at compile time below.
// Results live on the fixtures' matches (ADR-001); only result-only scores are in the draw.
import type * as Engine from "@padel-coach-mgmt/scoring-engine";
import type * as T from "@padel-coach-mgmt/tournaments";
import { z } from "zod";
import { Id, IsoDateTime, MatchFormat } from "./match.ts";

const Name = z.string().trim().min(1).max(80);
const TeamGames = z.object({ A: z.int().min(0).max(99), B: z.int().min(0).max(99) });

export const TournamentFormat = z.enum([
  "groups_knockout",
  "round_robin",
  "single_elim",
  "americano",
  "mexicano",
]);
export const TournamentStatus = z.enum(["draft", "running", "finished"]);
export type TournamentStatus = z.infer<typeof TournamentStatus>;

const Source = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("entry"), entryId: Id }),
  z.object({ kind: z.literal("winner"), fixtureId: Id }),
  z.object({ kind: z.literal("group"), groupId: Id, place: z.int().min(1).max(6) }),
  z.object({ kind: z.literal("best"), place: z.int().min(1).max(6), rank: z.int().min(1).max(16) }),
  z.object({ kind: z.literal("pair"), players: z.tuple([Id, Id]) }),
]);

const DrawShape = z.object({
  format: TournamentFormat,
  entries: z
    .array(
      z.object({
        id: Id,
        players: z.tuple([Id, Id]),
        seed: z.int().min(1).max(64),
        label: z.string().trim().min(1).max(40).optional(),
        withdrawn: z.boolean().optional(),
      }),
    )
    .max(64),
  groups: z
    .array(
      z.object({
        id: Id,
        name: z.string().min(1).max(4),
        entryIds: z.array(Id).min(1).max(16),
        lots: z.array(Id).max(16).optional(),
      }),
    )
    .max(16),
  fixtures: z
    .array(
      z.object({
        id: Id,
        stage: z.enum(["group", "knockout", "round"]),
        groupId: Id.optional(),
        round: z.int().min(1).max(64),
        slot: z.int().min(0).max(63).optional(),
        a: Source,
        b: Source,
        court: z.string().trim().min(1).max(40).optional(),
        time: IsoDateTime.optional(),
        result: z
          .object({
            sets: z.array(TeamGames).min(1).max(5),
            winner: z.enum(["A", "B"]).nullable(),
          })
          .optional(),
      }),
    )
    .max(1000),
  qualifiersPerGroup: z.int().min(0).max(5),
  bestOfNext: z.int().min(0).max(16),
  tieBreaks: z.array(z.enum(["won", "head_to_head", "set_diff", "game_diff", "games_won", "lot"])),
  /** Americano and Mexicano (S8b): the players, and the rounds planned. */
  social: z
    .object({
      players: z
        .array(z.object({ id: Id, level: z.number().min(0).max(10).optional() }))
        .min(4)
        .max(24),
      rounds: z.int().min(1).max(30),
    })
    .optional(),
});
export const TournamentDraw = DrawShape.refine((d) => (d.social ? true : d.entries.length >= 2), {
  message: "A draw needs at least 2 entries, or players for an Americano or Mexicano",
});
export type TournamentDraw = T.Draw;

// A parsed draw must be usable as the package's Draw: this fails to compile if they drift.
const _asDraw = (d: z.infer<typeof TournamentDraw>): T.Draw => d;
void _asDraw;

const DateOnly = z.iso.date();

export const TournamentFields = z.object({
  id: Id,
  name: Name,
  format: TournamentFormat,
  /** Snapshotted into each fixture's match when it starts. */
  matchFormat: MatchFormat,
  startsOn: DateOnly.optional(),
  endsOn: DateOnly.optional(),
  venue: z.string().trim().min(1).max(80).optional(),
  courts: z.array(z.string().trim().min(1).max(40)).max(24),
  status: TournamentStatus,
  /** Null while the entries are being entered, before the draw is made. */
  draw: TournamentDraw.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type TournamentRecord = Omit<z.infer<typeof TournamentFields>, "draw" | "matchFormat"> & {
  readonly draw: T.Draw | null;
  readonly matchFormat: Engine.MatchFormat;
};

export const TournamentUpload = TournamentFields.omit({ id: true }).extend({
  deletedAt: IsoDateTime.nullable().optional(),
});
export type TournamentUpload = z.infer<typeof TournamentUpload>;

export const TournamentSaved = z.object({ result: z.enum(["applied", "stale"]) });

export const PulledTournament = TournamentFields.extend({
  startsOn: DateOnly.nullable(),
  endsOn: DateOnly.nullable(),
  venue: z.string().nullable(),
  deletedAt: IsoDateTime.nullable(),
});
export type PulledTournament = z.infer<typeof PulledTournament>;
export const TournamentsPage = z.object({
  items: z.array(PulledTournament),
  cursor: z.string().nullable(),
  more: z.boolean(),
});
export type TournamentsPage = z.infer<typeof TournamentsPage>;

// ---------- public view (S8 D9) ----------

/** A fixture's match as the public sees it: the score only, and its live link if shared. */
export const PublicFixtureMatch = z.object({
  status: z.enum(["live", "finished"]),
  /** Games per set; a super tie-break as 1-0 once decided. */
  sets: z.array(TeamGames),
  winner: z.enum(["A", "B"]).nullable(),
  /** The current game while live: 0 15 30 40 AD, or tie-break numbers. */
  points: z.object({ A: z.string(), B: z.string() }).nullable(),
  liveShareId: z.string().nullable(),
  /** Who serves while live, for the TV court board (S10a); absent from servers before S10. */
  serverTeam: z.enum(["A", "B"]).nullable().optional(),
});
export type PublicFixtureMatch = z.infer<typeof PublicFixtureMatch>;

export const PublicTournament = z.object({
  name: z.string(),
  format: TournamentFormat,
  status: TournamentStatus,
  venue: z.string().nullable(),
  startsOn: DateOnly.nullable(),
  matchFormat: MatchFormat,
  /** Entries carry the pair's display names instead of player ids (S5 D2). */
  entries: z.array(z.object({ id: Id, name: z.string(), seed: z.int(), withdrawn: z.boolean() })),
  /** Americano and Mexicano players by id, with display names (S8b). */
  players: z.record(z.string(), z.string()),
  draw: DrawShape.omit({ entries: true }).nullable(),
  /** By fixture id, for fixtures with a started match. */
  matches: z.record(z.string(), PublicFixtureMatch),
});
export type PublicTournament = z.infer<typeof PublicTournament>;

export const TournamentShareState = z.object({ shareId: z.string().nullable() });
