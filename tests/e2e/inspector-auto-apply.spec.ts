import { prepareEditor, setSource, source } from "./editor-helpers";
import { expect, test } from "./coverage";

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
});

test("the divider inspector applies a rename when the field is left and Undo reverts it in one step", async ({
  page,
}) => {
  await setSource(page, source("[Planning] lasts 2 days\n-- Delivery --\n[Build] lasts 3 days"));
  await page.getByRole("button", { name: "Move divider Delivery" }).dispatchEvent("click");
  const inspector = page.getByRole("complementary", { name: "Divider inspector" });
  await expect(inspector.getByRole("button", { name: /^Apply|^Cancel/ })).toHaveCount(0);
  const name = inspector.getByLabel("Name");
  await name.fill("Shipping");
  await expect(page.locator(".cm-content")).not.toContainText("-- Shipping --");
  await name.press("Tab");
  await expect(page.locator(".cm-content")).toContainText("-- Shipping --");
  await expect(inspector).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".cm-content")).toContainText("-- Delivery --");
});

test("the milestone inspector applies a date at once and leaves other lines alone", async ({ page }) => {
  await setSource(page, source("[Build] starts 2026-09-01\n[Build] lasts 3 days\n[Release] happens 2026-09-08"));
  await page.locator('[data-task-id="release"] .bar').click();
  const inspector = page.getByRole("complementary", { name: "Milestone inspector" });
  await expect(inspector.getByRole("button", { name: /^Apply|^Cancel/ })).toHaveCount(0);
  await inspector.getByRole("textbox", { name: "Date", exact: true }).fill("2026-09-09");
  const content = page.locator(".cm-content");
  await expect(content).toContainText("[Release] happens 2026-09-09");
  await expect(content).not.toContainText("colored");
  await expect(content).not.toContainText("note");
  await expect(inspector).toBeVisible();
});

test("the vertical separator inspector applies a choice at once and an offset when the field is left", async ({
  page,
}) => {
  await setSource(page, source("[Build] starts 2026-09-01 and lasts 8 days\nSeparator just at [Build]'s end"));
  await page.locator('[data-vertical-separator-index="0"]').dispatchEvent("click");
  const inspector = page.getByRole("complementary", { name: "Vertical separator inspector" });
  await inspector.getByLabel("Task boundary").selectOption("start");
  await expect(page.locator(".cm-content")).toContainText("Separator just at [Build]'s start");
  const offset = inspector.getByLabel("Offset (days)");
  await offset.fill("2");
  await offset.press("Tab");
  await expect(page.locator(".cm-content")).toContainText("Separator just 2 days after [Build]'s start");
  await expect(inspector).toBeVisible();
});
