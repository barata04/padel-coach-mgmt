import { HealthResponse } from "@padel-coach-mgmt/contracts";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";

describe("api without a database", () => {
  const app = createApp();

  it.each(["/healthz", "/readyz"])("GET %s returns ok", async (path) => {
    const res = await app.request(path);
    expect(res.status).toBe(200);
    expect(HealthResponse.parse(await res.json())).toEqual({ status: "ok" });
  });

  it("serves the OpenAPI 3.1 document under /api (ADR-020, ADR-025)", async () => {
    const res = await app.request("/api/openapi.json");
    expect(res.status).toBe(200);
    const doc = (await res.json()) as { openapi: string; info: { title: string } };
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.title).toBe("Padel Coach Mgmt API");
  });
});
