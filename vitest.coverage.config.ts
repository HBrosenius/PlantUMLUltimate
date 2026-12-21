import { defineConfig } from "vitest/config";

// Coverage for the unit and component tests only (`npm run test:coverage`). It mirrors the
// excludes of `npm run test:unit`: the two Workers, which need the Cloudflare test pool, are not
// measured here. Browser (Playwright) coverage is collected separately and merged in by
// `npm run coverage:report`. Both sides use the Istanbul format so their results can be merged.
export default defineConfig({
  test: {
    exclude: [
      "**/node_modules/**",
      "tests/e2e/**",
      "apps/collaboration-worker/**",
      "apps/integration-worker/**",
      ".claude/**",
      "graft/**",
    ],
    coverage: {
      provider: "istanbul",
      reportsDirectory: "coverage/unit",
      reporter: ["text-summary", "json"],
      include: ["apps/web/src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"],
      // Web Worker entry points run in a worker thread, where neither the unit runner nor the
      // browser run's page-side collection can read coverage, so they would only show as 0%.
      // `*.testkit.*` files are fakes shared by tests (for example `fake-git-provider.testkit.ts`): test code, not app code.
      exclude: ["**/*.test.*", "**/*.testkit.*", "**/*.d.ts", "**/*.bench.*", "**/*.worker.ts"],
      // A floor for unit coverage, like the file-size budgets: raise it as tests are added, never
      // lower it. Set a little under the measured values so a refactor that moves code around
      // does not fail on rounding. Measured 66.63 / 59.59 / 60.61 / 68.27 on 20 December 2026,
      // 73.95 / 66.10 / 67.49 / 75.48 after wave 1 of the unit tests, and 79.48 / 71.99 /
      // 77.53 / 81.36 after wave 2, and 80.46 / 73.00 / 79.13 / 82.35 after wave 3.
      thresholds: {
        statements: 80.3,
        branches: 72.8,
        functions: 79.0,
        lines: 82.2,
      },
    },
  },
});
