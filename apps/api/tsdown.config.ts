import { defineConfig } from "tsdown";

// Bundle the API into one self-contained ESM file. Workspace packages export TS
// source, and Node won't type-strip files under node_modules, so they must be bundled.
export default defineConfig({
  entry: ["src/server.ts", "src/migrate.ts", "src/seed-demo.ts"],
  format: "esm",
  platform: "node",
  target: "node26",
  outDir: "dist",
  sourcemap: true,
  clean: true,
  // Inline every dependency, so the runtime image needs no node_modules at all.
  noExternal: [/.*/],
});
