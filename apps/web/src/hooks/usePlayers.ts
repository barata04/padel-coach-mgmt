// The players on this device with their stats from finished matches (S3c D2).
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { db, type LocalPlayer } from "@/db/db";
import { type PlayerStats, playerStats } from "@/domain/stats";
import { useMatchList } from "./useMatchList";

export interface PlayerRow {
  readonly player: LocalPlayer;
  readonly stats: PlayerStats | undefined;
}

export function usePlayers(): PlayerRow[] | undefined {
  const players = useLiveQuery(() =>
    db.players
      .orderBy("displayName")
      .filter((p) => !p.deletedAt)
      .toArray(),
  );
  const matches = useMatchList();
  return useMemo(() => {
    if (!players || !matches) return undefined;
    const stats = playerStats(matches.map((m) => m.facts));
    return players.map((player) => ({ player, stats: stats.get(player.id) }));
  }, [players, matches]);
}
