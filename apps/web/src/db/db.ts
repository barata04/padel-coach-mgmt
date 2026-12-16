// The device's local database (ADR-014). The match event log is the source of truth (ADR-001):
// scores are always derived from `events` through the scoring engine, never stored.
import type {
  MatchRecord,
  Player,
  StoredEvent,
  TournamentRecord,
} from "@padel-coach-mgmt/contracts";
import Dexie, { type EntityTable, type Table } from "dexie";

export interface MetaRow {
  key: string;
  value: string;
}

/** Outbox state of an event (ADR-004). Rejected events are never retried automatically. */
export type SyncStatus = "pending" | "synced" | "rejected";

export interface Rejection {
  readonly code: string;
  readonly message: string;
}

export type LocalEvent = StoredEvent & {
  readonly sync: SyncStatus;
  /** The server's position for this event, once acknowledged. */
  readonly serverSeq?: number;
  readonly rejection?: Rejection;
};

export type LocalPlayer = Player & {
  readonly updatedAt: string;
  readonly deletedAt?: string;
  /** The `updatedAt` the server last acknowledged; differs from `updatedAt` while unsynced. */
  readonly uploadedVersion?: string;
};

export type LocalMatch = MatchRecord & {
  /** Soft delete (S3 D8): hidden here, and uploaded so other devices hide it too. */
  readonly deletedAt?: string;
  /** Scored before sync existed (S2): uploaded only once the owner agrees (S3 D6). */
  readonly localOnly?: boolean;
  readonly uploadedVersion?: string;
  /** This device's scorer lease (ADR-024), once the server has the match. */
  readonly leaseEpoch?: number;
  /**
   * Another device holds the lease: nothing more is pushed for this match, and it is read-only
   * here until this device takes over (ADR-004). Set for matches pulled from another device too.
   */
  readonly leaseLost?: boolean;
  /** The server's last event seq at the last pull (S3b): newer events are pulled. */
  readonly serverLastSeq?: number;
};

/** A tournament and its draw (S8a): one synced document, last write wins (S8 D2). */
export type LocalTournament = TournamentRecord & {
  readonly deletedAt?: string;
  readonly uploadedVersion?: string;
};

export class AppDB extends Dexie {
  players!: EntityTable<LocalPlayer, "id">;
  matches!: EntityTable<LocalMatch, "id">;
  /** Append-only. Primary key `[matchId+seq]`; event ids are unique across matches. */
  events!: Table<LocalEvent, [string, number]>;
  meta!: EntityTable<MetaRow, "key">;
  tournaments!: EntityTable<LocalTournament, "id">;

  constructor(name = "padel-coach-mgmt") {
    super(name);
    this.version(1).stores({
      players: "id, displayName",
      matches: "id, createdAt",
      events: "[matchId+seq], matchId, &event.id",
      meta: "key",
    });
    // S3a: the outbox. Everything recorded before it is pending, and S2 matches wait for the
    // owner's OK before they leave the device (S3 D6).
    this.version(2)
      .stores({ events: "[matchId+seq], matchId, &event.id, sync" })
      .upgrade(async (tx) => {
        await tx
          .table("events")
          .toCollection()
          .modify((e: { sync?: SyncStatus }) => {
            e.sync = "pending";
          });
        await tx
          .table("players")
          .toCollection()
          .modify((p: { createdAt: string; updatedAt?: string }) => {
            p.updatedAt = p.createdAt;
          });
        await tx
          .table("matches")
          .toCollection()
          .modify((m: { localOnly?: boolean }) => {
            m.localOnly = true;
          });
      });
    // S8a: tournaments. Matches gain an optional tournament and fixture id (no index needed).
    this.version(3).stores({ tournaments: "id, updatedAt" });
  }
}

export const db = new AppDB();
