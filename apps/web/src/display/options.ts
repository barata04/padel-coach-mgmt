// A TV is set up by its link (S10 D4): nothing is configured on the TV itself.
export interface TvOptions {
  readonly lang: "pt" | "en";
  readonly theme: "dark" | "light";
  /** The live pair stats (S10 D5, D6). */
  readonly stats: boolean;
  /** Courts per screen on the court board (S10 D7). */
  readonly courts: number;
  /** The QR code to follow on a phone (S10 D8). */
  readonly qr: boolean;
}

/** Reads a TV link's options; anything unknown falls back to the default. */
export function parseTvOptions(search: string): TvOptions {
  const q = new URLSearchParams(search);
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const v = q.get(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  };
  const courts = Number(q.get("courts"));
  return {
    lang: pick("lang", ["pt", "en"] as const, "en"),
    theme: pick("theme", ["dark", "light"] as const, "dark"),
    stats: q.get("stats") === "1",
    courts: Number.isInteger(courts) && courts >= 1 && courts <= 6 ? courts : 4,
    qr: q.get("qr") !== "0",
  };
}

/** The TV link the app shows (S10 §3, "Show on TV"). */
export function tvUrl(
  origin: string,
  kind: "match" | "tournament",
  shareId: string,
  o: Partial<TvOptions> = {},
): string {
  const q = new URLSearchParams();
  if (o.lang) q.set("lang", o.lang);
  if (o.theme && o.theme !== "dark") q.set("theme", o.theme);
  if (o.stats) q.set("stats", "1");
  if (o.courts && o.courts !== 4) q.set("courts", String(o.courts));
  if (o.qr === false) q.set("qr", "0");
  const path = kind === "match" ? "/tv/" : "/tv/t/";
  const query = q.toString();
  return `${origin}${path}${encodeURIComponent(shareId)}${query ? `?${query}` : ""}`;
}
