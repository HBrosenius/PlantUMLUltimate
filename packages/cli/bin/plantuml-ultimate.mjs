#!/usr/bin/env node
// Launcher for the bundled CLI. The bundle is produced by `npm run build` (scripts/build.mjs) because the
// workspace packages export TypeScript source, which plain Node cannot run.
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const bundle = fileURLToPath(new URL("../dist/cli.mjs", import.meta.url));
if (!existsSync(bundle)) {
  process.stderr.write("plantuml-ultimate: the CLI is not built. Run `npm run build` in packages/cli first.\n");
  process.exitCode = 2;
} else {
  await import(pathToFileURL(bundle).href);
}
