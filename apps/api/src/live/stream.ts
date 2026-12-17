// One SSE stream of a match (S5 §3, ADR-007). The engine state of the last message is kept for
// this open connection only (S5 D5) and rebuilt from Postgres on every (re)connect, so any
// instance gives the same answer. Every message is read from the database, never from a
// notification.
import { metrics } from "@opentelemetry/api";
import { matchSummary, type Summary, setSummary } from "@padel-coach-mgmt/analytics";
import {
  type LiveMessage,
  type LiveSetStats,
  type LiveSnapshot,
  type LiveStats,
  liveSnapshot,
} from "@padel-coach-mgmt/contracts";
import { type Db, eventsAfter, isStillShared, type StreamMatch } from "@padel-coach-mgmt/db";
import {
  apply,
  initialState,
  type MatchEvent,
  type MatchState,
} from "@padel-coach-mgmt/scoring-engine";
import type { SSEStreamingApi } from "hono/streaming";
import { log } from "../log.ts";
import type { LiveHub, Signal } from "./hub.ts";

export interface StreamSettings {
  /** Events read per query while catching up (S5 §3: 500). */
  readonly pageSize: number;
  /** `: hb` comment interval (ADR-007: about 20 s). */
  readonly heartbeatMs: number;
  /** How long a finished match's stream stays open for a last undo (S5 §3: 10 minutes). */
  readonly endAfterMs: number;
}

export const DEFAULT_STREAM_SETTINGS: StreamSettings = {
  pageSize: 500,
  heartbeatMs: 20_000,
  endAfterMs: 10 * 60_000,
};

export type StreamKind = "public" | "owner";

const meter = metrics.getMeter("padel-api/live");
const openStreams = meter.createUpDownCounter("padel.live.streams", {
  description: "Open SSE streams, by kind",
});
const sent = meter.createCounter("padel.live.messages", {
  description: "SSE messages sent, by kind",
});
const replayed = meter.createHistogram("padel.live.replayed", {
  description: "Events replayed to a client that reconnected with Last-Event-ID",
  unit: "{event}",
  advice: { explicitBucketBoundaries: [0, 1, 5, 20, 100, 500, 2000] },
});

/** A match summary's public part: pair level only, shots only when some point is tagged. */
export function liveStatsOf(s: Summary): LiveStats {
  const both = (f: (p: Summary["pairs"]["A"]) => number) => ({
    A: f(s.pairs.A),
    B: f(s.pairs.B),
  });
  return {
    pointsWon: both((p) => p.pointsWon),
    servicePoints: both((p) => p.servicePoints),
    servicePointsWon: both((p) => p.servicePointsWon),
    breakPoints: both((p) => p.breakPoints),
    breakPointsWon: both((p) => p.breakPointsWon),
    longestRun: both((p) => p.longestRun),
    shots:
      s.annotated > 0
        ? {
            winners: both((p) => p.winners + p.aces),
            errors: both((p) => p.forcedErrors + p.unforcedErrors + p.doubleFaults),
          }
        : null,
  };
}

/** A match's state as the events read so far leave it. */
export class MatchFeed {
  state: MatchState;
  lastSeq = 0;
  updatedAt: string | null = null;
  /** Every event read, for the ended sets' numbers; this connection's only (S5 D5). */
  private readonly events: MatchEvent[] = [];
  /** Set stats, recomputed only when the number of ended sets changes (S6 D9). */
  private stats: { key: string; value: readonly LiveSetStats[] } | null = null;

  constructor(readonly match: StreamMatch) {
    this.state = initialState(match.format);
  }

  /** Applies one stored event; false if the engine refuses it (never expected: the API checked). */
  apply(seq: number, payload: unknown, receivedAt: string): boolean {
    this.lastSeq = seq;
    this.updatedAt = receivedAt;
    const r = apply(this.state, payload as MatchEvent);
    if (!r.ok) {
      log("warn", "live: stored event refused by the engine", { seq, code: r.error.code });
      return false;
    }
    this.state = r.state;
    this.events.push(payload as MatchEvent);
    return true;
  }

  /**
   * Pair-level numbers of each ended set. Only an undo across a set end changes them, and that
   * changes which sets have ended, so they're cached by that.
   */
  private setStats(): readonly LiveSetStats[] {
    const ended = this.state.sets.flatMap((s, i) => (s.winner !== null ? [i] : []));
    const key = ended.join(",");
    if (this.stats?.key !== key) {
      const value: LiveSetStats[] = [];
      for (const i of ended) {
        const s = setSummary(this.match.format, this.events, i);
        value[i] = {
          pointsWon: { A: s.pairs.A.pointsWon, B: s.pairs.B.pointsWon },
          breaks: { A: s.pairs.A.breakPointsWon, B: s.pairs.B.breakPointsWon },
        };
      }
      this.stats = { key, value };
    }
    return this.stats.value;
  }

  /** The match's pair-level numbers so far (S10 D5, D6); none before the first point. */
  private liveStats(): LiveStats | undefined {
    if (this.state.status === "not_started") return undefined;
    return liveStatsOf(matchSummary(this.match.format, this.events));
  }

  snapshot(): LiveSnapshot {
    const stats = this.liveStats();
    return liveSnapshot(this.state, {
      pairs: this.match.pairs,
      scheduledAt: this.match.scheduledAt,
      lastSeq: this.lastSeq,
      updatedAt: this.updatedAt,
      setStats: this.setStats(),
      ...(stats ? { stats } : {}),
    });
  }

  /** Reads and applies everything after the last seq, page by page, calling `each` per event. */
  async catchUp(
    db: Db,
    pageSize: number,
    each: (seq: number, type: string) => Promise<void>,
  ): Promise<void> {
    for (;;) {
      const page = await eventsAfter(db, this.match.matchId, this.lastSeq, pageSize);
      for (const e of page) {
        this.apply(e.seq, e.payload, e.receivedAt);
        await each(e.seq, (e.payload as { type?: string }).type ?? "unknown");
      }
      if (page.length < pageSize) return;
    }
  }
}

/** The current snapshot of a match, for `GET /api/live/:shareId`. */
export async function currentSnapshot(db: Db, match: StreamMatch, pageSize: number) {
  const feed = new MatchFeed(match);
  await feed.catchUp(db, pageSize, async () => {});
  return feed.snapshot();
}

export interface StreamTarget {
  readonly match: StreamMatch;
  readonly kind: StreamKind;
  /** For public streams: the share id, re-checked when sharing changes. */
  readonly shareId?: string;
  /** Last-Event-ID (or ?after=): replay from here; null sends one snapshot. */
  readonly after: number | null;
}

export async function runStream(
  stream: SSEStreamingApi,
  deps: { db: Db; hub: LiveHub; settings: StreamSettings },
  target: StreamTarget,
): Promise<void> {
  const { db, hub, settings } = deps;
  const { kind } = target;
  const feed = new MatchFeed(target.match);
  let ended = false;
  let dirty = false;
  let checkShare = false;
  const leases: Record<string, unknown>[] = [];
  let wake: (() => void) | null = null;

  const onSignal = (s: Signal) => {
    if (s.kind === "match_events" || s.kind === "resync") dirty = true;
    if (s.kind === "match_shares" || s.kind === "resync") checkShare = kind === "public";
    if (s.kind === "match_leases" && kind === "owner") leases.push(s.payload);
    wake?.();
  };
  const unsubscribe = hub.subscribe(target.match.matchId, onSignal);
  const end = () => {
    ended = true;
    wake?.();
  };
  const unregister = hub.onClose(end);
  stream.onAbort(end);
  openStreams.add(1, { kind });

  const send = async (seq: number, type: string) => {
    const message: LiveMessage = { seq, event: { type }, snapshot: feed.snapshot() };
    await stream.writeSSE({ id: String(seq), data: JSON.stringify(message) });
    sent.add(1, { kind });
  };
  const finish = async (reason: string) => {
    await stream.writeSSE({ event: "end", data: JSON.stringify({ reason }) });
    ended = true;
  };

  try {
    await stream.write("retry: 3000\n\n");
    // Catch up: replay what the client missed, or start a late joiner with one snapshot (D4).
    const after = target.after;
    let replayCount = 0;
    await feed.catchUp(db, settings.pageSize, async (seq, type) => {
      if (after !== null && seq > after) {
        replayCount++;
        await send(seq, type);
      }
    });
    if (after === null) {
      await stream.writeSSE({
        event: "snapshot",
        id: String(feed.lastSeq),
        data: JSON.stringify(feed.snapshot()),
      });
      sent.add(1, { kind });
    } else {
      replayed.record(replayCount, { kind });
    }

    let finishedAt: number | null = feed.state.status === "finished" ? Date.now() : null;
    while (!ended && !stream.aborted) {
      if (checkShare && target.shareId) {
        checkShare = false;
        if (!(await isStillShared(db, target.match.matchId, target.shareId))) {
          await finish("revoked");
          break;
        }
      }
      if (dirty) {
        dirty = false;
        await feed.catchUp(db, settings.pageSize, send);
        finishedAt = feed.state.status === "finished" ? (finishedAt ?? Date.now()) : null;
      }
      for (const lease of leases.splice(0)) {
        await stream.writeSSE({
          event: "lease",
          data: JSON.stringify({ epoch: lease.epoch, deviceId: lease.deviceId }),
        });
      }
      if (finishedAt !== null && Date.now() - finishedAt >= settings.endAfterMs) {
        await finish("finished");
        break;
      }
      if (dirty || checkShare || leases.length > 0 || ended) continue;

      const wait =
        finishedAt === null
          ? settings.heartbeatMs
          : Math.min(settings.heartbeatMs, settings.endAfterMs - (Date.now() - finishedAt));
      const woken = await new Promise<boolean>((resolve) => {
        const t = setTimeout(() => resolve(false), Math.max(0, wait));
        wake = () => {
          clearTimeout(t);
          resolve(true);
        };
      });
      wake = null;
      if (!woken && !ended && !dirty) await stream.write(": hb\n\n");
    }
  } catch (err) {
    // A client that went away mid-write; anything else is logged without content.
    if (!stream.aborted) log("warn", "live stream failed", { kind, err: (err as Error).name });
  } finally {
    unsubscribe();
    unregister();
    openStreams.add(-1, { kind });
    if (!stream.closed) await stream.close().catch(() => {});
  }
}
