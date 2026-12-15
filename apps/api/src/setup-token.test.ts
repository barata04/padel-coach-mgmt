import { SETUP_TOKEN_CONTEXT_PREFIX } from "@padel-coach-mgmt/contracts";
import { hasTestDatabase } from "@padel-coach-mgmt/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { issueSetupTokenIfNeeded, isValidSetupToken, SETUP_TOKEN_TTL_MS } from "./setup-token.ts";
import { OWNER, startTestApi, type TestApi } from "./test-support.ts";

let api: TestApi;
const run = hasTestDatabase() ? describe : describe.skip;

const registerOptions = (context?: string) =>
  api.request(
    "GET",
    `/api/auth/passkey/generate-register-options${context === undefined ? "" : `?context=${encodeURIComponent(context)}`}`,
    undefined,
    { headers: new Headers(), device: null },
  );

run("owner setup (S3 D2)", () => {
  beforeAll(async () => {
    api = await startTestApi();
  });
  afterAll(async () => {
    await api?.t.drop();
  });

  it("issues a token while no passkey exists, and only the latest one is valid", async () => {
    const first = await issueSetupTokenIfNeeded(api.t.db, {});
    const second = await issueSetupTokenIfNeeded(api.t.db, {});
    expect(first).toBeTruthy();
    expect(second).not.toBe(first);
    expect(await isValidSetupToken(api.t.db, second ?? "")).toBe(true);
    expect(await isValidSetupToken(api.t.db, first ?? "")).toBe(false);
    expect(await isValidSetupToken(api.t.db, "wrong")).toBe(false);
  });

  it("expires after an hour", async () => {
    const now = new Date("2026-12-15T10:00:00Z");
    const token = (await issueSetupTokenIfNeeded(api.t.db, {}, now)) ?? "";
    expect(
      await isValidSetupToken(api.t.db, token, new Date(now.getTime() + SETUP_TOKEN_TTL_MS - 1)),
    ).toBe(true);
    expect(
      await isValidSetupToken(api.t.db, token, new Date(now.getTime() + SETUP_TOKEN_TTL_MS)),
    ).toBe(false);
  });

  it("keeps sign-up closed: no passkey registration without a valid token", async () => {
    expect((await registerOptions()).status).toBe(401);
    expect((await registerOptions(`${SETUP_TOKEN_CONTEXT_PREFIX}nope`)).status).toBe(401);
  });

  it("starts the owner's passkey registration with a valid token, for OWNER_EMAIL only", async () => {
    const token = await issueSetupTokenIfNeeded(api.t.db, {
      OWNER_SETUP_TOKEN: "fixed-token-for-tests-0123456789",
    });
    const r = await registerOptions(`${SETUP_TOKEN_CONTEXT_PREFIX}${token}`);
    expect(r.status).toBe(200);
    expect(r.body.user.name).toBe(OWNER);
    expect(r.body.rp.id).toBe("localhost");
  });

  it("stops issuing tokens once a passkey exists", async () => {
    const { rows } = await api.t.pool.query(`select id from "user" where email = $1`, [OWNER]);
    await api.t.pool.query(
      `insert into passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up)
       values ('pk1', 'key', $1, 'cred1', 0, 'singleDevice', false)`,
      [rows[0].id],
    );
    expect(await issueSetupTokenIfNeeded(api.t.db, {})).toBeNull();
    const { rows: tokens } = await api.t.pool.query("select * from owner_setup_token");
    expect(tokens).toHaveLength(0);
  });
});
