// S6 D1: PointAnnotated tags a point with how it ended and by whom. It never changes the score;
// the engine checks it against the point it targets and exposes it in the point list.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { apply, effectiveEvents, initialState, type MatchEvent } from "../src/index.ts";
import { expectError, fmt, log, run, score, stateOf } from "./helpers.ts";

const f = fmt();

/** A1 serves the first game (helpers' ORDER), so team A serves and B receives. */
describe("PointAnnotated", () => {
  it("tags a point without changing the score", () => {
    const plain = log().start().points("AB");
    const tagged = log().start().point("A").annotate("winner", "A2").point("B");
    expect(score(stateOf(f, tagged))).toEqual(score(stateOf(f, plain)));
    const points = run(f, tagged).points;
    expect(points.map((p) => p.detail)).toEqual([{ outcome: "winner", byPlayer: "A2" }, undefined]);
  });

  it("can tag any earlier point, and after the match has ended", () => {
    const l = log().start().games("AAAAAA AAAAAA");
    expect(stateOf(f, l).status).toBe("finished");
    l.annotate("unforced_error", "B1", l.events[1]?.id);
    expect(run(f, l).points[0]?.detail).toEqual({ outcome: "unforced_error", byPlayer: "B1" });
  });

  it("fills in the server for an ace and a double fault", () => {
    const ace = run(f, log().start().point("A").annotate("ace")).points[0];
    expect(ace?.detail).toEqual({ outcome: "ace", byPlayer: "A1" });
    const df = run(f, log().start().point("B").annotate("double_fault")).points[0];
    expect(df?.detail).toEqual({ outcome: "double_fault", byPlayer: "A1" });
  });

  it("a pair-level tag needs no player", () => {
    const p = run(f, log().start().point("A").annotate("forced_error")).points[0];
    expect(p?.detail).toEqual({ outcome: "forced_error" });
  });

  it("the later annotation of a point replaces the earlier one", () => {
    const l = log().start().point("A").annotate("winner", "A1");
    const id = l.events[1]?.id;
    l.annotate("forced_error", "B2", id);
    expect(run(f, l).points[0]?.detail).toEqual({ outcome: "forced_error", byPlayer: "B2" });
  });

  it("replaces an outcome recorded on the point itself, keeping its other details", () => {
    const l = log()
      .start()
      .point("A", { outcome: "winner", byPlayer: "A1", receiver: "B2" })
      .annotate("forced_error", "B1");
    expect(run(f, l).points[0]?.detail).toEqual({
      outcome: "forced_error",
      byPlayer: "B1",
      receiver: "B2",
    });
  });

  it("voiding an annotation clears it", () => {
    const l = log().start().point("A").annotate("winner", "A1").undo();
    expect(run(f, l).points[0]?.detail).toBeUndefined();
    expect(run(f, l).points).toHaveLength(1);
  });

  it("voiding a point drops its annotations", () => {
    const l = log().start().point("A").annotate("winner", "A1");
    l.void(l.events[1]?.id);
    const r = run(f, l);
    expect(r.points).toHaveLength(0);
    expect(r.state.engine.log.map((e) => e.type)).toEqual(["MatchStarted"]);
    expect(effectiveEvents(l.events).map((e) => e.type)).toEqual(["MatchStarted"]);
  });

  it("undo removes the tag first, then the point", () => {
    const l = log().start().point("A").annotate("winner", "A1").undo();
    expect(run(f, l).points).toHaveLength(1);
    l.undo();
    expect(run(f, l).points).toHaveLength(0);
  });

  it("apply gives the same result as replay, and returns the updated point", () => {
    const l = log().start().points("AB").annotate("winner", "B1");
    let s = initialState(f);
    let last: unknown;
    for (const e of l.events) {
      const r = apply(s, e);
      if (!r.ok) throw new Error(r.error.message);
      s = r.state;
      last = r.annotated;
    }
    expect(score(s)).toEqual(score(stateOf(f, l)));
    expect(last).toMatchObject({ index: 1, detail: { outcome: "winner", byPlayer: "B1" } });
  });

  describe("rejections", () => {
    it("an unknown target", () => {
      expectError(
        f,
        log().start().point("A").annotate("winner", "A1", "nope"),
        "UNKNOWN_ANNOTATION_TARGET",
      );
    });

    it("a target that isn't a point", () => {
      const l = log().start().point("A");
      expectError(f, l.annotate("winner", "A1", l.events[0]?.id), "INVALID_ANNOTATION_TARGET");
    });

    it("a voided point", () => {
      const l = log().start().points("AA");
      const first = l.events[1]?.id;
      l.void(first);
      expectError(f, l.annotate("winner", "A1", first), "INVALID_ANNOTATION_TARGET");
    });

    it("an ace the receiving pair won, or a double fault the serving pair won", () => {
      expectError(f, log().start().point("B").annotate("ace"), "OUTCOME_MISMATCH");
      expectError(f, log().start().point("A").annotate("double_fault"), "OUTCOME_MISMATCH");
    });

    it("an ace or double fault by someone other than the server", () => {
      expectError(f, log().start().point("A").annotate("ace", "A2"), "INVALID_ANNOTATION_PLAYER");
      expectError(
        f,
        log().start().point("B").annotate("double_fault", "B1"),
        "INVALID_ANNOTATION_PLAYER",
      );
    });

    it("a winner by the losing pair, an error by the winning pair", () => {
      expectError(
        f,
        log().start().point("A").annotate("winner", "B1"),
        "INVALID_ANNOTATION_PLAYER",
      );
      expectError(
        f,
        log().start().point("A").annotate("unforced_error", "A1"),
        "INVALID_ANNOTATION_PLAYER",
      );
      expectError(
        f,
        log().start().point("A").annotate("forced_error", "A2"),
        "INVALID_ANNOTATION_PLAYER",
      );
    });

    it("a reused id", () => {
      const l = log().start().point("A");
      l.push({ type: "PointAnnotated", id: l.lastId, targetEventId: l.lastId, outcome: "winner" });
      expectError(f, l, "DUPLICATE_EVENT_ID");
    });
  });

  it("property: annotations never change the score", () => {
    fc.assert(
      fc.property(
        fc.array(fc.boolean(), { minLength: 1, maxLength: 120 }),
        fc.array(fc.nat(), { maxLength: 60 }),
        (winners, picks) => {
          const plain = log().start();
          for (const w of winners) plain.point(w ? "A" : "B");
          const base = run(f, plain);
          if (base.state.status === "finished") return;
          // Tag random points with an outcome valid for them, interleaved at the end.
          const tagged = log().start();
          for (const w of winners) tagged.point(w ? "A" : "B");
          for (const n of picks) {
            const p = base.points[n % base.points.length];
            if (!p) continue;
            const served = p.server.startsWith(p.winner);
            const event: MatchEvent = {
              type: "PointAnnotated",
              id: `t${tagged.events.length}`,
              targetEventId: p.eventId,
              outcome: served ? "ace" : "double_fault",
            };
            tagged.push(event);
          }
          const r = run(f, tagged);
          expect(score(r.state)).toEqual(score(base.state));
          expect(r.points.map((p) => p.winner)).toEqual(base.points.map((p) => p.winner));
        },
      ),
    );
  });
});

describe("L3: the shot and the zone (S9a, D3, D4, D6)", () => {
  const tag = (
    l: ReturnType<typeof log>,
    extra: { shotType?: string; zone?: string; outcome?: "winner" | "unforced_error" },
    byPlayer: "A1" | "A2" | "B1" | "B2" = "A1",
  ) =>
    l.push({
      type: "PointAnnotated",
      id: `s${l.events.length}`,
      targetEventId: l.events.findLast((e) => e.type === "PointPlayed")?.id ?? "",
      outcome: extra.outcome ?? "winner",
      byPlayer,
      ...(extra.shotType ? { shotType: extra.shotType } : {}),
      ...(extra.zone ? { zone: extra.zone } : {}),
    });

  it("records the last shot and where it was hit from", () => {
    const l = tag(log().start().point("A"), { shotType: "overhead.vibora", zone: "T-R" });
    expect(run(f, l).points[0]?.detail).toEqual({
      outcome: "winner",
      byPlayer: "A1",
      shotType: "overhead.vibora",
      zone: "T-R",
    });
  });

  it("lets the latest annotation replace the shot and zone, or clear them", () => {
    const l = log().start().point("A");
    tag(l, { shotType: "overhead.vibora", zone: "T-R" });
    tag(l, { shotType: "volley.forehand" });
    expect(run(f, l).points[0]?.detail).toEqual({
      outcome: "winner",
      byPlayer: "A1",
      shotType: "volley.forehand",
    });
    tag(l, {});
    expect(run(f, l).points[0]?.detail).toEqual({ outcome: "winner", byPlayer: "A1" });
  });

  it("keeps a decisive point's chosen receiver", () => {
    const l = log().start().points("ABABAB").point("A", { receiver: "B2" });
    tag(l, { shotType: "ground.chiquita", zone: "B-D" });
    expect(run(fmt({ deuceMode: "golden_point" }), l).points.at(-1)?.detail).toMatchObject({
      receiver: "B2",
      shotType: "ground.chiquita",
    });
  });
});
