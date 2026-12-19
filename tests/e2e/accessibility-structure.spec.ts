import { expect, test } from "./coverage";
import { prepareEditor } from "./editor-helpers";

test("the page has one heading and skip links that appear on focus and move focus", async ({ page }) => {
  await prepareEditor(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("PlantUML Ultimate");

  const editorLink = page.getByRole("link", { name: "Skip to editor" });
  const box = await editorLink.boundingBox();
  expect(box === null || box.y + box.height <= 0).toBe(true);

  // It is the first focusable element in document order, so the first Tab from a fresh page reaches it.
  const firstFocusable = await page.evaluate(() =>
    document
      .querySelector('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])')
      ?.textContent?.trim(),
  );
  expect(firstFocusable).toBe("Skip to editor");
  await editorLink.focus();
  await expect(editorLink).toBeFocused();
  const shown = (await editorLink.boundingBox())!;
  expect(shown.y).toBeGreaterThanOrEqual(0);

  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-content")).toBeFocused();

  // The hrefs resolve to real ids, and the links sit in a navigation landmark.
  await expect(page.locator("#editor")).toHaveCount(1);
  await expect(page.locator("#diagram")).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Skip links" }).getByRole("link")).toHaveCount(2);
});

test("the open document tab is exposed with aria-current and a 24px close target", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  const tabs = page.locator(".document-tab > button:first-child");
  await expect(tabs).toHaveCount(2);
  await expect(page.locator('.document-tab > button[aria-current="page"]')).toHaveCount(1);
  await expect(tabs.nth(1)).toHaveAttribute("aria-current", "page");
  await tabs.nth(0).click();
  await expect(tabs.nth(0)).toHaveAttribute("aria-current", "page");
  await expect(tabs.nth(1)).not.toHaveAttribute("aria-current");

  const close = page.getByRole("button", { name: /^Close / }).first();
  const closeBox = (await close.boundingBox())!;
  expect(closeBox.width).toBeGreaterThanOrEqual(24);
  expect(closeBox.height).toBeGreaterThanOrEqual(24);
});

test("the code and diagram divider resizes with the keyboard", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "Split", exact: true }).click();
  const divider = page.getByRole("separator", { name: "Code and diagram divider" });
  await expect(divider).toHaveAttribute("aria-valuemin", "20");
  await expect(divider).toHaveAttribute("aria-valuemax", "80");
  await divider.focus();
  const before = Number(await divider.getAttribute("aria-valuenow"));
  await page.keyboard.press("ArrowRight");
  await expect(divider).toHaveAttribute("aria-valuenow", String(before + 5));
  await page.keyboard.press("End");
  await expect(divider).toHaveAttribute("aria-valuenow", "80");
  await page.keyboard.press("Home");
  await expect(divider).toHaveAttribute("aria-valuenow", "20");
});
