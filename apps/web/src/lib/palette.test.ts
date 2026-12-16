import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast, PALETTE, type PaletteName } from "./palette";

/** [text or mark, background, minimum ratio]: 4.5 for body text, 3 for large text and marks. */
const PAIRS: readonly [PaletteName, PaletteName, number][] = [
  // Light screens.
  ["ink", "ground", 4.5],
  ["ink", "white", 4.5],
  ["muted", "white", 4.5],
  ["muted", "ground", 4.5],
  ["ink", "lime", 4.5],
  ["white", "pairA", 4.5],
  ["ink", "pairB", 4.5],
  ["pairAText", "white", 4.5],
  ["pairAText", "pairASoft", 4.5],
  ["pairBText", "white", 4.5],
  ["pairBText", "pairBSoft", 4.5],
  ["ink", "pairASoft", 4.5],
  ["ink", "pairBSoft", 4.5],
  ["successText", "successSoft", 4.5],
  ["warnText", "warnSoft", 4.5],
  ["danger", "white", 4.5],
  ["white", "ink", 4.5],
  // Marks on light: the pair colour bars, the win dots.
  ["pairA", "white", 3],
  ["success", "white", 3],
  // The dark scorer and the dark theme.
  ["nightText", "night", 4.5],
  ["nightMuted", "night", 4.5],
  ["nightMuted", "nightRaised", 4.5],
  ["lime", "night", 4.5],
  ["lime", "nightRaised", 4.5],
  ["nightPairAText", "night", 4.5],
  ["nightPairBText", "night", 4.5],
  ["nightPairA", "night", 3],
  ["pairA", "night", 3],
  ["white", "pairAText", 4.5],
  ["ink", "nightPairBText", 4.5],
  ["pairB", "night", 3],
];

describe("Courtside palette (S3c §3.1)", () => {
  it.each(PAIRS)("%s on %s meets %d:1", (fg, bg, min) => {
    expect(contrast(PALETTE[fg], PALETTE[bg])).toBeGreaterThanOrEqual(min);
  });

  it("keeps lime and coral off light backgrounds as text (the two measured failures)", () => {
    expect(contrast(PALETTE.lime, PALETTE.white)).toBeLessThan(3);
    expect(contrast(PALETTE.pairB, PALETTE.white)).toBeLessThan(3);
  });

  it("matches the values in styles.css", () => {
    const css = readFileSync(resolve(__dirname, "../styles.css"), "utf8").toUpperCase();
    for (const [name, hex] of Object.entries(PALETTE)) {
      expect(css, `${name} ${hex}`).toContain(hex);
    }
  });
});
