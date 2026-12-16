// The Courtside palette (S3c §3.1). styles.css uses the same values; palette.test.ts checks
// they match and that every pair of colours the app puts together meets WCAG 2.2 AA.
export const PALETTE = {
  ink: "#0B1220",
  ground: "#F4F5F7",
  white: "#FFFFFF",
  muted: "#5B6473",
  line: "#E3E6EB",
  lime: "#C6F432",
  /** Pair A: the fill, a darker shade for text on light, a tint for backgrounds (D5). */
  pairA: "#2457F5",
  pairAText: "#1E40AF",
  pairASoft: "#EEF2FF",
  /** Pair B: coral on light is too faint for text (2.8:1), so text uses the dark shade (D5). */
  pairB: "#FF6B4A",
  pairBText: "#B3361A",
  pairBSoft: "#FFE8E2",
  success: "#15803D",
  successSoft: "#E6F4EA",
  successText: "#14532D",
  warnSoft: "#FFF4D6",
  warnText: "#7A4B00",
  danger: "#B42318",
  /** The dark scorer and the dark theme. */
  night: "#0B1220",
  nightRaised: "#1B2436",
  nightText: "#F4F5F7",
  nightMuted: "#A9B1BF",
  nightPairA: "#4D7BFF",
  nightPairAText: "#8FAEFF",
  nightPairBText: "#FF9A85",
} as const;

export type PaletteName = keyof typeof PALETTE;

/** WCAG relative luminance of a #RRGGBB colour. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
