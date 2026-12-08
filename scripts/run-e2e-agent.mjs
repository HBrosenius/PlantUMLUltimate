#!/usr/bin/env node
// Cross-platform wrapper for `npm run test:e2e:agent` (npm runs scripts through cmd.exe on Windows, which does not
// understand inline `VAR=value` prefixes). Runs Playwright with compact output on its own dev server so an agent run
// never reuses a server of another run or agent: unless PW_PORT is set, a free port is picked, and Playwright is told
// not to reuse an existing server (PW_REUSE_SERVER=0).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";

const require = createRequire(import.meta.url);
const cli = require.resolve("@playwright/test/cli");

// Binds port 0 so the OS hands out a free port, then releases it for the dev server.
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const explicitPort = Boolean(process.env.PW_PORT);
const env = {
  ...process.env,
  PW_FAILURE_MAX_CHARS: process.env.PW_FAILURE_MAX_CHARS || "1500",
  PW_PORT: process.env.PW_PORT || String(await freePort()),
  PW_REUSE_SERVER: process.env.PW_REUSE_SERVER || "0",
};

const args = [
  cli,
  "test",
  "--reporter=dot,./tests/playwright-failure-reporter.ts",
  "--max-failures=3",
  ...process.argv.slice(2),
];
console.error(
  `[e2e:agent] using port ${env.PW_PORT}${explicitPort ? " (PW_PORT)" : ""}, reuse existing server: ${env.PW_REUSE_SERVER !== "0"}`,
);
const child = spawn(process.execPath, args, { stdio: "inherit", env });
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
