import { drizzleAdapter } from "better-auth/adapters/drizzle";
import type { Db } from "./client.ts";
import { authSchema } from "./schema/auth.ts";

/** Better Auth's database adapter, kept here so the API never imports Drizzle (ADR-006). */
export const authAdapter = (db: Db) => drizzleAdapter(db, { provider: "pg", schema: authSchema });
