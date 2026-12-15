// Real-Postgres test databases (S3 D10): one fresh, migrated database per test file.
import pg from "pg";
import { createDatabase, type Database } from "../client.ts";
import { migrateDatabase } from "../migrate.ts";

/** An admin URL for the test server, e.g. postgres://padel:padel@localhost:5432/postgres */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;

/**
 * Integration tests are skipped locally when no test database is configured, and fail in CI,
 * so a missing service can never pass silently.
 */
export function hasTestDatabase(): boolean {
  if (testDatabaseUrl) return true;
  if (process.env.CI) throw new Error("TEST_DATABASE_URL must be set in CI");
  return false;
}

export interface TestDatabase extends Database {
  readonly url: string;
  /** Closes the pool and drops the database. */
  drop(): Promise<void>;
}

export async function createTestDatabase(): Promise<TestDatabase> {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is not set");
  const name = `test_${crypto.randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: testDatabaseUrl });
  await admin.connect();
  await admin.query(`create database "${name}"`);
  await admin.end();

  const url = new URL(testDatabaseUrl);
  url.pathname = `/${name}`;
  const database = createDatabase(url.toString(), { max: 5 });
  await migrateDatabase(database.db);
  return {
    ...database,
    url: url.toString(),
    async drop() {
      await database.close();
      const c = new pg.Client({ connectionString: testDatabaseUrl });
      await c.connect();
      await c.query(`drop database if exists "${name}" with (force)`);
      await c.end();
    },
  };
}
