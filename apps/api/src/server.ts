import { serve } from "@hono/node-server";
import { createDatabase } from "@padel-coach-mgmt/db";
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import { loadEnv } from "./env.ts";
import { issueSetupTokenIfNeeded } from "./setup-token.ts";

const log = (level: string, msg: string, extra: object = {}) =>
  console.log(JSON.stringify({ level, msg, ...extra }));

const env = loadEnv();
const database = createDatabase(env.DATABASE_URL);
const auth = createAuth(database.db, env);

const setupToken = await issueSetupTokenIfNeeded(database.db, env);
if (setupToken) {
  // S3 D2: the owner registers the first passkey with this token, at /setup, within one hour.
  log("warn", "owner setup required", { setupToken, path: "/setup", expiresInMinutes: 60 });
}

let draining = false;
const server = serve(
  {
    fetch: createApp({ db: database.db, auth, env, draining: () => draining }).fetch,
    port: env.PORT,
  },
  (info) => {
    log("info", "api listening", { port: info.port });
  },
);

async function shutdown(signal: string) {
  if (draining) return;
  draining = true;
  log("info", "shutting down", { signal, drainSeconds: env.SHUTDOWN_DRAIN_SECONDS });
  await new Promise((r) => setTimeout(r, env.SHUTDOWN_DRAIN_SECONDS * 1000));
  server.close(async (err) => {
    await database.close();
    if (err) {
      log("error", "shutdown failed", { err: String(err) });
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
