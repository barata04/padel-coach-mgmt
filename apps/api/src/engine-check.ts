// The server checks every new event by replaying it through the shared scoring engine (ADR-004).
import { MatchEvent } from "@padel-coach-mgmt/contracts";
import type { ValidateEvents } from "@padel-coach-mgmt/db";
import { apply, type MatchEvent as EngineEvent, replay } from "@padel-coach-mgmt/scoring-engine";

export const validateWithEngine: ValidateEvents = (format, stored, incoming) => {
  const base = replay(format, stored as EngineEvent[]);
  if (!base.ok) throw new Error(`stored log no longer replays: ${base.error.code}`);
  let state = base.state;
  for (const [i, raw] of incoming.entries()) {
    const parsed = MatchEvent.safeParse(raw);
    if (!parsed.success) {
      return { valid: i, error: { code: "INVALID_EVENT", message: "The event is malformed" } };
    }
    const r = apply(state, parsed.data);
    if (!r.ok) {
      return {
        valid: i,
        error: { code: `ENGINE_REJECTED:${r.error.code}`, message: r.error.message },
      };
    }
    state = r.state;
  }
  return { valid: incoming.length };
};
