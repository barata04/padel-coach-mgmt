// Scoring-screen UI state (ADR-014: UI state only; the score lives in the event log).
import type { PointDetail, Team } from "@padel-coach-mgmt/scoring-engine";
import { create } from "zustand";

/** Ignore point taps within this window of the previous one (S2 D3). */
export const TAP_GUARD_MS = 600;
/** How long the "Point undone · Redo" bar stays visible (S2 D3). */
export const REDO_BAR_MS = 5000;

export interface UndonePoint {
  readonly winner: Team;
  readonly detail?: PointDetail;
}

interface ScoringUi {
  lastPointTapAt: number;
  /** Points undone in a row on the current match, latest last; only the latest can be redone. */
  redo: { matchId: string; points: UndonePoint[]; visibleUntil: number } | null;
  /** Point count at which the change of ends was acknowledged, per match. */
  endsAcknowledgedAt: Record<string, number>;
  /** Returns false (and ignores the tap) if it comes within the guard window. */
  acceptPointTap: (now: number) => boolean;
  pushUndone: (matchId: string, point: UndonePoint, now: number) => void;
  popUndone: (matchId: string) => UndonePoint | undefined;
  clearRedo: () => void;
  acknowledgeEnds: (matchId: string, pointCount: number) => void;
}

export const useScoringUi = create<ScoringUi>()((set, get) => ({
  lastPointTapAt: Number.NEGATIVE_INFINITY,
  redo: null,
  endsAcknowledgedAt: {},
  acceptPointTap: (now) => {
    if (now - get().lastPointTapAt < TAP_GUARD_MS) return false;
    set({ lastPointTapAt: now });
    return true;
  },
  pushUndone: (matchId, point, now) => {
    const current = get().redo;
    const points = current?.matchId === matchId ? [...current.points, point] : [point];
    set({ redo: { matchId, points, visibleUntil: now + REDO_BAR_MS } });
  },
  popUndone: (matchId) => {
    const current = get().redo;
    if (current?.matchId !== matchId) return undefined;
    const point = current.points.at(-1);
    const points = current.points.slice(0, -1);
    set({ redo: points.length > 0 ? { ...current, points } : null });
    return point;
  },
  clearRedo: () => set({ redo: null }),
  acknowledgeEnds: (matchId, pointCount) =>
    set((s) => ({ endsAcknowledgedAt: { ...s.endsAcknowledgedAt, [matchId]: pointCount } })),
}));
