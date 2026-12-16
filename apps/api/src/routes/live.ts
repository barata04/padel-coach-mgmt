// Live broadcast routes (S5 §2, ADR-026, ADR-007): share links, the public snapshot and stream,
// and the owner's stream with lease notices. Public responses are never indexed (S5 D10).
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { ApiErrorCode } from "@padel-coach-mgmt/contracts";
import { ApiError, LiveSnapshot, ShareRequest, ShareState } from "@padel-coach-mgmt/contracts";
import {
  type Db,
  findOwnedMatch,
  findSharedMatch,
  getShare,
  type StreamMatch,
  setShare,
} from "@padel-coach-mgmt/db";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { streamSSE } from "hono/streaming";
import type { Auth } from "../auth.ts";
import type { Env } from "../env.ts";
import type { LiveHub } from "../live/hub.ts";
import {
  currentSnapshot,
  runStream,
  type StreamKind,
  type StreamSettings,
} from "../live/stream.ts";

export interface LiveDeps {
  readonly db: Db;
  readonly auth: Auth;
  readonly env: Env;
  readonly live: LiveHub;
  readonly streamSettings: StreamSettings;
}

type Vars = { Variables: { ownerId: string } };

const err = (code: ApiErrorCode, message: string) => ({ code, message });

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  content: { "application/json": { schema } },
  description,
});
const ShareIdParam = z.object({
  shareId: z
    .string()
    .min(8)
    .max(64)
    .openapi({ param: { name: "shareId", in: "path" } }),
});
const MatchParam = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .openapi({ param: { name: "id", in: "path" } }),
});
const security = [{ cookieAuth: [] }];
const NOINDEX = "noindex, nofollow";

const getSnapshot = createRoute({
  method: "get",
  path: "/live/{shareId}",
  tags: ["live"],
  request: { params: ShareIdParam },
  responses: {
    200: json(LiveSnapshot, "The match's current score (public, S5 §2)"),
    404: json(ApiError, "No such share link, or it was turned off"),
  },
});
const getShareRoute = createRoute({
  method: "get",
  path: "/matches/{id}/share",
  tags: ["live"],
  security,
  request: { params: MatchParam },
  responses: {
    200: json(ShareState, "The match's share id, or null when not shared"),
    401: json(ApiError, "Not signed in"),
    403: json(ApiError, "Not the owner"),
    404: json(ApiError, "No such match"),
  },
});
const putShareRoute = createRoute({
  method: "put",
  path: "/matches/{id}/share",
  tags: ["live"],
  security,
  request: {
    params: MatchParam,
    body: { content: { "application/json": { schema: ShareRequest } }, required: true },
  },
  responses: {
    200: json(ShareState, "Sharing on (a share id) or off (null); links stop working at once"),
    400: json(ApiError, "Invalid request"),
    401: json(ApiError, "Not signed in"),
    403: json(ApiError, "Not the owner"),
    404: json(ApiError, "No such match"),
  },
});

/**
 * The client's address, for the per-client limit only: in memory, never logged (S5 D7). With
 * x-forwarded-for, the last entry is the one the load balancer added; earlier ones are the
 * client's own claims.
 */
export function clientKey(header: string | undefined, name: Env["CLIENT_IP_HEADER"]): string {
  const value = name === "x-forwarded-for" ? header?.split(",").at(-1) : header;
  return value?.trim() || "direct";
}

function lastEventId(c: Context): number | null {
  const raw = c.req.header("last-event-id") ?? c.req.query("after");
  if (raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export function liveRoutes(deps: LiveDeps) {
  const app = new OpenAPIHono<Vars>({
    defaultHook: (result, c) => {
      if (!result.success) return c.json(err("INVALID_REQUEST", "Invalid request"), 400);
    },
  });

  const owner = createMiddleware<Vars>(async (c, next) => {
    const session = await deps.auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json(err("UNAUTHENTICATED", "Sign in"), 401);
    if (session.user.email !== deps.env.OWNER_EMAIL) {
      return c.json(err("FORBIDDEN", "Only the owner can do this"), 403);
    }
    c.set("ownerId", session.user.id);
    await next();
  });

  const openStream = (c: Context, match: StreamMatch, kind: StreamKind, shareId?: string) => {
    const header = deps.env.CLIENT_IP_HEADER;
    const release = deps.live.admit(clientKey(c.req.header(header), header));
    if (!release) {
      c.header("Retry-After", "10");
      return c.json(err("BUSY", "Too many live connections; retry shortly"), 503);
    }
    const after = lastEventId(c);
    const res = streamSSE(c, async (stream) => {
      try {
        await runStream(
          stream,
          { db: deps.db, hub: deps.live, settings: deps.streamSettings },
          { match, kind, after, ...(shareId ? { shareId } : {}) },
        );
      } finally {
        release();
      }
    });
    res.headers.set("Cache-Control", "no-cache, no-transform");
    res.headers.set("X-Accel-Buffering", "no");
    if (kind === "public") res.headers.set("X-Robots-Tag", NOINDEX);
    return res;
  };

  // Public: anyone with the link (ADR-026).
  app.openapi(getSnapshot, async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("X-Robots-Tag", NOINDEX);
    const match = await findSharedMatch(deps.db, c.req.valid("param").shareId);
    if (!match) return c.json(err("NOT_FOUND", "This link isn't live"), 404);
    return c.json(await currentSnapshot(deps.db, match, deps.streamSettings.pageSize), 200);
  });

  app.get("/live/:shareId/stream", async (c) => {
    const shareId = c.req.param("shareId");
    const match = shareId.length <= 64 ? await findSharedMatch(deps.db, shareId) : null;
    if (!match) {
      c.header("X-Robots-Tag", NOINDEX);
      return c.json(err("NOT_FOUND", "This link isn't live"), 404);
    }
    return openStream(c, match, "public", shareId);
  });

  // The owner's (S5 D6): any of their matches, plus lease notices.
  app.use("/matches/:id/share", owner);
  app.use("/matches/:id/stream", owner);

  app.openapi(getShareRoute, async (c) => {
    const r = await getShare(deps.db, c.var.ownerId, c.req.valid("param").id);
    if (r.kind === "not_found") return c.json(err("MATCH_NOT_FOUND", "No such match"), 404);
    return c.json({ shareId: r.shareId }, 200);
  });

  app.openapi(putShareRoute, async (c) => {
    const r = await setShare(
      deps.db,
      c.var.ownerId,
      c.req.valid("param").id,
      c.req.valid("json").enabled,
    );
    if (r.kind === "not_found") return c.json(err("MATCH_NOT_FOUND", "No such match"), 404);
    return c.json({ shareId: r.shareId }, 200);
  });

  app.get("/matches/:id/stream", async (c) => {
    const match = await findOwnedMatch(deps.db, c.var.ownerId, c.req.param("id"));
    if (!match) return c.json(err("MATCH_NOT_FOUND", "No such match"), 404);
    return openStream(c, match, "owner");
  });

  return app;
}
