// S9a: per-player coach stats from L3 tags and the derived receiver, against hand counts.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { coachReport } from "../src/index.ts";
import { format, Log } from "./fixtures.ts";

describe("coach report (S9a)", () => {
  it("counts shots, zones, serve and return per player by hand", () => {
    // A: drive A2, revés A1. B: drive B1, revés B2. A1 serves game 1.
    const l = new Log().positions("A", "A2", "A1").positions("B", "B1", "B2");
    // Game 1 (A1 serves; receivers B1, B2, B1, B2): A B A A A -> A holds 4-1.
    const [p1, p2, p3, p4, p5] = l.points("ABAAA");
    l.tag(p1 ?? "", "ace", "A1", { shotType: "serve" });
    l.tag(p2 ?? "", "winner", "B2", { shotType: "ground.lob", zone: "B-R" });
    l.tag(p3 ?? "", "winner", "A2", { shotType: "overhead.vibora", zone: "T-D" });
    l.tag(p4 ?? "", "unforced_error", "B1", { shotType: "return", zone: "B-D" });
    l.tag(p5 ?? "", "winner", "A2", { shotType: "overhead.vibora", zone: "N-D" });
    // Game 2 (B1 serves; receivers A2, A1): B B B B -> B holds 4-0; untagged.
    l.points("BBBB");

    const r = coachReport(format(), l.events);
    expect(r.points).toBe(9);
    expect(r.receiverKnown).toBe(9);
    expect(r.tagged).toBe(5);

    const a2 = r.players.A2;
    expect(a2.shots).toEqual({ "overhead.vibora": { winners: 2, errors: 0 } });
    expect(a2.zones).toEqual({
      "T-D": { won: 1, lost: 0 },
      "N-D": { won: 1, lost: 0 },
    });
    expect(r.players.B1.shots).toEqual({ return: { winners: 0, errors: 1 } });
    expect(r.players.B1.zones).toEqual({ "B-D": { won: 0, lost: 1 } });
    expect(r.players.A1.shots).toEqual({ serve: { winners: 1, errors: 0 } });

    // Serve: A1 served game 1 (5 points, won 4, one ace); B1 served game 2 (4 of 4).
    expect(r.players.A1.serve).toEqual({ points: 5, won: 4, aces: 1, doubleFaults: 0 });
    expect(r.players.B1.serve).toEqual({ points: 4, won: 4, aces: 0, doubleFaults: 0 });
    // Return: B1 received points 1, 3, 5 (won 0); B2 points 2, 4 (won 1);
    // A2 received 6 and 8, A1 7 and 9 (won 0).
    expect(r.players.B1.return).toEqual({ points: 3, won: 0 });
    expect(r.players.B2.return).toEqual({ points: 2, won: 1 });
    expect(r.players.A2.return).toEqual({ points: 2, won: 0 });
    expect(r.players.A1.return).toEqual({ points: 2, won: 0 });
  });

  it("says nothing about return without positions, and counts pressure points", () => {
    const l = new Log();
    l.points("AAAB BBBA");
    const r = coachReport(format({ deuceMode: "golden_point" }), l.events);
    expect(r.receiverKnown).toBe(0);
    expect(r.players.B1.return).toEqual({ points: 0, won: 0 });
    // Pressure is a break, set, match or decisive point. A1's game goes 40-0, 40-15, 40-30,
    // then the golden point at 40-40 (a break point too): A1 served it and lost it.
    expect(r.players.A1.pressure).toEqual({ points: 1, won: 0 });
    expect(r.players.B1.pressure).toEqual({ points: 0, won: 0 }); // receiver unknown
  });

  it("adds the shot mix up to the tagged points (property)", () => {
    const shots = ["serve", "volley.forehand", "ground.lob", "other"];
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            winner: fc.constantFrom("A", "B"),
            shot: fc.option(fc.constantFrom(...shots), { nil: undefined }),
          }),
          { minLength: 1, maxLength: 12 },
        ),
        (pts) => {
          const l = new Log();
          let tagged = 0;
          for (const p of pts) {
            const [id] = l.points(p.winner);
            if (p.shot && id) {
              tagged++;
              l.tag(id, "winner", p.winner === "A" ? "A1" : "B1", { shotType: p.shot });
            }
          }
          const r = coachReport(format({ gamesPerSet: 6, tieBreakAt: 6 }), l.events);
          const total = Object.values(r.players)
            .flatMap((x) => Object.values(x.shots))
            .reduce((n, s) => n + s.winners + s.errors, 0);
          return total + r.unattributed === tagged && r.tagged === tagged;
        },
      ),
    );
  });
});
