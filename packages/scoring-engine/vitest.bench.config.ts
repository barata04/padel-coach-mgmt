import { defineConfig } from "vitest/config";

// Benchmarks only; never part of `pnpm test` / CI.
export default defineConfig({
  test: { include: ["test/**/*.bench.ts"] },
});
