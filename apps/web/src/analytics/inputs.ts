// What the cross-match analytics need from this device's store (S9b): each match with its
// players by slot and its effective log, and the merge aliases (S9 D11).
import type { CareerMatch } from "@padel-coach-mgmt/analytics";
import type { LocalEvent, LocalMatch, LocalPlayer } from "@/db/db";

export function careerInputs(
  matches: readonly LocalMatch[],
  events: readonly LocalEvent[],
): CareerMatch[] {
  const byMatch = new Map<string, LocalEvent[]>();
  for (const e of events) byMatch.set(e.matchId, [...(byMatch.get(e.matchId) ?? []), e]);
  return matches
    .filter((m) => !m.deletedAt)
    .flatMap((m) => {
      const log = (byMatch.get(m.id) ?? [])
        .filter((e) => e.sync !== "rejected")
        .sort((a, b) => a.seq - b.seq);
      if (log.length === 0) return [];
      return [
        {
          id: m.id,
          date: m.scheduledAt ?? log[0]?.createdAt ?? m.createdAt,
          context: m.context,
          tournamentId: m.tournamentId ?? null,
          captureLevel: m.captureLevel ?? "L1",
          slots: { A1: m.pairA[0], A2: m.pairA[1], B1: m.pairB[0], B2: m.pairB[1] },
          format: m.format,
          events: log.map((e) => e.event),
        },
      ];
    });
}

/** Player id → the player it was merged into. */
export const aliasesOf = (players: readonly LocalPlayer[]): [string, string][] =>
  players.flatMap((p) => (p.mergedInto && !p.deletedAt ? [[p.id, p.mergedInto]] : []));
