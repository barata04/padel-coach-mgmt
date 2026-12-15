// Sync routes (ADR-004; S3 §2–3): uploads of players and matches, and the idempotent event push.
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  ApiError,
  DEVICE_ID_HEADER,
  MatchSaved,
  MatchUpload,
  PlayerSaved,
  PlayerUpload,
  PushRequest,
  PushResponse,
} from "@padel-coach-mgmt/contracts";
import { type Db, pushEvents, saveMatch, savePlayer } from "@padel-coach-mgmt/db";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { Auth } from "../auth.ts";
import { validateWithEngine } from "../engine-check.ts";
import type { Env } from "../env.ts";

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

export function syncRoutes(deps: { db: Db; auth: Auth; env: Env }) {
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
      default:
        return c.json({ results: [...r.results] }, 200);
    }
  });

  return app;
}
