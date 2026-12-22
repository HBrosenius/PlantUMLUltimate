import { expect, test } from "./coverage";
import type { Page } from "@playwright/test";
import { prepareEditor, readEditorSource, setSource, source } from "./editor-helpers";

const MARKER = "Linked marker task";
const viewer = (page: Page) => page.getByRole("dialog", { name: "Shared diagram" });
const chooser = (page: Page) => page.getByRole("dialog", { name: "Choose a diagram type" });
const onboarding = (page: Page) => page.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });

/** Copies the active diagram's link through the File menu, noting what was handed to the real clipboard. */
async function copyLink(page: Page): Promise<string> {
  await page.evaluate(() => {
    const clipboard = navigator.clipboard;
    const write = clipboard.write.bind(clipboard);
    clipboard.write = (items) => {
      const text = items[0]!.getType("text/plain").then((blob) => blob.text());
      (window as unknown as { copied: Promise<string> }).copied = text;
      return write(items);
    };
  });
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: "Copy app link" }).click();
  // Only a write the browser accepted says this.
  await expect(page.locator(".statusbar")).toContainText("Copied app link");
  return page.evaluate(() => (window as unknown as { copied: Promise<string> }).copied);
}

/** Everything the app has stored in this browser, as one string. */
function storedText(page: Page) {
  return page.evaluate(async () => {
    const found: unknown[] = [Object.entries(localStorage)];
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name!);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const store of db.objectStoreNames)
        found.push(
          await new Promise((resolve, reject) => {
            const request = db.transaction(store).objectStore(store).getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          }),
        );
      db.close();
    }
    return JSON.stringify(found);
  });
}

test("copies a link that a first-time visitor can view and then edit", async ({ page, browser, browserName }) => {
  if (browserName === "chromium") await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await prepareEditor(page);
  await setSource(page, source(`[${MARKER}] lasts 3 days`));
  const link = await copyLink(page);
  expect(link).toContain("#diagram=1.");

  const context = await browser.newContext();
  const visitor = await context.newPage();
  const requests: string[] = [];
  context.on("request", (request) => requests.push(request.url()));
  await visitor.goto(link);
  await expect(viewer(visitor)).toBeVisible();
  await expect(viewer(visitor).locator(".shared-diagram-canvas svg")).toContainText(MARKER, { timeout: 45_000 });
  await expect(viewer(visitor).getByRole("textbox", { name: "PlantUML source" })).toHaveValue(new RegExp(MARKER));
  await expect(chooser(visitor)).toHaveCount(0);
  await expect(onboarding(visitor)).toHaveCount(0);
  expect(new URL(visitor.url()).hash).toBe("");
  const origin = new URL(link).origin;
  expect(requests.filter((url) => /^https?:/.test(url) && new URL(url).origin !== origin)).toEqual([]);
  // The welcome tab is there behind the dialog; the linked diagram is nowhere in storage.
  await expect(visitor.locator(".statusbar")).toContainText("Autosaved in this browser");
  expect(await storedText(visitor)).not.toContain(MARKER);
  const tabs = visitor.locator(".document-tab");
  const before = await tabs.count();

  await viewer(visitor).getByRole("button", { name: "Edit a copy" }).click();
  await expect(viewer(visitor)).toHaveCount(0);
  await expect(tabs).toHaveCount(before + 1);
  await expect(chooser(visitor)).toHaveCount(0);
  await expect.poll(() => storedText(visitor)).toContain(MARKER);
  await visitor.reload();
  await expect(visitor.locator(".document-tab")).toHaveCount(before + 1);
  await expect(viewer(visitor)).toHaveCount(0);
  if (await chooser(visitor).isVisible()) await visitor.keyboard.press("Escape");
  const codeView = visitor
    .getByRole("navigation", { name: "View mode" })
    .getByRole("button", { name: "Split", exact: true });
  if (await codeView.isVisible()) await codeView.click();
  if (await visitor.locator(".cm-content").isVisible())
    await expect.poll(() => readEditorSource(visitor)).toContain(MARKER);
  await context.close();
});

test("says a damaged link is damaged, fits a phone, and then starts as usual", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/#diagram=1.abc");
  await expect(viewer(page).getByRole("alert")).toContainText("damaged or incomplete");
  await expect(viewer(page).getByRole("button", { name: "Edit a copy" })).toHaveCount(0);
  await expect(chooser(page)).toHaveCount(0);
  const box = (await viewer(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await viewer(page).getByRole("button", { name: "Close" }).click();
  await expect(chooser(page)).toBeVisible();

  // Pasted into the open tab: on top of the start screen, which keeps its place when the link is closed.
  await page.evaluate(() => (location.hash = "#diagram=2.abc"));
  await expect(viewer(page).getByRole("alert")).toContainText("newer version");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
  await expect(chooser(page)).toBeVisible();
});
