// One tournament on this device with everything its screens need, kept live by Dexie.
import type { MatchState } from "@padel-coach-mgmt/scoring-engine";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { db, type LocalMatch, type LocalTournament } from "@/db/db";
import { fixtureMatches, WALKOVER_SETS } from "@/db/tournaments";
import { replayStored } from "@/domain/match";
import { ownerView, type TournamentView } from "@/domain/tournament";

export interface TournamentData {
  readonly tournament: LocalTournament;
  readonly view: TournamentView | null;
  /** The match started for each fixture, if any. */
  readonly matchOf: ReadonlyMap<string, LocalMatch>;
}

export function useTournament(id: string): TournamentData | null | undefined {
  const data = useLiveQuery(async () => {
    const tournament = await db.tournaments.get(id);
    if (!tournament || tournament.deletedAt) return null;
    const matchOf = await fixtureMatches(db, id);
    const states = new Map<string, MatchState>();
    for (const [fixtureId, m] of matchOf) {
      const events = await db.events.where("matchId").equals(m.id).sortBy("seq");
      states.set(fixtureId, replayStored(m, events).state);
    }
    const players = await db.players.toArray();
    return { tournament, matchOf, states, players };
  }, [id]);
  return useMemo(() => {
    if (data === undefined) return undefined;
    if (data === null) return null;
    const names = new Map(data.players.map((p) => [p.id, p.displayName]));
    const draw = data.tournament.draw;
    return {
      tournament: data.tournament,
      matchOf: data.matchOf,
      view: draw ? ownerView(draw, data.states, names, WALKOVER_SETS) : null,
    };
  }, [data]);
}

/** Every tournament on this device, newest first. */
export function useTournamentList(): LocalTournament[] | undefined {
  return useLiveQuery(async () =>
    (await db.tournaments.orderBy("updatedAt").reverse().toArray()).filter((t) => !t.deletedAt),
  );
}
