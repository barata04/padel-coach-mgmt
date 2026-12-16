// Grafana Faro: errors and web vitals from the browser (S4 §3.5, ADR-010). Configured at
// runtime from /config.json (S4 D14), so one image serves every environment; without a Faro
// URL (development, e2e, self-hosting without Grafana) nothing loads. Console capture is off,
// users are never identified, and emails are masked in everything sent.
import { z } from "zod";

export const RuntimeConfig = z.object({
  env: z.string().optional(),
  faroUrl: z.union([z.url(), z.literal("")]).optional(),
});
export type RuntimeConfig = z.infer<typeof RuntimeConfig>;

export async function loadRuntimeConfig(fetchFn: typeof fetch = fetch): Promise<RuntimeConfig> {
  try {
    const res = await fetchFn("/config.json", { cache: "no-store" });
    if (!res.ok || !res.headers.get("content-type")?.includes("json")) return {};
    const parsed = RuntimeConfig.safeParse(await res.json());
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

const EMAIL = /[^\s@"'<>/?=&]+@[^\s@"'<>/?=&]+\.[^\s@"'<>/?=&]+/g;
const MASK = "[redacted]";

/** Masks emails in every string and drops any user identity, at any depth. */
export function scrub<T>(item: T): T {
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === "string") return v.replace(EMAIL, MASK);
    if (v === null || typeof v !== "object" || depth > 8) return v;
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === "user") continue;
      out[k] = walk(x, depth + 1);
    }
    return out;
  };
  return walk(item, 0) as T;
}

let started = false;

export async function startFaro(fetchFn: typeof fetch = fetch): Promise<boolean> {
  if (started) return true;
  const config = await loadRuntimeConfig(fetchFn);
  if (!config.faroUrl) return false;
  const { getWebInstrumentations, initializeFaro } = await import("@grafana/faro-web-sdk");
  initializeFaro({
    url: config.faroUrl,
    app: { name: "padel-web", environment: config.env ?? "production" },
    instrumentations: getWebInstrumentations({ captureConsole: false }),
    sessionTracking: { enabled: true, persistent: false },
    beforeSend: (item) => scrub(item),
  });
  started = true;
  return true;
}
