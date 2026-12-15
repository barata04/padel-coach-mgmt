// Applies the committed migrations (ADR-006): `pnpm --filter @padel-coach-mgmt/db db:migrate`.
import { createDatabase } from "../client.ts";
import { migrateDatabase } from "../migrate.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const database = createDatabase(url, { max: 1 });
try {
  await migrateDatabase(database.db);
  console.log(JSON.stringify({ level: "info", msg: "migrations applied" }));
} finally {
  await database.close();
}
