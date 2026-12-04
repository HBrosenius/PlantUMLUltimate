import { openDiagramOptions, fillSource, prepareEditor } from "./editor-helpers";
import { expect, test } from "./coverage";

test.beforeEach(async ({ page }) => prepareEditor(page));

test("the Gantt toolbar with Diagram options open never covers the critical path report", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await fillSource(
    page,
    "@startgantt\nProject starts 2026-09-21\n[A] lasts 1 day and is 50% completed\n[B] lasts 1 day and starts at [A]'s end\n[C] lasts 10 days\n@endgantt",
  );
  await openDiagramOptions(page);
  await page.getByRole("button", { name: "Critical path", exact: true }).click();
  const report = page.locator(".critical-path-report");
  await expect(report).toBeVisible();
  for (const section of await page.locator(".gantt-display-section > summary").all()) await section.click();
  await expect(page.locator(".gantt-display-section[open]")).toHaveCount(2);

  const header = report.getByRole("columnheader", { name: /^Total slack/ }).getByRole("button");
  await header.click();
  await expect(report.getByRole("columnheader", { name: /^Total slack/ })).toHaveAttribute("aria-sort", /ending/);
  const summary = report.locator("> summary");
  await summary.click();
  await expect(report).not.toHaveAttribute("open", "");
  await summary.click();
  await expect(report).toHaveAttribute("open", "");

  const toolbar = await page.locator(".gantt-preview .preview-tools").boundingBox();
  const box = await report.boundingBox();
  expect(toolbar).not.toBeNull();
  expect(box).not.toBeNull();
  expect(toolbar!.y + toolbar!.height).toBeLessThanOrEqual(box!.y + 0.5);
});
