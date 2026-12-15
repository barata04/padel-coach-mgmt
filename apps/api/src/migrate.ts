// Applies the committed migrations (ADR-006), e.g. `node dist/migrate.mjs` in the image before a
// deploy. Uses MIGRATIONS_DIR, which the image sets.
import { createDatabase, migrateDatabase } from "@padel-coach-mgmt/db";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const database = createDatabase(url, { max: 1 });
try {
  await migrateDatabase(database.db);
  console.log(JSON.stringify({ level: "info", msg: "migrations applied" }));
} finally {
  await database.close();
}
