// The API for Playwright e2e runs only (never bundled: tsdown builds server.ts and migrate.ts).
// It recreates the `padel_e2e` database, issues a fixed setup token, and adds one test-only
// route, POST /api/e2e/sign-in, which signs in as the owner without a passkey, so parallel
// tests don't share one passkey's signature counter. The real passkey flow has its own test,
// which starts from POST /api/e2e/reset-owner (no passkeys, a fresh setup token). Magic links
// are on, with a mailer that keeps the last link for GET /api/e2e/last-magic-link.

import { serve } from "@hono/node-server";
import { createDatabase, findUserByEmail, migrateDatabase } from "@padel-coach-mgmt/db";
import { testUtils } from "better-auth/plugins";
import { Hono } from "hono";
import pg from "pg";
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import type { Env } from "./env.ts";
import { createJobs, migrateJobs } from "./jobs/summaries.ts";
import { createLiveHub } from "./live/hub.ts";
import { log } from "./log.ts";
import type { Mail } from "./mailer.ts";
import { issueSetupTokenIfNeeded } from "./setup-token.ts";

const admin = process.env.TEST_DATABASE_URL ?? "postgres://padel:padel@localhost:5432/padel";
const port = Number(process.env.PORT ?? 3100);
const url = new URL(admin);
url.pathname = "/padel_e2e";

// S5 D12: a second instance (E2E_SECOND=1) shares the first one's database, as production
// instances do, and leaves it alone.
const second = process.env.E2E_SECOND === "1";
if (!second) {
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  await c.query(`drop database if exists padel_e2e with (force)`);
  await c.query(`create database padel_e2e`);
  await c.end();
}

const database = createDatabase(url.toString());
if (!second) {
  await migrateDatabase(database.db);
  await migrateJobs(url.toString());
}

const env: Env = {
  AUTH_DISABLED: false,
  PORT: port,
  SHUTDOWN_DRAIN_SECONDS: 0,
  SMTP_PORT: 587,
  LIVE_MAX_STREAMS: 2000,
  LIVE_MAX_PER_IP: 1000,
  CLIENT_IP_HEADER: "cf-connecting-ip",
  DATABASE_URL: url.toString(),
  BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-0123456",
  OWNER_EMAIL: "owner@e2e.test",
  APP_ORIGIN: process.env.APP_ORIGIN ?? "http://localhost:4173",
  OWNER_SETUP_TOKEN: "e2e-setup-token-0123456789abcdef",
};
const sent: Mail[] = [];
const auth = createAuth(database.db, env, {
  extraPlugins: [testUtils()],
  mailer: { send: async (m) => void sent.push(m) },
});
if (!second) await issueSetupTokenIfNeeded(database.db, env);
const live = createLiveHub(url.toString(), { maxStreams: 2000, maxPerClient: 1000 });
await live.start();
const jobs = createJobs(url.toString(), database.db, log, { pollingIntervalSeconds: 0.5 });
await jobs.start();

interface Helpers {
  createUser(o: { email: string; name: string }): { id: string };
  saveUser(u: { id: string }): Promise<{ id: string }>;
  login(o: { userId: string }): Promise<{ cookies: { name: string; value: string }[] }>;
}

const root = new Hono();
root.post("/api/e2e/sign-in", async (ctx) => {
  const helpers = ((await auth.$context) as unknown as { test: Helpers }).test;
  const owner =
    (await findUserByEmail(database.db, env.OWNER_EMAIL)) ??
    (await helpers.saveUser(helpers.createUser({ email: env.OWNER_EMAIL, name: env.OWNER_EMAIL })));
  const { cookies } = await helpers.login({ userId: owner.id });
  for (const k of cookies) {
    ctx.header("set-cookie", `${k.name}=${k.value}; Path=/; HttpOnly; SameSite=Lax`, {
      append: true,
    });
  }
  return ctx.json({ ok: true });
});
root.post("/api/e2e/reset-owner", async (ctx) => {
  // Passkeys only: deleting sessions too would sign out the other e2e tests running alongside,
  // and the auth test starts in a fresh browser context anyway.
  await database.pool.query("delete from passkey");
  await issueSetupTokenIfNeeded(database.db, env);
  return ctx.json({ ok: true });
});
root.get("/api/e2e/last-magic-link", (ctx) => {
  const last = sent.at(-1);
  return ctx.json({ count: sent.length, url: last?.text.match(/https?:\/\/\S+/)?.[0] ?? null });
});
root.route("/", createApp({ db: database.db, auth, env, magicLinks: true, live, jobs }));

serve({ fetch: root.fetch, port }, () => {
  console.log(JSON.stringify({ level: "info", msg: "e2e api listening", port }));
});
