// UI state of the outbox sync (Zustand: UI state only, ADR-014). The outbox itself is in Dexie.
import { create } from "zustand";
import type { SyncOutcome } from "@/sync/worker";

interface SyncStore {
  /** The last pass's result, or `syncing` while one runs. */
  readonly phase: SyncOutcome | "idle" | "syncing";
  /** A 401 paused sync; it resumes after signing in (ADR-004). */
  readonly authRequired: boolean;
  /** "Not now" on the S2 upload prompt, for this session (S3 D6). */
  readonly uploadPromptDismissed: boolean;
  /** Bumped to ask for a sync pass now. */
  readonly nudges: number;
  setPhase(phase: SyncStore["phase"]): void;
  setAuthRequired(authRequired: boolean): void;
  dismissUploadPrompt(): void;
  requestSync(): void;
}

export const useSyncStore = create<SyncStore>((set) => ({
  phase: "idle",
  authRequired: false,
  uploadPromptDismissed: false,
  nudges: 0,
  setPhase: (phase) => set({ phase }),
  setAuthRequired: (authRequired) => set({ authRequired }),
  dismissUploadPrompt: () => set({ uploadPromptDismissed: true }),
  requestSync: () => set((s) => ({ nudges: s.nudges + 1 })),
}));

/** Exponential backoff with jitter (ADR-004): 2 s, 4 s, 8 s … up to 5 minutes. */
export function backoffMs(failures: number, random = Math.random): number {
  const base = Math.min(5 * 60_000, 2000 * 2 ** Math.max(0, failures - 1));
  return Math.round(base * (0.5 + random() / 2));
}
