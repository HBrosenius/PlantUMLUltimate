import { openRibbonGroup, fillSource, prepareEditor, readEditorSource, waitForDiagramRender } from "./editor-helpers";
import { expect, test } from "./coverage";

async function prepareWbs(page: Parameters<typeof prepareEditor>[0]) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await fillSource(
    page,
    `@startwbs\n* Delivery\n** Platform\n*** Deep leaf\n${Array.from({ length: 12 }, (_, i) => `** Workstream ${i + 1}\n*** Deliverable ${i + 1}`).join("\n")}\n@endwbs`,
  );
  await waitForDiagramRender(page);
}

test("searches displayed ancestry and keeps a hierarchical outline docked while navigating", async ({ page }) => {
  test.setTimeout(60_000);
  await prepareWbs(page);
  const original = await readEditorSource(page);
  await openRibbonGroup(page, "View", "Navigation and panels");
  await page.getByRole("button", { name: "Outline", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Diagram outline", exact: true });
  await modal.getByLabel("Search diagram elements").fill("Delivery Platform");
  await expect(modal.getByRole("button", { name: /Deep leaf/ })).toBeVisible();
  await modal.getByRole("button", { name: "Clear outline search", exact: true }).click();
  await modal.getByRole("button", { name: "Dock outline", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Diagram outline", exact: true });
  await expect(modal).toBeHidden();
  const root = dock.getByRole("button", { name: /^Delivery WBS node/ });
  const leaf = dock.getByRole("button", { name: /^Deep leaf WBS node/ });
  expect(parseFloat(await leaf.evaluate((element) => getComputedStyle(element).paddingInlineStart))).toBeGreaterThan(
    parseFloat(await root.evaluate((element) => getComputedStyle(element).paddingInlineStart)),
  );
  await dock.getByLabel("Search diagram elements").fill("Deep leaf");
  await expect(page.locator('.diagram [data-outline-match="true"]').first()).toBeVisible();
  await leaf.click();
  await expect(dock).toBeVisible();
  await expect(
    page
      .getByRole("complementary", { name: /WBS node inspector/ })
      .locator("textarea")
      .first(),
  ).toHaveValue("Deep leaf");
  expect(await readEditorSource(page)).toBe(original);
  await page.screenshot({ path: "test-results/a23-docked-outline.png" });
  await dock.getByRole("button", { name: "Clear outline search", exact: true }).click();
  await expect(page.locator('[data-outline-match="true"]')).toHaveCount(0);
  await page.setViewportSize({ width: 800, height: 720 });
  await expect(dock).toBeHidden();
  await expect(modal).toBeVisible();
  await expect(modal.getByRole("button", { name: "Dock outline", exact: true })).toHaveCount(0);
  await modal.getByRole("button", { name: "Close diagram outline", exact: true }).click();
});

test("scopes Find to canvas focus, preserves source search and keeps diagram view while revealing", async ({
  page,
}) => {
  await prepareEditor(page);
  const original = await readEditorSource(page);
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(page.locator(".cm-search")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Find in diagram", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Diagram", exact: true }).click();
  await page.locator('.diagram [tabindex="0"]').first().focus();
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("complementary", { name: "Find in diagram", exact: true });
  await expect(find.getByLabel("Search diagram elements")).toBeFocused();
  await find.getByLabel("Search diagram elements").fill("Architecture");
  // The starter's dependencies mention Architecture too, so narrow to tasks.
  await find.getByLabel("Filter diagram element type").selectOption("task");
  await expect(find.getByRole("listitem")).toHaveCount(1);
  await expect(page.locator('[data-task-id="architecture"][data-outline-match="true"]').first()).toBeVisible();
  await page.screenshot({ path: "test-results/a23-canvas-find.png" });
  await find.getByRole("button", { name: /Architecture/ }).click();
  await expect(page.locator('[data-task-id="architecture"]')).toHaveAttribute("data-selected", "true");
  await expect(page.locator(".cm-content")).toHaveCount(0);
  await page.locator('.diagram [tabindex="0"]').first().focus();
  await page.keyboard.press("Escape");
  await expect(find).toBeHidden();
  await expect(page.getByRole("complementary", { name: "Task inspector", exact: true })).toBeVisible();
  await expect(page.locator('[data-outline-match="true"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Code", exact: true }).click();
  expect(await readEditorSource(page)).toBe(original);
});

test("retains the modal on phones with clear search and filter-aware empty states", async ({ page }) => {
  await prepareEditor(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openRibbonGroup(page, "View", "Navigation and panels");
  await page.getByRole("button", { name: "Outline", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Diagram outline", exact: true });
  await expect(modal.getByRole("button", { name: "Dock outline", exact: true })).toHaveCount(0);
  await modal.getByLabel("Filter diagram element type").selectOption("task");
  await modal.getByLabel("Search diagram elements").fill("no such element");
  await expect(modal).toContainText("Try All types");
  await modal.getByRole("button", { name: "Clear outline search", exact: true }).click();
  await expect(modal.getByRole("listitem")).not.toHaveCount(0);
  await expect(modal.locator("footer")).toBeInViewport();
  await page.screenshot({ path: "test-results/a23-outline-phone.png" });
  await modal.getByRole("button", { name: "Close diagram outline", exact: true }).click();
  await openRibbonGroup(page, "View", "Navigation and panels");
  await page.getByRole("button", { name: "Find in diagram", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Find in diagram", exact: true })).toBeVisible();
});

test("lists mindmap nodes in the outline and selects one in the diagram", async ({ page }) => {
  test.setTimeout(60_000);
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Mindmap", exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await fillSource(page, "@startmindmap\n* Launch\n** Plan\n*** Budget\n-- Sales\n@endmindmap");
  await waitForDiagramRender(page);
  const original = await readEditorSource(page);
  await openRibbonGroup(page, "View", "Navigation and panels");
  await page.getByRole("button", { name: "Outline", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Diagram outline", exact: true });
  await modal.getByLabel("Search diagram elements").fill("Launch Plan");
  await expect(modal.getByRole("button", { name: /Budget/ })).toBeVisible();
  await modal.getByRole("button", { name: /Budget/ }).click();
  await expect(
    page.getByRole("complementary", { name: "Mindmap node inspector" }).locator("textarea").first(),
  ).toHaveValue("Budget");
  expect(await readEditorSource(page)).toBe(original);
});

test("lists C4 elements and relationships in the outline, searches and selects one", async ({ page }) => {
  test.setTimeout(60_000);
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "C4 diagram", exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await fillSource(
    page,
    '@startuml\n!include <C4/C4_Container>\nPerson(user, "Customer")\nSystem_Boundary(shop, "Web shop") {\n  Container(web, "Web app", "React")\n}\nRel(user, web, "Uses")\n@enduml',
  );
  const original = await readEditorSource(page);
  await openRibbonGroup(page, "View", "Navigation and panels");
  await page.getByRole("button", { name: "Outline", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Diagram outline", exact: true });
  await expect(modal.getByRole("button", { name: /^Customer/ })).toBeVisible();
  await expect(modal.getByRole("button", { name: /^Web shop/ })).toBeVisible();
  await expect(modal.getByRole("button", { name: /^Uses/ })).toBeVisible();
  // Each element is listed once, by its label: the alias occurrences ("user", "web" · Element) are not outline rows.
  await expect(modal.getByRole("button", { name: /Element/ })).toHaveCount(0);
  await expect(modal.getByRole("button", { name: /^(Customer|user)\b/i })).toHaveCount(1);
  await modal.getByLabel("Search diagram elements").fill("Web app");
  await expect(modal.getByRole("button", { name: /^Web app/ })).toBeVisible();
  await expect(modal.getByRole("button", { name: /^Customer/ })).toHaveCount(0);
  await modal.getByRole("button", { name: /^Web app/ }).click();
  await expect(page.getByRole("complementary", { name: "C4 element inspector" }).getByLabel("Alias")).toHaveValue(
    "web",
  );
  expect(await readEditorSource(page)).toBe(original);
});

test("lists states, transitions and notes in the outline, searches and selects one", async ({ page }) => {
  test.setTimeout(60_000);
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "State diagram", exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await fillSource(
    page,
    "@startuml\n[*] --> Idle\nstate Busy {\n  [*] --> Inner\n}\nIdle --> Busy : go\nnote right of Idle : hello\n@enduml",
  );
  const original = await readEditorSource(page);
  await openRibbonGroup(page, "View", "Navigation and panels");
  await page.getByRole("button", { name: "Outline", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Diagram outline", exact: true });
  await expect(modal.getByRole("button", { name: /^Idle/ })).toBeVisible();
  await expect(modal.getByRole("button", { name: /^Busy/ }).first()).toBeVisible();
  await expect(modal.getByRole("button", { name: /^go/ })).toBeVisible();
  await modal.getByLabel("Search diagram elements").fill("Inner");
  await expect(modal.getByRole("button", { name: /^Inner/ })).toBeVisible();
  await expect(modal.getByRole("button", { name: /^Idle/ })).toHaveCount(0);
  await modal.getByRole("button", { name: /^Inner/ }).click();
  await expect(page.getByRole("complementary", { name: "State inspector" }).getByLabel("Name")).toHaveValue("Inner");
  expect(await readEditorSource(page)).toBe(original);
});
