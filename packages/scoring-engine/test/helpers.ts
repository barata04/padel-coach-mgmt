// Test DSL. It only BUILDS event logs; it never computes scores, so tests don't
// re-implement the engine.
import { expect } from "vitest";
import type {
  EngineError,
  MatchEndReason,
  MatchEvent,
  MatchFormat,
  MatchState,
  Milestone,
  PlayerRef,
  PointDetail,
  PointOutcomeKind,
  ReplayOutput,
  ServeOrder,
  Side,
  Team,
} from "../src/index.ts";
import { apply, replay } from "../src/index.ts";

export const ORDER: ServeOrder = ["A1", "B1", "A2", "B2"];

/** Best of 3, sets to 6 with a tiebreak at 6-6 (to 7), advantage deuce, standard final set. */
export function fmt(overrides: Partial<MatchFormat> = {}): MatchFormat {
  return {
    bestOf: 3,
    gamesPerSet: 6,
    tieBreakAt: 6,
    tieBreakPoints: 7,
    deuceMode: "advantage",
    finalSet: { kind: "standard" },
    ...overrides,
  };
}

/** Fluent builder for an event log with auto-generated ids (e1, e2, …). */
export class Log {
  readonly events: MatchEvent[] = [];
  private n = 0;

  private nextId(): string {
    this.n += 1;
    return `e${this.n}`;
  }

  get lastId(): string {
    const last = this.events.at(-1);
    if (!last) throw new Error("empty log");
    return last.id;
  }

  push(event: MatchEvent): this {
    this.events.push(event);
    return this;
  }

  start(
    opts: { firstServer?: PlayerRef; serveOrder?: ServeOrder; startSide?: Side; id?: string } = {},
  ): this {
    return this.push({
      type: "MatchStarted",
      id: opts.id ?? this.nextId(),
      firstServer: opts.firstServer ?? opts.serveOrder?.[0] ?? "A1",
      serveOrder: opts.serveOrder ?? ORDER,
      startSide: { A: opts.startSide ?? "left" },
    });
  }

  point(winner: Team, detail?: PointDetail, id?: string): this {
    return this.push({
      type: "PointPlayed",
      id: id ?? this.nextId(),
      winner,
      ...(detail ? { detail } : {}),
    });
  }

  /** One point per character: "AAB B" (spaces ignored). */
  points(seq: string): this {
    for (const ch of seq.replace(/\s/g, "")) {
      if (ch !== "A" && ch !== "B") throw new Error(`bad point char ${ch}`);
      this.point(ch);
    }
    return this;
  }

  /** One love game per character: "AAB" = A wins 2 games to love, then B wins one. */
  games(seq: string): this {
    for (const ch of seq.replace(/\s/g, "")) this.points(ch.repeat(4));
    return this;
  }

  /** Void `targetId`, or by default the latest effective PointPlayed. */
  void(targetId?: string): this {
    const target = targetId ?? this.latestEffectivePointId();
    return this.push({ type: "PointVoided", id: this.nextId(), targetEventId: target });
  }

  /** Tag a point (L2, S6 D1); by default the latest effective point. */
  annotate(outcome: PointOutcomeKind, byPlayer?: PlayerRef, targetId?: string): this {
    return this.push({
      type: "PointAnnotated",
      id: this.nextId(),
      targetEventId: targetId ?? this.latestEffectivePointId(),
      outcome,
      ...(byPlayer ? { byPlayer } : {}),
    });
  }

  /** Choose who serves now within the pair due to serve (ServerChosen). */
  choose(player: PlayerRef): this {
    return this.push({ type: "ServerChosen", id: this.nextId(), player });
  }

  /** Undo the latest effective point or correction (the UI's undo, spec §4.7). */
  undo(): this {
    const undoable = new Set([
      "PointPlayed",
      "ServerChosen",
      "ServeOrderChanged",
      "SidesCorrected",
      "PointAnnotated",
      "PositionsSet",
    ]);
    const voided = new Set(
      this.events.flatMap((e) => (e.type === "PointVoided" ? [e.targetEventId] : [])),
    );
    // An annotation of a voided point has no effect left to undo.
    const target = this.events.findLast(
      (e) =>
        undoable.has(e.type) &&
        !voided.has(e.id) &&
        !(e.type === "PointAnnotated" && voided.has(e.targetEventId)),
    );
    if (!target) throw new Error("nothing to undo");
    return this.void(target.id);
  }

  serveOrder(order: ServeOrder): this {
    return this.push({ type: "ServeOrderChanged", id: this.nextId(), serveOrder: order });
  }

  /** Who plays drive and revés for a pair (S9 D2). */
  positions(team: Team, drive: PlayerRef, reves: PlayerRef): this {
    return this.push({ type: "PositionsSet", id: this.nextId(), team, drive, reves });
  }

  sides(a: Side): this {
    return this.push({ type: "SidesCorrected", id: this.nextId(), sides: { A: a } });
  }

  end(reason: MatchEndReason, winner?: Team): this {
    return this.push({
      type: "MatchEnded",
      id: this.nextId(),
      reason,
      ...(winner ? { winner } : {}),
    });
  }

  private latestEffectivePointId(): string {
    const voided = new Set(
      this.events.flatMap((e) => (e.type === "PointVoided" ? [e.targetEventId] : [])),
    );
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i];
      if (e && e.type === "PointPlayed" && !voided.has(e.id)) return e.id;
    }
    throw new Error("no point to void");
  }
}

export const log = () => new Log();

/** Replay and expect success. */
export function run(format: MatchFormat, l: Log | readonly MatchEvent[]): ReplayOutput {
  const events = l instanceof Log ? l.events : l;
  const r = replay(format, events);
  if (!r.ok) throw new Error(`replay failed: ${JSON.stringify(r.error)}`);
  return r;
}

/** Replay and expect failure. */
export function runError(format: MatchFormat, l: Log | readonly MatchEvent[]): EngineError {
  const events = l instanceof Log ? l.events : l;
  const r = replay(format, events);
  if (r.ok) throw new Error("expected replay to fail");
  return r.error;
}

/** Final state of a replay. */
export const stateOf = (format: MatchFormat, l: Log) => run(format, l).state;

/** Apply events one by one, returning every intermediate state (after each event). */
export function states(format: MatchFormat, l: Log): MatchState[] {
  const out: MatchState[] = [];
  const r = replay(format, []);
  if (!r.ok) throw new Error("empty replay failed");
  let s = r.state;
  for (const e of l.events) {
    const res = apply(s, e);
    if (!res.ok) throw new Error(`apply failed: ${JSON.stringify(res.error)}`);
    s = res.state;
    out.push(s);
  }
  return out;
}

/** The score-relevant part of a state (without the engine's bookkeeping). */
export function score(state: MatchState) {
  const { engine: _engine, ...rest } = state;
  return rest;
}

export const games = (state: MatchState, setIndex = state.sets.length - 1) =>
  state.sets[setIndex]?.games;

export const display = (state: MatchState) => `${state.game.display.A}-${state.game.display.B}`;

export const ofType = <T extends Milestone["type"]>(ms: readonly Milestone[], type: T) =>
  ms.filter((m): m is Extract<Milestone, { type: T }> => m.type === type);

export function expectError(
  format: MatchFormat,
  l: Log,
  code: EngineError["code"],
  eventId = l.lastId,
): void {
  const err = runError(format, l);
  expect(err.code).toBe(code);
  expect(err.eventId).toBe(eventId);
}

/** Deterministic pseudo-random point winners (LCG), for simulated matches in tests. */
export function* pseudoRandomWinners(seed: number, bias = 0.5): Generator<Team> {
  let x = seed >>> 0;
  for (;;) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    yield x / 2 ** 32 < bias ? "A" : "B";
  }
}
