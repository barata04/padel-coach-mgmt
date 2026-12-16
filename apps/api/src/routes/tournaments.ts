// Tournament sharing and the public tournament page (S8 D9, ADR-026, ADR-007): the owner turns
// the link on or off; anyone with it reads the draw, standings and scores, and a stream that
// sends the whole view again (debounced) whenever the tournament or one of its matches changes.
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  ApiError,
  type ApiErrorCode,
  PublicTournament,
  ShareRequest,
  TournamentShareState,
} from "@padel-coach-mgmt/contracts";
import {
  type Db,
  findSharedTournament,
  getTournamentShare,
  setTournamentShare,
} from "@padel-coach-mgmt/db";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { streamSSE } from "hono/streaming";
import type { Auth } from "../auth.ts";
import type { Env } from "../env.ts";
import { type LiveHub, tournamentKey } from "../live/hub.ts";
import { publicTournament } from "../tournaments/view.ts";

export interface TournamentStreamSettings {
  readonly heartbeatMs: number;
  /** Changes closer together than this are sent as one view. */
  readonly debounceMs: number;
}
export const DEFAULT_TOURNAMENT_STREAM: TournamentStreamSettings = {
  heartbeatMs: 20_000,
  debounceMs: 1_000,
};

export interface TournamentDeps {
  readonly db: Db;
  readonly auth: Auth;
  readonly env: Env;
  readonly live: LiveHub;
  readonly clientKey: (c: Context) => string;
  readonly settings?: TournamentStreamSettings;
}

type Vars = { Variables: { ownerId: string } };
const err = (code: ApiErrorCode, message: string) => ({ code, message });
const json = <T extends z.ZodType>(schema: T, description: string) => ({
  content: { "application/json": { schema } },
  description,
});
const NOINDEX = "noindex, nofollow";
const ShareIdParam = z.object({
  shareId: z
    .string()
    .min(8)
    .max(64)
    .openapi({ param: { name: "shareId", in: "path" } }),
});
const IdParam = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .openapi({ param: { name: "id", in: "path" } }),
});
const ownerErrors = {
  401: json(ApiError, "Not signed in"),
  403: json(ApiError, "Not the owner"),
  404: json(ApiError, "No such tournament"),
};

const getPublic = createRoute({
  method: "get",
  path: "/t/{shareId}",
  tags: ["live"],
  request: { params: ShareIdParam },
  responses: {
    200: json(PublicTournament, "The tournament's draw, standings and scores (public, S8 D9)"),
    404: json(ApiError, "No such share link, or it was turned off"),
  },
});
const getShareRoute = createRoute({
  method: "get",
  path: "/tournaments/{id}/share",
  tags: ["live"],
  security: [{ cookieAuth: [] }],
  request: { params: IdParam },
  responses: { 200: json(TournamentShareState, "The share id, or null"), ...ownerErrors },
});
const putShareRoute = createRoute({
  method: "put",
  path: "/tournaments/{id}/share",
  tags: ["live"],
  security: [{ cookieAuth: [] }],
  request: {
    params: IdParam,
    body: { content: { "application/json": { schema: ShareRequest } }, required: true },
  },
  responses: {
    200: json(TournamentShareState, "On (its matches are shared too) or off"),
    400: json(ApiError, "Invalid request"),
    ...ownerErrors,
  },
});

export function tournamentRoutes(deps: TournamentDeps) {
  const settings = deps.settings ?? DEFAULT_TOURNAMENT_STREAM;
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
  app.use("/tournaments/:id/share", owner);

  app.openapi(getShareRoute, async (c) => {
    const r = await getTournamentShare(deps.db, c.var.ownerId, c.req.valid("param").id);
    if (r.kind === "not_found") return c.json(err("NOT_FOUND", "No such tournament"), 404);
    return c.json({ shareId: r.shareId }, 200);
  });

  app.openapi(putShareRoute, async (c) => {
    const { id } = c.req.valid("param");
    const r = await setTournamentShare(deps.db, c.var.ownerId, id, c.req.valid("json").enabled);
    if (r.kind === "not_found") return c.json(err("NOT_FOUND", "No such tournament"), 404);
    return c.json({ shareId: r.shareId }, 200);
  });

  app.openapi(getPublic, async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("X-Robots-Tag", NOINDEX);
    const t = await findSharedTournament(deps.db, c.req.valid("param").shareId);
    if (!t) return c.json(err("NOT_FOUND", "This link isn't live"), 404);
    return c.json(publicTournament(t), 200);
  });

  app.get("/t/:shareId/stream", async (c) => {
    const shareId = c.req.param("shareId");
    const first = shareId.length <= 64 ? await findSharedTournament(deps.db, shareId) : null;
    if (!first) {
      c.header("X-Robots-Tag", NOINDEX);
      return c.json(err("NOT_FOUND", "This link isn't live"), 404);
    }
    const release = deps.live.admit(deps.clientKey(c));
    if (!release) {
      c.header("Retry-After", "10");
      return c.json(err("BUSY", "Too many live connections; retry shortly"), 503);
    }
    const res = streamSSE(c, async (stream) => {
      let wake: () => void = () => {};
      let dirty = false;
      let ended = false;
      const signal = () => {
        dirty = true;
        wake();
      };
      // The tournament itself, plus each of its matches; re-subscribed as matches are added.
      const subs = new Map<string, () => void>();
      const follow = (matchIds: readonly string[]) => {
        for (const id of matchIds) if (!subs.has(id)) subs.set(id, deps.live.subscribe(id, signal));
      };
      subs.set(tournamentKey(first.id), deps.live.subscribe(tournamentKey(first.id), signal));
      follow(first.matches.map((m) => m.matchId));
      const end = () => {
        ended = true;
        wake();
      };
      const unregister = deps.live.onClose(end);
      stream.onAbort(end);
      try {
        await stream.writeSSE({
          event: "tournament",
          data: JSON.stringify(publicTournament(first)),
        });
        while (!ended) {
          await new Promise<void>((resolve) => {
            wake = resolve;
            setTimeout(resolve, dirty ? settings.debounceMs : settings.heartbeatMs);
          });
          if (ended) break;
          if (!dirty) {
            await stream.write(": keep-alive\n\n");
            continue;
          }
          dirty = false;
          const t = await findSharedTournament(deps.db, shareId);
          if (!t) {
            await stream.writeSSE({ event: "ended", data: "{}" });
            break;
          }
          follow(t.matches.map((m) => m.matchId));
          await stream.writeSSE({ event: "tournament", data: JSON.stringify(publicTournament(t)) });
        }
      } finally {
        for (const off of subs.values()) off();
        unregister();
        release();
      }
    });
    res.headers.set("Cache-Control", "no-cache, no-transform");
    res.headers.set("X-Accel-Buffering", "no");
    res.headers.set("X-Robots-Tag", NOINDEX);
    return res;
  });

  return app;
}
