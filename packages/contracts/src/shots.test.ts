import { describe, expect, it } from "vitest";
import { MatchEvent } from "./match.ts";
import { SHOT_FAMILIES, SHOTS, tagLabel, ZONES } from "./shots.ts";

describe("shot taxonomy v1 (S9 D3) and zones (§3)", () => {
  it("has unique stable codes, each in a known family, with PT and EN labels", () => {
    const codes = [...SHOTS, ...ZONES].map((s) => s.code);
    expect(new Set(codes).size).toBe(codes.length);
    const families = new Set(SHOT_FAMILIES.map((f) => f.code));
    for (const s of SHOTS) {
      expect(families.has(s.family)).toBe(true);
      expect(s.code === s.family || s.code.startsWith(`${s.family}.`)).toBe(true);
    }
    for (const x of [...SHOT_FAMILIES, ...SHOTS, ...ZONES]) {
      expect(x.label.en.length).toBeGreaterThan(0);
      expect(x.label.pt.length).toBeGreaterThan(0);
    }
    expect(SHOTS).toHaveLength(19);
    expect(ZONES.map((z) => z.code)).toEqual(["N-D", "N-R", "T-D", "T-R", "B-D", "B-R"]);
    expect(tagLabel("overhead.vibora", "pt-PT")).toBe("Víbora");
    expect(tagLabel("ground.lob", "en")).toBe("Lob (globo)");
    expect(tagLabel("unknown.code", "en")).toBe("unknown.code");
  });

  it("accepts an annotation with known codes and rejects an unknown one", () => {
    const base = { type: "PointAnnotated", id: "a1", targetEventId: "p1", outcome: "winner" };
    expect(
      MatchEvent.safeParse({ ...base, shotType: "overhead.vibora", zone: "T-R" }).success,
    ).toBe(true);
    expect(MatchEvent.safeParse({ ...base, shotType: "overhead.tweener" }).success).toBe(false);
    expect(MatchEvent.safeParse({ ...base, zone: "M-D" }).success).toBe(false);
  });

  it("accepts positions for a pair", () => {
    const e = { type: "PositionsSet", id: "x", team: "A", drive: "A2", reves: "A1" };
    expect(MatchEvent.safeParse(e).success).toBe(true);
    expect(MatchEvent.safeParse({ ...e, drive: "C1" }).success).toBe(false);
  });
});
