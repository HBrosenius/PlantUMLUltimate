import { expect, test } from "./coverage";
import { fillSource, prepareEditor } from "./editor-helpers";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

async function addTabs(page: Page, total: number) {
  for (let index = 1; index < total; index += 1) {
    await page.getByRole("button", { name: "New diagram tab" }).click();
    const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
    await chooser.getByRole("button", { name: index % 2 ? "Sequence diagram" : "Gantt diagram" }).click();
    await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
    await expect(chooser).toHaveCount(0);
  }
}

/** The tab (with its close button) is inside the strip's visible box, not clipped at either edge. */
async function expectTabFullyVisible(page: Page, index: number) {
  const strip = page.getByRole("navigation", { name: "Open documents" });
  await expect
    .poll(async () => {
      const result = await strip.evaluate((element, position) => {
        const tab = element.querySelectorAll<HTMLElement>(".document-tab")[position]!;
        const box = element.getBoundingClientRect();
        const tabBox = tab.getBoundingClientRect();
        return { left: tabBox.left - box.left, right: box.right - tabBox.right, scrollY: window.scrollY };
      }, index);
      return result.left >= -0.5 && result.right >= -0.5 && result.scrollY === 0;
    })
    .toBe(true);
}

test("keeps the active tab fully inside the strip at phone width", async ({ page }) => {
  await prepareEditor(page);
  await addTabs(page, 6);
  const strip = page.getByRole("navigation", { name: "Open documents" });
  const tabs = strip.locator(".document-tab");
  await expect(tabs).toHaveCount(6);
  // The strip really overflows, so this test would fail without scrolling the active tab into view.
  expect(await strip.evaluate((element) => element.scrollWidth > element.clientWidth + 100)).toBe(true);
  await expectTabFullyVisible(page, 5);

  await tabs.nth(0).locator("button").first().tap();
  await expect(tabs.nth(0).locator("button").first()).toHaveClass(/active/);
  await expectTabFullyVisible(page, 0);

  await tabs.nth(5).locator("button").first().tap();
  await expect(tabs.nth(5).locator("button").first()).toHaveClass(/active/);
  await expectTabFullyVisible(page, 5);

  // Keyboard activation of a tab reached by focus.
  await tabs.nth(2).locator("button").first().focus();
  await page.keyboard.press("Enter");
  await expect(tabs.nth(2).locator("button").first()).toHaveClass(/active/);
  await expectTabFullyVisible(page, 2);

  // Closing the tabs on the right of a scrolled strip leaves the active tab in view.
  await tabs.nth(5).locator(".tab-close").tap();
  await tabs.nth(4).locator(".tab-close").tap();
  await expect(tabs).toHaveCount(4);
  await expectTabFullyVisible(page, 2);
  // Closing the active tab moves activation to a neighbour that is also fully visible.
  await tabs.nth(2).locator(".tab-close").tap();
  await expect(tabs).toHaveCount(3);
  const activeIndex = await tabs.evaluateAll((all) => all.findIndex((tab) => tab.querySelector("button.active")));
  await expectTabFullyVisible(page, activeIndex);
});

test("keeps the active tab in view after a resize and after restoring the workspace", async ({ page }) => {
  await prepareEditor(page);
  await fillSource(page, "@startgantt\nProject starts 2026-09-01\n[Restored] lasts 2 days\n@endgantt");
  await addTabs(page, 6);
  const tabs = page.getByRole("navigation", { name: "Open documents" }).locator(".document-tab");
  await tabs.nth(0).locator("button").first().tap();
  await expectTabFullyVisible(page, 0);

  // Rotate to landscape and back: the strip changes width and the active tab must stay in view.
  await page.setViewportSize({ width: 320, height: 568 });
  await expectTabFullyVisible(page, 0);
  await tabs.nth(5).locator("button").first().tap();
  await page.setViewportSize({ width: 375, height: 812 });
  await expectTabFullyVisible(page, 5);

  await tabs.nth(1).locator("button").first().tap();
  await expect(tabs).toHaveCount(6);
  await expect(page.locator(".statusbar")).toContainText("Autosaved in this browser");
  await page.reload();
  await expect(tabs).toHaveCount(6);
  const activeIndex = await tabs.evaluateAll((all) => all.findIndex((tab) => tab.querySelector("button.active")));
  expect(activeIndex).toBeGreaterThanOrEqual(0);
  await expectTabFullyVisible(page, activeIndex);
});

test("keeps the phone header to a bounded height with menus, undo and redo reachable by touch and keyboard", async ({
  page,
}) => {
  await prepareEditor(page);
  const header = page.locator("header.ribbon-header");
  // Three compact rows (menu bar, actions, file line) measured at 92 px; guard against it growing back.
  expect((await header.boundingBox())!.height).toBeLessThanOrEqual(100);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const insert = page.getByRole("tab", { name: "Insert" });
  await insert.tap();
  await expect(insert).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: /^(Collapse|Expand) ribbon$/ }).tap();

  // Undo and redo are in the header, in the viewport and large enough to hit.
  await fillSource(page, "@startgantt\nProject starts 2026-09-01\n[Undo me] lasts 2 days\n@endgantt");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  await expect(undo).toBeInViewport({ ratio: 1 });
  await expect(redo).toBeInViewport({ ratio: 1 });
  const undoBox = (await undo.boundingBox())!;
  expect(undoBox.width).toBeGreaterThanOrEqual(24);
  expect(undoBox.height).toBeGreaterThanOrEqual(24);
  await expect(undo).toBeEnabled();
  await undo.tap();
  await expect(redo).toBeEnabled();
  await redo.focus();
  await page.keyboard.press("Enter");
  await expect(redo).toBeDisabled();

  // Application menus open by keyboard from their trigger.
  const file = page.getByRole("button", { name: "File", exact: true });
  await file.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(file).toBeFocused();
});
