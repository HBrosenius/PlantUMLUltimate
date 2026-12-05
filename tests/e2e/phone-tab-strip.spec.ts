import { expect, test, type Page } from "./coverage";
import { prepareEditor } from "./editor-helpers";

async function addTabs(page: Page, total: number) {
  for (let count = 1; count < total; count += 1) {
    await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
    await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(page.locator(".document-tabs .document-tab")).toHaveCount(total);
}

async function expectTabStripUsable(page: Page) {
  const viewport = page.viewportSize()!;
  const add = page.getByRole("button", { name: "New diagram tab", exact: true });
  await expect(add).toBeVisible();
  const box = (await add.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);

  const active = page.locator(".document-tabs .document-tab:has(> button.active)");
  const nav = (await page.locator(".document-tabs").boundingBox())!;
  const tab = (await active.boundingBox())!;
  expect(tab.x).toBeGreaterThanOrEqual(nav.x - 1);
  expect(tab.x + tab.width).toBeLessThanOrEqual(box.x + 1);

  const close = (await active.locator(".tab-close").boundingBox())!;
  const name = (await active.locator(".tab-name").boundingBox())!;
  expect(name.x + name.width).toBeLessThanOrEqual(close.x + 0.5);
  expect(close.x + close.width).toBeLessThanOrEqual(box.x + 1);
}

for (const total of [2, 6]) {
  test(`the phone tab strip keeps "+" reachable with ${total} tabs`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await prepareEditor(page);
    await addTabs(page, total);
    await expectTabStripUsable(page);

    // Switching to the first tab scrolls it into view; "+" is still on screen.
    await page.locator(".document-tabs .document-tab > button:not(.tab-close)").first().click();
    await expectTabStripUsable(page);

    await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
    await expect(page.locator(".document-tabs .document-tab")).toHaveCount(total + 1);
    await expectTabStripUsable(page);
  });
}
