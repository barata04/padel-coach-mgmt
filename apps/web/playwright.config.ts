import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:4173";
/** The e2e API (apps/api/src/e2e-server.ts), proxied under /api by the preview server (ADR-025). */
const apiOrigin = "http://localhost:3100";
/**
 * S5 D12: a second API instance on the same database, behind its own preview, so live specs see
 * events cross instances through LISTEN/NOTIFY as they would in production.
 */
export const secondURL = "http://localhost:4174";
const secondApiOrigin = "http://localhost:3101";

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  // Reduced motion: the point flash honours it, so taps don't wait for the button to settle.
  use: { baseURL, trace: "retain-on-failure", contextOptions: { reducedMotion: "reduce" } },
  projects: [
    {
      name: "tablet-landscape",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1180, height: 820 },
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      name: "phone-portrait",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      name: "laptop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: [
    {
      // Needs Postgres: TEST_DATABASE_URL, or the dev database from `pnpm db:up`.
      command: "pnpm --filter @padel-coach-mgmt/api e2e:server",
      url: `${apiOrigin}/readyz`,
      env: { PORT: "3100", APP_ORIGIN: baseURL },
      reuseExistingServer: !process.env.CI,
      stdout: "pipe",
    },
    {
      command: "pnpm preview",
      url: baseURL,
      env: { API_ORIGIN: apiOrigin },
      reuseExistingServer: !process.env.CI,
    },
    {
      // Started after the first, which resets and migrates the database.
      command: "pnpm --filter @padel-coach-mgmt/api e2e:server",
      url: `${secondApiOrigin}/readyz`,
      env: { PORT: "3101", APP_ORIGIN: secondURL, E2E_SECOND: "1" },
      reuseExistingServer: !process.env.CI,
      stdout: "pipe",
    },
    {
      // The same build, served twice: Vite locks a second preview unless told otherwise.
      command: "pnpm exec vite preview --port 4174 --strictPort --bypass-lock",
      url: secondURL,
      env: { API_ORIGIN: secondApiOrigin },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
