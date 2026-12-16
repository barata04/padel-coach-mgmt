// What the tournament screens show, for the owner's device and for the public page alike: the
// draw read against results (S8a), each fixture's score as text, and names for entries.
import type { PublicTournament } from "@padel-coach-mgmt/contracts";
import type { MatchState } from "@padel-coach-mgmt/scoring-engine";
import {
  type Context,
  type Draw,
  type Fixture,
  type MatchOutcome,
  outcomeFromSets,
  Tournament,
} from "@padel-coach-mgmt/tournaments";
import { setText } from "./format";

export interface FixtureScore {
  /** "6-4 3-6 [10-8]", or a result-only score. */
  readonly text: string;
  /** The current game while live, e.g. "30-15". */
  readonly points: string | null;
  readonly live: boolean;
  readonly resultOnly: boolean;
  readonly walkover: boolean;
}

export interface TournamentView {
  readonly draw: Draw;
  readonly tour: Tournament;
  entryName(id: string | null): string | null;
  /** An Americano's or Mexicano's player (S8b). */
  playerName(id: string): string;
  /** Who plays a side: the entry's name, or a round's two players. Null while unknown. */
  sideName(f: Fixture, side: "A" | "B"): string | null;
  /** The winner's name: an entry, or the leader of an Americano or Mexicano. */
  championName(): string | null;
  score(f: Fixture): FixtureScore | null;
}

function naming(
  draw: Draw,
  tour: Tournament,
  entryName: (id: string | null) => string | null,
  playerName: (id: string) => string,
) {
  return {
    entryName,
    playerName,
    sideName: (f: Fixture, side: "A" | "B") => {
      const s = side === "A" ? f.a : f.b;
      if (s.kind === "pair") return s.players.map(playerName).join(" / ");
      return entryName(tour.side(f, side));
    },
    championName: () => {
      const c = tour.champion();
      if (!c) return null;
      return draw.social ? playerName(c) : entryName(c);
    },
  };
}

const setsText = (sets: readonly { A: number; B: number }[]) =>
  sets.map((s) => `${s.A}-${s.B}`).join("  ");

function scoreOf(
  tour: Tournament,
  f: Fixture,
  live: (fixtureId: string) => { text: string; points: string | null } | null,
): FixtureScore | null {
  const outcome = tour.outcome(f);
  const fromMatch = live(f.id);
  if (fromMatch) {
    return {
      text: fromMatch.text,
      points: outcome ? null : fromMatch.points,
      live: !outcome,
      resultOnly: false,
      walkover: false,
    };
  }
  if (!outcome) return null;
  return {
    text: setsText(outcome.sets),
    points: null,
    live: false,
    resultOnly: !outcome.walkover,
    walkover: Boolean(outcome.walkover),
  };
}

/** The owner's view: matches replayed on this device. */
export function ownerView(
  draw: Draw,
  states: ReadonlyMap<string, MatchState>,
  names: ReadonlyMap<string, string>,
  walkoverSets: Context["walkoverSets"],
): TournamentView {
  const matches = new Map<string, MatchOutcome>();
  for (const [fixtureId, s] of states) {
    matches.set(
      fixtureId,
      s.status !== "finished"
        ? "live"
        : s.format.race
          ? outcomeFromSets(s.sets, s.winner, true)
          : s.winner
            ? outcomeFromSets(s.sets, s.winner)
            : "live",
    );
  }
  const tour = new Tournament(draw, { matches, walkoverSets });
  const entries = new Map(draw.entries.map((e) => [e.id, e]));
  const entryName = (id: string | null) => {
    const e = id ? entries.get(id) : undefined;
    if (!e) return null;
    return e.label ?? e.players.map((p) => names.get(p) ?? "?").join(" / ");
  };
  return {
    draw,
    tour,
    ...naming(draw, tour, entryName, (id) => names.get(id) ?? "?"),
    score: (f) =>
      scoreOf(tour, f, (id) => {
        const s = states.get(id);
        if (!s || s.status === "not_started") return s ? { text: "", points: null } : null;
        return {
          text: s.sets.map(setText).join("  "),
          points:
            s.status === "finished" || s.format.race
              ? null
              : `${s.game.display.A}-${s.game.display.B}`,
        };
      }),
  };
}

/** The public page's view (S8 D9): names and scores come from the server. */
export function publicView(p: PublicTournament): TournamentView | null {
  if (!p.draw) return null;
  const draw: Draw = {
    ...p.draw,
    entries: p.entries.map((e) => ({
      id: e.id,
      players: ["", ""] as const,
      seed: e.seed,
      ...(e.withdrawn ? { withdrawn: true } : {}),
    })),
  };
  const matches = new Map<string, MatchOutcome>();
  for (const [fixtureId, m] of Object.entries(p.matches)) {
    matches.set(
      fixtureId,
      m.status === "finished" && (m.winner || draw.social)
        ? { winner: m.winner, sets: m.sets }
        : "live",
    );
  }
  const tour = new Tournament(draw, {
    matches,
    walkoverSets: [
      { A: 6, B: 0 },
      { A: 6, B: 0 },
    ],
  });
  const names = new Map(p.entries.map((e) => [e.id, e.name]));
  return {
    draw,
    tour,
    ...naming(
      draw,
      tour,
      (id) => (id ? (names.get(id) ?? null) : null),
      (id) => p.players[id] ?? "?",
    ),
    score: (f) =>
      scoreOf(tour, f, (id) => {
        const m = p.matches[id];
        if (!m) return null;
        return {
          text: setsText(m.sets),
          points: m.points ? `${m.points.A}-${m.points.B}` : null,
        };
      }),
  };
}

/** "Final", "Semi-final", "Quarter-final", else "Round n", by rounds left (i18n keys). */
export function knockoutRoundKey(round: number, rounds: number) {
  const left = rounds - round;
  if (left === 0) return { key: "tournaments.rounds.final" as const, n: round };
  if (left === 1) return { key: "tournaments.rounds.semi" as const, n: round };
  if (left === 2) return { key: "tournaments.rounds.quarter" as const, n: round };
  return { key: "tournaments.rounds.round" as const, n: round };
}
