// Better Auth (ADR-008): passkeys (S3 D2) and, when SMTP is configured, magic links to the
// owner's address only (S4 §3.6). Sign-up is closed: the only way to create the owner is a
// passkey registered with the setup token.
import { passkey } from "@better-auth/passkey";
import { SETUP_TOKEN_CONTEXT_PREFIX } from "@padel-coach-mgmt/contracts";
import {
  authAdapter,
  type Db,
  findUserByEmail,
  tryRecordMagicLinkSend,
} from "@padel-coach-mgmt/db";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { magicLink } from "better-auth/plugins";
import type { Env } from "./env.ts";
import { log } from "./log.ts";
import { type Mailer, magicLinkMail } from "./mailer.ts";
import { consumeSetupToken, isValidSetupToken } from "./setup-token.ts";

export const AUTH_BASE_PATH = "/api/auth";

/** Magic links: valid 10 minutes, once; at most 3 per address per 15 minutes (S4 §3.6). */
export const MAGIC_LINK_TTL_SECONDS = 600;
export const MAGIC_LINK_LIMIT = { max: 3, windowMinutes: 15 } as const;

export interface AuthOptions {
  /** Sends magic links. Without one, magic links are off. */
  readonly mailer?: Mailer | null;
  /** For tests only (Better Auth's test utilities). */
  readonly extraPlugins?: BetterAuthPlugin[];
}

function magicLinks(db: Db, env: Env, mailer: Mailer): BetterAuthPlugin {
  return magicLink({
    expiresIn: MAGIC_LINK_TTL_SECONDS,
    disableSignUp: true,
    storeToken: "hashed",
    // Every address gets the same answer; only the owner's ever gets an email.
    sendMagicLink: async ({ email, url }) => {
      if (email.trim().toLowerCase() !== env.OWNER_EMAIL.toLowerCase()) {
        log("info", "magic link not sent", { reason: "not_owner" });
        return;
      }
      if (!(await tryRecordMagicLinkSend(db, MAGIC_LINK_LIMIT))) {
        log("warn", "magic link not sent", { reason: "rate_limited" });
        return;
      }
      await mailer.send(magicLinkMail(env.OWNER_EMAIL, url));
      log("info", "magic link sent");
    },
  }) as unknown as BetterAuthPlugin;
}

export function createAuth(db: Db, env: Env, options: AuthOptions = {}) {
  const origin = new URL(env.APP_ORIGIN);
  const extraPlugins = options.extraPlugins ?? [];
  const mailer = options.mailer ?? null;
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
      ...(mailer ? [magicLinks(db, env, mailer)] : []),
      ...extraPlugins,
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
