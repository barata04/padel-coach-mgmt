import { OpenAPIHono } from "@hono/zod-openapi";
import type { HealthResponse } from "@padel-coach-mgmt/contracts";
import { type Db, ping } from "@padel-coach-mgmt/db";
import { AUTH_BASE_PATH, type Auth } from "./auth.ts";
import type { Env } from "./env.ts";
import { syncRoutes } from "./routes/sync.ts";

export interface AppDeps {
  readonly db: Db;
  readonly auth: Auth;
  readonly env: Env;
  /** True once the process is shutting down: readiness fails so the proxy stops routing here. */
  readonly draining?: () => boolean;
}

/**
 * The API. It keeps no state between requests (ADR-002): any number of instances can serve the
 * same database. Every route is under /api on the web app's origin (ADR-025).
 */
export function createApp(deps?: AppDeps) {
  const app = new OpenAPIHono();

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
    app.on(["GET", "POST"], `${AUTH_BASE_PATH}/*`, (c) => deps.auth.handler(c.req.raw));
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
    // No request bodies or personal data in logs.
    console.error(
      JSON.stringify({ level: "error", msg: "unhandled", path: c.req.path, err: err.name }),
    );
    return c.json({ code: "INTERNAL", message: "Internal error" }, 500);
  });

  return app;
}
