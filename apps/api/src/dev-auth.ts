// Sign-in switched off for local development (owner, 2026-12-17; AUTH_DISABLED in env.ts). Every
// request acts as the owner: the routes' session checks and the web app's session query both get
// the owner's account, with no passkey or cookie. loadEnv refuses this in production.
import { type Db, ensureOwner, findUserByEmail, soleUser } from "@padel-coach-mgmt/db";
import { AUTH_BASE_PATH, type Auth } from "./auth.ts";

export interface DevOwner {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}

/**
 * The account to act as: the only one in the database when there is just one (so data made
 * while signed in stays visible), else the OWNER_EMAIL account, created if missing.
 */
export async function devOwner(db: Db, ownerEmail: string): Promise<DevOwner> {
  const only = await soleUser(db);
  if (only) return only;
  await ensureOwner(db, ownerEmail);
  const row = await findUserByEmail(db, ownerEmail);
  if (!row) throw new Error("owner account missing");
  return row;
}

export function withoutSignIn(auth: Auth, owner: DevOwner): Auth {
  const since = new Date(0);
  const until = new Date(Date.now() + 365 * 24 * 3600 * 1000);
  const result = {
    user: { ...owner, emailVerified: true, image: null, createdAt: since, updatedAt: since },
    session: {
      id: "local-development",
      userId: owner.id,
      token: "local-development",
      expiresAt: until,
      createdAt: since,
      updatedAt: since,
      ipAddress: null,
      userAgent: null,
    },
  };
  const answers: Record<string, unknown> = {
    [`${AUTH_BASE_PATH}/get-session`]: result,
    [`${AUTH_BASE_PATH}/passkey/list-user-passkeys`]: [],
    [`${AUTH_BASE_PATH}/sign-out`]: { success: true },
  };
  return {
    ...auth,
    api: { ...auth.api, getSession: async () => result },
    handler: async (req: Request) => {
      const answer = answers[new URL(req.url).pathname];
      return answer === undefined ? auth.handler(req) : Response.json(answer);
    },
  } as unknown as Auth;
}
