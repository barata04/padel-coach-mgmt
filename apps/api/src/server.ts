import { serve } from "@hono/node-server";
import { createDatabase } from "@padel-coach-mgmt/db";
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import { loadEnv } from "./env.ts";
import { createJobs } from "./jobs/summaries.ts";
import { createLiveHub } from "./live/hub.ts";
import { log } from "./log.ts";
import { createSmtpMailer } from "./mailer.ts";
import { issueSetupTokenIfNeeded } from "./setup-token.ts";
import { startTelemetry } from "./telemetry.ts";

const env = loadEnv();
// Before anything that creates tracers, meters or database clients (S4 §3.5).
const telemetry = startTelemetry({
  endpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
  serviceVersion: env.OTEL_SERVICE_VERSION,
  environment: env.APP_ENV,
});
const database = createDatabase(env.DATABASE_URL);
const mailer = createSmtpMailer(env);
const auth = createAuth(database.db, env, { mailer });
const live = createLiveHub(env.DATABASE_URL, {
  maxStreams: env.LIVE_MAX_STREAMS,
  maxPerClient: env.LIVE_MAX_PER_IP,
});
await live.start();
// Workers run in-process (ADR-021); the migrate step created the queue beforehand (S6 D6).
const jobs = createJobs(env.DATABASE_URL, database.db, log);
await jobs.start();

const setupToken = await issueSetupTokenIfNeeded(database.db, env);
if (setupToken) {
  // S3 D2: the owner registers the first passkey with this token, at /setup, within one hour.
  log("warn", "owner setup required", { setupToken, path: "/setup", expiresInMinutes: 60 });
}

let draining = false;
const server = serve(
  {
    fetch: createApp({
      db: database.db,
      auth,
      env,
      draining: () => draining,
      magicLinks: mailer !== null,
      live,
      jobs,
    }).fetch,
    port: env.PORT,
  },
  (info) => {
    log("info", "api listening", {
      port: info.port,
      telemetry: telemetry.enabled,
      magicLinks: mailer !== null,
    });
  },
);

async function shutdown(signal: string) {
  if (draining) return;
  draining = true;
  log("info", "shutting down", { signal, drainSeconds: env.SHUTDOWN_DRAIN_SECONDS });
  await new Promise((r) => setTimeout(r, env.SHUTDOWN_DRAIN_SECONDS * 1000));
  // Open streams would keep the server from closing: end them; clients reconnect elsewhere.
  await live.close();
  // Finishes the job in hand; an unfinished one is retried by another instance.
  await jobs.stop();
  server.close(async (err) => {
    await database.close();
    await telemetry.shutdown();
    if (err) {
      log("error", "shutdown failed", { err: String(err) });
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
