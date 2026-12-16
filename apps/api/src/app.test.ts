import { HealthResponse } from "@padel-coach-mgmt/contracts";
import { describe, expect, it } from "vitest";
import { type AppDeps, createApp } from "./app.ts";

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

describe("shutdown drain (S4 §3.2)", () => {
  it("fails readiness while draining, so the proxy routes to the new container", async () => {
    let draining = false;
    // Readiness answers before touching the database when draining; the rest is unused here.
    const app = createApp({ draining: () => draining } as unknown as AppDeps);
    draining = true;
    const res = await app.request("/readyz");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "draining" });
    expect((await app.request("/healthz")).status).toBe(200);
  });
});

describe("client address for the live limits (S7)", async () => {
  const { clientKey } = await import("./routes/live.ts");
  it("reads Cloudflare's header, or the load balancer's last x-forwarded-for entry", () => {
    expect(clientKey("203.0.113.9", "cf-connecting-ip")).toBe("203.0.113.9");
    expect(clientKey("10.0.0.1, 198.51.100.7", "x-forwarded-for")).toBe("198.51.100.7");
    expect(clientKey(undefined, "x-forwarded-for")).toBe("direct");
  });
});
