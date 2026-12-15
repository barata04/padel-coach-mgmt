// Spec §4.4 (server choice windows) and §4.7 (undo of corrections): decisions 12–14.
import { describe, expect, it } from "vitest";
import { display, expectError, fmt, log, ORDER, run, stateOf, states } from "./helpers.ts";

const f = fmt();
const superTb = fmt({ finalSet: { kind: "match_tiebreak", points: 10 } });

/** Server of the first point of each game, from the point records. */
const gameServers = (l: ReturnType<typeof log>) =>
  run(f, l)
    .points.filter((p) => p.pointIndex === 0)
    .map((p) => p.server);

describe("server choice windows", () => {
  it("no choice is due at the start: MatchStarted.firstServer covers game 1", () => {
    expect(stateOf(f, log().start()).serverChoiceDue).toBeNull();
  });

  it("the other pair's choice is due at the start of game 2 of set 1", () => {
    const s = stateOf(f, log().start().games("A"));
    expect(s.serverChoiceDue).toBe("B");
    expect(s.server).toBe("B1"); // placeholder from MatchStarted.serveOrder
  });

  it("choosing B2 for game 2 makes B2 serve game 2 and B1 game 4", () => {
    const l = log().start().games("A").choose("B2");
    expect(stateOf(f, l).serverChoiceDue).toBeNull();
    expect(gameServers(l.games("BAB"))).toEqual(["A1", "B2", "A2", "B1"]);
  });

  it("choosing the placeholder player keeps the order and clears the due flag", () => {
    const s = stateOf(f, log().start().games("A").choose("B1"));
    expect(s.serveOrder).toEqual(ORDER);
    expect(s.server).toBe("B1");
    expect(s.serverChoiceDue).toBeNull();
  });

  it("swaps within the pair from any rotation slot (first server B2)", () => {
    const l = log().start({ firstServer: "B2" }).games("A").choose("A2").games("BBB");
    expect(gameServers(l)).toEqual(["B2", "A2", "B1", "A1"]);
  });

  it("game 1 of the match can be re-chosen within the serving pair", () => {
    const s = stateOf(f, log().start().choose("A2"));
    expect(s.server).toBe("A2");
    expect(s.serveOrder).toEqual(["A2", "B1", "A1", "B2"]);
  });

  it("is due at game 1 and game 2 of every later set (6-0 6-0)", () => {
    const due = states(f, log().start().games("AAAAAA AAAAAA"))
      .filter((s) => s.serverChoiceDue !== null)
      .map((s) => {
        const set = s.sets.at(-1);
        return `${s.sets.length}:${(set?.games.A ?? 0) + (set?.games.B ?? 0)}:${s.serverChoiceDue}`;
      });
    expect(due).toEqual(["1:1:B", "2:0:A", "2:1:B"]);
  });

  it("at set 2, choosing for game 1 and game 2 sets the rotation of the set", () => {
    // Set 1 6-0 = 6 games → slot 6 → team A serves set 2 (placeholder A2).
    const l = log().start().games("AAAAAA");
    expect(stateOf(f, l).serverChoiceDue).toBe("A");
    l.choose("A1");
    expect(stateOf(f, l).server).toBe("A1");
    l.games("A");
    expect(stateOf(f, l).serverChoiceDue).toBe("B");
    l.choose("B2").games("BB");
    expect(gameServers(l).slice(6)).toEqual(["A1", "B2", "A2"]);
  });

  it("a missed choice is not enforced: the window closes at the first point", () => {
    const s = stateOf(f, log().start().games("A").point("A"));
    expect(s.serverChoiceDue).toBeNull();
    expect(s.server).toBe("B1");
  });

  it("choosing twice in a window: the last choice wins", () => {
    const s = stateOf(f, log().start().games("A").choose("B2").choose("B1"));
    expect(s.server).toBe("B1");
    expect(s.serveOrder).toEqual(ORDER);
    expect(s.serverChoiceDue).toBeNull();
  });

  it("after a tiebreak, the pair that received first in it chooses for set 2", () => {
    // 6-6, tiebreak 7-0 (A1 served its first point) → team B serves set 2.
    const l = log().start().games("ABABABABABAB");
    expect(stateOf(f, l).serverChoiceDue).toBeNull();
    l.points("AAAAAAA");
    expect(stateOf(f, l).serverChoiceDue).toBe("B");
    expect(stateOf(f, l.choose("B2")).server).toBe("B2");
    expect(stateOf(f, l.games("A")).serverChoiceDue).toBe("A");
  });

  it("in a match tiebreak, choices come before points 1 and 2", () => {
    // 6-0 0-6 → match tiebreak; slot 12 → team A serves point 1.
    const l = log().start().games("AAAAAA BBBBBB");
    expect(stateOf(superTb, l).isMatchTieBreak).toBe(true);
    expect(stateOf(superTb, l).serverChoiceDue).toBe("A");
    l.choose("A2").point("A");
    expect(stateOf(superTb, l).serverChoiceDue).toBe("B");
    l.choose("B2").points("BAAB");
    expect(stateOf(superTb, l).serverChoiceDue).toBeNull();
    const tb = run(superTb, l).points.filter((p) => p.isMatchTieBreak);
    expect(tb.map((p) => p.server)).toEqual(["A2", "B2", "B2", "A1", "A1"]);
  });
});

describe("ServerChosen errors", () => {
  it("is rejected once game 2 has started", () => {
    expectError(f, log().start().games("A").point("B").choose("B2"), "SERVER_CHOICE_CLOSED");
  });

  it("is rejected in game 3", () => {
    expectError(f, log().start().games("AB").choose("A2"), "SERVER_CHOICE_CLOSED");
  });

  it("is rejected in a regular tiebreak", () => {
    const l = log().start().games("ABABABABABAB").choose("A2");
    expectError(f, l, "SERVER_CHOICE_CLOSED");
  });

  it("is rejected at point 3 of a match tiebreak", () => {
    const l = log().start().games("AAAAAA BBBBBB").points("AB").choose("A2");
    expectError(superTb, l, "SERVER_CHOICE_CLOSED");
  });

  it("rejects a player of the pair not due to serve", () => {
    expectError(f, log().start().games("A").choose("A2"), "WRONG_PAIR_TO_SERVE");
    expectError(f, log().start().choose("B1"), "WRONG_PAIR_TO_SERVE");
  });

  it("is rejected before the match starts and after it ends", () => {
    expectError(f, log().choose("A1"), "MATCH_NOT_STARTED");
    expectError(fmt({ bestOf: 1 }), log().start().games("AAAAAA").choose("A1"), "MATCH_FINISHED");
  });
});

describe("undo of corrections (decision 14)", () => {
  it("undoes a server choice: the choice is due again", () => {
    const s = stateOf(f, log().start().games("A").choose("B2").undo());
    expect(s.server).toBe("B1");
    expect(s.serveOrder).toEqual(ORDER);
    expect(s.serverChoiceDue).toBe("B");
  });

  it("then undoes the point before it: back to 40-0 in game 1", () => {
    const s = stateOf(f, log().start().games("A").choose("B2").undo().undo());
    expect(display(s)).toBe("40-0");
    expect(s.server).toBe("A1");
    expect(s.serverChoiceDue).toBeNull();
  });

  it("voiding the point before a choice, while the choice stands, is rejected", () => {
    // e2–e5 are game 1's points, e6 the choice; without e5 the choice falls mid-game.
    expectError(f, log().start().games("A").choose("B2").void("e5"), "SERVER_CHOICE_CLOSED");
  });

  it("undoes a ServeOrderChanged", () => {
    const s = stateOf(f, log().start().serveOrder(["A2", "B2", "A1", "B1"]).undo());
    expect(s.serveOrder).toEqual(ORDER);
    expect(s.server).toBe("A1");
  });

  it("undoes a SidesCorrected", () => {
    expect(stateOf(f, log().start().sides("right").undo()).sides).toEqual({ A: "left" });
  });

  it("still rejects voiding MatchStarted or MatchEnded", () => {
    expectError(f, log().start().end("abandoned").void("e2"), "INVALID_VOID_TARGET");
    expectError(f, log().start().void("e1"), "INVALID_VOID_TARGET");
  });
});
