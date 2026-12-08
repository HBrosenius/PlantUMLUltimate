import { prepareEditor, setSource, waitForDiagramRender } from "./editor-helpers";
import { expect, test } from "./coverage";

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
});

async function newClassDiagram(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: /Class diagram/ }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
}

test("a fresh document's version history explains itself instead of offering pointless controls", async ({ page }) => {
  await newClassDiagram(page);
  await page.getByRole("button", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Version history…" }).click();
  const dialog = page.getByRole("dialog", { name: "Version history" });
  await expect(dialog.getByText("Only the initial version is saved")).toBeVisible();
  await expect(dialog.getByText("No changes between these versions")).toHaveCount(0);
  for (const name of ["Save name", "Pin", "Set as baseline", "Delete", "Review", "Source", "Rendered"]) {
    await expect(dialog.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  await expect(dialog.getByRole("button", { name: "Import base…" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Import comparison…" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Restore this version" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeVisible();

  // Saving a checkpoint gives two versions, so the full controls return.
  await dialog.getByRole("button", { name: "Create version" }).click();
  await expect(dialog.getByRole("button", { name: "Save name", exact: true })).toBeVisible();
  await expect(dialog.getByText("Only the initial version is saved")).toHaveCount(0);
});

test("the Class inspector title is capitalised and the Split view hint stays readable beside it", async ({ page }) => {
  await newClassDiagram(page);
  await setSource(page, "@startuml\nclass Order\nclass Customer\nOrder --> Customer\n@enduml");
  await waitForDiagramRender(page);
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await page.locator('[data-class-object-id="order"]').first().click();
  const inspector = page.getByRole("complementary", { name: "Class object inspector" });
  await expect(inspector.getByText("Class inspector", { exact: true })).toBeVisible();

  const hint = page.locator(".preview .usecase-keyboard-help").first();
  await expect(hint).toContainText("Drag the square handle to move");
  // Fully readable: the hint wraps instead of being cut off, and sits on its own line below the toolbar buttons.
  const status = page.locator(".preview .preview-tools-status").first();
  const clipped = await status.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  expect(clipped).toBe(false);
  const fit = (await page.getByRole("button", { name: "Fit diagram" }).boundingBox())!;
  const hintBox = (await hint.boundingBox())!;
  expect(hintBox.y).toBeGreaterThanOrEqual(fit.y + fit.height - 1);
  const inspectorBox = (await inspector.boundingBox())!;
  expect(hintBox.x + hintBox.width).toBeLessThanOrEqual(inspectorBox.x + 1);
  await page.screenshot({ path: test.info().outputPath("split-inspector-hint.png") });
});

test("Gantt and Sequence show a toolbar hint that is not clipped", async ({ page }) => {
  await waitForDiagramRender(page);
  const hint = page.locator(".preview .usecase-keyboard-help").first();
  await expect(hint).toContainText("Alt+←/→ shifts a day");
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: /Sequence diagram/ }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await waitForDiagramRender(page);
  await expect(hint).toContainText("drag an arrow end to reconnect");
  const status = page.locator(".preview .preview-tools-status").first();
  expect(await status.evaluate((el) => el.scrollWidth > el.clientWidth + 1)).toBe(false);
});
