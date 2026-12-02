/* global document */
/**
 * B6 R0 spike (throwaway): render 10 diagrams with the app's own renderer path in headless Chromium and time it.
 * Drives the real app (sandboxed renderer frame -> worker -> @plantuml/core) through Playwright, with every
 * request outside the app's origin aborted. Needs a running app, for example
 *   npm --workspace @plantuml-studio/web run dev -- --host 127.0.0.1 --port 5298 --strictPort
 * or `vite preview` of a production build.
 * Usage: node scripts/spikes/render-in-chromium.mjs [baseUrl]   (default http://127.0.0.1:5298)
 * Env: SPIKE_OUT=<dir> writes each rendered SVG. The CodeMirror dev-deps path is dev-server specific; fine for a
 * spike, R3 must not depend on it.
 */
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const base = process.argv[2] ?? "http://127.0.0.1:5298";
const outDir = process.env.SPIKE_OUT;
const file = (p) => readFileSync(join(root, p), "utf8");
// [name, chooser button, source]
const diagrams = [
  [
    "sequence",
    "Sequence diagram",
    "@startuml\nAlice -> Gateway: login(user, pass)\nGateway -> Backend: login(user, pass)\nBackend --> Alice: token\n@enduml\n",
  ],
  ["class", "Class diagram", "@startuml\nclass User {\n  +name: String\n}\nclass Order\nUser --> Order\n@enduml\n"],
  [
    "c4-container",
    "C4 diagram",
    file("tests/fixtures/c4-svg/starter-container.puml").replace("web shop", "web shop v2"),
  ],
  ["c4-context", "C4 diagram", file("tests/fixtures/c4-svg/starter-context.puml")],
  ["state", "State diagram", file("tests/fixtures/state-svg/01-simple.puml")],
  ["gantt", "Gantt diagram", file("tests/fixtures/gantt-formatter-complete.puml")],
  ["mindmap", "Mindmap", file("tests/fixtures/mindmap-svg/01-basic.puml")],
  [
    "usecase",
    "Use Case diagram",
    "@startuml\nactor User\nUser --> (Log in)\n(Log in) .> (Check password) : include\n@enduml\n",
  ],
  [
    "activity",
    "Activity diagram",
    "@startuml\nstart\n:Read file;\nif (valid?) then (yes)\n  :Render;\nelse (no)\n  :Report;\nendif\nstop\n@enduml\n",
  ],
  ["gantt-large", "Gantt diagram", file("tests/fixtures/weekend-aware-large.puml")],
];

const t0 = performance.now();
const browser = await chromium.launch({ headless: true });
const launchMs = performance.now() - t0;
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await context.newPage();
const blocked = [];
await page.route("**/*", (route) => {
  const url = route.request().url();
  if (url.startsWith(base) || url.startsWith("blob:") || url.startsWith("data:") || url.startsWith("about:"))
    return route.continue();
  blocked.push(url);
  return route.abort();
});

const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
const create = async (button) => {
  await chooser.getByRole("button", { name: button, exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await page.locator(".cm-content").waitFor({ timeout: 20_000 });
};
const snapshot = () =>
  page.evaluate(() => ({
    svg: document.querySelector(".diagram svg")?.outerHTML ?? "",
    status: document.querySelector(".preview[data-render-status]")?.getAttribute("data-render-status"),
  }));
const setSource = (value) =>
  page.evaluate(async (v) => {
    const { EditorView } = await import("/node_modules/.vite/deps/@codemirror_view.js");
    const view = EditorView.findFromDOM(document.querySelector(".cm-editor"));
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
  }, value);

const tNav = performance.now();
await page.goto(base + "/");
const onboarding = page.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });
await Promise.race([onboarding.waitFor({ state: "visible" }), chooser.waitFor({ state: "visible" })]);
if (await onboarding.isVisible()) {
  await onboarding.getByRole("radio", { name: "Diagram + code" }).check();
  await onboarding.getByRole("button", { name: "Get started" }).click();
}
// Cold start: navigation to the first rendered diagram (engine download, worker start, font atlas, first render).
await create(diagrams[0][1]);
await page.locator(".diagram svg").first().waitFor({ timeout: 60_000 });
const coldMs = performance.now() - tNav;

const results = [];
const total0 = performance.now();
let first = true;
for (const [name, button, text] of diagrams) {
  if (!first) {
    await page.getByRole("button", { name: "New diagram tab", exact: true }).dispatchEvent("click");
    await create(button);
  }
  first = false;
  // Wait for the template's own render to settle so the next change is clearly ours.
  await page.waitForFunction(
    () => document.querySelector(".preview[data-render-status]")?.getAttribute("data-render-status") === "idle",
  );
  const previous = (await snapshot()).svg;
  const start = performance.now();
  await setSource(text);
  let snap;
  let stableSince = 0;
  let last = "";
  for (;;) {
    snap = await snapshot();
    if (snap.status === "idle" && snap.svg && snap.svg !== previous) {
      if (snap.svg === last) {
        if (performance.now() - stableSince > 120) break;
      } else {
        last = snap.svg;
        stableSince = performance.now();
      }
    }
    if (performance.now() - start > 30_000) break;
    await page.waitForTimeout(10);
  }
  const ms = performance.now() - start - 120; // minus the stability window
  const plain = snap.svg.replace(/<[^>]+>/g, " ");
  const failed = !snap.svg || snap.status !== "idle" || /Syntax Error|\$jsException/.test(plain);
  results.push({
    name,
    ms: Math.round(ms),
    bytes: snap.svg.length,
    sha: createHash("sha256").update(snap.svg).digest("hex").slice(0, 10),
    status: snap.status,
    failed,
  });
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, `${name}.svg`), snap.svg);
  }
}
const totalMs = performance.now() - total0;
await browser.close();
console.log(
  `machine: ${os.cpus()[0].model} x${os.cpus().length}, ${(os.totalmem() / 2 ** 30).toFixed(0)} GB, ${process.platform}`,
);
console.log(
  `browser launch ${launchMs.toFixed(0)} ms; cold (navigate -> first rendered diagram) ${coldMs.toFixed(0)} ms`,
);
console.table(results);
console.log(
  `10 diagrams: ${totalMs.toFixed(0)} ms total incl. creating each tab; sum of per-diagram ms ${results.reduce((a, r) => a + r.ms, 0)}`,
);
console.log(`blocked non-local requests: ${blocked.length}`, blocked.slice(0, 5));
