// Every match on this device as analytics facts (S9b), computed in a Web Worker (S9 D9) and
// recomputed when the store changes. Without workers (unit tests) it computes inline.
import type { MatchFacts } from "@padel-coach-mgmt/analytics";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CareerRequest, CareerResponse } from "@/analytics/career.worker";
import { computeFacts } from "@/analytics/career.worker";
import { aliasesOf, careerInputs } from "@/analytics/inputs";
import { db, type LocalPlayer } from "@/db/db";

export interface Career {
  readonly facts: readonly MatchFacts[];
  readonly players: ReadonlyMap<string, LocalPlayer>;
  readonly name: (id: string) => string;
}

let worker: Worker | null = null;
function getWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  worker ??= new Worker(new URL("../analytics/career.worker.ts", import.meta.url), {
    type: "module",
  });
  return worker;
}

export function useCareer(): Career | undefined {
  const data = useLiveQuery(async () => {
    const [matches, events, players] = await Promise.all([
      db.matches.toArray(),
      db.events.toArray(),
      db.players.toArray(),
    ]);
    return { matches, events, players };
  });
  const [facts, setFacts] = useState<readonly MatchFacts[] | undefined>(undefined);
  const request = useRef(0);
  useEffect(() => {
    if (!data) return;
    const req = {
      matches: careerInputs(data.matches, data.events),
      aliases: aliasesOf(data.players),
    };
    const w = getWorker();
    if (!w) {
      setFacts(computeFacts(req));
      return;
    }
    const id = ++request.current;
    const onMessage = (e: MessageEvent<CareerResponse>) => {
      if (e.data.id === request.current) setFacts(e.data.facts);
    };
    w.addEventListener("message", onMessage);
    w.postMessage({ id, ...req } satisfies CareerRequest);
    return () => w.removeEventListener("message", onMessage);
  }, [data]);
  return useMemo(() => {
    if (!data || !facts) return undefined;
    const players = new Map(data.players.map((p) => [p.id, p]));
    return {
      facts,
      players,
      name: (id: string) => players.get(id)?.displayName ?? "?",
    };
  }, [data, facts]);
}
