import { describe, expect, it } from "vitest";
import { apply, initialState, type MatchFormat, type MatchState, replay } from "../src/index.ts";
import { expectError, fmt, log, stateOf } from "./helpers.ts";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

describe("initialState", () => {
  it("returns a not-started state", () => {
    const s = initialState(fmt());
    expect(s.status).toBe("not_started");
    expect(s.format).toEqual(fmt());
    expect(s.pointCount).toBe(0);
  });

  it.each([
    ["bestOf 2", { bestOf: 2 }],
    ["gamesPerSet 0", { gamesPerSet: 0 }],
    ["gamesPerSet not an integer", { gamesPerSet: 5.5 }],
    ["tieBreakAt above gamesPerSet", { tieBreakAt: 7 }],
    ["tieBreakAt 0", { tieBreakAt: 0 }],
    ["tieBreakPoints 0", { tieBreakPoints: 0 }],
    ["unknown deuce mode", { deuceMode: "sudden_death" }],
    ["match tiebreak to 9", { finalSet: { kind: "match_tiebreak", points: 9 } }],
    ["unknown final set", { finalSet: { kind: "pro_set" } }],
  ])("throws on an invalid format: %s", (_name, overrides) => {
    expect(() => initialState(fmt(overrides as Partial<MatchFormat>))).toThrow();
  });
});

describe("apply", () => {
  it("never mutates its input state", () => {
    const before = deepFreeze(stateOf(fmt(), log().start().points("AAABBB")));
    const snapshot = structuredClone(before);
    for (const winner of ["A", "B"] as const) {
      const r = apply(before, { type: "PointPlayed", id: "x", winner });
      expect(r.ok).toBe(true);
    }
    expect(apply(before, { type: "PointVoided", id: "v", targetEventId: "e2" }).ok).toBe(true);
    expect(before).toEqual(snapshot);
  });

  it("returns errors instead of throwing, with the rejected event id and a message", () => {
    const r = apply(initialState(fmt()), { type: "PointPlayed", id: "p1", winner: "A" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("MATCH_NOT_STARTED");
    expect(r.error.eventId).toBe("p1");
    expect(r.error.message).toEqual(expect.any(String));
  });

  it("rejects a duplicate event id", () => {
    expectError(fmt(), log().start().point("A", undefined, "e1"), "DUPLICATE_EVENT_ID");
  });

  it("rejects reusing the id of a voided event", () => {
    expectError(
      fmt(),
      log().start().point("A").void("e2").point("B", undefined, "e2"),
      "DUPLICATE_EVENT_ID",
    );
  });
});

describe("replay", () => {
  it("of an empty log is the initial state", () => {
    const r = replay(fmt(), []);
    expect(r.ok && r.state).toEqual(initialState(fmt()));
  });

  it("stops at the first invalid event and reports it", () => {
    const r = replay(fmt(), log().point("A").events);
    expect(r.ok).toBe(false);
  });

  it("is deterministic", () => {
    const l = log().start().games("AAB").points("AB").void().points("BBBB");
    const a: MatchState | false = (() => {
      const r = replay(fmt(), l.events);
      return r.ok && r.state;
    })();
    const b = replay(fmt(), l.events);
    expect(b.ok && b.state).toEqual(a);
  });
});
