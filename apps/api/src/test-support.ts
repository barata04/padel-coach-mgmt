// Test helpers: an app over a fresh real database, with signed-in requests (S3 D10).
import { DEVICE_ID_HEADER } from "@padel-coach-mgmt/contracts";
import { createDatabase } from "@padel-coach-mgmt/db";
import { createTestDatabase, type TestDatabase } from "@padel-coach-mgmt/db/testing";
import { testUtils } from "better-auth/plugins";
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import type { Env } from "./env.ts";
import type { Mail } from "./mailer.ts";

export const OWNER = "owner@example.test";

export const testEnv = (url: string): Env => ({
  PORT: 0,
  SHUTDOWN_DRAIN_SECONDS: 0,
  SMTP_PORT: 587,
  DATABASE_URL: url,
  BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123",
  OWNER_EMAIL: OWNER,
  APP_ORIGIN: "http://localhost:4173",
});

interface TestHelpers {
  createUser(o: { email: string; name: string }): { id: string };
  saveUser(u: { id: string }): Promise<{ id: string }>;
  getAuthHeaders(o: { userId: string }): Promise<Headers>;
}

export type Client = (
  method: string,
  path: string,
  body?: unknown,
  opts?: { device?: string | null; headers?: Headers },
) => Promise<{
  status: number;
  // biome-ignore lint/suspicious/noExplicitAny: test assertions read response bodies freely
  body: any;
}>;

export interface TestApi {
  readonly t: TestDatabase;
  /** Another app instance with its own pool, over the same database. */
  secondInstance(): { request: Client; close(): Promise<void> };
  request: Client;
  signIn(email: string): Promise<Headers>;
  /** The app itself, for requests that need the raw response (redirects, cookies). */
  readonly app: ReturnType<typeof createApp>;
  /** Mail the app sent (magic links); empty unless started with `{ magicLinks: true }`. */
  readonly sent: Mail[];
}

function client(
  app: ReturnType<typeof createApp>,
  defaultHeaders: () => Headers | undefined,
): Client {
  return async (method, path, body, opts = {}) => {
    const headers = new Headers(opts.headers ?? defaultHeaders());
    if (body !== undefined) headers.set("content-type", "application/json");
    const device = opts.device === undefined ? "device-1" : opts.device;
    if (device) headers.set(DEVICE_ID_HEADER, device);
    const res = await app.request(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

export async function startTestApi(opts: { magicLinks?: boolean } = {}): Promise<TestApi> {
  const t = await createTestDatabase();
  const env = testEnv(t.url);
  const sent: Mail[] = [];
  const mailer = opts.magicLinks ? { send: async (m: Mail) => void sent.push(m) } : null;
  const auth = createAuth(t.db, env, { extraPlugins: [testUtils()], mailer });
  const app = createApp({ db: t.db, auth, env, magicLinks: Boolean(mailer) });
  const helpers = ((await auth.$context) as unknown as { test: TestHelpers }).test;
  let ownerHeaders: Headers | undefined;

  const signIn = async (email: string) => {
    const user = await helpers.saveUser(helpers.createUser({ email, name: email }));
    return helpers.getAuthHeaders({ userId: user.id });
  };
  ownerHeaders = await signIn(OWNER);

  return {
    t,
    app,
    sent,
    request: client(app, () => ownerHeaders),
    signIn,
    secondInstance() {
      const other = createDatabase(t.url, { max: 3 });
      const app2 = createApp({ db: other.db, auth: createAuth(other.db, env), env });
      return { request: client(app2, () => ownerHeaders), close: () => other.close() };
    },
  };
}
