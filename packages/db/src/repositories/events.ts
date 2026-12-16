// The append-only match event log (ADR-001) and its idempotent batch push (ADR-004; S3 §3).
import type { MatchFormat } from "@padel-coach-mgmt/scoring-engine";
import { and, asc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { matchEvents, matches, matchScorerLease } from "../schema/app.ts";
import { canonicalJson } from "./canonical.ts";
import { isoTimestamp } from "./iso.ts";
import { type Lease, touched } from "./matches.ts";
import { type SqlExecutor, sqlExecutor } from "./summaries.ts";

export interface IncomingEvent {
  readonly eventId: string;
  readonly clientSeq: number;
  readonly type: string;
  readonly payload: unknown;
  readonly clientCreatedAt: string;
}

/** Checks new events against the stored log; returns how many are valid, and why the next isn't. */
export type ValidateEvents = (
  format: MatchFormat,
  stored: readonly unknown[],
  incoming: readonly unknown[],
) => { readonly valid: number; readonly error?: { code: string; message: string } };

export type EventResult =
  | { readonly eventId: string; readonly status: "accepted"; readonly seq: number }
  | {
      readonly eventId: string;
      readonly status: "rejected";
      readonly code: string;
      readonly message: string;
    };

export type PushOutcome =
  | { readonly kind: "match_not_found" }
  | { readonly kind: "lease_lost" | "stale_epoch"; readonly lease: Lease }
  | { readonly kind: "out_of_order"; readonly expectedClientSeq: number }
  | { readonly kind: "done"; readonly results: readonly EventResult[] };

export interface PushInput {
  readonly ownerId: string;
  readonly matchId: string;
  readonly deviceId: string;
  readonly leaseEpoch: number;
  readonly events: readonly IncomingEvent[];
  readonly validate: ValidateEvents;
  /**
   * Runs inside the transaction after new events are stored, with the match's format, the log
   * before and the accepted payloads, and an executor on the transaction: where jobs that the
   * events trigger are enqueued (ADR-021, S6 §2). Throwing rolls the batch back.
   */
  readonly afterAccept?: (args: {
    readonly format: MatchFormat;
    readonly before: readonly unknown[];
    readonly accepted: readonly unknown[];
    readonly exec: SqlExecutor;
  }) => Promise<void>;
}

const PRECEDING = {
  code: "PRECEDING_EVENT_REJECTED",
  message: "An earlier event in this batch was rejected",
};

/**
 * Appends a batch in one transaction, serialised per match by a row lock. Events already stored
 * are acknowledged again; new ones must continue the device's sequence without gaps. Events are
 * accepted up to the first invalid one; nothing after it is applied (S3 §3).
 */
export async function pushEvents(db: Db, input: PushInput): Promise<PushOutcome> {
  return db.transaction(async (tx) => {
    const [match] = await tx
      .select({ ownerId: matches.ownerId, format: matches.format })
      .from(matches)
      .where(eq(matches.id, input.matchId))
      .for("update");
    if (!match || match.ownerId !== input.ownerId) return { kind: "match_not_found" };

    const [leaseRow] = await tx
      .select()
      .from(matchScorerLease)
      .where(eq(matchScorerLease.matchId, input.matchId));
    if (!leaseRow) throw new Error(`match ${input.matchId} has no lease`);
    const lease = { deviceId: leaseRow.deviceId, epoch: leaseRow.epoch };
    if (lease.deviceId !== input.deviceId) return { kind: "lease_lost", lease };
    if (lease.epoch !== input.leaseEpoch) return { kind: "stale_epoch", lease };

    const stored = await tx
      .select({
        seq: matchEvents.seq,
        clientSeq: matchEvents.clientSeq,
        eventId: matchEvents.eventId,
        payload: matchEvents.payload,
      })
      .from(matchEvents)
      .where(eq(matchEvents.matchId, input.matchId))
      .orderBy(asc(matchEvents.seq));
    const byId = new Map(stored.map((e) => [e.eventId, e]));
    const lastClientSeq = stored.reduce((max, e) => Math.max(max, e.clientSeq), 0);
    const lastSeq = stored.at(-1)?.seq ?? 0;

    const elsewhere = new Set(
      (
        await tx
          .select({ eventId: matchEvents.eventId })
          .from(matchEvents)
          .where(
            and(
              inArray(
                matchEvents.eventId,
                input.events.map((e) => e.eventId),
              ),
              ne(matchEvents.matchId, input.matchId),
            ),
          )
      ).map((r) => r.eventId),
    );

    // Pass 1: classify each event in device order. Stored events sort before new ones.
    type Step =
      | { kind: "duplicate"; seq: number }
      | { kind: "reject"; code: string; message: string }
      | { kind: "fresh"; index: number };
    const sorted = [...input.events].sort((a, b) => a.clientSeq - b.clientSeq);
    const steps: Step[] = [];
    const fresh: IncomingEvent[] = [];
    let expected = lastClientSeq + 1;
    for (const e of sorted) {
      const known = byId.get(e.eventId);
      if (known) {
        const same =
          known.clientSeq === e.clientSeq &&
          canonicalJson(known.payload) === canonicalJson(e.payload);
        steps.push(
          same
            ? { kind: "duplicate", seq: known.seq }
            : {
                kind: "reject",
                code: "EVENT_ID_CONFLICT",
                message: "This event id is stored with a different payload",
              },
        );
      } else if (elsewhere.has(e.eventId)) {
        steps.push({
          kind: "reject",
          code: "EVENT_ID_CONFLICT",
          message: "This event id belongs to another match",
        });
      } else if (e.clientSeq < expected) {
        steps.push({
          kind: "reject",
          code: "SEQ_CONFLICT",
          message: "The server already has a different event at this position",
        });
      } else if (e.clientSeq > expected) {
        return { kind: "out_of_order", expectedClientSeq: expected };
      } else {
        steps.push({ kind: "fresh", index: fresh.length });
        fresh.push(e);
        expected++;
      }
    }

    // Pass 2: the engine checks the new events; resolve every result, stopping at the first rejection.
    const check = fresh.length
      ? input.validate(
          match.format,
          stored.map((e) => e.payload),
          fresh.map((e) => e.payload),
        )
      : { valid: 0 };
    const accepted: IncomingEvent[] = [];
    const results: EventResult[] = [];
    let halted = false;
    sorted.forEach((e, i) => {
      const step = steps[i];
      if (!step || halted) {
        results.push({ eventId: e.eventId, status: "rejected", ...PRECEDING });
      } else if (step.kind === "duplicate") {
        results.push({ eventId: e.eventId, status: "accepted", seq: step.seq });
      } else if (step.kind === "reject") {
        results.push({
          eventId: e.eventId,
          status: "rejected",
          code: step.code,
          message: step.message,
        });
        halted = true;
      } else if (step.index < check.valid) {
        accepted.push(e);
        results.push({ eventId: e.eventId, status: "accepted", seq: lastSeq + accepted.length });
      } else {
        const error = check.error ?? {
          code: "INVALID_EVENT",
          message: "Rejected by the scoring engine",
        };
        results.push({ eventId: e.eventId, status: "rejected", ...error });
        halted = true;
      }
    });

    if (accepted.length > 0) {
      await tx.insert(matchEvents).values(
        accepted.map((e, i) => ({
          matchId: input.matchId,
          seq: lastSeq + 1 + i,
          eventId: e.eventId,
          clientSeq: e.clientSeq,
          deviceId: input.deviceId,
          leaseEpoch: input.leaseEpoch,
          type: e.type,
          payload: e.payload,
          clientCreatedAt: e.clientCreatedAt,
        })),
      );
      const last = lastSeq + accepted.length;
      // Other devices see the match change in their next pull (S3b).
      await tx.update(matches).set({ changeXid: touched }).where(eq(matches.id, input.matchId));
      // A signal only (ADR-007): S5's SSE reads the events back from the table.
      await tx.execute(
        sql`select pg_notify('match_events', ${JSON.stringify({ matchId: input.matchId, seq: last })})`,
      );
      await input.afterAccept?.({
        format: match.format,
        before: stored.map((e) => e.payload),
        accepted: accepted.map((e) => e.payload),
        exec: sqlExecutor(tx),
      });
    }
    return { kind: "done", results };
  });
}

/** A page of a match's stored log after `afterSeq`, in server order; null if no such match. */
export async function listEvents(
  db: Db,
  ownerId: string,
  matchId: string,
  afterSeq = 0,
  limit = 1000,
) {
  const [match] = await db
    .select({ ownerId: matches.ownerId })
    .from(matches)
    .where(eq(matches.id, matchId));
  if (!match || match.ownerId !== ownerId) return null;
  return db
    .select({
      seq: matchEvents.seq,
      eventId: matchEvents.eventId,
      deviceId: matchEvents.deviceId,
      payload: matchEvents.payload,
      createdAt: isoTimestamp(matchEvents.clientCreatedAt),
    })
    .from(matchEvents)
    .where(and(eq(matchEvents.matchId, matchId), gt(matchEvents.seq, afterSeq)))
    .orderBy(asc(matchEvents.seq))
    .limit(limit);
}
