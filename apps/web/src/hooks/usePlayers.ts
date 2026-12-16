// The players on this device with their stats from finished matches (S3c D2).
import { aliasResolver } from "@padel-coach-mgmt/analytics";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { aliasesOf } from "@/analytics/inputs";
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
    // A merged player counts as the one it was merged into, and isn't listed (S9 D11).
    const resolve = aliasResolver(new Map(aliasesOf(players)));
    const stats = playerStats(
      matches.map(({ facts: f }) => ({
        ...f,
        pairA: f.pairA.map(resolve),
        pairB: f.pairB.map(resolve),
      })),
    );
    return players
      .filter((player) => !player.mergedInto)
      .map((player) => ({ player, stats: stats.get(player.id) }));
  }, [players, matches]);
}
