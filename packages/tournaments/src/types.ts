// Tournament draws (S8a): plain data, so the same draw validates on the server, syncs, and is
// read on any device. Results are never stored here except result-only scores (S8 D7): a
// fixture's result comes from its match (ADR-001), which the caller passes in as an Outcome.

export type TournamentFormat =
  | "groups_knockout"
  | "round_robin"
  | "single_elim"
  /** S8b: individual players, partners rotate on a fixed schedule; races to a points total. */
  | "americano"
  /** S8b: like Americano, but each round is drawn from the standings (D13). */
  | "mexicano";
export const SOCIAL_FORMATS: readonly TournamentFormat[] = ["americano", "mexicano"];
export type Side = "A" | "B";

export interface Entry {
  readonly id: string;
  /** The pair's two player ids. */
  readonly players: readonly [string, string];
  /** 1 is the top seed. */
  readonly seed: number;
  readonly label?: string;
  /** Withdrawn entries lose their remaining fixtures by walkover (S8 D10). */
  readonly withdrawn?: boolean;
}

export interface Group {
  readonly id: string;
  /** "A", "B", ... */
  readonly name: string;
  readonly entryIds: readonly string[];
  /** The order a draw by lot gave the tied entries, best first (S8 D4); recorded by the owner. */
  readonly lots?: readonly string[];
}

/** Who plays on one side of a fixture. */
export type Source =
  | { readonly kind: "entry"; readonly entryId: string }
  | { readonly kind: "winner"; readonly fixtureId: string }
  | { readonly kind: "group"; readonly groupId: string; readonly place: number }
  /** The n-th best of the groups' entries in `place` (S8 D3: best thirds), 1-based. */
  | { readonly kind: "best"; readonly place: number; readonly rank: number }
  /** Americano and Mexicano (S8b): two players who partner for this round only. */
  | { readonly kind: "pair"; readonly players: readonly [string, string] };

/** A score recorded without live scoring (S8 D7). Games per set; a super tie-break is 1-0. */
export interface ResultOnly {
  readonly sets: readonly { readonly A: number; readonly B: number }[];
  /** Null only for a race that ended level (S8b). */
  readonly winner: Side | null;
}

export interface Fixture {
  readonly id: string;
  /** `round`: an Americano or Mexicano round (S8b). */
  readonly stage: "group" | "knockout" | "round";
  readonly groupId?: string;
  /** 1-based: the group round, or the knockout round (1 = first round). */
  readonly round: number;
  /** Position within a knockout round, top to bottom, or the court's index in a round (0-based). */
  readonly slot?: number;
  readonly a: Source;
  readonly b: Source;
  readonly court?: string;
  readonly time?: string;
  readonly result?: ResultOnly;
}

export type TieBreak = "won" | "head_to_head" | "set_diff" | "game_diff" | "games_won" | "lot";

export interface Draw {
  readonly format: TournamentFormat;
  readonly entries: readonly Entry[];
  readonly groups: readonly Group[];
  readonly fixtures: readonly Fixture[];
  /** Top N of each group go through (S8 D3). */
  readonly qualifiersPerGroup: number;
  /** Best entries in place qualifiersPerGroup + 1 that also go through, to fill the bracket. */
  readonly bestOfNext: number;
  readonly tieBreaks: readonly TieBreak[];
  /** Americano and Mexicano (S8b): the players, and how many rounds are planned. */
  readonly social?: Social;
}

export interface SocialPlayer {
  readonly id: string;
  /** For Mexicano's first round (S8 D13); absent when unknown. */
  readonly level?: number;
}

export interface Social {
  readonly players: readonly SocialPlayer[];
  readonly rounds: number;
}

/** How a fixture ended, from its match's final state or its result-only score. */
export interface Outcome {
  /** Null only for a race that ended level (S8b). */
  readonly winner: Side | null;
  readonly sets: readonly { readonly A: number; readonly B: number }[];
  /** Decided by a withdrawal, with no play (S8 D10). */
  readonly walkover?: boolean;
}

/** The S8 D4 order: club tournaments' usual one. */
export const DEFAULT_TIE_BREAKS: readonly TieBreak[] = [
  "won",
  "head_to_head",
  "set_diff",
  "game_diff",
  "games_won",
  "lot",
];
