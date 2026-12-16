// The set cards and the match report, computed on the device from its own log (S6 D3), so they
// appear at once, offline too. The same package computes the server's stored rows.
import {
  type CoachReport,
  coachReport,
  type MatchReport,
  matchReport,
} from "@padel-coach-mgmt/analytics";
import type { MatchRecord, StoredEvent } from "@padel-coach-mgmt/contracts";

export function reportOf(match: MatchRecord, events: readonly StoredEvent[]): MatchReport {
  const times = Object.fromEntries(events.map((e) => [e.event.id, e.createdAt]));
  return matchReport(
    match.format,
    events.map((e) => e.event),
    times,
  );
}

/** The coach stats (S9a): shots, zones, serve and return per player. */
export function coachOf(match: MatchRecord, events: readonly StoredEvent[]): CoachReport {
  return coachReport(
    match.format,
    events.map((e) => e.event),
  );
}

/** "62%"; "–" when there is nothing to divide. */
export const percent = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–";
