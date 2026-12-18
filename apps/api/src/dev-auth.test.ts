import { describe, expect, it } from "vitest";
import type { Auth } from "./auth.ts";
import { withoutSignIn } from "./dev-auth.ts";
import { loadEnv } from "./env.ts";

const base = {
  DATABASE_URL: "postgres://padel:padel@localhost:5432/padel",
  APP_ORIGIN: "http://localhost:5173",
};
const owner = { id: "u-1", email: "owner@example.test", name: "Owner" };

describe("sign-in switched off for local development", () => {
  it("needs no secret or owner email when AUTH_DISABLED is set", () => {
    const env = loadEnv({
      ...base,
      AUTH_DISABLED: "true",
      BETTER_AUTH_SECRET: "",
      OWNER_EMAIL: "",
    });
    expect(env.AUTH_DISABLED).toBe(true);
    expect(env.BETTER_AUTH_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.OWNER_EMAIL).toBe("owner@example.test");
  });

  it("still requires the secret when sign-in is on", () => {
    expect(() => loadEnv({ ...base, BETTER_AUTH_SECRET: "", OWNER_EMAIL: "a@b.test" })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("refuses to start in production with sign-in off", () => {
    expect(() => loadEnv({ ...base, AUTH_DISABLED: "true", NODE_ENV: "production" })).toThrow(
      /local development only/,
    );
    expect(() => loadEnv({ ...base, AUTH_DISABLED: "true", APP_ENV: "production" })).toThrow(
      /local development only/,
    );
  });

  it("answers every session check as the owner", async () => {
    const real = { handler: async () => new Response("real", { status: 401 }) } as unknown as Auth;
    const auth = withoutSignIn(real, owner);
    const s = await auth.api.getSession({ headers: new Headers() });
    expect(s?.user).toMatchObject({ id: "u-1", email: "owner@example.test" });

    const res = await auth.handler(new Request("http://localhost/api/auth/get-session"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ user: { id: "u-1" }, session: { userId: "u-1" } });

    const keys = await auth.handler(
      new Request("http://localhost/api/auth/passkey/list-user-passkeys"),
    );
    expect(await keys.json()).toEqual([]);
  });
});
