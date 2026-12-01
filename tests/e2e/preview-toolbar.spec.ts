import { openPreviewMenu, prepareEditor, setSource, source } from "./editor-helpers";
import { expect, test, type Page } from "./coverage";

const GANTT = source("[Design] lasts 5 days\n[Build] lasts 10 days\n[Build] starts at [Design]'s end");
const SEQUENCE =
  "@startuml\nparticipant Web\nparticipant Orders\nWeb -> Orders : Create order\nOrders --> Web : Id\n@enduml";

// Viewport 810 gives the preview about 400 px in Split; 375 is the phone width (one pane).
const widths = [
  { name: "a 400 px preview", viewport: { width: 810, height: 800 }, mode: "Split" },
  { name: "375 px", viewport: { width: 375, height: 812 }, mode: "Diagram" },
] as const;

async function newSequence(page: Page) {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Sequence diagram" }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
}

async function showMode(page: Page, mode: string) {
  await page.getByRole("navigation", { name: "View mode" }).getByRole("button", { name: mode, exact: true }).click();
}

/** The toolbar is one row, nothing is clipped, and the buttons stay inside the toolbar. */
async function expectOneUnclippedRow(page: Page) {
  const tools = page.locator(".preview-tools");
  await expect(tools).toBeVisible();
  const result = await page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>(".preview-tools")!;
    const box = bar.getBoundingClientRect();
    const buttons = [...bar.querySelectorAll<HTMLElement>(".preview-tools-row button")].filter(
      (button) => button.getClientRects().length > 0,
    );
    return {
      rows: new Set(buttons.map((button) => Math.round(button.getBoundingClientRect().top))).size,
      clipped: buttons.filter((button) => button.scrollWidth > button.clientWidth).map((button) => button.textContent),
      outside: buttons
        .filter((button) => {
          const rect = button.getBoundingClientRect();
          return rect.left < box.left - 0.5 || rect.right > box.right + 0.5;
        })
        .map((button) => button.textContent),
      height: document.querySelector<HTMLElement>(".preview-tools-row")!.getBoundingClientRect().height,
      pageOverflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  expect(result.rows).toBe(1);
  expect(result.clipped).toEqual([]);
  expect(result.outside).toEqual([]);
  expect(result.height).toBeLessThanOrEqual(44);
  expect(result.pageOverflow).toBe(false);
}

for (const width of widths) {
  test.describe(`at ${width.name}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await prepareEditor(page);
    });

    test("the Gantt toolbar is one unclipped row", async ({ page }) => {
      await setSource(page, GANTT);
      await page.setViewportSize(width.viewport);
      await showMode(page, width.mode);
      await expectOneUnclippedRow(page);
      // Nothing else stacks above the diagram: no tip row, no options row until asked for.
      await expect(page.locator(".gantt-options")).toBeHidden();
      await expect(page.locator(".gantt-controls-help")).toHaveCount(0);
      const above = await page.evaluate(
        () =>
          document.querySelector(".preview-viewport")!.getBoundingClientRect().top -
          document.querySelector(".preview")!.getBoundingClientRect().top,
      );
      expect(above).toBeLessThanOrEqual(60);
    });

    test("the Sequence toolbar is one unclipped row, with and without a selection", async ({ page }) => {
      await newSequence(page);
      await setSource(page, SEQUENCE);
      await page.setViewportSize(width.viewport);
      await showMode(page, width.mode);
      await expectOneUnclippedRow(page);
      await page.locator("[data-sequence-message-id]").first().click({ force: true });
      await expect(page.locator(".sequence-selection-label")).toBeVisible();
      await expectOneUnclippedRow(page);
    });
  });
}

test.describe("overflow menu", () => {
  test.beforeEach(async ({ page }) => {
    await prepareEditor(page);
  });

  test("Gantt commands work by mouse, and the first-run tip lives in the menu", async ({ page }) => {
    await setSource(page, GANTT);
    // The tip is no longer a row above the diagram; the More button carries a marker until it is dismissed.
    await expect(page.locator(".preview-more [data-more-indicator]")).toBeVisible();
    const menu = await openPreviewMenu(page);
    await expect(menu.getByRole("note")).toContainText("Two-finger scroll pans");
    for (const name of ["Show selected", "Go to today", /^Diagram options/])
      await expect(menu.locator('[role^="menuitem"]', { hasText: name })).toBeVisible();
    await expect(menu.locator('[role^="menuitem"]', { hasText: "Ask AI…" })).toHaveCount(0);
    await menu.getByRole("menuitem", { name: "Dismiss tip" }).click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.locator(".preview-more [data-more-indicator]")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "More view options", exact: true })).toBeFocused();
    // Dismissed once, it stays dismissed.
    await page.reload();
    await expect(page.locator(".preview-tools")).toBeVisible();
    await expect(page.locator(".preview-more [data-more-indicator]")).toHaveCount(0);
    const again = await openPreviewMenu(page);
    await expect(again.getByRole("note")).toHaveCount(0);
    await again.getByRole("menuitemcheckbox", { name: /^Diagram options/ }).click();
    await expect(page.locator(".gantt-options")).toBeVisible();
    await openPreviewMenu(page);
    await expect(page.getByRole("menuitemcheckbox", { name: /^Diagram options/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  test("Gantt commands work by keyboard with focus return and Escape", async ({ page }) => {
    await setSource(page, GANTT);
    const trigger = page.locator(".preview-tools").getByRole("button", { name: "More view options", exact: true });
    await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const menu = page.getByRole("menu", { name: "More view options" });
    // With the tip showing, the first stop is its Dismiss command.
    await expect(menu.getByRole("menuitem", { name: "Dismiss tip" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    // ArrowDown opens it too; End and Home wrap around the items; Enter runs the focused one.
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Dismiss tip" })).toBeFocused();
    await page.keyboard.press("End");
    await expect(menu.getByRole("menuitemcheckbox", { name: /^Diagram options/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator(".gantt-options")).toBeVisible();
    await expect(trigger).toBeFocused();

    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Dismiss tip" })).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowUp");
    await expect(menu.getByRole("menuitem", { name: "Go to today" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // Tab leaves the menu closed, and a click elsewhere closes it.
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Dismiss tip" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(menu).toHaveCount(0);
    await trigger.click();
    await expect(menu).toBeVisible();
    await page.locator(".preview-viewport").click({ position: { x: 5, y: 5 }, force: true });
    await expect(menu).toHaveCount(0);
  });

  test("Show selected is enabled only with a selected task and the task navigation stays inline", async ({ page }) => {
    await setSource(page, GANTT);
    const tools = page.locator(".preview-tools");
    await expect(tools.getByRole("button", { name: "Next task" })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Previous task" })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Fit diagram" })).toBeVisible();
    await expect(tools.getByRole("button", { name: /^Reset zoom, \d+%$/ })).toBeVisible();
    let menu = await openPreviewMenu(page);
    await expect(menu.getByRole("menuitem", { name: "Show selected" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await tools.getByRole("button", { name: "Next task" }).click();
    await expect(page.locator(".diagram[data-selected-task]")).toHaveAttribute("data-selected-task", /.+/);
    menu = await openPreviewMenu(page);
    await expect(menu.getByRole("menuitem", { name: "Show selected" })).toBeEnabled();
    await menu.getByRole("menuitem", { name: "Show selected" }).click();
    await expect(page.getByRole("menu")).toHaveCount(0);
  });

  test("Sequence Reorder and message actions are in the menu", async ({ page }) => {
    await newSequence(page);
    await setSource(page, SEQUENCE);
    const trigger = page.locator(".preview-tools").getByRole("button", { name: "More view options", exact: true });
    await trigger.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitemcheckbox", { name: "Reorder" })).toBeFocused();
    await expect(page.getByRole("menuitem", { name: "Mark lost" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.locator('[data-sequence-drag-hit][data-sequence-message-id="message-0"]').first().click();
    await trigger.click();
    await expect(page.getByRole("menuitem", { name: "From edge" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "To edge" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Mark lost" })).toBeVisible();
    const reorder = page.getByRole("menuitemcheckbox", { name: "Reorder" });
    await expect(reorder).toHaveAttribute("aria-checked", "false");
    await reorder.click();
    await expect(page.locator("#sequence-order-tray")).toBeVisible();
    await expect(trigger).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitemcheckbox", { name: "Reorder" })).toHaveAttribute("aria-checked", "true");
  });

  test("Ask AI is absent until the assistant is turned on in Settings", async ({ page }) => {
    await setSource(page, GANTT);
    let menu = await openPreviewMenu(page);
    await expect(menu.locator('[role^="menuitem"]', { hasText: "Ask AI…" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Settings" }).click();
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await settings.getByRole("button", { name: "AI assistant", exact: true }).click();
    await settings.getByRole("button", { name: /turn on AI assistant/i }).click();
    await settings.getByRole("button", { name: "Cancel", exact: true }).click();
    menu = await openPreviewMenu(page);
    await expect(menu.getByRole("menuitem", { name: "Ask AI…", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
  });
});

for (const kind of ["Sequence", "Class", "Use Case", "Activity", "Mindmap", "WBS", "State", "C4", "Component"]) {
  test(`${kind} keeps one toolbar row with the zoom controls by name`, async ({ page }) => {
    await prepareEditor(page);
    await page.getByRole("button", { name: "New diagram tab" }).click();
    const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
    await chooser.getByRole("button", { name: new RegExp(`^${kind}( diagram)?\\b`, "i") }).click();
    await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
    const tools = page.locator(".preview-tools");
    await expect(tools).toBeVisible();
    await expect(tools.getByRole("group", { name: "Canvas zoom" })).toBeVisible();
    for (const name of ["Fit diagram", "Zoom out", "Zoom in"])
      await expect(tools.getByRole("button", { name, exact: true })).toBeVisible();
    await expect(tools.getByRole("button", { name: /^Reset zoom, \d+%$/ })).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    await showMode(page, "Diagram");
    await expectOneUnclippedRow(page);
  });
}
