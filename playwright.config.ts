import { defineConfig, devices } from "@playwright/test";

/**
 * Browser journeys for the core member flows. Everything runs against a throwaway
 * PGlite database that scripts/e2e-api.ts wipes and re-seeds on every run, so the
 * journeys never touch a real database.
 *
 * Locally the suite uses the installed Microsoft Edge (E2E_CHANNEL=msedge) or the
 * Playwright Chromium; CI installs Chromium with `npx playwright install chromium`.
 */
const WEB_PORT = 3510;
const API_PORT = 3511;
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  // The journeys share one seeded database and build on each other's state.
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: CI,
  reporter: CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // The service worker is covered by its own check; here it would only cache between journeys.
    serviceWorkers: "block",
    ...devices["Desktop Chrome"],
    channel: process.env.E2E_CHANNEL || undefined,
  },
  projects: [{ name: "journeys" }],
  webServer: [
    {
      command: "npx tsx scripts/e2e-api.ts",
      url: `http://localhost:${API_PORT}/api/health`,
      env: { API_PORT: String(API_PORT) },
      timeout: 360_000,
      reuseExistingServer: false,
      stdout: "pipe",
    },
    {
      // `npm run test:e2e` builds the site first, so this only serves dist/.
      command: `npx vite preview --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_PORT: String(API_PORT) },
      timeout: 360_000,
      reuseExistingServer: false,
    },
  ],
});
