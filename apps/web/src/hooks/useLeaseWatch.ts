// While a match is on screen. The owner's stream (S5 D6) tells the scorer at once when another
// device takes over, and makes a device watching a match scored elsewhere pull each new event.
// The 30 s check (S3 D4) stays as the fallback for when the stream is down.
import { useEffect } from "react";
import { db } from "@/db/db";
import { useSyncStore } from "@/stores/sync";
import { callApi } from "@/sync/api";
import { checkLease } from "@/sync/lease";

export const LEASE_CHECK_MS = 30_000;
/** First wait before reopening a refused stream; doubles up to LEASE_CHECK_MS. */
const STREAM_RETRY_MS = 1_000;

export function useLeaseWatch(matchId: string, mode: "scoring" | "watching" | "off") {
  const authRequired = useSyncStore((s) => s.authRequired);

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

  useEffect(() => {
    if (mode === "off" || authRequired || typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let delay = STREAM_RETRY_MS;
    const open = () => {
      // Same origin: the session cookie goes along. EventSource reconnects on its own after a
      // dropped connection, but not after a refusal: a match not yet on the server is a 404.
      const s = new EventSource(`/api/matches/${encodeURIComponent(matchId)}/stream`);
      source = s;
      s.onopen = () => {
        delay = STREAM_RETRY_MS;
      };
      s.onerror = () => {
        if (s.readyState !== EventSource.CLOSED) return;
        retry = setTimeout(open, delay);
        delay = Math.min(delay * 2, LEASE_CHECK_MS);
      };
      s.addEventListener("lease", () => void checkLease(db, callApi, matchId));
      if (mode === "watching") {
        s.addEventListener("message", () => useSyncStore.getState().requestSync());
      }
    };
    open();
    return () => {
      clearTimeout(retry);
      source?.close();
    };
  }, [matchId, mode, authRequired]);
}
