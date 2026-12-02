import { expect, test } from "./coverage";

test("chooser routes are tabs with arrow-key navigation", async ({ page }) => {
  await page.goto("/");
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  const tabs = chooser.getByRole("tablist", { name: "Start options" });
  await expect(tabs.getByRole("tab")).toHaveText(["Create", "Open", "Examples"]);
  const create = tabs.getByRole("tab", { name: "Create", exact: true });
  await expect(create).toHaveAttribute("aria-selected", "true");
  await create.focus();
  await page.keyboard.press("ArrowRight");
  const open = tabs.getByRole("tab", { name: "Open", exact: true });
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute("aria-selected", "true");
  await expect(chooser.getByRole("button", { name: "Open file…", exact: true })).toBeVisible();
  await page.keyboard.press("End");
  const examples = tabs.getByRole("tab", { name: "Examples", exact: true });
  await expect(examples).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(create).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(examples).toHaveAttribute("aria-selected", "true");
});
