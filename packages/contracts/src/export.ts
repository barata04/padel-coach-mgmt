// The match export file (S2 D7). It is a contract: S3 must accept version 1 as it is.
import { z } from "zod";
import type { MatchRecord as MatchRecordT, StoredEvent as StoredEventT } from "./match.ts";
import { MatchRecord, Player, StoredEvent } from "./match.ts";

export const MATCH_EXPORT_KIND = "padel-coach-mgmt.match";

export const MatchExportV1 = z
  .object({
    kind: z.literal(MATCH_EXPORT_KIND),
    version: z.literal(1),
    exportedAt: z.iso.datetime({ offset: true }),
    match: MatchRecord,
    players: z.array(Player).max(4),
    events: z.array(StoredEvent).max(20_000),
    /** The set and match summaries (S6): derived from the events, so import ignores them. */
    summaries: z.unknown().optional(),
  })
  .superRefine((file, ctx) => {
    const playerIds = new Set(file.players.map((p) => p.id));
    for (const id of [...file.match.pairA, ...file.match.pairB]) {
      if (!playerIds.has(id)) {
        ctx.addIssue({ code: "custom", message: `Player ${id} is missing`, path: ["players"] });
      }
    }
    const eventIds = new Set<string>();
    file.events.forEach((e, i) => {
      if (e.matchId !== file.match.id) {
        ctx.addIssue({ code: "custom", message: "Event of another match", path: ["events", i] });
      }
      if (e.seq !== i + 1) {
        ctx.addIssue({ code: "custom", message: "seq must be 1, 2, 3…", path: ["events", i] });
      }
      if (eventIds.has(e.event.id)) {
        ctx.addIssue({ code: "custom", message: "Duplicate event id", path: ["events", i] });
      }
      eventIds.add(e.event.id);
    });
  });
export type MatchExportV1 = Omit<z.infer<typeof MatchExportV1>, "match" | "events"> & {
  readonly match: MatchRecordT;
  readonly events: readonly StoredEventT[];
};
