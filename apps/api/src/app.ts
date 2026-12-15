import { OpenAPIHono } from "@hono/zod-openapi";
import type { HealthResponse } from "@padel-coach-mgmt/contracts";

export function createApp() {
  const app = new OpenAPIHono();

  // Liveness: the process is up and serving HTTP.
  app.get("/healthz", (c) => c.json<HealthResponse>({ status: "ok" }));

  // Readiness: ready to take traffic. The database check is added in S3.
  app.get("/readyz", (c) => c.json<HealthResponse>({ status: "ok" }));

  // OpenAPI document generated from Zod route definitions (ADR-020). No routes yet.
  app.doc31("/openapi.json", {
    openapi: "3.1.0",
    info: { title: "Padel Coach Mgmt API", version: "0.0.0" },
  });

  return app;
}
