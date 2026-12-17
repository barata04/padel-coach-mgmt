// What a TV left on all day needs (S10 D9): stay awake, guard against burn-in, and pick up new
// releases on its own.

/** Content moves a few pixels this often, round a small square (S10 D9). */
export const SHIFT_MS = 10 * 60_000;
const SHIFTS = [
  [0, 0],
  [6, 0],
  [6, 6],
  [0, 6],
] as const;

/** The burn-in offset for a moment: the same on every TV, so screenshots stay comparable. */
export function shiftAt(now: number): readonly [number, number] {
  return SHIFTS[Math.floor(now / SHIFT_MS) % SHIFTS.length] ?? [0, 0];
}

/** Keeps the screen on where the browser has the Screen Wake Lock API. */
export function keepAwake(): void {
  const nav = navigator as Navigator & {
    wakeLock?: { request(type: "screen"): Promise<unknown> };
  };
  if (!nav.wakeLock) return;
  const request = () => void nav.wakeLock?.request("screen").catch(() => {});
  request();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") request();
  });
}

/** The entry script this page runs, as the served HTML names it. */
export function entryScript(html: string): string | null {
  return /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1] ?? null;
}

/** Checked this often for a new release (S10 D9). */
export const RELEASE_CHECK_MS = 5 * 60_000;
/** A reload waits until the screen has been still this long, so a point is never missed. */
export const QUIET_MS = 10_000;

/** Reloads the page once a new release is served and the screen has been still for a while. */
export function watchReleases(lastChange: () => number): void {
  const current = entryScript(document.documentElement.outerHTML);
  if (!current) return;
  let pending = false;
  setInterval(async () => {
    try {
      if (!pending) {
        const res = await fetch(location.pathname, { cache: "no-store" });
        const served = entryScript(await res.text());
        pending = served !== null && served !== current;
      }
      if (pending && Date.now() - lastChange() >= QUIET_MS) location.reload();
    } catch {
      // Offline: try again at the next check.
    }
  }, RELEASE_CHECK_MS);
}
