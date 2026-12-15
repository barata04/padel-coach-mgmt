// The device's local database (ADR-014). The match event log is the source of truth (ADR-001):
// scores are always derived from `events` through the scoring engine, never stored.
import type { MatchRecord, Player, StoredEvent } from "@padel-coach-mgmt/contracts";
import Dexie, { type EntityTable, type Table } from "dexie";

export interface MetaRow {
  key: string;
  value: string;
}

export class AppDB extends Dexie {
  players!: EntityTable<Player, "id">;
  matches!: EntityTable<MatchRecord, "id">;
  /** Append-only. Primary key `[matchId+seq]`; event ids are unique across matches. */
  events!: Table<StoredEvent, [string, number]>;
  meta!: EntityTable<MetaRow, "key">;

  constructor(name = "padel-coach-mgmt") {
    super(name);
    this.version(1).stores({
      players: "id, displayName",
      matches: "id, createdAt",
      events: "[matchId+seq], matchId, &event.id",
      meta: "key",
    });
  }
}

export const db = new AppDB();
