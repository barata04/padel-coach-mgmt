// The first background job (ADR-021, S6 §2): `match-summaries` recomputes a match's stored set
// and match summaries from its log. Enqueued in the event transaction when a batch changes
// which sets ended (or the match's end), or tags or undoes a point once a set has ended.

import { metrics } from "@opentelemetry/api";
import { endedSets, matchReport, type Summary } from "@padel-coach-mgmt/analytics";
import {
  type Db,
  matchLog,
  replaceSummaries,
  type SqlExecutor,
  type SummaryRow,
} from "@padel-coach-mgmt/db";
import { type MatchEvent, type MatchFormat, replay } from "@padel-coach-mgmt/scoring-engine";
import { PgBoss } from "pg-boss";
import type { createLogger } from "../log.ts";

type Logger = ReturnType<typeof createLogger>;

export const SUMMARIES_QUEUE = "match-summaries";
const BOSS_SCHEMA = "pgboss";
/** Retries with exponential backoff (2, 4, 8, 16, 32 s), then the job fails (S6 §2). */
const RETRY = { retryLimit: 5, retryDelay: 2, retryBackoff: true } as const;

const meter = metrics.getMeter("padel-api");
const duration = meter.createHistogram("padel.jobs.duration", {
  description: "Job run time, by queue",
  unit: "s",
});
const failures = meter.createCounter("padel.jobs.failures", {
  description: "Failed job attempts, by queue",
});
const depth = meter.createObservableGauge("padel.jobs.queued", {
  description: "Jobs waiting, by queue",
});

interface Outline {
  readonly ended: string;
  readonly finished: boolean;
}

function outline(format: MatchFormat, events: readonly MatchEvent[]): Outline | null {
  const r = replay(format, events);
  if (!r.ok) return null;
  return {
    ended: r.state.sets.flatMap((s, i) => (s.winner ? [i] : [])).join(","),
    finished: r.state.status === "finished",
  };
}

/**
 * Whether stored summaries may change: the ended sets or the match's end changed, or a point
 * was tagged or undone while some set had ended (its L2 numbers or its score can change).
 */
export function summariesAffected(
  format: MatchFormat,
  before: readonly unknown[],
  accepted: readonly unknown[],
): boolean {
  const prior = before as MatchEvent[];
  const after = [...prior, ...(accepted as MatchEvent[])];
  const a = outline(format, prior);
  const b = outline(format, after);
  if (!a || !b) return false;
  if (a.ended !== b.ended || a.finished !== b.finished) return true;
  const touchesPoints = (accepted as MatchEvent[]).some(
    (e) => e.type === "PointAnnotated" || e.type === "PointVoided",
  );
  return touchesPoints && b.ended !== "";
}

/** Creates or upgrades the pg-boss schema and the queue: the migrate step only (S6 D6). */
export async function migrateJobs(connectionString: string): Promise<void> {
  const boss = new PgBoss({
    connectionString,
    schema: BOSS_SCHEMA,
    migrate: true,
    supervise: false,
    schedule: false,
    max: 1,
  });
  await boss.start();
  try {
    if (!(await boss.getQueue(SUMMARIES_QUEUE))) {
      // One waiting job per match at a time, plus one running (S6 D7).
      await boss.createQueue(SUMMARIES_QUEUE, { policy: "stately", ...RETRY });
    }
  } finally {
    await boss.stop();
  }
}

export interface Jobs {
  /** Enqueues inside the caller's transaction (ADR-021). */
  enqueueSummaries(exec: SqlExecutor, matchId: string): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** Builds and stores every summary of a match from its log. Idempotent (S6 §6). */
export async function computeSummaries(db: Db, matchId: string): Promise<void> {
  const log = await matchLog(db, matchId);
  if (!log) return;
  const events = log.events.map((e) => e.payload as MatchEvent);
  const times = Object.fromEntries(log.events.map((e) => [(e.payload as MatchEvent).id, e.at]));
  const report = matchReport(log.format, events, times);
  const ended = new Set(endedSets(log.format, events));
  const rows: SummaryRow[] = report.sets
    .filter((s: Summary) => s.setIndex !== null && ended.has(s.setIndex))
    .map((s) => ({ scope: "set", setIndex: s.setIndex, data: s }));
  if (report.match.ended) rows.push({ scope: "match", setIndex: null, data: report.match });
  await replaceSummaries(db, matchId, log.lastSeq, rows);
}

export function createJobs(
  connectionString: string,
  db: Db,
  log: Logger,
  options: { work?: boolean; pollingIntervalSeconds?: number } = {},
): Jobs {
  // Instances never change the schema: the migrate step does (S6 D6).
  const boss = new PgBoss({
    connectionString,
    schema: BOSS_SCHEMA,
    migrate: false,
    schedule: false,
    max: 4,
    application_name: "padel-jobs",
  });
  boss.on("error", (e) => log("error", "pg-boss error", { err: e.message }));
  const observe = async (r: { observe(n: number, a: Record<string, string>): void }) => {
    const q = await boss.getQueue(SUMMARIES_QUEUE).catch(() => null);
    if (q) r.observe(q.queuedCount, { queue: SUMMARIES_QUEUE });
  };
  return {
    async enqueueSummaries(exec, matchId) {
      await boss.send(SUMMARIES_QUEUE, { matchId }, { singletonKey: matchId, db: exec, ...RETRY });
    },
    async start() {
      await boss.start();
      depth.addCallback(observe);
      if (options.work === false) return;
      await boss.work<{ matchId: string }>(
        SUMMARIES_QUEUE,
        { pollingIntervalSeconds: options.pollingIntervalSeconds ?? 2 },
        async ([job]) => {
          if (!job) return;
          const started = performance.now();
          try {
            await computeSummaries(db, job.data.matchId);
          } catch (e) {
            failures.add(1, { queue: SUMMARIES_QUEUE });
            // The match id only: no personal data in logs (S4 §3.1).
            log("error", "job failed", { queue: SUMMARIES_QUEUE, matchId: job.data.matchId });
            throw e;
          } finally {
            duration.record((performance.now() - started) / 1000, { queue: SUMMARIES_QUEUE });
          }
        },
      );
    },
    async stop() {
      depth.removeCallback(observe);
      await boss.stop({ graceful: true, timeout: 10_000 });
    },
  };
}
