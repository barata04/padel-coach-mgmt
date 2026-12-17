// S10a: the venue TV's match view, court board, options and TV behaviour.
import type { LiveSnapshot, PublicTournament } from "@padel-coach-mgmt/contracts";
import { CLUB_STANDARD } from "@padel-coach-mgmt/scoring-engine";
import { createDraw, createSocialDraw, type Draw } from "@padel-coach-mgmt/tournaments";
import { describe, expect, it } from "vitest";
import { boardModel, PAGE_MS, renderBoard } from "./board";
import { connAt, RECONNECTING_AFTER_MS } from "./dom";
import { atChangeOfEnds, renderMatch, statRows } from "./match";
import { parseTvOptions, tvUrl } from "./options";
import { entryScript, SHIFT_MS, shiftAt } from "./tv";
import { TV_WORDS } from "./words";

const w = TV_WORDS.en;
const online = { offline: false, reconnecting: false };
const both = (A: number, B: number) => ({ A, B });

function snap(over: Partial<LiveSnapshot> = {}): LiveSnapshot {
  return {
    status: "live",
    pairs: { A: "Ana / Bea", B: "Carla / Dina" },
    sets: [{ A: 2, B: 1, tieBreak: null, matchTieBreak: false, winner: null }],
    setsWon: both(0, 0),
    games: both(2, 1),
    points: { A: "30", B: "15" },
    isTieBreak: false,
    isMatchTieBreak: false,
    server: "B1",
    serverTeam: "B",
    sideA: "left",
    pressure: { kind: null, team: null, decisive: null },
    winner: null,
    endReason: null,
    scheduledAt: null,
    lastSeq: 20,
    updatedAt: null,
    stats: {
      pointsWon: both(14, 9),
      servicePoints: both(12, 11),
      servicePointsWon: both(9, 6),
      breakPoints: both(2, 0),
      breakPointsWon: both(1, 0),
      longestRun: both(5, 3),
      shots: null,
    },
    ...over,
  };
}

describe("TV options and links (S10 D4)", () => {
  it("reads the options, falling back to the defaults", () => {
    expect(parseTvOptions("")).toEqual({
      lang: "en",
      theme: "dark",
      stats: false,
      courts: 4,
      qr: true,
    });
    expect(parseTvOptions("?lang=pt&theme=light&stats=1&courts=6&qr=0")).toEqual({
      lang: "pt",
      theme: "light",
      stats: true,
      courts: 6,
      qr: false,
    });
    expect(parseTvOptions("?courts=9&lang=fr").courts).toBe(4);
  });

  it("builds the links the app shows", () => {
    expect(tvUrl("https://x.test", "match", "abc")).toBe("https://x.test/tv/abc");
    expect(
      tvUrl("https://x.test", "tournament", "t1", { lang: "pt", stats: true, courts: 2 }),
    ).toBe("https://x.test/tv/t/t1?lang=pt&stats=1&courts=2");
  });
});

describe("match TV (U1, U4)", () => {
  it("shows the score, the server and the pressure badge", () => {
    const root = document.createElement("div");
    const s = snap({ pressure: { kind: "break", team: "A", decisive: "golden" } });
    renderMatch(root, s, parseTvOptions(""), w, online, null);
    expect(root.querySelector("[data-testid=tv-points-A]")?.textContent).toBe("30");
    expect(root.querySelector('[data-team="B"] .dot.on')?.getAttribute("aria-label")).toBe(
      "Serving",
    );
    expect(root.querySelector(".badge")?.textContent).toBe("Golden point · Break point");
    expect(root.querySelector("[data-testid=stats-strip]")).toBeNull(); // stats are opt-in
  });

  it("shows pair stats beside the score, and full screen at a change of ends (D6)", () => {
    const root = document.createElement("div");
    const o = parseTvOptions("?stats=1");
    renderMatch(root, snap(), o, w, online, null);
    const strip = root.querySelector("[data-testid=stats-strip]");
    expect(strip?.textContent).toContain("Points won on serve");
    expect(strip?.textContent).toContain("9/12 · 75%");
    expect(strip?.textContent).not.toContain("Winners");

    const ends = snap({ games: both(2, 1), points: { A: "0", B: "0" } });
    expect(atChangeOfEnds(ends)).toBe(true);
    renderMatch(root, ends, o, w, online, null);
    expect(root.querySelector("[data-testid=stats-panel] caption")?.textContent).toBe(
      "Change of ends",
    );
    expect(atChangeOfEnds(snap({ games: both(2, 2), points: { A: "0", B: "0" } }))).toBe(false);
    expect(
      atChangeOfEnds(snap({ games: both(6, 6), points: { A: "0", B: "0" }, isTieBreak: true })),
    ).toBe(false);
  });

  it("adds winners and errors once the match is tagged", () => {
    const tagged = snap().stats;
    if (!tagged) throw new Error("stats");
    const rows = statRows({ ...tagged, shots: { winners: both(3, 1), errors: both(2, 4) } }, w);
    expect(rows.map((r) => r[0])).toContain("Winners");
    expect(rows.at(-1)).toEqual(["Errors", "2", "4"]);
  });

  it("says when it starts, when it's over, and when the stream is lost", () => {
    const root = document.createElement("div");
    const o = parseTvOptions("");
    renderMatch(
      root,
      snap({ status: "scheduled", scheduledAt: "2026-12-17T18:30:00Z" }),
      o,
      w,
      online,
      null,
    );
    expect(root.querySelector(".status")?.textContent).toMatch(/^Starts at \d\d:\d\d$/);
    renderMatch(root, snap({ status: "finished", winner: "A" }), o, w, online, null);
    expect(root.querySelector(".status")?.textContent).toBe("Final");
    renderMatch(root, snap(), o, w, { offline: true, reconnecting: true }, null);
    expect(root.querySelector("[data-testid=offline]")?.textContent).toBe("Reconnecting");
  });
});

/** A public tournament as the server sends it (S8 D9), from a real draw. */
function publicOf(draw: Draw, matches: PublicTournament["matches"], over = {}): PublicTournament {
  const { entries, ...rest } = draw;
  return {
    name: "Club Open",
    format: draw.format,
    status: "running",
    venue: null,
    startsOn: null,
    matchFormat: CLUB_STANDARD,
    entries: entries.map((e) => ({
      id: e.id,
      name: e.label ?? e.id,
      seed: e.seed,
      withdrawn: false,
    })),
    players: {},
    draw: rest as PublicTournament["draw"],
    matches,
    ...over,
  } as PublicTournament;
}

const liveMatch = () => ({
  status: "live" as const,
  sets: [both(3, 2)],
  winner: null,
  points: { A: "40", B: "30" },
  liveShareId: "s",
  serverTeam: "A" as const,
});

describe("court board (U2)", () => {
  const entries = ["Ana / Bea", "Carla / Dina", "Eva / Inês", "Rita / Sara"].map((label, i) => ({
    id: `e${i + 1}`,
    players: [`p${2 * i}`, `p${2 * i + 1}`] as const,
    seed: i + 1,
    label,
  }));
  const draw = createDraw({ format: "single_elim", entries });
  const [sf1, sf2, final] = draw.fixtures;
  const withCourts: Draw = {
    ...draw,
    fixtures: draw.fixtures.map((f, i) => ({
      ...f,
      court: String(i + 1),
      ...(i === 1 ? { time: "2026-12-17T19:00:00Z" } : {}),
    })),
  };

  it("lists live courts in court order, and what's ready to play next", () => {
    const m = boardModel(publicOf(withCourts, { [sf1?.id ?? ""]: liveMatch() }), new Set(), w);
    expect(m.courts).toHaveLength(1);
    expect(m.courts[0]).toMatchObject({
      court: "1",
      points: { A: "40", B: "30" },
      serverTeam: "A",
    });
    expect(m.courts[0]?.a).toBe("Ana / Bea");
    expect(m.next.map((n) => n.fixtureId)).toEqual([sf2?.id]); // the final waits for its sides
    expect(m.next[0]?.time).toBe("2026-12-17T19:00:00Z");
    expect(m.champion).toBeNull();
    void final;
  });

  it("keeps a finished match only while the TV saw it end recently (D7)", () => {
    const done = {
      status: "finished" as const,
      sets: [both(6, 2), both(6, 3)],
      winner: "A" as const,
      points: null,
      liveShareId: null,
    };
    const p = publicOf(withCourts, { [sf1?.id ?? ""]: done });
    expect(boardModel(p, new Set(), w).courts).toHaveLength(0);
    const recent = boardModel(p, new Set([sf1?.id ?? ""]), w);
    expect(recent.courts[0]).toMatchObject({ finished: true, winner: "A", points: null });
  });

  it("pages past the courts per screen, and shows standings when no court is live", () => {
    const groups = createDraw({
      format: "round_robin",
      entries: [
        ...entries,
        ...["Ana2", "Bia2"].map((label, i) => ({
          id: `x${i}`,
          players: [`q${2 * i}`, `q${2 * i + 1}`] as const,
          seed: 5 + i,
          label,
        })),
      ],
    });
    const live = Object.fromEntries(groups.fixtures.slice(0, 3).map((f) => [f.id, liveMatch()]));
    const p = publicOf(groups, live);
    const o = parseTvOptions("?courts=2");
    const root = document.createElement("div");
    renderBoard(root, boardModel(p, new Set(), w), o, w, online, 0, null);
    expect(root.querySelectorAll("[data-testid=tv-court]")).toHaveLength(2);
    expect(root.querySelector("[data-testid=tv-page]")?.textContent).toBe("1 of 2");
    renderBoard(root, boardModel(p, new Set(), w), o, w, online, PAGE_MS, null);
    expect(root.querySelectorAll("[data-testid=tv-court]")).toHaveLength(1);

    renderBoard(root, boardModel(publicOf(groups, {}), new Set(), w), o, w, online, 0, null);
    expect(root.querySelector("[data-testid=tv-standings] caption")?.textContent).toBe("Standings");
    expect(root.textContent).toContain("No matches on court right now");
  });

  it("shows an Americano's leaderboard with players' names", () => {
    const players = ["a", "b", "c", "d"].map((id) => ({ id }));
    const social = createSocialDraw({ format: "americano", players, rounds: 3 });
    const p = publicOf(social, {}, { players: { a: "Ana", b: "Bea", c: "Carla", d: "Dina" } });
    const m = boardModel(p, new Set(), w);
    expect(m.tables[0]?.title).toBe("Leaderboard");
    expect(m.tables[0]?.rows.map((r) => r.name).sort()).toEqual(["Ana", "Bea", "Carla", "Dina"]);
  });

  it("is empty before the draw is made", () => {
    expect(boardModel(publicOf(draw, {}, { draw: null }), new Set(), w)).toMatchObject({
      courts: [],
      tables: [],
    });
  });
});

describe("TV behaviour (D9)", () => {
  it("shows a lost connection at once, and says Reconnecting after 30 s", () => {
    expect(connAt(null, 5)).toEqual({ offline: false, reconnecting: false });
    expect(connAt(1000, 1000 + RECONNECTING_AFTER_MS - 1)).toEqual({
      offline: true,
      reconnecting: false,
    });
    expect(connAt(1000, 1000 + RECONNECTING_AFTER_MS).reconnecting).toBe(true);
    const root = document.createElement("div");
    renderBoard(
      root,
      { name: "Open", courts: [], next: [], tables: [], champion: null },
      parseTvOptions(""),
      w,
      connAt(0, RECONNECTING_AFTER_MS),
      0,
      null,
    );
    expect(root.querySelector("[data-testid=offline]")?.textContent).toBe("Reconnecting");
  });

  it("shifts the content a few pixels every 10 minutes, round a square", () => {
    expect(shiftAt(0)).toEqual([0, 0]);
    expect(shiftAt(SHIFT_MS)).toEqual([6, 0]);
    expect(shiftAt(4 * SHIFT_MS)).toEqual([0, 0]);
  });

  it("finds the entry script a release serves", () => {
    expect(
      entryScript('<script type="module" crossorigin src="/assets/display-AbC.js"></script>'),
    ).toBe("/assets/display-AbC.js");
    expect(entryScript("<p>no script</p>")).toBeNull();
  });
});
