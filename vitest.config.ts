import { defineConfig } from "vitest/config";

/**
 * Unit tests only. The browser journeys under tests/e2e are Playwright specs and are run with
 * `npx playwright test` (see tests/e2e/README.md), so they are excluded here.
 *
 * The default environment is `node`: the reducer and the ranking are pure modules with no DOM, and
 * running them without a browser keeps the suite fast and keeps a missing jsdom out of the
 * dependency list. A test that needs a DOM opts in with `// @vitest-environment jsdom`.
 */
export default defineConfig({
  // The app's own compile-time constants, mirrored from vite.config.ts so a component that reads
  // city.ts can be rendered in a test without the Vite plugin.
  define: {
    __CITY__: JSON.stringify({ slug: "la", name: "Los Angeles", domain: "la.snaphomz.com", headline: "Know Los Angeles before you buy.", credits: "fixtures" }),
    __BUILD__: JSON.stringify("test"),
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: ["node_modules/**", "dist/**", "tests/e2e/**"],
    reporters: ["default"],
  },
});
