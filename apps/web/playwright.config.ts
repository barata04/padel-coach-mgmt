import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:4173";
/** The e2e API (apps/api/src/e2e-server.ts), proxied under /api by the preview server (ADR-025). */
const apiOrigin = "http://localhost:3100";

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
  ],
});
