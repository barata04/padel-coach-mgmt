// The public tournament page's data (S8 D9): the draw with pairs' names instead of player ids,
// and each started fixture's score derived from its match's events (ADR-001).
import type { PublicFixtureMatch, PublicTournament } from "@padel-coach-mgmt/contracts";
import type { SharedTournament } from "@padel-coach-mgmt/db";
import { type MatchEvent, replay } from "@padel-coach-mgmt/scoring-engine";

interface StoredDraw {
  readonly entries: readonly {
    readonly id: string;
    readonly players: readonly [string, string];
    readonly seed: number;
    readonly label?: string;
    readonly withdrawn?: boolean;
  }[];
}

export function fixtureScore(m: SharedTournament["matches"][number]): PublicFixtureMatch | null {
  if (m.events.length === 0) return null;
  const r = replay(m.format, m.events as MatchEvent[]);
  if (!r.ok) return null;
  const s = r.state;
  const finished = s.status === "finished";
  return {
    status: finished ? "finished" : "live",
    sets: s.sets.map((set) =>
      set.matchTieBreak
        ? set.winner
          ? { A: set.winner === "A" ? 1 : 0, B: set.winner === "B" ? 1 : 0 }
          : { ...set.matchTieBreak }
        : { ...set.games },
    ),
    winner: s.winner,
    points: finished ? null : { ...s.game.display },
    liveShareId: m.shareId,
  };
}

export function publicTournament(t: SharedTournament): PublicTournament {
  const draw = t.draw as (StoredDraw & Record<string, unknown>) | null;
  const name = (id: string) => t.playerNames.get(id) ?? "?";
  const matches: Record<string, PublicFixtureMatch> = {};
  for (const m of t.matches) {
    const score = fixtureScore(m);
    if (score) matches[m.fixtureId] = score;
  }
  const { entries = [], ...rest } = draw ?? { entries: [] };
  return {
    name: t.name,
    format: t.format as PublicTournament["format"],
    status: t.status as PublicTournament["status"],
    venue: t.venue,
    startsOn: t.startsOn,
    matchFormat: t.matchFormat as PublicTournament["matchFormat"],
    entries: entries.map((e) => ({
      id: e.id,
      name: e.label ?? `${name(e.players[0])} / ${name(e.players[1])}`,
      seed: e.seed,
      withdrawn: e.withdrawn ?? false,
    })),
    draw: draw ? (rest as PublicTournament["draw"]) : null,
    matches,
  };
}
