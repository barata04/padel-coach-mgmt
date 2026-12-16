// Runs the outbox (ADR-004): at start, when the device comes online or back to the foreground,
// shortly after each new event, on request, and on a timer while events wait. Never the
// Background Sync API.
import { liveQuery } from "dexie";
import { useEffect } from "react";
import { db } from "@/db/db";
import { backoffMs, useSyncStore } from "@/stores/sync";
import { callApi } from "@/sync/api";
import { outboxCounts, outboxSignature, syncOnce } from "@/sync/worker";

/**
 * How soon a new event starts a pass. Online, 150 ms (S5 D8): a tap reaches the server in about
 * 0.3 s, so viewers see it within 2 s; close taps still share a batch. Passes never overlap
 * (syncOnce queues), so a short delay costs nothing.
 */
const DEBOUNCE_ONLINE_MS = 150;
const DEBOUNCE_MS = 1000;
const PENDING_TIMER_MS = 30_000;

export function useSync() {
  useEffect(() => {
    const store = useSyncStore.getState;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let dueAt = Number.POSITIVE_INFINITY;
    let failures = 0;
    let stopped = false;

    /**
     * Runs a pass in `ms`, unless one is already due sooner: a pass that ends with events still
     * pending (added while it ran) must not push back the short timer those events started.
     */
    const schedule = (ms: number) => {
      const at = Date.now() + ms;
      if (timer !== undefined && dueAt <= at) return;
      clearTimeout(timer);
      dueAt = at;
      timer = setTimeout(() => void run(), ms);
    };

    async function run() {
      clearTimeout(timer);
      timer = undefined;
      dueAt = Number.POSITIVE_INFINITY;
      if (stopped) return;
      if (!navigator.onLine) {
        store().setPhase("offline");
        return; // the `online` event runs it again
      }
      store().setPhase("syncing");
      const outcome = await syncOnce(db, callApi).catch(() => "retry" as const);
      if (stopped) return;
      store().setPhase(outcome);
      if (outcome === "unauthenticated") {
        store().setAuthRequired(true);
        return; // signing in asks for a sync
      }
      store().setAuthRequired(false);
      if (outcome === "offline" || outcome === "retry") {
        failures += 1;
        schedule(backoffMs(failures));
        return;
      }
      failures = 0;
      if ((await outboxCounts(db)).pending > 0) schedule(PENDING_TIMER_MS);
    }

    const soon = () => {
      if (!store().authRequired) schedule(navigator.onLine ? DEBOUNCE_ONLINE_MS : DEBOUNCE_MS);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void run();
    };
    const onOnline = () => {
      failures = 0;
      void run();
    };

    void run();
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    const unsubscribeNudges = useSyncStore.subscribe((s, prev) => {
      if (s.nudges !== prev.nudges) void run();
    });
    // Anything new to send (a point, or a player or match edited, also during a pass) starts a
    // pass soon. An emptied outbox doesn't.
    let last: string | undefined;
    const pendingSub = liveQuery(() => outboxSignature(db)).subscribe({
      next: (signature) => {
        if (last !== undefined && signature !== last && signature !== "") soon();
        last = signature;
      },
    });

    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribeNudges();
      pendingSub.unsubscribe();
    };
  }, []);
}
