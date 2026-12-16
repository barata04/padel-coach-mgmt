// One LISTEN connection per API instance (ADR-007, S5 §2): a dedicated pg.Client, never from
// the pool, that turns Postgres notifications into wake-ups for the streams open here.
// Notifications are signals only: a stream always reads what changed from the database. They
// aren't durable either, so after a reconnect every stream re-reads from its last sent seq.
import { metrics } from "@opentelemetry/api";
import pg from "pg";
import { log } from "../log.ts";

export const CHANNELS = [
  "match_events",
  "match_leases",
  "match_shares",
  "tournament_changes",
] as const;
export type Channel = (typeof CHANNELS)[number];
export const LISTENER_APP_NAME = "padel-live-listener";
/** The key a tournament's streams subscribe under. */
export const tournamentKey = (tournamentId: string) => `t:${tournamentId}`;

/** A wake-up for one match's streams, or "resync" after the listener reconnected. */
export type Signal =
  | { readonly kind: Channel; readonly payload: Record<string, unknown> }
  | { readonly kind: "resync" };

type Listener = (signal: Signal) => void;

export interface StreamLimits {
  readonly maxStreams: number;
  readonly maxPerClient: number;
}

export interface LiveHub {
  /** Starts listening; resolves once LISTEN is in place. */
  start(): Promise<void>;
  subscribe(matchId: string, listener: Listener): () => void;
  /**
   * Counts a new stream against the limits (S5 D7). Returns a release function, or null when
   * a limit is reached. The client key (an IP) is kept in memory only, never logged.
   */
  admit(clientKey: string): (() => void) | null;
  /** Registers a stream to end when the instance shuts down. */
  onClose(end: () => void): () => void;
  /** Ends every open stream (clients reconnect to another instance) and stops listening. */
  close(): Promise<void>;
}

export function createLiveHub(connectionString: string, limits: StreamLimits): LiveHub {
  const meter = metrics.getMeter("padel-api/live");
  const reconnects = meter.createCounter("padel.live.listener.reconnects", {
    description: "Times the LISTEN connection was re-established",
  });
  const listeners = new Map<string, Set<Listener>>();
  const closers = new Set<() => void>();
  const perClient = new Map<string, number>();
  let open = 0;
  let client: pg.Client | null = null;
  let stopped = false;
  let attempt = 0;
  let timer: NodeJS.Timeout | undefined;

  const dispatch = (matchId: string, signal: Signal) => {
    for (const l of listeners.get(matchId) ?? []) l(signal);
  };
  const resyncAll = () => {
    for (const set of listeners.values()) for (const l of set) l({ kind: "resync" });
  };

  async function connect(): Promise<void> {
    const c = new pg.Client({ connectionString, application_name: LISTENER_APP_NAME });
    c.on("notification", (n) => {
      if (!n.payload) return;
      try {
        const payload = JSON.parse(n.payload) as Record<string, unknown>;
        if (typeof payload.matchId === "string") {
          dispatch(payload.matchId, { kind: n.channel as Channel, payload });
        }
        // A tournament's streams subscribe under its id with this prefix (S8a).
        if (typeof payload.tournamentId === "string") {
          dispatch(tournamentKey(payload.tournamentId), { kind: n.channel as Channel, payload });
        }
      } catch {
        // Not ours: ignore.
      }
    });
    const lost = () => {
      if (client !== c) return;
      client = null;
      c.removeAllListeners("notification");
      void c.end().catch(() => {});
      schedule();
    };
    c.on("error", lost);
    c.on("end", lost);
    await c.connect();
    for (const ch of CHANNELS) await c.query(`listen ${ch}`);
    client = c;
  }

  function schedule() {
    if (stopped || timer) return;
    const delay = Math.min(5000, 250 * 2 ** attempt);
    attempt++;
    timer = setTimeout(async () => {
      timer = undefined;
      try {
        await connect();
        attempt = 0;
        reconnects.add(1);
        log("warn", "live listener reconnected");
        // Anything notified while disconnected was lost: every stream catches up.
        resyncAll();
      } catch {
        schedule();
      }
    }, delay);
  }

  return {
    async start() {
      await connect();
    },
    subscribe(matchId, listener) {
      let set = listeners.get(matchId);
      if (!set) {
        set = new Set();
        listeners.set(matchId, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) listeners.delete(matchId);
      };
    },
    admit(clientKey) {
      const mine = perClient.get(clientKey) ?? 0;
      if (open >= limits.maxStreams || mine >= limits.maxPerClient) return null;
      open++;
      perClient.set(clientKey, mine + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        open--;
        const left = (perClient.get(clientKey) ?? 1) - 1;
        if (left <= 0) perClient.delete(clientKey);
        else perClient.set(clientKey, left);
      };
    },
    onClose(end) {
      closers.add(end);
      return () => closers.delete(end);
    },
    async close() {
      stopped = true;
      clearTimeout(timer);
      for (const end of [...closers]) end();
      const c = client;
      client = null;
      await c?.end().catch(() => {});
    },
  };
}
