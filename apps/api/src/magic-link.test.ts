// S4 §3.6 and §4: magic links go only to the owner's address, are rate-limited per address,
// expire, and work once. The mailer is a stub; no email leaves the test.
import { hasTestDatabase } from "@padel-coach-mgmt/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAGIC_LINK_LIMIT } from "./auth.ts";
import { OWNER, startTestApi, type TestApi } from "./test-support.ts";

const run = hasTestDatabase() ? describe : describe.skip;
const ORIGIN = "http://localhost:4173";

run("magic links", () => {
  let api: TestApi;
  let off: TestApi;
  beforeAll(async () => {
    [api, off] = await Promise.all([startTestApi({ magicLinks: true }), startTestApi()]);
  });
  afterAll(async () => {
    await Promise.all([api?.t.drop(), off?.t.drop()]);
  });

  const ask = (target: TestApi, email: string) =>
    target.app.request("/api/auth/sign-in/magic-link", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email, callbackURL: "/profile?suggestPasskey=1" }),
    });

  it("reports whether magic links are on", async () => {
    expect((await api.request("GET", "/api/auth-methods")).body).toEqual({
      passkey: true,
      magicLink: true,
    });
    expect((await off.request("GET", "/api/auth-methods")).body).toEqual({
      passkey: true,
      magicLink: false,
    });
    expect((await ask(off, OWNER)).status).toBe(404);
  });

  it("answers every address alike but emails only the owner", async () => {
    const before = api.sent.length;
    const stranger = await ask(api, "someone@example.test");
    expect(stranger.status).toBe(200);
    expect(await stranger.json()).toEqual({ status: true });
    expect(api.sent.length).toBe(before);

    const owner = await ask(api, OWNER.toUpperCase());
    expect(owner.status).toBe(200);
    expect(await owner.json()).toEqual({ status: true });
    expect(api.sent.length).toBe(before + 1);
    const mail = api.sent.at(-1);
    expect(mail?.to).toBe(OWNER);
    expect(mail?.text).toContain(`${ORIGIN}/api/auth/magic-link/verify?token=`);
  });

  it("signs in once with a link, and the link then stops working", async () => {
    await ask(api, OWNER);
    const url = new URL(api.sent.at(-1)?.text.match(/https?:\/\/\S+/)?.[0] ?? "");
    const first = await api.app.request(url.pathname + url.search, { headers: { origin: ORIGIN } });
    expect(first.status).toBe(302);
    expect(first.headers.get("location")).toBe(`${ORIGIN}/profile?suggestPasskey=1`);
    expect(first.headers.get("set-cookie")).toContain("session_token");

    const again = await api.app.request(url.pathname + url.search, { headers: { origin: ORIGIN } });
    expect(again.headers.get("set-cookie") ?? "").not.toContain("session_token=");
    expect(again.headers.get("location")).toContain("error");
  });

  it(`sends at most ${MAGIC_LINK_LIMIT.max} per address per ${MAGIC_LINK_LIMIT.windowMinutes} minutes`, async () => {
    // Earlier tests already asked for the owner twice in this window.
    for (let i = 0; i < 4; i++) expect((await ask(api, OWNER)).status).toBe(200);
    const toOwner = api.sent.filter((m) => m.to === OWNER).length;
    expect(toOwner).toBe(MAGIC_LINK_LIMIT.max);
  });
});
