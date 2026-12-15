import type {
  ApplyOutput,
  MatchEvent,
  MatchFormat,
  MatchState,
  ReplayOutput,
  Result,
} from "./types.ts";

export function initialState(_format: MatchFormat): MatchState {
  throw new Error("not implemented");
}

export function apply(_state: MatchState, _event: MatchEvent): Result<ApplyOutput> {
  throw new Error("not implemented");
}

export function replay(_format: MatchFormat, _events: readonly MatchEvent[]): Result<ReplayOutput> {
  throw new Error("not implemented");
}

export function effectiveEvents(_events: readonly MatchEvent[]): MatchEvent[] {
  throw new Error("not implemented");
}
