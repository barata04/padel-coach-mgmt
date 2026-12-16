import { httpInstrumentationMiddleware } from "@hono/otel";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AuthMethods, HealthResponse } from "@padel-coach-mgmt/contracts";
import { type Db, ping } from "@padel-coach-mgmt/db";
import { routePath } from "hono/route";
import { AUTH_BASE_PATH, type Auth } from "./auth.ts";
import type { Env } from "./env.ts";
import type { Jobs } from "./jobs/summaries.ts";
import type { LiveHub } from "./live/hub.ts";
import { DEFAULT_STREAM_SETTINGS, type StreamSettings } from "./live/stream.ts";
import { log } from "./log.ts";
import { clientKey, liveRoutes } from "./routes/live.ts";
import { syncRoutes } from "./routes/sync.ts";
import { type TournamentStreamSettings, tournamentRoutes } from "./routes/tournaments.ts";

export interface AppDeps {
  readonly db: Db;
  readonly auth: Auth;
  readonly env: Env;
  /** True once the process is shutting down: readiness fails so the proxy stops routing here. */
  readonly draining?: () => boolean;
  /** True when the server can send magic links (SMTP configured, S4 §3.6). */
  readonly magicLinks?: boolean;
  /** This instance's LISTEN hub (S5); live routes are off without one. */
  readonly live?: LiveHub;
  /** Background jobs (ADR-021, S6); without them no summaries are computed. */
  readonly jobs?: Jobs;
  /** Overrides for tests (page size, heartbeat, end delay). */
  readonly streamSettings?: StreamSettings;
  readonly tournamentStream?: TournamentStreamSettings;
}

/**
 * The API. It keeps no state between requests (ADR-002): any number of instances can serve the
 * same database. Every route is under /api on the web app's origin (ADR-025).
 */
export function createApp(deps?: AppDeps) {
  const app = new OpenAPIHono();

  // A server span and the http.server.request.duration metric per API request (S4 §3.5).
  // Health checks (/healthz, /readyz) stay out. The URL attribute has no query string: magic
  // links carry their token there.
  app.use(
    "/api/*",
    httpInstrumentationMiddleware({
      serviceName: "padel-api",
      // The handler's route (the last one matched), not this middleware's "/api/*".
      spanNameFactory: (c) => `${c.req.method} ${routePath(c, -1)}`,
      getRoute: (c) => routePath(c, -1),
      getUrlFull: (c) => new URL(c.req.url).origin + c.req.path,
    }),
  );

  // Liveness: the process is up and serving HTTP.
  app.get("/healthz", (c) => c.json<HealthResponse>({ status: "ok" }));

  // Readiness: the database answers.
  app.get("/readyz", async (c) => {
    if (deps?.draining?.()) return c.json({ status: "draining" }, 503);
    if (!deps) return c.json<HealthResponse>({ status: "ok" });
    try {
      await ping(deps.db);
      return c.json<HealthResponse>({ status: "ok" });
    } catch {
      return c.json({ status: "unavailable" }, 503);
    }
  });

  if (deps) {
    app.get("/api/auth-methods", (c) =>
      c.json<AuthMethods>({ passkey: true, magicLink: deps.magicLinks ?? false }),
    );
    app.on(["GET", "POST"], `${AUTH_BASE_PATH}/*`, (c) => deps.auth.handler(c.req.raw));
    // Before the sync routes: those require X-Device-Id, which EventSource can't send.
    if (deps.live) {
      app.route(
        "/api",
        liveRoutes({
          db: deps.db,
          auth: deps.auth,
          env: deps.env,
          live: deps.live,
          streamSettings: deps.streamSettings ?? DEFAULT_STREAM_SETTINGS,
        }),
      );
      app.route(
        "/api",
        tournamentRoutes({
          db: deps.db,
          auth: deps.auth,
          env: deps.env,
          live: deps.live,
          clientKey: (c) =>
            clientKey(c.req.header(deps.env.CLIENT_IP_HEADER), deps.env.CLIENT_IP_HEADER),
          ...(deps.tournamentStream ? { settings: deps.tournamentStream } : {}),
        }),
      );
    }
    app.route("/api", syncRoutes(deps));
  }

  app.openAPIRegistry.registerComponent("securitySchemes", "cookieAuth", {
    type: "apiKey",
    in: "cookie",
    name: "better-auth.session_token",
  });
  // OpenAPI document generated from the Zod route definitions (ADR-020).
  app.doc31("/api/openapi.json", {
    openapi: "3.1.0",
    info: { title: "Padel Coach Mgmt API", version: "0.0.0" },
  });

  app.onError((err, c) => {
    // No request bodies or personal data in logs; the route pattern, not the path.
    log("error", "unhandled", { route: routePath(c), err: err.name });
    return c.json({ code: "INTERNAL", message: "Internal error" }, 500);
  });

  return app;
}
