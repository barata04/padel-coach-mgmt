import { defineConfig } from "drizzle-kit";

// Migrations are generated with `drizzle-kit generate` and committed (ADR-006).
// `drizzle-kit push` is forbidden against shared databases.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  // pg-boss owns the `pgboss` schema and migrates it itself (S6 D6).
  schemaFilter: ["public"],
});
