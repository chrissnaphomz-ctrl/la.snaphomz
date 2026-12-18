import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright config for the acceptance journeys. Kept under tests/e2e so the root stays clean;
 * run it with:
 *
 *   npx playwright test --config tests/e2e/playwright.config.ts
 *
 * By default it starts `vite preview` on the port vite.config.ts pins (5190) and reuses one that is
 * already running. Set E2E_BASE_URL to point at a server you started yourself (for example a dev
 * server on another port); the config then does not start anything.
 */
const EXTERNAL = process.env.E2E_BASE_URL;
const BASE = EXTERNAL ?? "http://localhost:5190";

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  // The journeys share one server and one browser context each; serial keeps the output readable
  // and stops five maps from competing for GPU on a laptop.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Software WebGL (no GPU in this environment) makes the first map load and each gesture slow:
  // a cold #/venice load has been measured at over a minute. The timeout is generous on purpose;
  // a real GPU finishes every journey in a few seconds.
  timeout: 180_000,
  expect: { timeout: 15_000 },
  // The HTML report is written under test-results (gitignored); the tracked tests/e2e/report/index.html
  // is a committed sample, not the live report, so it is never overwritten by a run.
  reporter: [["list"], ["html", { outputFolder: "../test-results/report", open: "never" }]],
  // Only start a server when the caller did not name one. `npm run build` must have run first:
  // preview serves dist/, so a stale dist means a stale test.
  webServer: EXTERNAL
    ? undefined
    : {
        command: "npx vite preview --port 5190 --strictPort",
        url: BASE,
        reuseExistingServer: true,
        timeout: 60_000,
        stdout: "ignore",
        stderr: "pipe",
      },
  use: {
    baseURL: BASE,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    // A real GPU is not available in CI; the software renderer still draws MapLibre.
    launchOptions: { args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  projects: [
    {
      name: "desktop-chromium",
      use: {
        ...devices["Desktop Chrome"],
        // 1024 x 640 rather than 1440 x 900: with no GPU, MapLibre rasterises every tile in
        // software, and at 1440 x 900 a single drag took 20 s and the frame loop stalled at
        // ~2 fps, which is the rasteriser rather than the app. At 1024 x 640 the same page runs
        // at 60 fps in the same browser, so the journeys measure behaviour instead of GPU speed.
        // A real GPU has no trouble at 1440 x 900; see the README.
        viewport: { width: 1024, height: 640 },
      },
    },
    // The whole suite also runs at a phone viewport. That is real coverage: the story layout,
    // the discovery list and the map chrome all change below 900 px, and a regression there would
    // otherwise go unseen. The sheet journey sets its own 390 x 844 viewport on top of this.
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
  ],
});
