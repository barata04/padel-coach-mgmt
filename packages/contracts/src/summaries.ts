// Stored set and match summaries (S6 §3), as GET /api/matches/:id/summaries returns them. The
// data is `packages/analytics` output, versioned by `v`; clients that know the version read it.
import { z } from "zod";
import { IsoDateTime } from "./match.ts";

export const StoredSummary = z.object({
  scope: z.enum(["set", "match"]),
  setIndex: z.int().min(0).nullable(),
  /** The server seq of the last event the summary includes (S6 D8). */
  basedOnSeq: z.int().min(0),
  computedAt: IsoDateTime,
  data: z.looseObject({ v: z.int() }),
});
export type StoredSummary = z.infer<typeof StoredSummary>;

export const SummariesResponse = z.object({ items: z.array(StoredSummary) });
export type SummariesResponse = z.infer<typeof SummariesResponse>;
