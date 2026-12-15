import { describe, expect, it } from "vitest";
import { apply } from "../src/index.ts";
import { fmt, log, run, stateOf, states } from "./helpers.ts";

const f = fmt();
/** Start a match and reach 6-6 in set 1 (12 love games, so A1 is due to serve the tiebreak). */
const at66 = () => log().start().games("AAAAABBBBB AB");

describe("tiebreak", () => {
  it.each([
    ["7-0", "AAAAAAA", { A: 7, B: 0 }, "A"],
    ["7-5", "AAAAABBBBB AA", { A: 7, B: 5 }, "A"],
    ["6-6 → 8-6", "AAAAAABBBBBB AA", { A: 8, B: 6 }, "A"],
    ["12-10", `AAAAAABBBBBB ${"AB".repeat(4)} BB`, { A: 10, B: 12 }, "B"],
  ] as const)("%s", (_name, seq, tb, winner) => {
    const s = stateOf(f, at66().points(seq));
    expect(s.sets[0]?.tieBreak).toEqual(tb);
    expect(s.sets[0]?.winner).toBe(winner);
    expect(s.sets[0]?.games).toEqual(winner === "A" ? { A: 7, B: 6 } : { A: 6, B: 7 });
    expect(s.isTieBreak).toBe(false);
  });

  it("is not won at 7-6 (win by 2)", () => {
    const s = stateOf(f, at66().points("AAAAAABBBBBB A"));
    expect(s.isTieBreak).toBe(true);
    expect(s.game).toEqual({ pointsA: 7, pointsB: 6, display: { A: "7", B: "6" } });
    expect(s.sets[0]?.winner).toBeNull();
  });

  it("serve pattern 1-2-2-2…", () => {
    const r = run(f, at66().points(`AAAAAABBBBBB ${"AB".repeat(4)} BB`));
    const servers = r.points.filter((p) => p.isTieBreak).map((p) => p.server);
    expect(servers).toEqual([
      "A1",
      "B1",
      "B1",
      "A2",
      "A2",
      "B2",
      "B2",
      "A1",
      "A1",
      "B1",
      "B1",
      "A2",
      "A2",
      "B2",
      "B2",
      "A1",
      "A1",
      "B1",
      "B1",
      "A2",
      "A2",
      "B2",
    ]);
  });

  it("changes sides every 6 points, and again when the set ends (13 games)", () => {
    const l = at66().points(`AAAAAABBBBBB ${"AB".repeat(4)} BB`);
    const tbStart = l.events.length - 22;
    const all = states(f, l);
    const flips: number[] = [];
    for (let i = tbStart; i < all.length; i++) {
      if (all[i]?.sides?.A !== all[i - 1]?.sides?.A) flips.push(i - tbStart + 1);
    }
    // After tiebreak points 6, 12 and 18, then the end-of-set change after point 22.
    expect(flips).toEqual([6, 12, 18, 22]);
  });

  it("the pair that did not serve first in the tiebreak serves the next set", () => {
    // A1 serves the tiebreak's first point → team B serves set 2, B1 by default.
    expect(stateOf(f, at66().points("AAAAAAA")).server).toBe("B1");
    // B1 serves the tiebreak's first point → team A serves set 2, A2 by default.
    const l = log().start({ firstServer: "B1" }).games("AAAAABBBBB AB").points("AAAAAAA");
    expect(stateOf(f, l).server).toBe("A2");
  });

  it("lets that pair pick its first server at the start of the next set", () => {
    const l = at66().points("AAAAAAA").serveOrder(["B2", "A1", "B1", "A2"]);
    const s = stateOf(f, l);
    expect(s.server).toBe("B2");
    expect(s.serveOrder).toEqual(["B2", "A1", "B1", "A2"]);
  });

  it("rejects a next-set order where the wrong pair serves first", () => {
    const base = stateOf(f, at66().points("AAAAAAA"));
    const r = apply(base, {
      type: "ServeOrderChanged",
      id: "x",
      serveOrder: ["A1", "B1", "A2", "B2"],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("INVALID_SERVE_ORDER");
  });
});
