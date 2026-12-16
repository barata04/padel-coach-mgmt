import { assertValidFormat, matchTieBreakPoints, setHasTieBreak, setsToWin } from "./format.ts";
import { gameDisplay, isDecisivePoint, regularGameWinner, tieBreakWinner } from "./game.ts";
import { isValidServeOrder, serverAt, teamOf, tieBreakServeOffset } from "./serve.ts";
import { flipSides } from "./sides.ts";
import type {
  ApplyOutput,
  EngineError,
  ErrorCode,
  GameScore,
  MatchEvent,
  MatchFormat,
  MatchState,
  Milestone,
  PlayerRef,
  PointRecord,
  PressureFlags,
  RaceFormat,
  ReplayOutput,
  Result,
  ServeOrder,
  SetScore,
  Team,
  TeamScore,
} from "./types.ts";

// ---------------------------------------------------------------------------
// Constants and small helpers
// ---------------------------------------------------------------------------

const NO_FLAGS: PressureFlags = {
  isGamePoint: [],
  isBreakPoint: [],
  isSetPoint: [],
  isMatchPoint: [],
  isDecisivePoint: false,
};
const ZERO: TeamScore = { A: 0, B: 0 };
const ZERO_GAME: GameScore = { pointsA: 0, pointsB: 0, display: { A: "0", B: "0" } };
const TEAMS: readonly Team[] = ["A", "B"];

const other = (t: Team): Team => (t === "A" ? "B" : "A");
const plus = (s: TeamScore, t: Team): TeamScore => ({ ...s, [t]: s[t] + 1 });
const isOdd = (n: number): boolean => n % 2 === 1;

const fail = (code: ErrorCode, eventId: string, message: string): Result<never> => ({
  ok: false,
  error: { code, eventId, message } satisfies EngineError,
});

const newSet = (matchTieBreak: boolean): SetScore => ({
  games: ZERO,
  tieBreak: null,
  matchTieBreak: matchTieBreak ? ZERO : null,
  winner: null,
});

/** Index of the current set (the last one). */
const currentSetIndex = (s: MatchState): number => s.sets.length - 1;
const currentSet = (s: MatchState): SetScore => s.sets[currentSetIndex(s)] as SetScore;
const replaceLast = <T>(xs: readonly T[], x: T): T[] => [...xs.slice(0, -1), x];

const isDecidingSet = (f: MatchFormat, setsWon: TeamScore): boolean => {
  const needed = setsToWin(f) - 1;
  return setsWon.A === needed && setsWon.B === needed;
};

/** Rotation slot serving the next point: the game's slot plus the tiebreak offset. */
function currentSlot(s: MatchState): number {
  const tbPoints = s.isTieBreak ? s.game.pointsA + s.game.pointsB : 0;
  return s.engine.serverIndex + tieBreakServeOffset(tbPoints);
}

/** Server for the next point. */
function computeServer(s: MatchState): MatchState["server"] {
  return s.serveOrder ? serverAt(s.serveOrder, currentSlot(s)) : null;
}

/**
 * A server choice window is open (spec §4.4): before the first point of game 1 or 2 of a set,
 * or before point 1 or 2 of a match tiebreak. A regular set's tiebreak has none.
 */
function choiceWindowOpen(s: MatchState): boolean {
  if (s.status !== "in_progress" || s.sets.length === 0 || s.format.race) return false;
  const points = s.game.pointsA + s.game.pointsB;
  if (s.isMatchTieBreak) return points <= 1;
  const { games } = currentSet(s);
  return !s.isTieBreak && points === 0 && games.A + games.B <= 1;
}

function computeServerChoiceDue(s: MatchState): Team | null {
  if (!s.server || !choiceWindowOpen(s) || s.engine.serverChosenAt === s.pointCount) return null;
  return teamOf(s.server);
}

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

export function initialState(format: MatchFormat): MatchState {
  assertValidFormat(format);
  return {
    format,
    status: "not_started",
    winner: null,
    endReason: null,
    sets: [],
    setsWon: ZERO,
    game: ZERO_GAME,
    isTieBreak: false,
    isMatchTieBreak: false,
    deuceCount: 0,
    server: null,
    serveOrder: null,
    sides: null,
    positions: {},
    flags: NO_FLAGS,
    serverChoiceDue: null,
    pointCount: 0,
    engine: { serverIndex: 0, log: [], seen: {}, voided: [], serverChosenAt: -1 },
  };
}

// ---------------------------------------------------------------------------
// Point progression (pure; flags are computed separately)
// ---------------------------------------------------------------------------

interface PointOutcome {
  readonly state: MatchState;
  readonly milestones: Milestone[];
  /** The point won a game, or a tiebreak / match tiebreak. */
  readonly gameWon: boolean;
  readonly setWon: boolean;
  readonly matchWon: boolean;
}

/** Applies a won point to an in-progress state. Does not touch flags, log or pointCount. */
function playPoint(s: MatchState, winner: Team): PointOutcome {
  if (s.format.race) return racePoint(s, s.format.race, winner);
  const f = s.format;
  const setIndex = currentSetIndex(s);
  const set = currentSet(s);
  const gameIndex = set.games.A + set.games.B;
  const before: TeamScore = { A: s.game.pointsA, B: s.game.pointsB };
  const after = plus(before, winner);
  const milestones: Milestone[] = [];

  // --- Tiebreak or match tiebreak ---
  if (s.isTieBreak) {
    const target = s.isMatchTieBreak ? matchTieBreakPoints(f) : f.tieBreakPoints;
    if (tieBreakWinner(after, winner, target)) {
      const finished: SetScore = s.isMatchTieBreak
        ? { ...set, matchTieBreak: after, winner }
        : { ...set, games: plus(set.games, winner), tieBreak: after, winner };
      return completeSet(s, finished, winner, milestones, { slotsUsed: 1 });
    }
    const updated: SetScore = s.isMatchTieBreak
      ? { ...set, matchTieBreak: after }
      : { ...set, tieBreak: after };
    let sides = s.sides;
    if ((after.A + after.B) % 6 === 0 && sides) {
      sides = flipSides(sides);
      milestones.push({ type: "SidesChanged", sides });
    }
    const state = withGame({ ...s, sets: replaceLast(s.sets, updated), sides }, after);
    return { state, milestones, gameWon: false, setWon: false, matchWon: false };
  }

  // --- Regular game ---
  const decisive = isDecisivePoint(before.A, before.B, s.deuceCount, f.deuceMode);
  if (decisive) {
    milestones.push({
      type: "DecisivePointPlayed",
      kind: f.deuceMode === "star_point" ? "star_point" : "golden_point",
      winner,
      setIndex,
      gameIndex,
    });
  }
  const gameWinner = regularGameWinner(after, winner, decisive);
  if (!gameWinner) {
    const deuce = after.A === after.B && after.A >= 3;
    const state = withGame({ ...s, deuceCount: s.deuceCount + (deuce ? 1 : 0) }, after);
    return { state, milestones, gameWon: false, setWon: false, matchWon: false };
  }

  const server = s.server as NonNullable<MatchState["server"]>;
  milestones.push({
    type: "GameWon",
    team: winner,
    how: teamOf(server) === winner ? "held" : "broken",
    setIndex,
    gameIndex,
  });
  const games = plus(set.games, winner);
  const deciding = isDecidingSet(f, s.setsWon);

  if (games[winner] >= f.gamesPerSet && games[winner] - games[other(winner)] >= 2) {
    return completeSet(s, { ...set, games, winner }, winner, milestones, { slotsUsed: 1 });
  }

  const startsTieBreak =
    setHasTieBreak(f, deciding) && games.A === f.tieBreakAt && games.B === f.tieBreakAt;
  if (startsTieBreak) milestones.push({ type: "TieBreakStarted", setIndex });

  let sides = s.sides;
  if (isOdd(games.A + games.B) && sides) {
    sides = flipSides(sides);
    milestones.push({ type: "SidesChanged", sides });
  }

  const state = nextGame(
    {
      ...s,
      sets: replaceLast(s.sets, { ...set, games, tieBreak: startsTieBreak ? ZERO : null }),
      isTieBreak: startsTieBreak,
      sides,
    },
    1,
  );
  return { state, milestones, gameWon: true, setWon: false, matchWon: false };
}

/**
 * A point of a race (S8 D11): one more for the winner's pair; the serve passes after every
 * `servesPerTurn` points; the match ends when `totalPoints` have been played, level or not.
 */
function racePoint(s: MatchState, race: RaceFormat, winner: Team): PointOutcome {
  const set = currentSet(s);
  const games = plus(set.games, winner);
  const played = games.A + games.B;
  if (played >= race.totalPoints) {
    const won: Team | null = games.A === games.B ? null : games.A > games.B ? "A" : "B";
    const milestones: Milestone[] = won ? [{ type: "MatchWon", team: won, reason: "played" }] : [];
    const done: MatchState = {
      ...s,
      sets: replaceLast(s.sets, { ...set, games, winner: won }),
      setsWon: won ? plus(s.setsWon, won) : s.setsWon,
      status: "finished",
      winner: won,
      endReason: "played",
    };
    return { state: done, milestones, gameWon: false, setWon: false, matchWon: won === winner };
  }
  const turnOver = played % race.servesPerTurn === 0;
  const next: MatchState = {
    ...s,
    sets: replaceLast(s.sets, { ...set, games }),
    engine: turnOver ? { ...s.engine, serverIndex: s.engine.serverIndex + 1 } : s.engine,
  };
  return {
    state: withGame(next, ZERO),
    milestones: [],
    gameWon: false,
    setWon: false,
    matchWon: false,
  };
}

/**
 * Who receives the next point, from the receiving pair's positions (S9 D2): the serve goes to
 * the right, to the drive player, when the points played in the game or tie-break (in a race,
 * in the match) are even, and to the revés player otherwise. Null until positions are set.
 */
function receiverOf(s: MatchState): PlayerRef | null {
  if (!s.server) return null;
  const receiving: Team = teamOf(s.server) === "A" ? "B" : "A";
  const pos = s.positions[receiving];
  if (!pos) return null;
  const set = s.sets.at(-1);
  const played = s.format.race
    ? (set?.games.A ?? 0) + (set?.games.B ?? 0)
    : s.game.pointsA + s.game.pointsB;
  return played % 2 === 0 ? pos.drive : pos.reves;
}

/** Sets the current game score (points + display) and the server for the next point. */
function withGame(s: MatchState, points: TeamScore): MatchState {
  const game: GameScore = {
    pointsA: points.A,
    pointsB: points.B,
    display: gameDisplay(points.A, points.B, s.isTieBreak),
  };
  const next = { ...s, game };
  return { ...next, server: computeServer(next) };
}

/** Starts a fresh game: advance the rotation, reset points and deuces. */
function nextGame(s: MatchState, slotsUsed: number): MatchState {
  const next: MatchState = {
    ...s,
    deuceCount: 0,
    engine: { ...s.engine, serverIndex: s.engine.serverIndex + slotsUsed },
  };
  return withGame(next, ZERO);
}

function completeSet(
  s: MatchState,
  finished: SetScore,
  winner: Team,
  milestones: Milestone[],
  { slotsUsed }: { slotsUsed: number },
): PointOutcome {
  const f = s.format;
  const setIndex = currentSetIndex(s);
  const setsWon = plus(s.setsWon, winner);
  milestones.push({ type: "SetWon", team: winner, setIndex, score: finished });
  const sets = replaceLast(s.sets, finished);

  if (setsWon[winner] === setsToWin(f)) {
    milestones.push({ type: "MatchWon", team: winner, reason: "played" });
    const done: MatchState = {
      ...s,
      sets,
      setsWon,
      status: "finished",
      winner,
      endReason: "played",
      isTieBreak: false,
      isMatchTieBreak: false,
    };
    return {
      state: nextGame(done, slotsUsed),
      milestones,
      gameWon: true,
      setWon: true,
      matchWon: true,
    };
  }

  const matchTieBreak = isDecidingSet(f, setsWon) && f.finalSet.kind === "match_tiebreak";
  if (matchTieBreak) milestones.push({ type: "MatchTieBreakStarted", setIndex: setIndex + 1 });

  let sides = s.sides;
  if (isOdd(finished.games.A + finished.games.B) && sides) {
    sides = flipSides(sides);
    milestones.push({ type: "SidesChanged", sides });
  }

  const state = nextGame(
    {
      ...s,
      sets: [...sets, newSet(matchTieBreak)],
      setsWon,
      isTieBreak: matchTieBreak,
      isMatchTieBreak: matchTieBreak,
      sides,
    },
    slotsUsed,
  );
  return { state, milestones, gameWon: true, setWon: true, matchWon: false };
}

// ---------------------------------------------------------------------------
// Pressure flags for the next point
// ---------------------------------------------------------------------------

function computeFlags(s: MatchState): PressureFlags {
  if (s.status !== "in_progress" || !s.server) return NO_FLAGS;
  const serving = teamOf(s.server);
  const outcomes = TEAMS.map((t) => [t, playPoint(s, t)] as const);
  const teamsWhere = (pred: (o: PointOutcome, t: Team) => boolean): Team[] =>
    outcomes.filter(([t, o]) => pred(o, t)).map(([t]) => t);
  return {
    isGamePoint: teamsWhere((o) => o.gameWon),
    isBreakPoint: s.isTieBreak ? [] : teamsWhere((o, t) => o.gameWon && t !== serving),
    isSetPoint: teamsWhere((o) => o.setWon),
    isMatchPoint: teamsWhere((o) => o.matchWon),
    isDecisivePoint:
      !s.isTieBreak &&
      isDecisivePoint(s.game.pointsA, s.game.pointsB, s.deuceCount, s.format.deuceMode),
  };
}

/** Recomputes what is derived for the next point: pressure flags and the server choice due. */
const withFlags = (s: MatchState): MatchState => ({
  ...s,
  flags: computeFlags(s),
  serverChoiceDue: computeServerChoiceDue(s),
});

// ---------------------------------------------------------------------------
// apply / replay
// ---------------------------------------------------------------------------

/** step's result: a void also returns the rebuilt effective log, milestones and points. */
type Step = Result<
  ApplyOutput & {
    rebuilt?: { log: MatchEvent[]; milestones: Milestone[]; points: PointRecord[] };
  }
>;

/**
 * The event bookkeeping `step` reads: which ids were seen, which points were voided, and
 * the effective log. `apply` reads it from the (immutable) state; `replay` keeps it in
 * mutable locals so a replay stays linear in the number of events.
 */
interface Ledger {
  typeOf(id: string): MatchEvent["type"] | undefined;
  isVoided(id: string): boolean;
  log(): readonly MatchEvent[];
  /** The record of an effective point, for annotations. */
  point(id: string): PointRecord | undefined;
}

const ledgerOf = (state: MatchState): Ledger => {
  const { engine } = state;
  // Only an annotation needs point records; apply() rebuilds them from the log then.
  let points: Map<string, PointRecord> | undefined;
  return {
    typeOf: (id) => (Object.hasOwn(engine.seen, id) ? engine.seen[id] : undefined),
    isVoided: (id) => engine.voided.includes(id),
    log: () => engine.log,
    point: (id) => {
      if (!points) {
        const r = run(state.format, engine.log);
        points = new Map(r.ok ? r.points.map((p) => [p.eventId, p]) : []);
      }
      return points.get(id);
    },
  };
};

export function apply(state: MatchState, event: MatchEvent): Result<ApplyOutput> {
  const r = step(state, event, ledgerOf(state));
  if (!r.ok) return r;
  const { engine } = state;
  const seen = { ...engine.seen, [event.id]: event.type };
  const next: MatchState = {
    ...r.state,
    engine:
      event.type === "PointVoided"
        ? { ...r.state.engine, seen, voided: [...engine.voided, event.targetEventId] }
        : { ...r.state.engine, log: [...engine.log, event], seen, voided: engine.voided },
  };
  if (r.point) return { ok: true, state: next, milestones: r.milestones, point: r.point };
  if (r.annotated) return { ok: true, state: next, milestones: [], annotated: r.annotated };
  return { ok: true, state: next, milestones: r.milestones };
}

function step(s: MatchState, e: MatchEvent, ledger: Ledger): Step {
  if (ledger.typeOf(e.id) !== undefined) {
    return fail("DUPLICATE_EVENT_ID", e.id, `Event id ${e.id} was already used`);
  }
  // Undo and tagging stay possible once the match is over (S6: tag points afterwards).
  if (s.status === "finished" && e.type !== "PointVoided" && e.type !== "PointAnnotated") {
    return fail("MATCH_FINISHED", e.id, "The match is finished");
  }

  switch (e.type) {
    case "MatchStarted": {
      if (s.status !== "not_started") {
        return fail("MATCH_ALREADY_STARTED", e.id, "The match has already started");
      }
      if (!isValidServeOrder(e.serveOrder)) {
        return fail("INVALID_SERVE_ORDER", e.id, "Serve order must alternate teams, no duplicates");
      }
      const matchTieBreak =
        !s.format.race &&
        isDecidingSet(s.format, ZERO) &&
        s.format.finalSet.kind === "match_tiebreak";
      const started: MatchState = {
        ...s,
        status: "in_progress",
        sets: [newSet(matchTieBreak)],
        isTieBreak: matchTieBreak,
        isMatchTieBreak: matchTieBreak,
        serveOrder: e.serveOrder,
        sides: e.startSide,
        engine: {
          ...s.engine,
          serverIndex: e.serveOrder.indexOf(e.firstServer),
          serverChosenAt: s.pointCount,
        },
      };
      return ok(withFlags(withGame(started, ZERO)), []);
    }

    case "PointPlayed": {
      if (s.status !== "in_progress")
        return fail("MATCH_NOT_STARTED", e.id, "The match has not started");
      const outcome = playPoint(s, e.winner);
      const setIndex = currentSetIndex(s);
      const set = currentSet(s);
      const point: PointRecord = {
        eventId: e.id,
        index: s.pointCount,
        setIndex,
        gameIndex: set.games.A + set.games.B,
        pointIndex: s.game.pointsA + s.game.pointsB,
        server: s.server as NonNullable<MatchState["server"]>,
        receiver: e.detail?.receiver ?? receiverOf(s),
        isTieBreak: s.isTieBreak,
        isMatchTieBreak: s.isMatchTieBreak,
        scoreBefore: {
          setsWon: s.setsWon,
          games: set.games,
          points: { A: s.game.pointsA, B: s.game.pointsB },
          display: s.game.display,
        },
        winner: e.winner,
        flags: s.flags,
        detail: e.detail,
      };
      const next = withFlags({ ...outcome.state, pointCount: s.pointCount + 1 });
      return { ok: true, state: next, milestones: outcome.milestones, point };
    }

    case "ServeOrderChanged": {
      if (s.status !== "in_progress")
        return fail("MATCH_NOT_STARTED", e.id, "The match has not started");
      const set = currentSet(s);
      const pointsInSet = set.games.A + set.games.B + s.game.pointsA + s.game.pointsB;
      if (pointsInSet > 0) {
        return fail(
          "SERVE_ORDER_CHANGE_MID_SET",
          e.id,
          "The serve order can only change before a set's first point",
        );
      }
      const dueTeam = teamOf(s.server as NonNullable<MatchState["server"]>);
      if (!isValidServeOrder(e.serveOrder) || teamOf(e.serveOrder[0]) !== dueTeam) {
        return fail(
          "INVALID_SERVE_ORDER",
          e.id,
          `Serve order must alternate teams, with no duplicates, and start with team ${dueTeam}`,
        );
      }
      const changed: MatchState = {
        ...s,
        serveOrder: e.serveOrder,
        engine: { ...s.engine, serverIndex: 0 },
      };
      return ok(withFlags(withGame(changed, ZERO)), []);
    }

    case "PositionsSet": {
      if (s.status !== "in_progress")
        return fail("MATCH_NOT_STARTED", e.id, "The match has not started");
      const set = currentSet(s);
      if (set.games.A + set.games.B + s.game.pointsA + s.game.pointsB > 0) {
        return fail(
          "POSITIONS_MID_SET",
          e.id,
          "Positions can only change before a set's first point",
        );
      }
      if (e.drive === e.reves || teamOf(e.drive) !== e.team || teamOf(e.reves) !== e.team) {
        return fail(
          "INVALID_POSITIONS",
          e.id,
          `Drive and revés must be the two players of team ${e.team}`,
        );
      }
      return ok(
        { ...s, positions: { ...s.positions, [e.team]: { drive: e.drive, reves: e.reves } } },
        [],
      );
    }

    case "SidesCorrected": {
      if (s.status !== "in_progress")
        return fail("MATCH_NOT_STARTED", e.id, "The match has not started");
      return ok({ ...s, sides: e.sides }, []);
    }

    case "MatchEnded": {
      const beforeStartAllowed = e.reason === "walkover" || e.reason === "abandoned";
      if (s.status === "not_started" && !beforeStartAllowed) {
        return fail("MATCH_NOT_STARTED", e.id, `A match can't end as ${e.reason} before it starts`);
      }
      if ((e.reason === "retired" || e.reason === "walkover") && !e.winner) {
        return fail("WINNER_REQUIRED", e.id, `A ${e.reason} needs a winner`);
      }
      const ended: MatchState = {
        ...s,
        status: "finished",
        winner: e.winner ?? null,
        endReason: e.reason,
        flags: NO_FLAGS,
        serverChoiceDue: null,
      };
      const milestones: Milestone[] = e.winner
        ? [{ type: "MatchWon", team: e.winner, reason: e.reason }]
        : [];
      return ok(ended, milestones);
    }

    case "ServerChosen": {
      if (s.status !== "in_progress")
        return fail("MATCH_NOT_STARTED", e.id, "The match has not started");
      if (!choiceWindowOpen(s)) {
        return fail(
          "SERVER_CHOICE_CLOSED",
          e.id,
          "The server can only be chosen before game 1 or 2 of a set, or point 1 or 2 of a match tiebreak",
        );
      }
      const dueTeam = teamOf(s.server as NonNullable<MatchState["server"]>);
      if (teamOf(e.player) !== dueTeam) {
        return fail(
          "WRONG_PAIR_TO_SERVE",
          e.id,
          `Team ${dueTeam} is due to serve, not ${e.player}`,
        );
      }
      // Swap the chosen player with their partner in the rotation; the pair order is unchanged.
      const order = [...(s.serveOrder as NonNullable<MatchState["serveOrder"]>)] as PlayerRef[];
      const slot = currentSlot(s) % 4;
      const partnerSlot = (slot + 2) % 4;
      if (order[slot] !== e.player) {
        order[partnerSlot] = order[slot] as PlayerRef;
        order[slot] = e.player;
      }
      const chosen: MatchState = {
        ...s,
        serveOrder: order as unknown as ServeOrder,
        engine: { ...s.engine, serverChosenAt: s.pointCount },
      };
      return ok(withFlags({ ...chosen, server: computeServer(chosen) }), []);
    }

    case "PointVoided":
      return voidPoint(s, e, ledger);

    case "PointAnnotated":
      return annotate(s, e, ledger);
  }
}

/** Checks a PointAnnotated against its point (S6 §2) and returns the point's new record. */
function annotate(
  s: MatchState,
  e: Extract<MatchEvent, { type: "PointAnnotated" }>,
  ledger: Ledger,
): Step {
  const targetType = ledger.typeOf(e.targetEventId);
  if (targetType === undefined) {
    return fail("UNKNOWN_ANNOTATION_TARGET", e.id, `No event with id ${e.targetEventId}`);
  }
  const point = targetType === "PointPlayed" ? ledger.point(e.targetEventId) : undefined;
  if (!point || ledger.isVoided(e.targetEventId)) {
    return fail(
      "INVALID_ANNOTATION_TARGET",
      e.id,
      `Only a point that counts can be annotated, not ${e.targetEventId}`,
    );
  }
  const serving = teamOf(point.server);
  const onServe = e.outcome === "ace" || e.outcome === "double_fault";
  if (onServe) {
    const expected = e.outcome === "ace" ? serving : other(serving);
    if (point.winner !== expected) {
      return fail(
        "OUTCOME_MISMATCH",
        e.id,
        `An ${e.outcome === "ace" ? "ace is won by the serving" : "double fault is won by the receiving"} pair`,
      );
    }
    if (e.byPlayer && e.byPlayer !== point.server) {
      return fail("INVALID_ANNOTATION_PLAYER", e.id, `${point.server} served this point`);
    }
  } else if (e.byPlayer) {
    const pair = e.outcome === "winner" ? point.winner : other(point.winner);
    if (teamOf(e.byPlayer) !== pair) {
      return fail(
        "INVALID_ANNOTATION_PLAYER",
        e.id,
        `A ${e.outcome.replace("_", " ")} is by a player of pair ${pair}`,
      );
    }
  }
  const byPlayer = onServe ? point.server : e.byPlayer;
  // The latest annotation replaces every tag of the point (S6 D1, S9a); a chosen receiver stays.
  const { outcome: _o, byPlayer: _b, shotType: _s, zone: _z, ...kept } = point.detail ?? {};
  const annotated: PointRecord = {
    ...point,
    detail: {
      ...kept,
      outcome: e.outcome,
      ...(byPlayer ? { byPlayer } : {}),
      ...(e.shotType ? { shotType: e.shotType } : {}),
      ...(e.zone ? { zone: e.zone } : {}),
    },
  };
  return { ok: true, state: s, milestones: [], annotated };
}

/** Event types `PointVoided` may target (spec §4.7, decision 14; S6 D1). */
const UNDOABLE: ReadonlySet<MatchEvent["type"]> = new Set([
  "PointPlayed",
  "PointAnnotated",
  "ServerChosen",
  "ServeOrderChanged",
  "SidesCorrected",
  "PositionsSet",
]);

function voidPoint(
  s: MatchState,
  e: Extract<MatchEvent, { type: "PointVoided" }>,
  ledger: Ledger,
): Step {
  const targetType = ledger.typeOf(e.targetEventId);
  if (targetType === undefined) {
    return fail("UNKNOWN_VOID_TARGET", e.id, `No event with id ${e.targetEventId}`);
  }
  if (ledger.isVoided(e.targetEventId)) {
    return fail("TARGET_ALREADY_VOIDED", e.id, `Event ${e.targetEventId} is already voided`);
  }
  if (!UNDOABLE.has(targetType)) {
    return fail(
      "INVALID_VOID_TARGET",
      e.id,
      `Only points and corrections can be voided, not ${targetType}`,
    );
  }
  // A voided point takes its annotations with it.
  const log = ledger
    .log()
    .filter(
      (x) =>
        x.id !== e.targetEventId &&
        !(x.type === "PointAnnotated" && x.targetEventId === e.targetEventId),
    );
  const rebuilt = run(s.format, log);
  if (!rebuilt.ok) {
    return fail(
      rebuilt.error.code,
      e.id,
      `Voiding ${e.targetEventId} would make event ${rebuilt.error.eventId} invalid: ${rebuilt.error.message}`,
    );
  }
  return {
    ok: true,
    state: rebuilt.state,
    milestones: [],
    rebuilt: { log, milestones: [...rebuilt.milestones], points: [...rebuilt.points] },
  };
}

const ok = (state: MatchState, milestones: Milestone[]): Step => ({ ok: true, state, milestones });

/** Fold over events, keeping the milestones and points of the effective log. */
function run(format: MatchFormat, events: readonly MatchEvent[]): Result<ReplayOutput> {
  let state = initialState(format);
  let log: MatchEvent[] = [];
  const seen = new Map<string, MatchEvent["type"]>();
  const voided: string[] = [];
  let milestones: Milestone[] = [];
  let points: PointRecord[] = [];
  /** Event id → index in `points`, so annotations stay O(1) and a replay linear. */
  let pointAt = new Map<string, number>();
  const ledger: Ledger = {
    typeOf: (id) => seen.get(id),
    isVoided: (id) => voided.includes(id),
    log: () => log,
    point: (id) => {
      const i = pointAt.get(id);
      return i === undefined ? undefined : points[i];
    },
  };
  for (const e of events) {
    const r = step(state, e, ledger);
    if (!r.ok) return r;
    state = r.state;
    seen.set(e.id, e.type);
    if (r.rebuilt) {
      log = r.rebuilt.log;
      voided.push((e as Extract<MatchEvent, { type: "PointVoided" }>).targetEventId);
      milestones = r.rebuilt.milestones;
      points = r.rebuilt.points;
      pointAt = new Map(points.map((p, i) => [p.eventId, i]));
    } else {
      log.push(e);
      milestones.push(...r.milestones);
      if (r.point) {
        pointAt.set(r.point.eventId, points.length);
        points.push(r.point);
      }
      if (r.annotated) points[r.annotated.index] = r.annotated;
    }
  }
  const engine = {
    serverIndex: state.engine.serverIndex,
    log,
    seen: Object.fromEntries(seen),
    voided,
    serverChosenAt: state.engine.serverChosenAt,
  };
  return { ok: true, state: { ...state, engine }, milestones, points };
}

export function replay(format: MatchFormat, events: readonly MatchEvent[]): Result<ReplayOutput> {
  return run(format, events);
}

export function effectiveEvents(events: readonly MatchEvent[]): MatchEvent[] {
  const voided = new Set(
    events.flatMap((e) => (e.type === "PointVoided" ? [e.targetEventId] : [])),
  );
  // An annotation of a voided point has nothing left to describe (S6 D1).
  return events.filter(
    (e) =>
      e.type !== "PointVoided" &&
      !voided.has(e.id) &&
      !(e.type === "PointAnnotated" && voided.has(e.targetEventId)),
  );
}
