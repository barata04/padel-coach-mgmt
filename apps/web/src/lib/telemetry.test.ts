import { describe, expect, it, vi } from "vitest";
import { loadRuntimeConfig, scrub, startFaro } from "./telemetry.ts";

const json = (body: unknown, ok = true) =>
  vi.fn(async () => ({
    ok,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
  })) as unknown as typeof fetch;

describe("runtime config (S4 D14)", () => {
  it("reads /config.json", async () => {
    expect(
      await loadRuntimeConfig(json({ env: "production", faroUrl: "https://f.example/c" })),
    ).toEqual({ env: "production", faroUrl: "https://f.example/c" });
  });

  it("is empty when missing, not JSON, or offline", async () => {
    expect(await loadRuntimeConfig(json({}, false))).toEqual({});
    const html = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "text/html" }),
    })) as unknown as typeof fetch;
    expect(await loadRuntimeConfig(html)).toEqual({});
    const offline = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    expect(await loadRuntimeConfig(offline)).toEqual({});
  });

  it("doesn't start Faro without a URL", async () => {
    expect(await startFaro(json({ env: "dev", faroUrl: "" }))).toBe(false);
  });
});

describe("scrub (no names or emails to Faro)", () => {
  it("drops the user and masks emails at any depth", () => {
    const item = {
      meta: { user: { email: "ana@example.com" }, page: { url: "https://x/?e=ana@example.com" } },
      payload: { value: "failed for rui@example.org", frames: [{ fn: "a@b" }] },
    };
    const out = scrub(item);
    expect(JSON.stringify(out)).not.toMatch(/@example\./);
    expect(out.meta).not.toHaveProperty("user");
    expect(out.payload.frames[0]?.fn).toBe("a@b");
  });
});
