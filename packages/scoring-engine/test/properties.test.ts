import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  apply,
  effectiveEvents,
  initialState,
  type MatchEvent,
  type MatchFormat,
  type MatchState,
  type Milestone,
  type PlayerRef,
  type PointRecord,
  type Result,
  replay,
  type Team,
} from "../src/index.ts";
import { pseudoRandomWinners, score } from "./helpers.ts";

const team = (p: string) => p[0] as Team;

// ---------- arbitraries ----------

const formatArb: fc.Arbitrary<MatchFormat> = fc
  .record({
    bestOf: fc.constantFrom(1 as const, 3 as const, 5 as const),
    gamesPerSet: fc.integer({ min: 1, max: 6 }),
    tieBreakPoints: fc.integer({ min: 1, max: 7 }),
    deuceMode: fc.constantFrom(
      "advantage" as const,
      "golden_point" as const,
      "star_point" as const,
    ),
    finalSet: fc.oneof(
      fc.constant({ kind: "standard" as const }),
      fc.constant({ kind: "advantage_set" as const }),
      fc.constantFrom(7, 10).map((points) => ({ kind: "match_tiebreak" as const, points })),
    ),
    tieBreak: fc.option(fc.integer({ min: 1, max: 6 }), { nil: null }),
  })
  .map(({ tieBreak, ...rest }) => ({
    ...rest,
    tieBreakAt: tieBreak === null ? null : Math.min(tieBreak, rest.gamesPerSet),
  }));

/**
 * 'A' / 'B' = a point for that team; 'U' = undo the latest effective point or server choice;
 * 'C1' / 'C2' = choose player 1 / 2 of the pair due to serve (skipped outside a window).
 */
const opsArb = fc.array(fc.constantFrom("A", "B", "A", "B", "U", "C1", "C2"), { maxLength: 300 });

const START: MatchEvent = {
  type: "MatchStarted",
  id: "start",
  firstServer: "A1",
  serveOrder: ["A1", "B1", "A2", "B2"],
  startSide: { A: "left" },
};

/** Turn ops into a valid event log (skipping undos with nothing to undo, stopping at the end). */
function buildLog(format: MatchFormat, ops: readonly string[]): MatchEvent[] {
  const events: MatchEvent[] = [START];
  let s = must(apply(initialState(format), START)).state;
  const undoable: string[] = [];
  ops.forEach((op, i) => {
    let e: MatchEvent;
    if (op === "U") {
      const target = undoable.pop();
      if (!target) return;
      e = { type: "PointVoided", id: `v${i}`, targetEventId: target };
    } else if (op === "C1" || op === "C2") {
      if (s.status !== "in_progress" || !s.server) return;
      const player = `${team(s.server)}${op[1]}` as PlayerRef;
      e = { type: "ServerChosen", id: `c${i}`, player };
      const r = apply(s, e);
      if (!r.ok) return; // window closed
      undoable.push(e.id);
    } else {
      if (s.status === "finished") return;
      e = { type: "PointPlayed", id: `p${i}`, winner: op as Team };
      undoable.push(e.id);
    }
    s = must(apply(s, e)).state;
    events.push(e);
  });
  return events;
}

/** Play from START until the match ends (or maxPoints), with a biased pseudo-random winner. */
function playToEnd(format: MatchFormat, seed: number, bias: number, maxPoints = 4000) {
  const winners = pseudoRandomWinners(seed, bias);
  const events: MatchEvent[] = [START];
  let s = must(apply(initialState(format), START)).state;
  for (let i = 0; i < maxPoints && s.status !== "finished"; i++) {
    const e: MatchEvent = {
      type: "PointPlayed",
      id: `p${i}`,
      winner: winners.next().value as Team,
    };
    s = must(apply(s, e)).state;
    events.push(e);
  }
  return must(replay(format, events));
}

function must<T extends object>(r: Result<T>): { readonly ok: true } & T {
  if (!r.ok) throw new Error(`unexpected error: ${JSON.stringify(r.error)}`);
  return r;
}

/** Fold `apply` over events, collecting milestones and point records. */
function fold(format: MatchFormat, events: readonly MatchEvent[]) {
  let state: MatchState = initialState(format);
  const milestones: Milestone[] = [];
  const points: PointRecord[] = [];
  for (const e of events) {
    const r = must(apply(state, e));
    state = r.state;
    milestones.push(...r.milestones);
    if (r.point) points.push(r.point);
  }
  return { state, milestones, points };
}

const finishedArb = fc.record({
  format: formatArb,
  seed: fc.integer({ min: 0, max: 2 ** 31 }),
  bias: fc.double({ min: 0.3, max: 0.7, noNaN: true }),
});

// ---------- properties (spec §6) ----------

describe("properties", () => {
  it("1. replay equals the fold of apply", () => {
    fc.assert(
      fc.property(formatArb, opsArb, (format, ops) => {
        const events = buildLog(format, ops);
        const r = must(replay(format, events));
        expect(r.state).toEqual(fold(format, events).state);
        const effective = fold(format, effectiveEvents(events));
        expect(r.points).toEqual(effective.points);
        expect(r.milestones).toEqual(effective.milestones);
        expect(score(r.state)).toEqual(score(effective.state));
      }),
    );
  });

  it("2. determinism: same input, deep-equal output", () => {
    fc.assert(
      fc.property(formatArb, opsArb, (format, ops) => {
        const events = buildLog(format, ops);
        expect(replay(format, events)).toEqual(replay(format, structuredClone(events)));
      }),
    );
  });

  it("3. never more than bestOf sets; a finished match has one winner and one MatchWon", () => {
    fc.assert(
      fc.property(finishedArb, ({ format, seed, bias }) => {
        const r = playToEnd(format, seed, bias);
        expect(r.state.sets.length).toBeLessThanOrEqual(format.bestOf);
        expect(r.state.status).toBe("finished");
        expect(r.state.winner).not.toBeNull();
        const won = r.milestones.filter((m) => m.type === "MatchWon");
        expect(won).toEqual([{ type: "MatchWon", team: r.state.winner, reason: "played" }]);
        const toWin = (format.bestOf + 1) / 2;
        expect(r.state.setsWon[r.state.winner as Team]).toBe(toWin);
      }),
    );
  });

  it("4. sets and games never end without the required margin", () => {
    fc.assert(
      fc.property(finishedArb, ({ format, seed, bias }) => {
        const r = playToEnd(format, seed, bias);
        for (const set of r.state.sets) {
          if (!set.winner) continue;
          const w = set.winner;
          const l: Team = w === "A" ? "B" : "A";
          if (set.matchTieBreak) {
            const target = format.finalSet.kind === "match_tiebreak" ? format.finalSet.points : 0;
            expect(set.matchTieBreak[w]).toBeGreaterThanOrEqual(target);
            expect(set.matchTieBreak[w] - set.matchTieBreak[l]).toBeGreaterThanOrEqual(2);
          } else if (set.tieBreak) {
            expect(set.games[w]).toBe((format.tieBreakAt ?? -1) + 1);
            expect(set.games[l]).toBe(format.tieBreakAt);
            expect(set.tieBreak[w]).toBeGreaterThanOrEqual(format.tieBreakPoints);
            expect(set.tieBreak[w] - set.tieBreak[l]).toBeGreaterThanOrEqual(2);
          } else {
            expect(set.games[w]).toBeGreaterThanOrEqual(format.gamesPerSet);
            expect(set.games[w] - set.games[l]).toBeGreaterThanOrEqual(2);
          }
        }
        for (const last of lastPointOfEachCompletedGame(r.points, r.milestones)) {
          const w = last.winner;
          const after = {
            A: last.scoreBefore.points.A + (w === "A" ? 1 : 0),
            B: last.scoreBefore.points.B + (w === "B" ? 1 : 0),
          };
          const l: Team = w === "A" ? "B" : "A";
          expect(after[w]).toBeGreaterThanOrEqual(4);
          if (!last.flags.isDecisivePoint) expect(after[w] - after[l]).toBeGreaterThanOrEqual(2);
        }
      }),
    );
  });

  it("5. void round-trip: a point then its void leaves the state unchanged", () => {
    fc.assert(
      fc.property(formatArb, opsArb, fc.constantFrom<Team>("A", "B"), (format, ops, winner) => {
        const events = buildLog(format, ops);
        const before = must(replay(format, events)).state;
        fc.pre(before.status !== "finished");
        const after = must(
          replay(format, [
            ...events,
            { type: "PointPlayed", id: "rt-p", winner },
            { type: "PointVoided", id: "rt-v", targetEventId: "rt-p" },
          ]),
        ).state;
        expect(score(after)).toEqual(score(before));
        expect(after.engine.log).toEqual(before.engine.log);
      }),
    );
  });

  it("6. points per game: ≥ 4; ≤ 7 with golden point; ≤ 11 with star point", () => {
    fc.assert(
      fc.property(finishedArb, ({ format, seed, bias }) => {
        const r = playToEnd(format, seed, bias);
        for (const n of pointsPerCompletedGame(r.points, r.milestones)) {
          expect(n).toBeGreaterThanOrEqual(4);
          if (format.deuceMode === "golden_point") expect(n).toBeLessThanOrEqual(7);
          if (format.deuceMode === "star_point") expect(n).toBeLessThanOrEqual(11);
        }
      }),
    );
  });

  it("7. the server alternates teams between consecutive games", () => {
    fc.assert(
      fc.property(finishedArb, ({ format, seed, bias }) => {
        const r = playToEnd(format, seed, bias);
        const firstServers: string[] = [];
        let prevKey = "";
        for (const p of r.points) {
          const key = `${p.setIndex}:${p.gameIndex}`;
          if (key !== prevKey) firstServers.push(p.server);
          prevKey = key;
        }
        for (let i = 1; i < firstServers.length; i++) {
          expect(team(firstServers[i] as string)).not.toBe(team(firstServers[i - 1] as string));
        }
      }),
    );
  });
});

describe("properties of server choice (spec §4.4)", () => {
  it("8. choices only swap players within a pair: serving teams and the score are unchanged", () => {
    fc.assert(
      fc.property(formatArb, opsArb, (format, ops) => {
        const events = buildLog(format, ops);
        const withChoices = must(replay(format, events));
        const without = must(
          replay(
            format,
            effectiveEvents(events).filter((e) => e.type !== "ServerChosen"),
          ),
        );
        expect(withChoices.points.map((p) => team(p.server))).toEqual(
          without.points.map((p) => team(p.server)),
        );
        expect(withChoices.state.sets).toEqual(without.state.sets);
        expect(withChoices.state.flags).toEqual(without.state.flags);
      }),
    );
  });

  it("9. serverChoiceDue is only set inside a window, for the serving pair, until chosen", () => {
    fc.assert(
      fc.property(formatArb, opsArb, (format, ops) => {
        let s = initialState(format);
        for (const e of buildLog(format, ops)) {
          s = must(apply(s, e)).state;
          if (e.type === "ServerChosen") expect(s.serverChoiceDue).toBeNull();
          if (s.serverChoiceDue === null) continue;
          expect(s.status).toBe("in_progress");
          expect(s.serverChoiceDue).toBe(team(s.server as string));
          const set = s.sets.at(-1);
          const gamesInSet = (set?.games.A ?? 0) + (set?.games.B ?? 0);
          const points = s.game.pointsA + s.game.pointsB;
          const inWindow = s.isMatchTieBreak
            ? points <= 1
            : !s.isTieBreak && points === 0 && gamesInSet <= 1;
          expect(inWindow).toBe(true);
        }
      }),
    );
  });
});

// ---------- helpers over PointRecords ----------

function completedGameKeys(milestones: readonly Milestone[]): Set<string> {
  return new Set(
    milestones.flatMap((m) => (m.type === "GameWon" ? [`${m.setIndex}:${m.gameIndex}`] : [])),
  );
}

function groupByGame(points: readonly PointRecord[], milestones: readonly Milestone[]) {
  const done = completedGameKeys(milestones);
  const groups = new Map<string, PointRecord[]>();
  for (const p of points) {
    if (p.isTieBreak) continue;
    const key = `${p.setIndex}:${p.gameIndex}`;
    if (!done.has(key)) continue;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.values()];
}

const pointsPerCompletedGame = (points: readonly PointRecord[], ms: readonly Milestone[]) =>
  groupByGame(points, ms).map((g) => g.length);

const lastPointOfEachCompletedGame = (points: readonly PointRecord[], ms: readonly Milestone[]) =>
  groupByGame(points, ms).map((g) => g.at(-1) as PointRecord);
