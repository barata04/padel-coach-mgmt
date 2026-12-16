// S9b: player, pair and head-to-head numbers across matches, filters, merging by alias, and the
// 200-match budget (S9 D9).
import { describe, expect, it } from "vitest";
import {
  aliasResolver,
  type CareerMatch,
  factsOf,
  filterFacts,
  headToHead,
  type MatchFacts,
  pairDetail,
  pairKey,
  pairsOf,
  playerCareer,
} from "../src/index.ts";
import { format, Log } from "./fixtures.ts";

const FORMAT = format(); // best of 1 set to 2 games

/** A match where A wins `seq` (A wins every game if "A"), with ana+bea against carla+dina. */
function match(
  id: string,
  date: string,
  seq: string,
  slots: Partial<CareerMatch["slots"]> = {},
  extra: Partial<CareerMatch> = {},
): CareerMatch {
  const l = new Log();
  l.points(seq);
  return {
    id,
    date,
    context: "friendly",
    captureLevel: "L1",
    slots: { A1: "ana", A2: "bea", B1: "carla", B2: "dina", ...slots },
    format: FORMAT,
    events: l.events,
    ...extra,
  };
}

const facts = (ms: CareerMatch[], resolve?: (id: string) => string) =>
  ms.flatMap((m) => {
    const f = factsOf(m, resolve);
    return f ? [f] : [];
  });

describe("across matches (S9b)", () => {
  const ms = [
    match("m1", "2026-10-02T10:00:00Z", "AAAA AAAA"), // ana+bea win 2-0
    match("m2", "2026-10-09T10:00:00Z", "BBBB BBBB"), // carla+dina win
    match("m3", "2026-10-16T10:00:00Z", "AAAA AAAA"),
    match("m4", "2026-11-01T10:00:00Z", "AAAA AAAA", { A2: "eva" }), // ana+eva
    match("m5", "2026-11-08T10:00:00Z", "AAAA"), // unfinished
  ];
  const all = facts(ms);

  it("counts a player's record, form, partners and opponents by hand", () => {
    const ana = playerCareer(all, "ana");
    expect(ana.record).toEqual({
      matches: 5,
      wins: 3,
      losses: 1,
      winRate: 0.75,
      form: ["W", "W", "L", "W"],
    });
    expect(ana.partners.map((p) => [p.ids[0], p.matches, p.wins])).toEqual([
      ["bea", 4, 2],
      ["eva", 1, 1],
    ]);
    expect(ana.opponents.map((p) => p.ids[0])).toEqual(["carla", "dina"]);
  });

  it("plots a month only with 3 matches or more (D8)", () => {
    const ana = playerCareer(all, "ana");
    expect(ana.trends.map((t) => t.month)).toEqual(["2026-10"]);
    // October: 8 + 8 + 8 points, ana+bea won 16 of them.
    expect(ana.trends[0]?.pointsWon).toBeCloseTo(16 / 24);
    // Ana served games 1 of m1 and m3 (won all 8) and game 1 of m2 (lost 4).
    expect(ana.trends[0]?.serveWon).toBeCloseTo(8 / 12);
    expect(ana.trends[0]?.returnWon).toBeNull(); // no positions
    expect(ana.trends[0]?.winnersPerMatch).toBeNull(); // L1 only
  });

  it("lists pairs, a pair's opponents, and head to head", () => {
    expect(pairsOf(all).map((p) => [p.key, p.matches, p.wins])).toEqual([
      [pairKey("carla", "dina"), 5, 1],
      [pairKey("ana", "bea"), 4, 2],
      [pairKey("ana", "eva"), 1, 1],
    ]);
    const ab = pairDetail(all, pairKey("ana", "bea"));
    expect(ab.opponents).toEqual([{ ids: ["carla", "dina"], matches: 4, wins: 2, winRate: 2 / 3 }]);
    const h = headToHead(all, ["ana", "bea"], ["carla", "dina"]);
    expect(h.wins).toEqual({ x: 2, y: 1 });
    expect(h.sets).toEqual({ x: 2, y: 1 });
    expect(h.points).toEqual({ x: 20, y: 8 });
    expect(h.matches.map((m) => m.winner)).toEqual(["x", "y", "x", null]);
    // Players too: ana against dina in every match.
    expect(headToHead(all, ["ana"], ["dina"]).matches).toHaveLength(5);
    expect(headToHead(all, ["ana"], ["bea"]).matches).toHaveLength(0); // partners
  });

  it("filters by date, context, tournament and capture level", () => {
    const tagged = facts([
      ...ms,
      match(
        "m6",
        "2026-12-01T10:00:00Z",
        "AAAA AAAA",
        {},
        {
          context: "tournament",
          tournamentId: "t1",
          captureLevel: "L2",
        },
      ),
    ]);
    expect(filterFacts(tagged, { from: "2026-11-01" }).map((m) => m.id)).toEqual([
      "m4",
      "m5",
      "m6",
    ]);
    expect(filterFacts(tagged, { to: "2026-10-09" }).map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(filterFacts(tagged, { contexts: ["tournament"] }).map((m) => m.id)).toEqual(["m6"]);
    expect(filterFacts(tagged, { tournamentId: "t1" })).toHaveLength(1);
    expect(filterFacts(tagged, { minLevel: "L2" }).map((m) => m.id)).toEqual(["m6"]);
  });

  it("counts a merged guest as the member, leaving the events untouched (D11)", () => {
    const withGuest = [
      ...ms,
      match("m7", "2026-12-02T10:00:00Z", "AAAA AAAA", { A1: "ana-guest" }),
    ];
    const before = JSON.stringify(withGuest);
    const merged = facts(withGuest, aliasResolver(new Map([["ana-guest", "ana"]])));
    expect(playerCareer(merged, "ana").record.matches).toBe(6);
    expect(playerCareer(merged, "ana-guest").record.matches).toBe(0);
    expect(playerCareer(facts(withGuest), "ana").record.matches).toBe(5); // unmerged
    expect(JSON.stringify(withGuest)).toBe(before);
    // A loop of aliases stops instead of spinning.
    expect(
      aliasResolver(
        new Map([
          ["a", "b"],
          ["b", "a"],
        ]),
      )("a"),
    ).toBe("a");
  });

  it("skips logs that never started", () => {
    const empty = { ...match("x", "2026-10-01T00:00:00Z", ""), events: [] };
    expect(factsOf(empty)).toBeNull();
  });

  it("replays 200 matches within the budget (D9: under 500 ms on a phone)", () => {
    const many = Array.from({ length: 200 }, (_, i) => {
      const l = new Log();
      // A full 6-game set's worth of points per match, alternating winners by game.
      for (let g = 0; g < 12; g++) l.points(g % 3 === 0 ? "BBBB" : "AAAA");
      return {
        id: `m${i}`,
        date: `2026-${String((i % 12) + 1).padStart(2, "0")}-01T10:00:00Z`,
        context: "friendly",
        captureLevel: "L1" as const,
        slots: { A1: "ana", A2: `p${i % 7}`, B1: "carla", B2: `q${i % 5}` },
        format: format({ gamesPerSet: 6, tieBreakAt: 6, bestOf: 3 }),
        events: l.events,
      };
    });
    const start = performance.now();
    const f: MatchFacts[] = facts(many);
    playerCareer(f, "ana");
    pairsOf(f);
    const ms_ = performance.now() - start;
    expect(f).toHaveLength(200);
    // A laptop runs this in a fraction of the phone budget; the margin covers slow CI runners.
    expect(ms_).toBeLessThan(1500);
  });
});

describe("tagged matches across months (S9b)", () => {
  it("counts winners, errors and return points when matches are tagged and positioned", () => {
    const ms = [1, 2, 3].map((d) => {
      const l = new Log().positions("A", "A2", "A1").positions("B", "B1", "B2");
      const [p1, p2] = l.points("AB");
      l.tag(p1 ?? "", "winner", "A1");
      l.tag(p2 ?? "", "unforced_error", "A1");
      l.points("AAA AAAA");
      return match(
        `t${d}`,
        `2026-09-0${d}T10:00:00Z`,
        "",
        {},
        { captureLevel: "L2", events: l.events },
      );
    });
    const f = facts(ms);
    const [sept] = playerCareer(f, "ana").trends;
    expect(sept).toMatchObject({ matches: 3, winnersPerMatch: 1, errorsPerMatch: 1 });
    // Ana (revés) received game 2's odd points: 2 per match, all won by A.
    expect(sept?.returnWon).toBe(1);
    expect(pairDetail(f, pairKey("ana", "bea")).trends).toHaveLength(1);
    // A broken log is left out rather than failing the page.
    const broken = {
      ...ms[0],
      id: "bad",
      events: [...(ms[0]?.events ?? []).slice(1)],
    } as CareerMatch;
    expect(factsOf(broken)).toBeNull();
  });
});
