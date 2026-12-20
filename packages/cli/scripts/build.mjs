// Builds the CLI: dist/cli.mjs (src/cli.ts and every workspace package it uses, one file) and dist/render (the
// headless render harness for `report`, built from the web app's own renderer modules by apps/web's
// vite.headless.config.ts). Playwright is not bundled: `report` loads `playwright-core` from node_modules.
import { build } from "esbuild";
import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build as viteBuild } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const web = fileURLToPath(new URL("../../../apps/web/", import.meta.url));

await build({
  entryPoints: [`${root}src/cli.ts`],
  outfile: `${root}dist/cli.mjs`,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  legalComments: "none",
  logLevel: "warning",
  external: ["playwright-core"],
});

// npm packs from the package directory, so the repository licence is copied in (git-ignored).
copyFileSync(`${root}../../LICENSE`, `${root}LICENSE`);

await viteBuild({
  root: web,
  configFile: `${web}vite.headless.config.ts`,
  logLevel: "warn",
});
