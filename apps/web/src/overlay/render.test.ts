import type { LiveSnapshot } from "@padel-coach-mgmt/contracts";
import { describe, expect, it } from "vitest";
import { overlayUrl } from "@/components/live/ShareLiveDialog";
import { parseOptions, render, setLine, type Words } from "./render";

const words: Words = {
  live: "Live",
  final: "Final",
  scheduled: "Not started",
  reconnecting: "Reconnecting",
  golden: "Golden point",
  star: "Star point",
  match: "Match point",
  set: "Set point",
  break: "Break point",
  setLine: "Set {n}: points {pa}–{pb}, breaks {ba}–{bb}",
};

const set = (A: number, B: number, winner: "A" | "B" | null) => ({
  A,
  B,
  tieBreak: null,
  matchTieBreak: false,
  winner,
});

const snap = (over: Partial<LiveSnapshot> = {}): LiveSnapshot => ({
  status: "live",
  pairs: { A: "Ana / Bea", B: "Carla / Dina" },
  sets: [set(6, 4, "A"), set(2, 3, null)],
  setsWon: { A: 1, B: 0 },
  games: { A: 2, B: 3 },
  points: { A: "40", B: "30" },
  isTieBreak: false,
  isMatchTieBreak: false,
  server: "A1",
  serverTeam: "A",
  sideA: "left",
  pressure: { kind: "break", team: "A", decisive: null },
  winner: null,
  endReason: null,
  scheduledAt: null,
  lastSeq: 12,
  updatedAt: "2026-12-16T10:00:00.000Z",
  ...over,
});

describe("overlay options", () => {
  it("reads the link, falling back on anything unknown", () => {
    expect(parseOptions("?layout=bar&theme=light&lang=pt&sets=0&scale=1.5")).toEqual({
      layout: "bar",
      pos: "tl",
      theme: "light",
      lang: "pt",
      sets: false,
      scale: 1.5,
    });
    expect(parseOptions("?layout=x&pos=zz&scale=99")).toMatchObject({
      layout: "bug",
      pos: "tl",
      scale: 1,
      sets: true,
    });
  });

  it("round-trips the link the Share panel builds", () => {
    const url = overlayUrl("https://x.test", "abc", {
      layout: "bug",
      pos: "br",
      theme: "dark",
      lang: "en",
      sets: false,
    });
    expect(url.startsWith("https://x.test/overlay/abc?")).toBe(true);
    expect(parseOptions(new URL(url).search)).toMatchObject({ pos: "br", sets: false });
  });
});

describe("set line (S6 D9)", () => {
  const stats = { pointsWon: { A: 30, B: 22 }, breaks: { A: 2, B: 1 } };
  const ended = { ...set(6, 4, "A"), stats };
  it("shows the ended set's pair numbers until a game of the next set is won", () => {
    const s = snap({ sets: [ended, set(0, 0, null)], games: { A: 0, B: 0 } });
    expect(setLine(s, words)).toBe("Set 1: points 30–22, breaks 2–1");
    expect(setLine({ ...s, games: { A: 1, B: 0 } }, words)).toBeNull();
  });
  it("shows the last set at the end, and nothing without stats", () => {
    const done = snap({ status: "finished", sets: [ended] });
    expect(setLine(done, words)).toBe("Set 1: points 30–22, breaks 2–1");
    expect(setLine(snap({ games: { A: 0, B: 0 } }), words)).toBeNull();
  });
  it("is in the bar layout only", () => {
    const s = snap({ sets: [ended, set(0, 0, null)], games: { A: 0, B: 0 } });
    const root = document.createElement("div");
    const off = { offline: false, reconnecting: false };
    render(root, s, null, parseOptions("?layout=bar"), words, off);
    expect(root.querySelector("[data-testid=set-stats]")?.textContent).toContain("30–22");
    render(root, s, null, parseOptions(""), words, off);
    expect(root.querySelector("[data-testid=set-stats]")).toBeNull();
  });
});

describe("overlay render", () => {
  it("shows both pairs, finished sets, games, points and the pressure badge", () => {
    const root = document.createElement("div");
    render(root, snap(), null, parseOptions(""), words, { offline: false, reconnecting: false });
    const rows = root.querySelectorAll(".row");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toBe("Ana / Bea6240");
    expect(root.querySelector(".badge")?.textContent).toBe("Break point");
    expect(root.querySelector(".dot.on")).not.toBeNull();
  });

  it("animates only the points that changed", () => {
    const root = document.createElement("div");
    const prev = snap({ points: { A: "30", B: "30" } });
    render(root, snap(), prev, parseOptions(""), words, { offline: false, reconnecting: false });
    const [a, b] = root.querySelectorAll(".points");
    expect(a?.classList.contains("bump")).toBe(true);
    expect(b?.classList.contains("bump")).toBe(false);
  });

  it("keeps the score when offline, and says Reconnecting only after the delay", () => {
    const root = document.createElement("div");
    render(root, snap(), null, parseOptions(""), words, { offline: true, reconnecting: false });
    expect(root.querySelector("[data-testid=offline]")?.textContent).toBe("");
    render(root, snap(), null, parseOptions(""), words, { offline: true, reconnecting: true });
    expect(root.querySelector("[data-testid=offline]")?.textContent).toBe("Reconnecting");
    expect(root.querySelectorAll(".row")).toHaveLength(2);
  });

  it("shows the final score once finished", () => {
    const root = document.createElement("div");
    const done = snap({
      status: "finished",
      sets: [set(6, 4, "A"), set(6, 3, "A")],
      winner: "A",
    });
    render(root, done, null, parseOptions(""), words, { offline: false, reconnecting: false });
    expect(root.textContent).toContain("Final");
    expect(root.querySelector(".points")).toBeNull();
    expect(root.querySelectorAll(".set")).toHaveLength(4);
  });
});
