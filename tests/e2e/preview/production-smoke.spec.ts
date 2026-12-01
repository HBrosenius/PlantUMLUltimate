import { expect, test, type Page } from "../coverage";
import { openRibbonGroup, prepareEditor, waitForDiagramRender } from "../editor-helpers";

// Production-only behaviour: these run against `vite preview` (see playwright.preview.config.ts), where the
// CSP hash, preload tags, hashed lazy chunks and service worker exist. The dev server has none of them.
test.beforeEach(() => {
  test.skip(!process.env.PWA_E2E, "Requires the production preview server");
});

const resourceNames = (page: Page) =>
  page.evaluate(() => performance.getEntriesByType("resource").map((entry) => new URL(entry.name).pathname));

async function dismissChooser(page: Page) {
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser
    .waitFor({ state: "visible", timeout: 2_000 })
    .then(() => chooser.getByRole("button", { name: "Cancel" }).click())
    .catch(() => undefined);
}

test("allows the renderer bootstrap by hash, not unsafe-inline, and renders the default Gantt", async ({ page }) => {
  await prepareEditor(page);
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  const scriptSrc = policy!.split(";").find((item) => item.trim().startsWith("script-src"))!;
  expect(scriptSrc).toMatch(/'sha256-[A-Za-z0-9+/=]+'/);
  expect(scriptSrc).not.toContain("'unsafe-inline'");
  // The hash only matters if the sandboxed frame really boots under it and answers with a drawing.
  await expect(page.locator("iframe[data-renderer-channel]")).toBeAttached();
  await waitForDiagramRender(page);
  await expect(page.locator(".diagram svg")).toBeVisible();
  await expect(page.locator(".diagram svg")).not.toContainText("Syntax Error");
});

test("paints the static app-shell outline before the main chunk runs, then replaces it", async ({ page }) => {
  // Hold the entry chunk back: whatever is on screen now came from index.html alone.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  // "load" waits for the held module script, so only wait for the document to arrive.
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator(".boot-shell-status")).toHaveText("Loading…");
  await expect(page.locator(".boot-shell-preview")).toBeVisible();
  release();
  await expect(page.locator(".app .statusbar")).toBeVisible();
  await expect(page.locator(".boot-shell")).toHaveCount(0);
});

test("preloads the engine, worker and sprites, and the engine is fetched once", async ({ page }) => {
  await prepareEditor(page);
  await waitForDiagramRender(page);
  const hrefs = await page
    .locator('head link[rel="preload"][as="fetch"][crossorigin]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(hrefs).toHaveLength(3);
  expect(hrefs).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^\/assets\/plantuml-[\w-]+\.js$/),
      expect.stringMatching(/^\/assets\/canonical\.worker-[\w-]+\.js$/),
      "/openiconic.js",
    ]),
  );
  // A preload the fetch cannot reuse (wrong mode or credentials) shows up as a second download.
  const engine = hrefs.find((href) => href!.includes("/plantuml-"))!;
  expect((await resourceNames(page)).filter((name) => name === engine)).toHaveLength(1);
});

test("serves split vendor chunks and defers dialog chunks until they are opened", async ({ page }) => {
  await prepareEditor(page);
  const loaded = await resourceNames(page);
  for (const chunk of ["index", "react-vendor", "editor-vendor", "diagram-engines"])
    expect(
      loaded.some((name) => new RegExp(`^/assets/${chunk}-[\\w-]+\\.js$`).test(name)),
      chunk,
    ).toBe(true);
  expect(loaded.some((name) => name.startsWith("/assets/SettingsDialog-"))).toBe(false);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();
  expect((await resourceNames(page)).some((name) => name.startsWith("/assets/SettingsDialog-"))).toBe(true);
});

test("renders every diagram kind from the production build", async ({ page }) => {
  test.setTimeout(process.env.CI ? 180_000 : 120_000);
  await prepareEditor(page);
  for (const kind of ["Sequence", "Class", "Use Case", "Activity", "WBS", "State", "Component", "C4"]) {
    await test.step(kind, async () => {
      await page.getByRole("button", { name: "New diagram tab" }).click();
      const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
      await chooser.getByRole("button", { name: `${kind} diagram`, exact: true }).click();
      await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
      await waitForDiagramRender(page);
      await expect(page.locator(".diagram svg")).toBeVisible();
      await expect(page.locator(".diagram svg")).not.toContainText("Syntax Error");
    });
  }
});

const lazyDialogs: Array<{
  name: string;
  open: (page: Page) => Promise<void>;
  dialog: (page: Page) => ReturnType<Page["locator"]>;
}> = [
  {
    name: "Settings",
    open: (page) => page.getByRole("button", { name: "Settings" }).click(),
    dialog: (page) => page.getByRole("dialog", { name: "Settings", exact: true }),
  },
  {
    name: "Help",
    open: (page) => page.getByRole("button", { name: "Help", exact: true }).click(),
    dialog: (page) => page.getByRole("dialog", { name: /Help/ }),
  },
  {
    name: "Export",
    open: async (page) => {
      await page.getByRole("button", { name: "File", exact: true }).click();
      await page.getByRole("menuitem", { name: "Export", exact: true }).click();
      await page.getByRole("menuitem", { name: "Export…", exact: true }).click();
    },
    dialog: (page) => page.getByRole("dialog", { name: "Export preview" }),
  },
  {
    name: "Version history",
    open: async (page) => {
      await page.getByRole("button", { name: "File", exact: true }).click();
      await page.getByRole("menuitem", { name: "Version history…", exact: true }).click();
    },
    dialog: (page) => page.getByRole("dialog", { name: "Version history", exact: true }),
  },
  {
    name: "Reports",
    open: async (page) => {
      await openRibbonGroup(page, "Plan", "Planning tools");
      await page.getByRole("button", { name: "Reports…" }).click();
    },
    dialog: (page) => page.locator(".reports-dialog"),
  },
];

for (const { name, open, dialog } of lazyDialogs) {
  test(`loads the ${name} chunk on demand`, async ({ page }) => {
    await prepareEditor(page);
    await open(page);
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /^Loading .*…$/ })).toHaveCount(0);
    await expect(page.getByRole("alert").filter({ hasText: /could not be loaded/ })).toHaveCount(0);
  });
}

test.describe("a lazy chunk that cannot be fetched", () => {
  // page.route does not see requests a service worker answers, so keep the worker out of this test.
  test.use({ serviceWorkers: "block" });

  test("is contained to a notice, keeps the editor, and a reload recovers", async ({ page }) => {
    const chunk = "**/assets/SettingsDialog-*.js";
    await prepareEditor(page);
    await page.route(chunk, (route) => route.abort());
    await page.getByRole("button", { name: "Settings" }).click();
    const notice = page.getByRole("alert").filter({ hasText: /settings could not be loaded/i });
    await expect(notice).toBeVisible();
    await expect(page.locator(".cm-content")).toBeVisible();
    await expect(page.getByRole("button", { name: "New diagram tab" })).toBeVisible();
    await page.unroute(chunk);
    await notice.getByRole("button", { name: "Reload editor" }).click();
    await expect(page.locator(".cm-content")).toBeVisible();
    await dismissChooser(page);
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();
  });
});

test("installs the service worker with a versioned cache and still starts offline", async ({ page, context }) => {
  await page.goto("/");
  await dismissChooser(page);
  await page.waitForFunction(async () => Boolean((await navigator.serviceWorker.ready).active));
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await expect
    .poll(() => page.evaluate(() => caches.keys()))
    .toEqual(expect.arrayContaining([expect.stringMatching(/^plantuml-ultimate-/)]));
  // pwa.spec.ts covers the full offline flow (rendered preview, guide pages, version history); this is only
  // the one-line check that the production shell comes from the cache.
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("header.toolbar")).toContainText("PlantUML Ultimate");
});
