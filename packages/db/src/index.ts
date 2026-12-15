// Server-only package: only apps/api may depend on it (enforced by Biome noRestrictedImports).
export { authAdapter } from "./auth-adapter.ts";
export { createDatabase, type Database, type Db } from "./client.ts";
export { defaultMigrationsFolder, migrateDatabase } from "./migrate.ts";
export * from "./repositories/index.ts";
