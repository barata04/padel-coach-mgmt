// Better Auth, passkeys only for now (ADR-008; S3 D2). Sign-up is closed: the only way to
// create the owner is a passkey registered with the setup token.
import { passkey } from "@better-auth/passkey";
import { SETUP_TOKEN_CONTEXT_PREFIX } from "@padel-coach-mgmt/contracts";
import { authAdapter, type Db, findUserByEmail } from "@padel-coach-mgmt/db";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import type { Env } from "./env.ts";
import { consumeSetupToken, isValidSetupToken } from "./setup-token.ts";

export const AUTH_BASE_PATH = "/api/auth";

/** `extraPlugins` is for tests only (Better Auth's test utilities). */
export function createAuth(db: Db, env: Env, extraPlugins: BetterAuthPlugin[] = []) {
  const origin = new URL(env.APP_ORIGIN);
  return betterAuth({
    appName: "Padel Coach Mgmt",
    baseURL: origin.origin,
    basePath: AUTH_BASE_PATH,
    secret: env.BETTER_AUTH_SECRET,
    database: authAdapter(db),
    trustedOrigins: [origin.origin],
    emailAndPassword: { enabled: false },
    advanced: { useSecureCookies: origin.protocol === "https:" },
    telemetry: { enabled: false },
    plugins: [
      passkey({
        rpID: origin.hostname,
        rpName: "Padel Coach Mgmt",
        origin: origin.origin,
        registration: {
          requireSession: false,
          // Without a session, only the setup token may register a passkey, and only for the owner.
          resolveUser: async ({ ctx, context }) => {
            const token = context?.startsWith(SETUP_TOKEN_CONTEXT_PREFIX)
              ? context.slice(SETUP_TOKEN_CONTEXT_PREFIX.length)
              : null;
            if (!token || !(await isValidSetupToken(db, token))) {
              throw new APIError("UNAUTHORIZED", { message: "Invalid or expired setup token" });
            }
            const existing = await findUserByEmail(db, env.OWNER_EMAIL);
            const owner =
              existing ??
              (await ctx.context.internalAdapter.createUser(
                {
                  email: env.OWNER_EMAIL,
                  name: env.OWNER_EMAIL,
                  emailVerified: true,
                },
                { method: "owner-setup" },
              ));
            return { id: owner.id, name: owner.email, displayName: owner.name };
          },
          afterVerification: async ({ context }) => {
            if (context?.startsWith(SETUP_TOKEN_CONTEXT_PREFIX)) await consumeSetupToken(db);
          },
        },
      }),
      ...extraPlugins,
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
