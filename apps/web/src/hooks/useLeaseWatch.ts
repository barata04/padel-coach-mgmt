// While a match is on screen (S3 D4): the scorer checks every 30 s that it still holds the lease,
// so it learns of a takeover even with nothing to push; a device watching a match scored
// elsewhere pulls on the same beat to keep up.
import { useEffect } from "react";
import { db } from "@/db/db";
import { useSyncStore } from "@/stores/sync";
import { callApi } from "@/sync/api";
import { checkLease } from "@/sync/lease";

export const LEASE_CHECK_MS = 30_000;

export function useLeaseWatch(matchId: string, mode: "scoring" | "watching" | "off") {
  useEffect(() => {
    if (mode === "off") return;
    const tick = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (useSyncStore.getState().authRequired) return;
      if (mode === "scoring") void checkLease(db, callApi, matchId);
      else useSyncStore.getState().requestSync();
    };
    const timer = setInterval(tick, LEASE_CHECK_MS);
    return () => clearInterval(timer);
  }, [matchId, mode]);
}
