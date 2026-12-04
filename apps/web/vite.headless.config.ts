import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { openIconicAsset, rendererBootstrapHash } from "./vite.config";

/**
 * The headless render harness (B6 R3): `headless.html` plus the app's own renderer modules, built to
 * `packages/cli/dist/render` for `plantuml-ultimate report`. Same engine, worker, include library, themes and
 * sanitiser as the app, none of its UI. Built by `packages/cli/scripts/build.mjs`; the app build does not use it.
 */
export default defineConfig({
  base: "/",
  publicDir: false,
  define: { __APP_VERSION__: JSON.stringify("headless") },
  plugins: [rendererBootstrapHash(), openIconicAsset()],
  worker: { format: "es" },
  build: {
    outDir: fileURLToPath(new URL("../../packages/cli/dist/render", import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 7_500,
    rollupOptions: { input: fileURLToPath(new URL("./headless.html", import.meta.url)) },
  },
});
