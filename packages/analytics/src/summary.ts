// Set summaries and the match report (S6 §2), derived from the engine's point records and
// milestones only: pure, no I/O, the same on the device and in the API job (S6 D3).
import {
  type MatchEvent,
  type MatchFormat,
  type Milestone,
  type PlayerRef,
  type PointRecord,
  type ReplayOutput,
  replay,
  type Team,
} from "@padel-coach-mgmt/scoring-engine";

/** Bump when the shape changes: stored summaries carry it (S6 §3). */
export const SUMMARY_VERSION = 1;

const PLAYERS: readonly PlayerRef[] = ["A1", "A2", "B1", "B2"];
const other = (t: Team): Team => (t === "A" ? "B" : "A");
const teamOf = (p: PlayerRef): Team => (p.startsWith("A") ? "A" : "B");

/** L2 counts (S6 §2): how points ended, credited to whoever ended them. */
export interface Shots {
  readonly winners: number;
  readonly forcedErrors: number;
  readonly unforcedErrors: number;
  readonly aces: number;
  readonly doubleFaults: number;
}

export interface PairStats extends Shots {
  readonly pointsWon: number;
  readonly servicePoints: number;
  readonly servicePointsWon: number;
  readonly serviceGames: number;
  readonly serviceGamesHeld: number;
  /** Break points this pair had as the receiver, and how many it won. */
  readonly breakPoints: number;
  readonly breakPointsWon: number;
  /** Break points this pair faced on its serve, and how many it saved. */
  readonly breakPointsFaced: number;
  readonly breakPointsSaved: number;
  /** Golden or Star points won. */
  readonly decisivePointsWon: number;
  readonly tieBreakPointsWon: number;
  readonly longestRun: number;
  readonly biggestGameLead: number;
}

export interface MomentumPoint {
  /** Index among the match's effective points. */
  readonly index: number;
  readonly setIndex: number;
  /** Points won by A minus points won by B, after this point. */
  readonly diff: number;
  readonly gameEnd: boolean;
  readonly setEnd: boolean;
}

export interface Summary {
  readonly v: typeof SUMMARY_VERSION;
  readonly scope: "set" | "match";
  readonly setIndex: number | null;
  /** Games in the set, or sets in the match. */
  readonly score: { readonly A: number; readonly B: number };
  /** The set or match is over. */
  readonly ended: boolean;
  readonly points: number;
  readonly deuceGames: number;
  readonly decisivePoints: number;
  /** Points with an outcome (L2), so partly tagged matches can say so (S6 D10). */
  readonly annotated: number;
  readonly durationMinutes: number | null;
  readonly pairs: { readonly A: PairStats; readonly B: PairStats };
  readonly players: Readonly<Record<PlayerRef, Shots>>;
}

export interface MatchReport {
  readonly match: Summary;
  /** Every set played or under way, in order. */
  readonly sets: readonly Summary[];
  readonly momentum: readonly MomentumPoint[];
}

/** When each event was recorded (event id → ISO time), for durations. */
export type EventTimes = Readonly<Record<string, string>>;

const NO_SHOTS: Shots = {
  winners: 0,
  forcedErrors: 0,
  unforcedErrors: 0,
  aces: 0,
  doubleFaults: 0,
};

function shotsOf(points: readonly PointRecord[], credit: (p: PointRecord) => boolean): Shots {
  const s = { ...NO_SHOTS };
  for (const p of points) {
    const outcome = p.detail?.outcome;
    if (!outcome || !credit(p)) continue;
    if (outcome === "winner") s.winners++;
    else if (outcome === "forced_error") s.forcedErrors++;
    else if (outcome === "unforced_error") s.unforcedErrors++;
    else if (outcome === "ace") s.aces++;
    else s.doubleFaults++;
  }
  return s;
}

/** The pair that ended the point: the winner's for winners and aces, else the loser's. */
const endedBy = (p: PointRecord): Team =>
  p.detail?.outcome === "winner" || p.detail?.outcome === "ace" ? p.winner : other(p.winner);

/** The player that ended it: the tag's, or the server for aces and double faults. */
const endedByPlayer = (p: PointRecord): PlayerRef | undefined => p.detail?.byPlayer;

function longestRun(points: readonly PointRecord[], team: Team): number {
  let best = 0;
  let run = 0;
  for (const p of points) {
    run = p.winner === team ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** Points of the same game (or tie-break), in order. */
function gamesOf(points: readonly PointRecord[]): PointRecord[][] {
  const games: PointRecord[][] = [];
  let key = "";
  for (const p of points) {
    const k = `${p.setIndex}:${p.gameIndex}:${p.isTieBreak}`;
    if (k !== key) games.push([]);
    key = k;
    games.at(-1)?.push(p);
  }
  return games;
}

function minutes(points: readonly PointRecord[], times: EventTimes | undefined): number | null {
  const first = points[0];
  const last = points.at(-1);
  const from = first && times?.[first.eventId];
  const to = last && times?.[last.eventId];
  if (!from || !to) return null;
  return Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60_000));
}

function summarise(
  scope: "set" | "match",
  setIndex: number | null,
  points: readonly PointRecord[],
  milestones: readonly Milestone[],
  score: { A: number; B: number },
  ended: boolean,
  leads: readonly { A: number; B: number }[],
  times: EventTimes | undefined,
): Summary {
  const games = milestones.flatMap((m) => (m.type === "GameWon" ? [m] : []));
  const regular = gamesOf(points).filter((g) => !g[0]?.isTieBreak);
  const pair = (t: Team): PairStats => {
    const serving = points.filter((p) => teamOf(p.server) === t);
    const servedGames = games.filter((g) => (g.how === "held" ? g.team : other(g.team)) === t);
    const chances = points.filter((p) => p.flags.isBreakPoint.includes(t));
    const faced = points.filter((p) => p.flags.isBreakPoint.includes(other(t)));
    return {
      pointsWon: points.filter((p) => p.winner === t).length,
      servicePoints: serving.length,
      servicePointsWon: serving.filter((p) => p.winner === t).length,
      serviceGames: servedGames.length,
      serviceGamesHeld: servedGames.filter((g) => g.team === t).length,
      breakPoints: chances.length,
      breakPointsWon: chances.filter((p) => p.winner === t).length,
      breakPointsFaced: faced.length,
      breakPointsSaved: faced.filter((p) => p.winner === t).length,
      decisivePointsWon: points.filter((p) => p.flags.isDecisivePoint && p.winner === t).length,
      tieBreakPointsWon: points.filter((p) => p.isTieBreak && p.winner === t).length,
      longestRun: longestRun(points, t),
      biggestGameLead: Math.max(0, ...leads.map((g) => g[t] - g[other(t)])),
      ...shotsOf(points, (p) => endedBy(p) === t),
    };
  };
  return {
    v: SUMMARY_VERSION,
    scope,
    setIndex,
    score,
    ended,
    points: points.length,
    deuceGames: regular.filter((g) =>
      g.some(
        (p) => p.scoreBefore.points.A >= 3 && p.scoreBefore.points.A === p.scoreBefore.points.B,
      ),
    ).length,
    decisivePoints: points.filter((p) => p.flags.isDecisivePoint).length,
    annotated: points.filter((p) => p.detail?.outcome).length,
    durationMinutes: minutes(points, times),
    pairs: { A: pair("A"), B: pair("B") },
    players: Object.fromEntries(
      PLAYERS.map((ref) => [ref, shotsOf(points, (p) => endedByPlayer(p) === ref)]),
    ) as Record<PlayerRef, Shots>,
  };
}

function replayed(format: MatchFormat, events: readonly MatchEvent[]): ReplayOutput {
  const r = replay(format, events);
  if (!r.ok) throw new Error(`Invalid match log: ${r.error.code} at ${r.error.eventId}`);
  return r;
}

/** Game scores a set went through: before each of its points, and its latest score. */
function setLeads(r: ReplayOutput, setIndex: number): { A: number; B: number }[] {
  const leads = r.points.filter((p) => p.setIndex === setIndex).map((p) => p.scoreBefore.games);
  const set = r.state.sets[setIndex];
  return set ? [...leads, set.games] : leads;
}

function setOf(r: ReplayOutput, setIndex: number, times?: EventTimes): Summary {
  const set = r.state.sets[setIndex];
  if (!set) throw new RangeError(`No set ${setIndex}`);
  return summarise(
    "set",
    setIndex,
    r.points.filter((p) => p.setIndex === setIndex),
    r.milestones.filter((m) => m.type === "GameWon" && m.setIndex === setIndex),
    // A match tie-break's score is its points.
    set.matchTieBreak ? { ...set.matchTieBreak } : { A: set.games.A, B: set.games.B },
    set.winner !== null,
    setLeads(r, setIndex),
    times,
  );
}

/** One set's summary; `events` is the match's log as stored (voids included). */
export function setSummary(
  format: MatchFormat,
  events: readonly MatchEvent[],
  setIndex: number,
  times?: EventTimes,
): Summary {
  return setOf(replayed(format, events), setIndex, times);
}

/** The match's summary alone, without each set's or the momentum: for live views (S10 D5). */
export function matchSummary(format: MatchFormat, events: readonly MatchEvent[]): Summary {
  return matchOf(replayed(format, events));
}

function matchOf(r: ReplayOutput, times?: EventTimes): Summary {
  return summarise(
    "match",
    null,
    r.points,
    r.milestones,
    { A: r.state.setsWon.A, B: r.state.setsWon.B },
    r.state.status === "finished",
    r.state.sets.flatMap((_, i) => setLeads(r, i)),
    times,
  );
}

/** The whole match: its summary, each set's, and the momentum curve. */
export function matchReport(
  format: MatchFormat,
  events: readonly MatchEvent[],
  times?: EventTimes,
): MatchReport {
  const r = replayed(format, events);
  const sets = r.state.sets.map((_, i) => setOf(r, i, times));
  return { match: matchOf(r, times), sets, momentum: momentumOf(r) };
}

function momentumOf(r: ReplayOutput): MomentumPoint[] {
  let diff = 0;
  return r.points.map((p, i) => {
    diff += p.winner === "A" ? 1 : -1;
    const next = r.points[i + 1];
    const lastGameEnded =
      r.state.status === "finished" || r.state.game.pointsA + r.state.game.pointsB === 0;
    const gameEnd = next
      ? next.setIndex !== p.setIndex ||
        next.gameIndex !== p.gameIndex ||
        next.isTieBreak !== p.isTieBreak
      : lastGameEnded;
    const setEnd = next ? next.setIndex !== p.setIndex : r.state.sets[p.setIndex]?.winner != null;
    return { index: p.index, setIndex: p.setIndex, diff, gameEnd, setEnd };
  });
}

/** Indexes of the sets that are over: what the server job stores a row for (S6 §2). */
export function endedSets(format: MatchFormat, events: readonly MatchEvent[]): number[] {
  const r = replayed(format, events);
  return r.state.sets.flatMap((s, i) => (s.winner !== null ? [i] : []));
}
