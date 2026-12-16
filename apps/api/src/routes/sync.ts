// Sync routes (ADR-004; S3 §2–3): uploads of players and matches, and the idempotent event push.
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { metrics } from "@opentelemetry/api";
import {
  ApiError,
  DEVICE_ID_HEADER,
  EventsPage,
  LeaseResponse,
  MatchesPage,
  MatchSaved,
  MatchUpload,
  PlayerSaved,
  PlayersPage,
  PlayerUpload,
  type PulledMatch,
  PushRequest,
  PushResponse,
  SummariesResponse,
  TournamentSaved,
  TournamentsPage,
  TournamentUpload,
} from "@padel-coach-mgmt/contracts";
import {
  type Db,
  getLease,
  listEvents,
  listSummaries,
  matchesChangedSince,
  playersChangedSince,
  pushEvents,
  saveMatch,
  savePlayer,
  saveTournament,
  takeOver,
  tournamentsChangedSince,
} from "@padel-coach-mgmt/db";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { Auth } from "../auth.ts";
import { validateWithEngine } from "../engine-check.ts";
import type { Env } from "../env.ts";
import { type Jobs, summariesAffected } from "../jobs/summaries.ts";

type Vars = { Variables: { ownerId: string; deviceId: string } };

const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409, body: ApiError) =>
  c.json(body, status);

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  content: { "application/json": { schema } },
  description,
});
const errors = {
  400: json(ApiError, "Invalid request, or the X-Device-Id header is missing"),
  401: json(ApiError, "Not signed in"),
  403: json(ApiError, "Signed in, but not the owner (S3 D9)"),
  404: json(ApiError, "No such match for this account"),
  409: json(ApiError, "Lease lost, stale epoch, or events out of order"),
};
const Params = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .openapi({ param: { name: "id", in: "path" } }),
});
const security = [{ cookieAuth: [] }];

const putPlayer = createRoute({
  method: "put",
  path: "/players/{id}",
  tags: ["sync"],
  security,
  request: { params: Params, body: { content: { "application/json": { schema: PlayerUpload } } } },
  responses: { 200: json(PlayerSaved, "Applied, or the server's copy is as new"), ...errors },
});

const putMatch = createRoute({
  method: "put",
  path: "/matches/{id}",
  tags: ["sync"],
  security,
  request: { params: Params, body: { content: { "application/json": { schema: MatchUpload } } } },
  responses: {
    200: json(
      MatchSaved,
      "Created (the sending device gets the lease, ADR-024), updated, or stale",
    ),
    ...errors,
  },
});

const postEvents = createRoute({
  method: "post",
  path: "/matches/{id}/events",
  tags: ["sync"],
  security,
  request: { params: Params, body: { content: { "application/json": { schema: PushRequest } } } },
  responses: { 200: json(PushResponse, "One acknowledgement per event"), ...errors },
});

// ---------- pull and takeover (S3b) ----------

const PageQuery = z.object({
  after: z
    .string()
    .max(200)
    .optional()
    .openapi({ param: { name: "after", in: "query" } }),
});

const getPlayers = createRoute({
  method: "get",
  path: "/players",
  tags: ["pull"],
  security,
  request: { query: PageQuery },
  responses: { 200: json(PlayersPage, "Players changed since the cursor"), ...errors },
});

const getMatches = createRoute({
  method: "get",
  path: "/matches",
  tags: ["pull"],
  security,
  request: { query: PageQuery },
  responses: {
    200: json(MatchesPage, "Matches changed since the cursor, with lease and last seq"),
    ...errors,
  },
});

// ---------- tournaments (S8a): one document each, last write wins (S8 B2) ----------

const putTournament = createRoute({
  method: "put",
  path: "/tournaments/{id}",
  tags: ["sync"],
  security,
  request: {
    params: Params,
    body: { content: { "application/json": { schema: TournamentUpload } } },
  },
  responses: { 200: json(TournamentSaved, "Applied, or the server's copy is as new"), ...errors },
});

const getTournaments = createRoute({
  method: "get",
  path: "/tournaments",
  tags: ["pull"],
  security,
  request: { query: PageQuery },
  responses: { 200: json(TournamentsPage, "Tournaments changed since the cursor"), ...errors },
});

/** Events per page when pulling a match's log. */
export const EVENTS_PAGE = 1000;

const getEvents = createRoute({
  method: "get",
  path: "/matches/{id}/events",
  tags: ["pull"],
  security,
  request: {
    params: Params,
    query: z.object({
      afterSeq: z.coerce
        .number()
        .int()
        .min(0)
        .default(0)
        .openapi({ param: { name: "afterSeq", in: "query" } }),
    }),
  },
  responses: {
    200: json(EventsPage, "The match's events after afterSeq, in server order"),
    ...errors,
  },
});

const getSummaries = createRoute({
  method: "get",
  path: "/matches/{id}/summaries",
  tags: ["pull"],
  security,
  request: { params: Params },
  responses: {
    200: json(SummariesResponse, "The match's stored set and match summaries (S6 §3)"),
    ...errors,
  },
});

const getLeaseRoute = createRoute({
  method: "get",
  path: "/matches/{id}/lease",
  tags: ["lease"],
  security,
  request: { params: Params },
  responses: { 200: json(LeaseResponse, "Who scores the match now"), ...errors },
});

const postTakeover = createRoute({
  method: "post",
  path: "/matches/{id}/lease/takeover",
  tags: ["lease"],
  security,
  request: { params: Params },
  responses: {
    200: json(LeaseResponse, "This device now scores the match (ADR-004); the epoch went up"),
    ...errors,
  },
});

export function syncRoutes(deps: { db: Db; auth: Auth; env: Env; jobs?: Jobs }) {
  // ADR-010 sync metrics (S4 §3.5). Created here, after telemetry has started.
  const meter = metrics.getMeter("padel-api/sync");
  const batchSize = meter.createHistogram("padel.sync.batch.events", {
    description: "Events per uploaded batch",
    unit: "{event}",
    advice: { explicitBucketBoundaries: [1, 2, 5, 10, 20, 50, 100, 200] },
  });
  const ingested = meter.createCounter("padel.sync.events", {
    description: "Uploaded events, by outcome (accepted or rejected)",
    unit: "{event}",
  });

  const app = new OpenAPIHono<Vars>({
    defaultHook: (result, c) => {
      if (!result.success)
        return fail(c, 400, { code: "INVALID_REQUEST", message: "Invalid request" });
    },
  });

  app.use(
    "*",
    createMiddleware<Vars>(async (c, next) => {
      const session = await deps.auth.api.getSession({ headers: c.req.raw.headers });
      if (!session) return fail(c, 401, { code: "UNAUTHENTICATED", message: "Sign in to sync" });
      if (session.user.email !== deps.env.OWNER_EMAIL) {
        return fail(c, 403, { code: "FORBIDDEN", message: "Only the owner can sync" });
      }
      const deviceId = c.req.header(DEVICE_ID_HEADER);
      if (!deviceId || deviceId.length > 64) {
        return fail(c, 400, { code: "DEVICE_ID_REQUIRED", message: "X-Device-Id is required" });
      }
      c.set("ownerId", session.user.id);
      c.set("deviceId", deviceId);
      await next();
    }),
  );

  app.openapi(putPlayer, async (c) => {
    const { id } = c.req.valid("param");
    const r = await savePlayer(deps.db, c.var.ownerId, { id, ...c.req.valid("json") });
    if (r === "forbidden") return fail(c, 403, { code: "FORBIDDEN", message: "Not your player" });
    return c.json({ result: r }, 200);
  });

  app.openapi(putMatch, async (c) => {
    const { id } = c.req.valid("param");
    const m = c.req.valid("json");
    const r = await saveMatch(deps.db, c.var.ownerId, c.var.deviceId, {
      id,
      format: m.format,
      players: [m.pairA[0], m.pairA[1], m.pairB[0], m.pairB[1]],
      context: m.context,
      venue: m.venue ?? null,
      court: m.court ?? null,
      scheduledAt: m.scheduledAt ?? null,
      captureLevel: m.captureLevel ?? "L1",
      tournamentId: m.tournamentId ?? null,
      fixtureId: m.fixtureId ?? null,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      deletedAt: m.deletedAt ?? null,
    });
    switch (r.kind) {
      case "not_found":
        return fail(c, 404, { code: "MATCH_NOT_FOUND", message: "No such match" });
      case "unknown_players":
        return fail(c, 400, {
          code: "UNKNOWN_PLAYERS",
          message: "Upload the match's players first",
        });
      case "lease_lost":
        return fail(c, 409, {
          code: "LEASE_LOST",
          message: "Another device scores this match",
          lease: r.lease,
        });
      default:
        return c.json({ result: r.kind, lease: r.lease }, 200);
    }
  });

  app.openapi(postEvents, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const r = await pushEvents(deps.db, {
      ownerId: c.var.ownerId,
      matchId: id,
      deviceId: c.var.deviceId,
      leaseEpoch: body.leaseEpoch,
      events: body.events.map((e) => ({
        eventId: e.event.id,
        clientSeq: e.clientSeq,
        type: e.event.type,
        payload: e.event,
        clientCreatedAt: e.createdAt,
      })),
      validate: validateWithEngine,
      // Same transaction as the events (ADR-021): no job without them, none lost with them.
      afterAccept: async ({ format, before, accepted, exec }) => {
        if (deps.jobs && summariesAffected(format, before, accepted)) {
          await deps.jobs.enqueueSummaries(exec, id);
        }
      },
    });
    switch (r.kind) {
      case "match_not_found":
        return fail(c, 404, { code: "MATCH_NOT_FOUND", message: "Upload the match first" });
      case "lease_lost":
        return fail(c, 409, {
          code: "LEASE_LOST",
          message: "Another device scores this match",
          lease: r.lease,
        });
      case "stale_epoch":
        return fail(c, 409, {
          code: "STALE_EPOCH",
          message: "The lease has moved on",
          lease: r.lease,
        });
      case "out_of_order":
        return fail(c, 409, {
          code: "OUT_OF_ORDER",
          message: "Resend from the expected position",
          expectedClientSeq: r.expectedClientSeq,
        });
      default: {
        batchSize.record(body.events.length);
        const byStatus = new Map<string, number>();
        for (const e of r.results) byStatus.set(e.status, (byStatus.get(e.status) ?? 0) + 1);
        for (const [status, n] of byStatus) ingested.add(n, { status });
        return c.json({ results: [...r.results] }, 200);
      }
    }
  });

  app.openapi(getSummaries, async (c) => {
    const items = await listSummaries(deps.db, c.var.ownerId, c.req.valid("param").id);
    if (!items) return fail(c, 404, { code: "MATCH_NOT_FOUND", message: "No such match" });
    return c.json({ items: items as SummariesResponse["items"] }, 200);
  });

  app.openapi(getPlayers, async (c) => {
    const page = await playersChangedSince(
      deps.db,
      c.var.ownerId,
      c.req.valid("query").after ?? null,
    );
    return c.json({ items: [...page.items], cursor: page.cursor, more: page.more }, 200);
  });

  app.openapi(getMatches, async (c) => {
    const page = await matchesChangedSince(
      deps.db,
      c.var.ownerId,
      c.req.valid("query").after ?? null,
    );
    const items = page.items.map(({ players, venue, court, scheduledAt, ...m }) => ({
      ...m,
      // Stored formats and contexts passed the upload schema, so they still match it.
      format: m.format as PulledMatch["format"],
      context: m.context as PulledMatch["context"],
      captureLevel: m.captureLevel as PulledMatch["captureLevel"],
      pairA: [players[0], players[1]] as [string, string],
      pairB: [players[2], players[3]] as [string, string],
      venue,
      court,
      scheduledAt,
    }));
    return c.json({ items, cursor: page.cursor, more: page.more }, 200);
  });

  app.openapi(putTournament, async (c) => {
    const { id } = c.req.valid("param");
    const t = c.req.valid("json");
    const r = await saveTournament(deps.db, c.var.ownerId, { id, ...t });
    if (r === "forbidden") {
      return fail(c, 403, { code: "FORBIDDEN", message: "Not your tournament" });
    }
    return c.json({ result: r }, 200);
  });

  app.openapi(getTournaments, async (c) => {
    const page = await tournamentsChangedSince(
      deps.db,
      c.var.ownerId,
      c.req.valid("query").after ?? null,
    );
    // Stored documents passed the upload schema, so they still match it.
    const items = page.items as unknown as TournamentsPage["items"];
    return c.json({ items: [...items], cursor: page.cursor, more: page.more }, 200);
  });

  app.openapi(getEvents, async (c) => {
    const { id } = c.req.valid("param");
    const rows = await listEvents(
      deps.db,
      c.var.ownerId,
      id,
      c.req.valid("query").afterSeq,
      EVENTS_PAGE + 1,
    );
    if (!rows) return fail(c, 404, { code: "MATCH_NOT_FOUND", message: "No such match" });
    const events = rows.slice(0, EVENTS_PAGE).map((r) => ({
      seq: r.seq,
      deviceId: r.deviceId,
      createdAt: r.createdAt,
      event: r.payload as { id: string; type: string },
    }));
    return c.json({ events, more: rows.length > EVENTS_PAGE }, 200);
  });

  app.openapi(getLeaseRoute, async (c) => {
    const r = await getLease(deps.db, c.var.ownerId, c.req.valid("param").id);
    if (r.kind === "not_found")
      return fail(c, 404, { code: "MATCH_NOT_FOUND", message: "No such match" });
    return c.json({ lease: r.lease }, 200);
  });

  app.openapi(postTakeover, async (c) => {
    const r = await takeOver(deps.db, c.var.ownerId, c.req.valid("param").id, c.var.deviceId);
    if (r.kind === "not_found")
      return fail(c, 404, { code: "MATCH_NOT_FOUND", message: "No such match" });
    return c.json({ lease: r.lease }, 200);
  });

  return app;
}
