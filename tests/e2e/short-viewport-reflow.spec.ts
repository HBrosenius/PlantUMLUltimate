import { expect, test } from "./coverage";
import { prepareEditor } from "./editor-helpers";

// WCAG 1.4.10: at 200 % and 400 % zoom on a laptop the chrome must not take the whole screen.
for (const size of [
  { width: 640, height: 400 },
  { width: 320, height: 200 },
]) {
  test(`editor and preview stay reachable at ${size.width}x${size.height}`, async ({ page }) => {
    // Create the document at a normal size, then zoom in: the diagram chooser dialog has its own short-height limits.
    await prepareEditor(page);
    await page.setViewportSize(size);
    const workspace = page.locator(".workspace").first();
    const box = await workspace.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(280);
    expect(box?.height ?? 0).toBeLessThanOrEqual(Math.max(300, size.height));
    // The page scrolls, so the workspace can be brought into view.
    await workspace.scrollIntoViewIfNeeded();
    const scrolls = await page.evaluate(() => document.scrollingElement!.scrollHeight > window.innerHeight);
    expect(scrolls).toBe(true);
    const viewMode = page.getByRole("navigation", { name: "View mode" });
    // Phone widths show one pane at a time; wider ones show both.
    if (size.width <= 600) await viewMode.getByRole("button", { name: "Diagram", exact: true }).click();
    const preview = await page.locator(".diagram").first().boundingBox();
    expect(preview?.height ?? 0).toBeGreaterThan(100);
    if (size.width <= 600) await viewMode.getByRole("button", { name: "Code", exact: true }).click();
    await expect(page.locator(".cm-content")).toBeVisible();
    const editor = await page.locator(".cm-editor").boundingBox();
    expect(editor?.height ?? 0).toBeGreaterThan(100);
    // Every ribbon control is still in the document and reachable by scrolling.
    await page.getByRole("button", { name: "File", exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByRole("button", { name: "File", exact: true })).toBeVisible();
  });
}

test("normal heights keep the fixed, non-scrolling page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await prepareEditor(page);
  const scrolls = await page.evaluate(() => document.scrollingElement!.scrollHeight > window.innerHeight);
  expect(scrolls).toBe(false);
});
