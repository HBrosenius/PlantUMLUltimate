/* global window */
/**
 * Writes tests/fixtures/kanban-svg/<name>.svg: what the app's renderer draws for each example board before the board
 * layout, which the layout's unit tests start from. Uses the app's headless renderer on a dev server started here,
 * with the layout replaced by nothing.
 * Usage: node scripts/render-kanban-fixtures.mjs
 */
import { chromium } from "@playwright/test";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { sources as more } from "./kanban-fixture-sources.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const examples = join(root, "packages", "diagram-kanban", "fixtures");
const outDir = join(root, "tests", "fixtures", "kanban-svg");

const sources = { ...more };
for (const file of (await readdir(examples)).filter((name) => name.endsWith(".puml")))
  sources[file.slice(0, -5)] = await readFile(join(examples, file), "utf8");

const server = await createServer({
  configFile: join(root, "apps", "web", "vite.config.ts"),
  root: join(root, "apps", "web"),
  server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route(/\/render\/kanban-picture\.ts/, (route) =>
    route.fulfill({ contentType: "text/javascript", body: "export const pictureLayout = async () => (svg) => svg;" }),
  );
  await page.goto(`${server.resolvedUrls.local[0]}headless.html`);
  await mkdir(outDir, { recursive: true });
  for (const [name, source] of Object.entries(sources)) {
    const result = await page.evaluate(async (source) => {
      const { HeadlessRenderer } = await import("/src/headless/session.ts");
      window.renderer ??= new HeadlessRenderer();
      return window.renderer.render({ source, kind: "kanban" });
    }, source);
    if (!result.ok) throw new Error(`${name}: ${result.error}`);
    await writeFile(join(outDir, `${name}.svg`), `${result.svg}\n`);
    console.log(name, result.svg.length);
  }
} finally {
  await browser.close();
  await server.close();
}
