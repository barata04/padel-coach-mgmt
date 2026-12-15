import { describe, expect, it } from "vitest";
import { expectError, fmt, log, run, stateOf, states } from "./helpers.ts";

const f = fmt();

describe("serve rotation", () => {
  it("advances one slot per game", () => {
    const servers = states(f, log().start().games("ABABA"))
      .filter((_, i) => i % 4 === 0)
      .map((s) => s.server);
    expect(servers).toEqual(["A1", "B1", "A2", "B2", "A1", "B1"]);
  });

  it("starts with firstServer and follows serveOrder from there", () => {
    const servers = states(f, log().start({ firstServer: "B2" }).games("AB"))
      .filter((_, i) => i % 4 === 0)
      .map((s) => s.server);
    expect(servers).toEqual(["B2", "A1", "B1"]);
  });

  it("continues across sets (6-0 = 6 games → A2 serves set 2)", () => {
    expect(stateOf(f, log().start().games("AAAAAA")).server).toBe("A2");
  });

  it("continues across sets (6-3 = 9 games → B1 serves set 2)", () => {
    expect(stateOf(f, log().start().games("AAABBB AAA")).server).toBe("B1");
  });

  it("records the server and the reported receiver on each point", () => {
    const r = run(
      f,
      log()
        .start()
        .point("A", { receiver: "B2" })
        .point("A")
        .points("AA")
        .point("B", { receiver: "A1" }),
    );
    expect(r.points.map((p) => [p.server, p.receiver])).toEqual([
      ["A1", "B2"],
      ["A1", null],
      ["A1", null],
      ["A1", null],
      ["B1", "A1"],
    ]);
  });
});

describe("ServeOrderChanged", () => {
  it("is valid right after the match starts", () => {
    const s = stateOf(f, log().start().serveOrder(["A2", "B2", "A1", "B1"]));
    expect(s.server).toBe("A2");
    expect(s.serveOrder).toEqual(["A2", "B2", "A1", "B1"]);
  });

  it("is valid at the start of a later set, within the pair due to serve", () => {
    // Set 1 6-0: A2 is due → team A serves first; A1 may take over.
    const l = log().start().games("AAAAAA").serveOrder(["A1", "B2", "A2", "B1"]).games("A");
    const r = run(f, l);
    expect(r.points.at(-1)?.server).toBe("A1");
    expect(r.state.server).toBe("B2");
  });

  it("is rejected mid-game", () => {
    expectError(
      f,
      log().start().point("A").serveOrder(["A2", "B2", "A1", "B1"]),
      "SERVE_ORDER_CHANGE_MID_SET",
    );
  });

  it("is rejected between games of a set", () => {
    expectError(
      f,
      log().start().games("A").serveOrder(["B2", "A2", "B1", "A1"]),
      "SERVE_ORDER_CHANGE_MID_SET",
    );
  });

  it.each([
    ["duplicate players", ["A1", "A1", "B1", "B2"]],
    ["teams not alternating", ["A1", "A2", "B1", "B2"]],
    ["wrong pair first", ["B1", "A1", "B2", "A2"]],
  ] as const)("rejects an invalid order: %s", (_name, order) => {
    expectError(f, log().start().serveOrder(order), "INVALID_SERVE_ORDER");
  });

  it.each([
    ["duplicate players", ["A1", "B1", "A1", "B2"]],
    ["teams not alternating", ["A1", "A2", "B1", "B2"]],
  ] as const)("MatchStarted rejects an invalid order: %s", (_name, order) => {
    expectError(f, log().start({ serveOrder: order, firstServer: "A1" }), "INVALID_SERVE_ORDER");
  });

  it("is rejected before the match starts", () => {
    expectError(f, log().serveOrder(["A1", "B1", "A2", "B2"]), "MATCH_NOT_STARTED");
  });
});
