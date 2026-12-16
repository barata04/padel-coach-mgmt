// Seeds the on-demand AWS stack's fresh database with invented demo data (S7 D5), e.g.
// `node dist/seed-demo.mjs` as a one-off task after the migrate step. Never run it in production.
import { createDatabase } from "@padel-coach-mgmt/db";
import { seedDemo } from "./seed/seed.ts";

const url = process.env.DATABASE_URL;
const owner = process.env.OWNER_EMAIL;
if (!url || !owner) throw new Error("DATABASE_URL and OWNER_EMAIL must be set");
if (process.env.APP_ENV === "production")
  throw new Error("refusing to seed demo data in production");
const database = createDatabase(url, { max: 1 });
try {
  // Only for a load test run: the workflow passes a fresh random token (S7 B-row).
  const token = process.env.LOADTEST_SESSION_TOKEN;
  const hours = Number(process.env.LOADTEST_SESSION_HOURS ?? "4");
  const counts = await seedDemo(database.db, owner, new Date(), {
    ...(token ? { loadTestSession: { token, hours } } : {}),
  });
  console.log(JSON.stringify({ level: "info", msg: "demo data seeded", ...counts }));
} finally {
  await database.close();
}
