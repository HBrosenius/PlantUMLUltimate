#!/usr/bin/env node
// Cross-platform replacement for an inline `VAR=value command` prefix in npm scripts (cmd.exe on Windows does not
// support it). Usage: node scripts/with-env.mjs VAR=value [VAR2=value] -- command [args...]
import { spawn } from "node:child_process";

const argv = process.argv.slice(2);
const split = argv.indexOf("--");
if (split < 0 || split === argv.length - 1) {
  console.error("Usage: with-env.mjs VAR=value ... -- command [args...]");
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
const commandLine = argv
  .slice(split + 1)
  .map((part) => (/\s/.test(part) ? `"${part}"` : part))
  .join(" ");
const child = spawn(commandLine, { stdio: "inherit", env, shell: true });
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
