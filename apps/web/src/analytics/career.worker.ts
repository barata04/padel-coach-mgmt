// Replays every match into facts off the main thread (S9 D9): the pages aggregate the facts.
import {
  aliasResolver,
  type CareerMatch,
  factsOf,
  type MatchFacts,
} from "@padel-coach-mgmt/analytics";

export interface CareerRequest {
  readonly id: number;
  readonly matches: readonly CareerMatch[];
  readonly aliases: readonly [string, string][];
}
export interface CareerResponse {
  readonly id: number;
  readonly facts: readonly MatchFacts[];
  readonly ms: number;
}

export function computeFacts(req: Omit<CareerRequest, "id">): MatchFacts[] {
  const resolve = aliasResolver(new Map(req.aliases));
  return req.matches.flatMap((m) => {
    const f = factsOf(m, resolve);
    return f ? [f] : [];
  });
}

// In a worker, answer requests; imported elsewhere (tests), do nothing.
const scope = globalThis as unknown as {
  onmessage?: (e: MessageEvent<CareerRequest>) => void;
  postMessage?: (r: CareerResponse) => void;
  WorkerGlobalScope?: unknown;
};
if (scope.WorkerGlobalScope !== undefined) {
  scope.onmessage = (e) => {
    const start = performance.now();
    const facts = computeFacts(e.data);
    scope.postMessage?.({ id: e.data.id, facts, ms: performance.now() - start });
  };
}
