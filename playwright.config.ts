import { defineConfig, devices } from "@playwright/test";

// PW_PORT lets a run (for example an agent in a worktree) use its own dev server instead of one on 5173.
const port = Number(process.env.PW_PORT) || 5173;
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: ["collaboration-live.spec.ts", "**/deployed/**", "**/preview/**"],
  timeout: process.env.CI ? 75_000 : 30_000,
  expect: { timeout: process.env.CI ? 25_000 : 8_000 },
  retries: process.env.CI ? 1 : 0,
  // Stop a shard with widespread failures rather than spending its full timeout retrying them.
  maxFailures: process.env.CI ? 10 : 0,
  fullyParallel: true,
  // Two workers per runner for every browser; Firefox was limited to one, which made it the slowest shards.
  // Locally four: measured on a 24-thread machine, 4 halved the time of a 102-test, three-browser run with no
  // failures, while 8 left too little CPU per render and Firefox C4 renders hit the test timeout. Override with
  // PW_WORKERS (for example PW_WORKERS=2 on a smaller machine, or 1 to debug one test at a time).
  workers: process.env.CI ? 2 : Number(process.env.PW_WORKERS) || 4,
  // The JSON report feeds scripts/playwright-flaky-summary.mjs, which lists tests that passed only on a retry.
  reporter: process.env.CI
    ? [["list"], ["./tests/playwright-failure-reporter.ts"], ["json", { outputFile: "playwright-report/results.json" }]]
    : "list",
  use: {
    baseURL: origin,
    // Avoid tracing successful first attempts in CI; retain local failure traces.
    trace: process.env.CI ? "on-first-retry" : "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command:
      process.env.PLAYWRIGHT_WEB_SERVER_COMMAND ??
      `npm --workspace @plantuml-studio/web run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: origin,
    // The agent wrapper sets PW_REUSE_SERVER=0 so a run never attaches to another run's dev server.
    reuseExistingServer: process.env.PW_REUSE_SERVER !== "0",
    timeout: 30_000,
  },
});
