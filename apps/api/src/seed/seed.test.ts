// S7 §4: the demo seed writes through the repositories, as the owner, and twice is the same as once.

import { hasTestDatabase } from "@padel-coach-mgmt/db/testing";
import { sessionCookie } from "@padel-coach-mgmt/ops";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OWNER, startTestApi, type TestApi, testEnv } from "../test-support.ts";
import { seedDemo } from "./seed.ts";

const run = hasTestDatabase() ? describe : describe.skip;

run("demo seed (S7)", () => {
  let api: TestApi;
  beforeAll(async () => {
    api = await startTestApi();
  });
  afterAll(async () => {
    await api?.close();
  });

  it("seeds the owner's account once, and the owner sees it", async () => {
    const first = await seedDemo(api.t.db, OWNER);
    expect(first).toMatchObject({ players: 8, matches: 5 });
    expect(first.events).toBeGreaterThan(100);
    expect(await seedDemo(api.t.db, OWNER)).toEqual(first);

    // A pull holds back rows while any older transaction on the server is open, including other
    // test files' in parallel: poll like a client's next pass would.
    const pulled = async () => {
      const matches = await api.request("GET", "/api/matches");
      expect(matches.status).toBe(200);
      return matches.body.items as { lastSeq: number }[];
    };
    await expect.poll(async () => (await pulled()).length, { timeout: 10_000 }).toBe(5);
    expect((await pulled()).filter((m) => m.lastSeq > 0)).toHaveLength(4);
  });

  it("gives the load test a session the real auth accepts, and nothing else", async () => {
    const token = "loadtest-token-0123456789abcdefghijklmnop";
    await seedDemo(api.t.db, OWNER, new Date(), { loadTestSession: { token, hours: 1 } });
    const secret = testEnv(api.t.url).BETTER_AUTH_SECRET;
    const ok = await api.app.request("/api/matches", {
      headers: { cookie: sessionCookie(token, secret, false), "x-device-id": "loadtest" },
    });
    expect(ok.status).toBe(200);
    const forged = await api.app.request("/api/matches", {
      headers: { cookie: sessionCookie(token, "another-secret-another-secret-0000", false) },
    });
    expect(forged.status).toBe(401);
    await expect(
      seedDemo(api.t.db, OWNER, new Date(), { loadTestSession: { token: "short", hours: 1 } }),
    ).rejects.toThrow();
  });
});
