import { defineConfig, devices } from "@playwright/test";

// Browser tests against the production build served by `vite preview`: the CSP hash, preload tags,
// hashed lazy chunks and service worker that the dev server rewrites or lacks. The build is the npm
// script's job (`npm run test:e2e:preview`), not this config's, so a stale `dist` is never rebuilt silently.
// The port differs from the dev server's 5173 so both can run at once.
export default defineConfig({
  testDir: "./tests/e2e/preview",
  timeout: process.env.CI ? 75_000 : 30_000,
  expect: { timeout: process.env.CI ? 25_000 : 8_000 },
  retries: process.env.CI ? 1 : 0,
  maxFailures: process.env.CI ? 10 : 0,
  fullyParallel: true,
  workers: process.env.CI ? 2 : Number(process.env.PW_WORKERS) || 2,
  reporter: process.env.CI ? [["list"], ["./tests/playwright-failure-reporter.ts"]] : "list",
  use: {
    baseURL: "http://127.0.0.1:5174",
    trace: process.env.CI ? "on-first-retry" : "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm --workspace @plantuml-studio/web run preview -- --host 127.0.0.1 --port 5174",
    url: "http://127.0.0.1:5174",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
