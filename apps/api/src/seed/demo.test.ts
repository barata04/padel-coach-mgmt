import { type MatchEvent, replay } from "@padel-coach-mgmt/scoring-engine";
import { describe, expect, it } from "vitest";
import { demoData, demoId } from "./demo.ts";

const NOW = new Date("2026-12-16T12:00:00.000Z");

describe("demo data (S7 §4)", () => {
  const demo = demoData(NOW);

  it("replays every played log to a finished match", () => {
    const played = demo.matches.filter((m) => m.events.length > 0);
    expect(played.length).toBeGreaterThanOrEqual(4);
    for (const m of played) {
      const r = replay(
        m.match.format,
        m.events.map((e) => e.payload as MatchEvent),
      );
      expect(r.ok && r.state.status).toBe("finished");
      expect(m.events.map((e) => e.clientSeq)).toEqual(m.events.map((_, i) => i + 1));
    }
  });

  it("has a scheduled match, eight players, and stable unique ids", () => {
    expect(demo.matches.filter((m) => m.events.length === 0)).toHaveLength(1);
    expect(demo.players).toHaveLength(8);
    const ids = [
      ...demo.players.map((p) => p.id),
      ...demo.matches.flatMap((m) => [m.match.id, ...m.events.map((e) => e.eventId)]),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    expect(demoData(NOW)).toEqual(demo);
    expect(demoId("x")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
