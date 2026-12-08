#!/usr/bin/env node
// Cross-platform replacement for an inline `VAR=value playwright ...` prefix in npm scripts (cmd.exe on Windows does
// not support it). Usage: node scripts/run-playwright-with-env.mjs VAR=value [VAR2=value] -- playwright <args...>
// Only Playwright is supported; it is started directly (no shell) with the arguments passed as an array.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const argv = process.argv.slice(2);
const split = argv.indexOf("--");
if (split < 0 || argv[split + 1] !== "playwright") {
  console.error("Usage: run-playwright-with-env.mjs VAR=value ... -- playwright <args...>");
  process.exit(2);
}
const env = { ...process.env };
for (const pair of argv.slice(0, split)) {
  const eq = pair.indexOf("=");
  if (eq <= 0) {
    console.error(`Expected VAR=value, got "${pair}"`);
    process.exit(2);
  }
  env[pair.slice(0, eq)] = pair.slice(eq + 1);
}
const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const child = spawn(process.execPath, [cli, ...argv.slice(split + 2)], { stdio: "inherit", env });
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
