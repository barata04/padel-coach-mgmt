import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Db } from "./client.ts";

/** The committed SQL migrations (ADR-006). Bundles set MIGRATIONS_DIR. */
export const defaultMigrationsFolder = () =>
  process.env.MIGRATIONS_DIR ?? fileURLToPath(new URL("../migrations", import.meta.url));

export async function migrateDatabase(db: Db, migrationsFolder = defaultMigrationsFolder()) {
  await migrate(db, { migrationsFolder });
}
