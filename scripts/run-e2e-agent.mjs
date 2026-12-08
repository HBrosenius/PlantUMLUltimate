#!/usr/bin/env node
// Cross-platform wrapper for `npm run test:e2e:agent` (npm runs scripts through cmd.exe on Windows, which does not
// understand inline `VAR=value` prefixes). Runs Playwright with compact output on its own port so an agent run never
// reuses a dev server already listening on 5173.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const cli = require.resolve("@playwright/test/cli");

const env = {
  ...process.env,
  PW_FAILURE_MAX_CHARS: process.env.PW_FAILURE_MAX_CHARS || "1500",
  PW_PORT: process.env.PW_PORT || "5199",
};

const args = [
  cli,
  "test",
  "--reporter=dot,./tests/playwright-failure-reporter.ts",
  "--max-failures=3",
  ...process.argv.slice(2),
];
console.error(`[e2e:agent] using port ${env.PW_PORT}`);
const child = spawn(process.execPath, args, { stdio: "inherit", env });
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
