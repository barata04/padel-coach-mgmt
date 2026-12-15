// The scorer lease from the device's side (ADR-004, ADR-024; S3 D4): checking it while scoring,
// and taking over a match another device scores.
import { LeaseResponse } from "@padel-coach-mgmt/contracts";
import type { AppDB } from "@/db/db";
import { deviceId } from "@/db/repo";
import type { ApiCall } from "./api";
import { applyLease, pullEvents } from "./pull";

export type LeaseCheck = "held" | "lost" | "unknown";

/** Asks the server who scores the match; on loss the match freezes here. */
export async function checkLease(db: AppDB, api: ApiCall, matchId: string): Promise<LeaseCheck> {
  const device = await deviceId(db);
  try {
    const res = await api("GET", `/matches/${matchId}/lease`, undefined, device);
    const parsed = LeaseResponse.safeParse(res.body);
    if (res.status !== 200 || !parsed.success) return "unknown";
    await applyLease(db, matchId, parsed.data.lease, device);
    return parsed.data.lease.deviceId === device ? "held" : "lost";
  } catch {
    return "unknown"; // offline: keep scoring, the next push tells (ADR-004)
  }
}

export type TakeoverResult = "ok" | "offline" | "unauthenticated" | "failed";

/**
 * Makes this device the scorer, then pulls the whole log before anything can be scored, so the
 * score continues from the server's position. Needs the network (S3 D3).
 */
export async function takeOver(db: AppDB, api: ApiCall, matchId: string): Promise<TakeoverResult> {
  const device = await deviceId(db);
  try {
    const res = await api("POST", `/matches/${matchId}/lease/takeover`, undefined, device);
    if (res.status === 401) return "unauthenticated";
    const parsed = LeaseResponse.safeParse(res.body);
    if (res.status !== 200 || !parsed.success) return "failed";
    // Pull first: until the log is complete here the match stays read-only.
    await pullEvents(db, api, device, matchId);
    await applyLease(db, matchId, parsed.data.lease, device);
    return "ok";
  } catch {
    return "offline";
  }
}
