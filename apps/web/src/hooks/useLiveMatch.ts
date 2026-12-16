// The match in progress, for the live-score bar and the Home card (S3c §3.2). The newest live
// match wins when several are.
import type { MatchListItem } from "./useMatchList";

export function liveMatchOf(items: readonly MatchListItem[] | undefined): MatchListItem | null {
  return items?.find((m) => m.status === "live") ?? null;
}
