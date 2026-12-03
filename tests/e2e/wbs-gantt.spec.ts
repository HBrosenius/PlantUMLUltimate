import { openRibbonGroup, linkedDiagramMenu, prepareEditor, setSource } from "./editor-helpers";
import { expect, test } from "./coverage";

async function selectWbsNode(page: import("@playwright/test").Page, name: string) {
  await page.getByRole("button", { name: `Select WBS node ${name}` }).focus();
  await page.keyboard.press("Enter");
}

async function wbsNodeHit(page: import("@playwright/test").Page, name: string) {
  const id = await page.getByRole("button", { name: `Select WBS node ${name}` }).getAttribute("data-wbs-node-id");
  if (!id) throw new Error(`WBS node ${name} has no hit target`);
  return page.locator(`rect.wbs-node-hit[data-wbs-node-id="${id}"]`);
}

async function hoverWbsLabel(page: import("@playwright/test").Page, name: string) {
  const point = await page.getByRole("button", { name: `Select WBS node ${name}` }).evaluate((element) => {
    const text = element as SVGTextElement;
    const box = text.getBBox();
    const matrix = text.getScreenCTM();
    if (!matrix) return undefined;
    const screen = new DOMPoint(box.x + Math.min(5, box.width / 2), box.y + box.height / 2).matrixTransform(matrix);
    return { x: screen.x, y: screen.y };
  });
  if (!point) throw new Error(`WBS node ${name} is not visible`);
  await page.mouse.move(point.x, point.y);
}

async function expectToolbarButtonInViewport(page: import("@playwright/test").Page, name: string) {
  if (name === "Add") {
    await openRibbonGroup(page, "Insert", "Insert elements");
    await expect(page.getByRole("group", { name: "New diagram elements", exact: true })).toBeInViewport();
    return;
  }
  const button = page.getByRole("button", { name, exact: true });
  await expect(button).toBeInViewport();
}

test("converts a nested WBS into linked Gantt entries without explicit dates", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(
    page,
    "@startwbs\n*(project) Project\n**(design) Design\n***(draft) Draft\n**(build) Build\ndraft -> build\n@endwbs",
  );
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  const projectName = page.getByRole("dialog", { name: "Create document from WBS" });
  await projectName.getByLabel("Name").fill("Project delivery");
  await projectName.getByLabel("Project start date").fill("2026-09-01");
  await projectName.getByRole("button", { name: "Create Gantt chart" }).click();
  await expect(page.getByRole("navigation", { name: "Open documents" })).toContainText("Project delivery schedule");
  const existingLinks = page.getByRole("region", { name: "Existing links" });
  await expect(existingLinks).toContainText("Project delivery WBS: Design");
  await expect(existingLinks).toContainText("Project delivery schedule: Design");
  await expect(existingLinks.locator("li")).toHaveCount(4);
  const renameDialog = page.getByRole("dialog", { name: "Rename diagram" });
  await expect(async () => {
    await page.getByRole("button", { name: "Rename Project delivery WBS" }).click();
    await expect(renameDialog).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 8000 });
  await renameDialog.getByLabel("Name").fill("Work breakdown");
  await renameDialog.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Open documents" })).toContainText("Work breakdown");
  await expect(existingLinks).toContainText("Work breakdown: Design");
  await expect(existingLinks.locator("li")).toHaveCount(4);
  await page.getByRole("button", { name: "Close document navigator" }).click();
  const code = page.locator(".cm-content");
  await expect(code).toContainText("[Project] as [wbs_project] requires 5 days");
  await expect(code).toContainText("Project starts 2026-09-01");
  await expect(code).toContainText("saturday are closed");
  await expect(code).toContainText("sunday are closed");
  await expect(code).toContainText("[Design] as [wbs_design] requires 5 days");
  await expect(code).toContainText("[Draft] as [wbs_draft] requires 5 days");
  await expect(code).toContainText("[wbs_build] starts at [wbs_draft]'s end");
  await expect(code).not.toContainText("lasts 5 days");
  await page.locator('[data-task-id="wbs_design"]').first().click();
  await expect(page.locator('[data-task-id="wbs_design"]').first()).toHaveAttribute("data-project-linked", "true");
  await expect(page.locator(".diagram-link-icon")).toHaveCount(4);
  await page
    .getByRole("complementary", { name: "Task inspector" })
    .getByRole("status")
    .and(page.locator(':not([aria-label="Property commit status"])'))
    .getByText(/Linked to Design/)
    .waitFor();
  await page
    .getByRole("complementary", { name: "Task inspector" })
    .getByRole("button", { name: "Open linked WBS node: Design" })
    .click();
  await expect(page.getByRole("complementary", { name: "WBS node inspector" })).toBeVisible();
  await expect(page.locator(".diagram-link-icon")).toHaveCount(4);
  await expect(
    page
      .getByRole("complementary", { name: "WBS node inspector" })
      .getByRole("status")
      .and(page.locator(':not([aria-label="Property commit status"])')),
  ).toContainText("Linked to");
  await expect(
    page.getByRole("complementary", { name: "WBS node inspector" }).getByLabel("Linked Gantt task"),
  ).not.toContainText("Build");
  await page
    .getByRole("complementary", { name: "WBS node inspector" })
    .getByRole("button", { name: "Open linked Gantt task" })
    .click();
  await expect(
    page
      .getByRole("complementary", { name: "Task inspector" })
      .getByRole("button", { name: "Open linked WBS node: Design" }),
  ).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Task inspector" }).getByRole("combobox", { name: "Linked WBS node" }),
  ).not.toContainText("Build");
  const scheduledPreview = page.getByRole("region", { name: "Diagram preview" }).locator("svg");
  await expect(scheduledPreview).toContainText("Draft");
  await expect(scheduledPreview).not.toContainText("No starting date for the project");
  await page
    .getByRole("complementary", { name: "Task inspector" })
    .getByRole("button", { name: "Open linked WBS node: Design" })
    .click();
  await (await wbsNodeHit(page, "Design")).hover({ position: { x: 20, y: 12 } });
  await expect(page.getByRole("complementary", { name: "Task details for Design" })).toBeVisible();
  const designHover = page.getByRole("complementary", { name: "Task details for Design" });
  await expect(
    designHover.locator("dl > div").filter({ has: page.locator("dt", { hasText: /^Total slack$/ }) }),
  ).toContainText("0 working days");
  await expect(
    designHover.locator("dl > div").filter({ has: page.locator("dt", { hasText: /^Free slack$/ }) }),
  ).toContainText("0 working days");
  await selectWbsNode(page, "Build");
  await expect(page.getByRole("complementary", { name: "WBS node inspector" }).getByLabel("Label")).toHaveValue(
    "Build",
  );
  await hoverWbsLabel(page, "Build");
  await expect(page.getByRole("complementary", { name: "Task details for Build" })).toBeVisible();
  const buildHover = page.getByRole("complementary", { name: "Task details for Build" });
  await expect(
    buildHover.locator("dl > div").filter({ has: page.locator("dt", { hasText: /^Total slack$/ }) }),
  ).toContainText("0 working days");
  await expect(
    buildHover.locator("dl > div").filter({ has: page.locator("dt", { hasText: /^Free slack$/ }) }),
  ).toContainText("0 working days");
  await page.mouse.move(0, 0);
  await expect(page.getByRole("complementary", { name: "Task details for Build" })).toBeHidden();
});

test("keeps a generated task's dependency and position when completion changes", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(
    page,
    "@startwbs\n* Website redesign\n** Discovery\n*** Stakeholder interviews\n*** Content inventory\n** Design\n*** Information architecture\n*** Visual design\n** Delivery\n*** Frontend implementation\n*** Quality assurance\n@endwbs",
  );
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  const project = page.getByRole("dialog", { name: "Create document from WBS" });
  await project.getByLabel("Project start date").fill("2026-10-05");
  await project.getByRole("button", { name: "Create Gantt chart" }).click();
  await page.getByRole("button", { name: "Close document navigator" }).click();

  const code = page.locator(".cm-content");
  const dependency = "[wbs_content_inventory] starts at [wbs_discovery]'s end";
  await expect(code).toContainText(dependency);
  await page.locator('[data-task-id="wbs_content_inventory"]').first().click();
  const inspector = page.getByRole("complementary", { name: "Task inspector" });
  await expect(inspector.getByRole("textbox", { name: "Name" })).toHaveValue("Content inventory");
  const startBefore = await inspector.getByLabel("Start", { exact: true }).inputValue();
  await inspector.getByLabel("Progress (%)").fill("40");
  // Check the typed value landed before committing it. On webkit CI the field has once stayed empty after
  // fill (cause not found); this makes such a failure show here instead of as a timeout after the reopen.
  await expect(inspector.getByLabel("Progress (%)")).toHaveValue("40");
  await inspector.getByLabel("Progress (%)").blur();
  await expect(code).toContainText("is 40% completed");
  await expect(code).toContainText(dependency);
  await expect(inspector.getByLabel("Start", { exact: true })).toHaveValue(startBefore);
  await expect(inspector.getByLabel("Linked task")).toHaveValue("wbs_discovery");
  await inspector.getByRole("button", { name: "Close task inspector" }).click();
  await page.locator('[data-task-id="wbs_content_inventory"] .label-hit').click();
  await expect(inspector.getByRole("textbox", { name: "Name" })).toHaveValue("Content inventory");
  await inspector.getByRole("button", { name: "Close task inspector" }).click();
  // Reopen through the visible task after the inspector changes the preview layout.
  await page.locator('[data-task-id="wbs_content_inventory"] .bar').click();
  await expect(inspector.getByRole("textbox", { name: "Name" })).toHaveValue("Content inventory");
  await expect(inspector.getByLabel("Progress (%)")).toHaveValue("40");
  await expect(inspector.getByLabel("Start", { exact: true })).toHaveValue(startBefore);
  await expect(inspector.getByLabel("Linked task")).toHaveValue("wbs_discovery");
});

test("links an existing WBS node to an existing Gantt task", async ({ page }) => {
  await prepareEditor(page);
  await setSource(page, "@startgantt\n[Design] lasts 2 days\n@endgantt");
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n** Design\n@endwbs");
  await selectWbsNode(page, "Design");
  const inspector = page.getByRole("complementary", { name: "WBS node inspector" });
  await inspector.getByLabel("Linked Gantt task").selectOption({ label: "untitled.pumlu · Design" });
  await expect(inspector.getByLabel("Linked Gantt task")).toHaveValue(/.+:.+/);
  await expect(page.locator(".cm-content")).toContainText("(design) Design");
  await inspector.getByRole("button", { name: "Open linked Gantt task" }).click();
  await expect(
    page
      .getByRole("complementary", { name: "Task inspector" })
      .getByRole("button", { name: "Open linked WBS node: Design" }),
  ).toBeVisible();
});

test("shows unlinked work in the project and adds selected items in either direction", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n*(project) Project\n**(design) Design\n@endwbs");
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  const createProject = page.getByRole("dialog", { name: "Create document from WBS" });
  await createProject.getByLabel("Project start date").fill("2026-09-01");
  await createProject.getByRole("button", { name: "Create Gantt chart" }).click();
  await expect(page.locator(".cm-content")).toContainText("[wbs_design] starts at [wbs_project]'s end");
  await page.getByRole("button", { name: "Close document navigator" }).click();
  await openRibbonGroup(page, "Insert", "Insert elements");
  await page.getByRole("button", { name: "Task…" }).click();
  const add = page.getByRole("dialog", { name: "Add task" });
  await add.getByLabel("Name").fill("Review");
  await add.getByLabel("Starts after").selectOption({ label: "Design" });
  await add.getByRole("button", { name: "Add task" }).click();
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: /Document: / }).click();
  await page.getByRole("menu", { name: "Document" }).getByRole("menuitem", { name: "Diagram connections" }).click();
  const coverage = page.getByRole("region", { name: "WBS–Gantt coverage" });
  await expect(coverage).toContainText("Unlinked: 0 WBS nodes · 1 Gantt task");
  const review = coverage.locator("li", { hasText: "Review" });
  await review.getByRole("button", { name: "Add to WBS" }).click();
  await page
    .getByRole("dialog", { name: "Review linked work" })
    .getByRole("button", { name: "Apply linked work" })
    .click();
  await expect(page.locator(".cm-content")).toContainText("Review");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: /Document: / }).click();
  await page.getByRole("menu", { name: "Document" }).getByRole("menuitem", { name: "Diagram connections" }).click();
  await expect(coverage).toContainText("Unlinked: 0 WBS nodes · 0 Gantt tasks");
  await page.getByRole("button", { name: "Close document navigator" }).click();
  const wbsSource = await page.locator(".cm-content").innerText();
  await setSource(page, wbsSource.replace("@endwbs", "**(build) Build\n@endwbs"));
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: /Document: / }).click();
  await page.getByRole("menu", { name: "Document" }).getByRole("menuitem", { name: "Diagram connections" }).click();
  await expect(coverage).toContainText("Unlinked: 1 WBS node · 0 Gantt tasks");
  await coverage.locator("li", { hasText: "Build" }).getByRole("button", { name: "Add to Gantt" }).click();
  await page
    .getByRole("dialog", { name: "Review linked work" })
    .getByRole("button", { name: "Apply linked work" })
    .click();
  await expect(page.locator(".cm-content")).toContainText("[Build] as [wbs_build]");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: /Document: / }).click();
  await page.getByRole("menu", { name: "Document" }).getByRole("menuitem", { name: "Diagram connections" }).click();
  await expect(coverage).toContainText("Unlinked: 0 WBS nodes · 0 Gantt tasks");
});

test("links two existing unlinked items from project coverage", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n*(project) Project\n**(design) Design\n@endwbs");
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  await page
    .getByRole("dialog", { name: "Create document from WBS" })
    .getByRole("button", { name: "Create Gantt chart" })
    .click();
  await page.getByRole("button", { name: "Close document navigator" }).click();
  await openRibbonGroup(page, "Insert", "Insert elements");
  await page.getByRole("button", { name: "Task…" }).click();
  const add = page.getByRole("dialog", { name: "Add task" });
  await add.getByLabel("Name").fill("Review");
  await add.getByLabel("Starts after").selectOption({ label: "Design" });
  await add.getByRole("button", { name: "Add task" }).click();
  await page
    .getByRole("navigation", { name: "Open documents" })
    .getByRole("button", { name: /WBS Document/ })
    .click();
  const wbsSource = await page.locator(".cm-content").innerText();
  await setSource(page, wbsSource.replace("@endwbs", "**(build) Build\n@endwbs"));
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: /Document: / }).click();
  await page.getByRole("menu", { name: "Document" }).getByRole("menuitem", { name: "Diagram connections" }).click();
  const coverage = page.getByRole("region", { name: "WBS–Gantt coverage" });
  await expect(coverage).toContainText("Unlinked: 1 WBS node · 1 Gantt task");
  await coverage.locator("li", { hasText: "Build" }).getByRole("button", { name: "Link existing" }).click();
  const inspector = page.getByRole("complementary", { name: "WBS node inspector" });
  const reviewOption = await inspector
    .getByLabel("Linked Gantt task")
    .locator("option", { hasText: "Review" })
    .getAttribute("value");
  await inspector.getByLabel("Linked Gantt task").selectOption(reviewOption!);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: /Document: / }).click();
  await page.getByRole("menu", { name: "Document" }).getByRole("menuitem", { name: "Diagram connections" }).click();
  await expect(coverage).toContainText("Unlinked: 0 WBS nodes · 0 Gantt tasks");
});

test("adds an unlinked Gantt task beneath its predecessor in the WBS once", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n*(project) Project\n**(design) Design\n@endwbs");
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  await page
    .getByRole("dialog", { name: "Create document from WBS" })
    .getByRole("button", { name: "Create Gantt chart" })
    .click();
  await page.getByRole("button", { name: "Close document navigator" }).click();
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  const importButton = (await linkedDiagramMenu(page)).getByRole("button", {
    name: "Add missing Gantt tasks to WBS (0)",
  });
  await expect(importButton).toBeDisabled();
  await expectToolbarButtonInViewport(page, "Add");
  await openRibbonGroup(page, "Insert", "Insert elements");
  await page.getByRole("button", { name: "Task…" }).click();
  const addTask = page.getByRole("dialog", { name: "Add task" });
  await addTask.getByLabel("Name").fill("Review");
  await addTask.getByLabel("Starts after").selectOption({ label: "Design" });
  await addTask.getByRole("button", { name: "Add task" }).click();
  await expect(
    (await linkedDiagramMenu(page)).getByRole("button", { name: "Add missing Gantt tasks to WBS (1)" }),
  ).toBeEnabled();
  await (await linkedDiagramMenu(page)).getByRole("button", { name: "Add missing Gantt tasks to WBS" }).click();
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await expect(
    (await linkedDiagramMenu(page)).getByRole("button", { name: "Add missing Gantt tasks to WBS (0)" }),
  ).toBeDisabled();
  await expect(page.locator(".cm-content")).toContainText("as [wbs_link_review]");
  await page.locator('[data-task-id="wbs_link_review"]').first().click();
  await page
    .getByRole("complementary", { name: "Task inspector" })
    .getByRole("button", { name: "Open linked WBS node: Review" })
    .click();
  await expect(page.getByRole("complementary", { name: "WBS node inspector" })).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("***(review) Review");
  await expect(page.locator(".cm-content")).not.toContainText("design -> review");
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await expect(
    (await linkedDiagramMenu(page)).getByRole("button", { name: "Add missing WBS tasks to Gantt (0)" }),
  ).toBeDisabled();
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page
    .getByRole("navigation", { name: "Open documents" })
    .getByRole("button", { name: /schedule Document/ })
    .click();
  await expect(
    (await linkedDiagramMenu(page)).getByRole("button", { name: "Add missing Gantt tasks to WBS (0)" }),
  ).toBeDisabled();
  await page
    .getByRole("navigation", { name: "Open documents" })
    .getByRole("button", { name: /WBS Document/ })
    .click();
  await expect(page.locator(".cm-content")).toContainText("(review) Review");
  expect((await page.locator(".cm-content").textContent())?.match(/\(review\) Review/g)).toHaveLength(1);
});

for (const policy of ["keep", "delete"] as const) {
  test(`${policy === "keep" ? "keeps the WBS subtree" : "deletes both diagrams"} when deleting a linked Gantt task`, async ({
    page,
  }) => {
    await prepareEditor(page);
    await page.getByRole("button", { name: "New diagram tab" }).click();
    await page
      .getByRole("dialog", { name: "Choose a diagram type" })
      .getByRole("button", { name: "WBS diagram" })
      .click();
    await page
      .getByRole("dialog", { name: "Choose a diagram type" })
      .getByRole("button", { name: "Create diagram", exact: true })
      .click();
    await setSource(page, "@startwbs\n*(project) Project\n**(design) Design\n***(draft) Draft\n@endwbs");
    await openRibbonGroup(page, "Plan", "Linked diagrams");
    await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
    await page
      .getByRole("dialog", { name: "Create document from WBS" })
      .getByRole("button", { name: "Create Gantt chart" })
      .click();
    await page.getByRole("button", { name: "Close document navigator" }).click();
    await page.locator('[data-task-id="wbs_design"]').first().click();
    await page.getByRole("complementary", { name: "Task inspector" }).getByRole("button", { name: "Delete" }).click();
    const confirmation = page.getByRole("dialog", { name: "Delete linked Gantt work?" });
    await expect(confirmation).toContainText("2 nodes");
    await confirmation
      .getByRole("button", { name: policy === "keep" ? "Keep WBS node" : "Delete in both diagrams" })
      .click();
    await expect(page.locator(".cm-content")).not.toContainText("[Design] as [wbs_design]");
    await page
      .getByRole("navigation", { name: "Open documents" })
      .getByRole("button", { name: /WBS Document/ })
      .click();
    if (policy === "keep") {
      await expect(page.locator(".cm-content")).toContainText("(design) Design");
      await expect(page.locator(".cm-content")).toContainText("(draft) Draft");
    } else {
      await expect(page.locator(".cm-content")).not.toContainText("(design) Design");
      await expect(page.locator(".cm-content")).not.toContainText("(draft) Draft");
    }
    await page
      .getByRole("navigation", { name: "Open documents" })
      .getByRole("button", { name: /schedule Document/ })
      .click();
    await expect(page.locator(".cm-content")).not.toContainText("[Design] as [wbs_design]");
    if (policy === "keep") {
      await page
        .getByRole("navigation", { name: "Open documents" })
        .getByRole("button", { name: /WBS Document/ })
        .click();
      await openRibbonGroup(page, "Plan", "Linked diagrams");
      await (await linkedDiagramMenu(page)).getByRole("button", { name: "Add missing WBS tasks to Gantt" }).click();
      await expect(page.locator(".cm-content")).toContainText("[Design] as [wbs_design]");
    }
  });
}

for (const policy of ["keep", "delete"] as const) {
  test(`${policy === "keep" ? "keeps" : "removes"} the former Gantt task when relinking a WBS node`, async ({
    page,
  }) => {
    await prepareEditor(page);
    await page.getByRole("button", { name: "New diagram tab" }).click();
    await page
      .getByRole("dialog", { name: "Choose a diagram type" })
      .getByRole("button", { name: "WBS diagram" })
      .click();
    await page
      .getByRole("dialog", { name: "Choose a diagram type" })
      .getByRole("button", { name: "Create diagram", exact: true })
      .click();
    await setSource(page, "@startwbs\n*(project) Project\n**(design) Design\n@endwbs");
    await openRibbonGroup(page, "Plan", "Linked diagrams");
    await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
    await page
      .getByRole("dialog", { name: "Create document from WBS" })
      .getByRole("button", { name: "Create Gantt chart" })
      .click();
    await page.getByRole("button", { name: "Close document navigator" }).click();
    await expectToolbarButtonInViewport(page, "Add");
    await openRibbonGroup(page, "Insert", "Insert elements");
    await page.getByRole("button", { name: "Task…" }).click();
    const add = page.getByRole("dialog", { name: "Add task" });
    await add.getByRole("textbox", { name: "Name" }).fill("Replacement");
    await add.getByRole("textbox", { name: "Start date" }).fill("2026-09-24");
    await add.getByRole("button", { name: "Add task" }).click();
    await page.locator('[data-task-id="wbs_design"]').first().click();
    await page
      .getByRole("complementary", { name: "Task inspector" })
      .getByRole("button", { name: "Open linked WBS node: Design" })
      .click();
    const picker = page.getByRole("complementary", { name: "WBS node inspector" }).getByLabel("Linked Gantt task");
    const target = await picker.locator("option", { hasText: "Replacement" }).getAttribute("value");
    await picker.selectOption(target!);
    const dialog = page.getByRole("dialog", { name: "Change linked Gantt task?" });
    await expect(dialog).toContainText("instead of");
    await dialog
      .getByRole("button", { name: policy === "keep" ? "Keep old task unlinked" : "Remove old task" })
      .click();
    await page
      .getByRole("complementary", { name: "WBS node inspector" })
      .getByRole("button", { name: "Open linked Gantt task" })
      .click();
    await expect(page.locator(".cm-content")).toContainText("[Design] as [wbs_link_design]");
    if (policy === "keep") await expect(page.locator(".cm-content")).toContainText("[wbs_design]");
    else await expect(page.locator(".cm-content")).not.toContainText("[wbs_design]");
  });
}

test("keeps scheduled Gantt work when deleting its linked WBS node", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n*(project) Project\n**(design) Design\n@endwbs");
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  const createProject = page.getByRole("dialog", { name: "Create document from WBS" });
  await createProject.getByLabel("Project start date").fill("2026-09-01");
  await createProject.getByRole("button", { name: "Create Gantt chart" }).click();
  await page.getByRole("button", { name: "Close document navigator" }).click();
  await page.locator('[data-task-id="wbs_project"]').first().click();
  const task = page.getByRole("complementary", { name: "Task inspector" });
  await task.getByLabel("Start", { exact: true }).fill("2026-09-24");
  await task.getByLabel("Start", { exact: true }).blur();
  await expect(page.locator(".cm-content")).toContainText("[wbs_project] starts 2026-09-24");
  await page.locator('[data-task-id="wbs_design"]').first().click();
  await task.getByLabel("Progress (%)", { exact: true }).fill("60");
  await task.getByLabel("Progress (%)", { exact: true }).blur();
  await task.getByRole("button", { name: "Open linked WBS node: Design" }).click();
  await page
    .getByRole("complementary", { name: "WBS node inspector" })
    .getByRole("button", { name: "Delete subtree" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Delete linked WBS work?" });
  await expect(dialog).toContainText("1 linked Gantt task is affected");
  await dialog.getByRole("button", { name: "Keep Gantt tasks" }).click();
  await expect(page.locator(".cm-content")).not.toContainText("(design) Design");
  await page
    .getByRole("navigation", { name: "Open documents" })
    .getByRole("button", { name: /schedule Document/ })
    .click();
  await expect(page.locator(".cm-content")).toContainText("[Design] as [wbs_design]");
  await expect(page.locator(".cm-content")).toContainText("2026-09-24");
  await page.locator('[data-task-id="wbs_design"]').first().click();
  await expect(
    page
      .getByRole("complementary", { name: "Task inspector" })
      .getByRole("status")
      .and(page.locator(':not([aria-label="Property commit status"])')),
  ).toContainText("Unlinked from WBS");
});

test("deletes linked Gantt work when deleting in both diagrams", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n*(project) Project\n**(design) Design\n@endwbs");
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  await page
    .getByRole("dialog", { name: "Create document from WBS" })
    .getByRole("button", { name: "Create Gantt chart" })
    .click();
  await page.getByRole("button", { name: "Close document navigator" }).click();
  await page.locator('[data-task-id="wbs_design"]').first().click();
  await page
    .getByRole("complementary", { name: "Task inspector" })
    .getByRole("button", { name: "Open linked WBS node: Design" })
    .click();
  await page
    .getByRole("complementary", { name: "WBS node inspector" })
    .getByRole("button", { name: "Delete subtree" })
    .click();
  await page
    .getByRole("dialog", { name: "Delete linked WBS work?" })
    .getByRole("button", { name: "Delete in both diagrams" })
    .click();
  await page
    .getByRole("navigation", { name: "Open documents" })
    .getByRole("button", { name: /schedule Document/ })
    .click();
  await expect(page.locator(".cm-content")).not.toContainText("wbs_design");
});

test("marks a cyclic WBS dependency at its arrow", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n*(project) Project\n**(a) A\n**(b) B\na -> b\nb -> a\n@endwbs");
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  await page
    .getByRole("dialog", { name: "Create document from WBS" })
    .getByRole("button", { name: "Create Gantt chart" })
    .click();
  const issues = page.getByRole("region", { name: "WBS–Gantt issues" });
  await expect(issues).toContainText("would create a cycle");
  await issues.getByRole("button", { name: /would create a cycle/ }).click();
  await expect(page.getByRole("complementary", { name: "WBS arrow inspector" })).toBeVisible();
  await page.getByRole("complementary", { name: "WBS arrow inspector" }).getByRole("button", { name: /Close/ }).click();
  await page
    .getByRole("navigation", { name: "Open documents" })
    .getByRole("button", { name: /schedule Document/ })
    .click();
  await page.locator('[data-task-id="wbs_a"]').first().click();
  await page
    .getByRole("complementary", { name: "Task inspector" })
    .getByRole("button", { name: "Open linked WBS node: A" })
    .click();
  const marker = page.locator(".wbs-dependency-warning");
  await expect(marker).toHaveCount(1);
  await expect(page.locator(".wbs-preview")).toHaveAttribute("data-render-status", "idle");
  await marker.press("Enter");
  await expect(
    page
      .getByRole("complementary", { name: "WBS arrow inspector" })
      .getByRole("status")
      .and(page.locator(':not([aria-label="Property commit status"])')),
  ).toContainText("would create a cycle");
});

test("opens linked diagrams from both node context menus", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n*(project) Project\n**(design) Design\n@endwbs");
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  await page
    .getByRole("dialog", { name: "Create document from WBS" })
    .getByRole("button", { name: "Create Gantt chart" })
    .click();
  await page.getByRole("button", { name: "Close document navigator" }).click();
  await page.locator('[data-task-id="wbs_design"]').first().click({ button: "right" });
  await page
    .getByRole("menu", { name: "Symbol actions" })
    .getByRole("menuitem", { name: "Open linked WBS node" })
    .click();
  await expect(page.getByRole("complementary", { name: "WBS node inspector" })).toBeVisible();
  await expect(page.getByRole("region", { name: "WBS diagram preview" })).toHaveAttribute("data-render-status", "idle");
  await page.getByRole("button", { name: "Select WBS node Design" }).press("Shift+F10");
  await page
    .getByRole("menu", { name: "Symbol actions" })
    .getByRole("menuitem", { name: "Open linked Gantt task" })
    .click();
  await expect(page.getByRole("complementary", { name: "Task inspector" })).toContainText("Design");
});

test("opens an imported summary divider on the first click", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n** Design\n@endwbs");
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  await page
    .getByRole("dialog", { name: "Create document from WBS" })
    .getByRole("button", { name: "Create Gantt chart" })
    .click();
  const divider = page.locator('[data-divider-index="0"]').first();
  await expect(divider).toBeVisible();
  await divider.click();
  await expect(page.getByRole("complementary", { name: "Divider inspector" })).toBeVisible();
});

test("Escape closes the WBS node inspector", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n** Design\n@endwbs");
  await selectWbsNode(page, "Design");
  const inspector = page.getByRole("complementary", { name: "WBS node inspector" });
  await expect(inspector).toBeVisible();
  await inspector.getByLabel("Label").press("Escape");
  await expect(inspector).toHaveCount(0);
});

test("saves and reopens WBS and Gantt as one linked project file", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    let bytes = new Uint8Array();
    const handle = {
      name: "Linked plan.pumlu",
      getFile: async () => new File([bytes], "Linked plan.pumlu"),
      createWritable: async () => ({
        write: async (data: Uint8Array | Blob) => {
          bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : Uint8Array.from(data);
          (window as Window & { projectBytes?: number[] }).projectBytes = [...bytes];
        },
        close: async () => undefined,
      }),
    };
    Object.assign(window, { showSaveFilePicker: async () => handle });
  });
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(
    page,
    "@startwbs\n<style>\nwbsDiagram {\n  node {\n    BackgroundColor #224466\n  }\n}\n</style>\n*(plan) Plan\n**(build) Build\n@endwbs",
  );
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  const name = page.getByRole("dialog", { name: "Create document from WBS" });
  await name.getByLabel("Name").fill("Linked plan");
  await name.getByRole("button", { name: "Create Gantt chart" }).click();
  await page.getByRole("button", { name: "Rename Linked plan WBS" }).click();
  const rename = page.getByRole("dialog", { name: "Rename diagram" });
  await rename.getByLabel("Name").fill("Work breakdown");
  await rename.getByRole("button", { name: "Rename", exact: true }).click();
  await page.getByRole("button", { name: "Close document navigator" }).click();
  await page.locator('[data-task-id="wbs_plan"]').first().click();
  const task = page.getByRole("complementary", { name: "Task inspector" });
  await task.getByLabel("Start", { exact: true }).fill("2026-09-23");
  await task.getByLabel("Start", { exact: true }).blur();
  await page.locator('[data-task-id="wbs_build"]').first().click();
  await task.getByLabel("Progress (%)", { exact: true }).fill("60");
  await task.getByLabel("Progress (%)", { exact: true }).blur();
  if (!(await task.getByRole("button", { name: "+ Add person" }).isVisible()))
    await task.getByText("Resources", { exact: true }).click();
  await task.getByRole("button", { name: "+ Add person" }).click();
  await task.getByLabel("Person name").fill("Alice");
  await task.getByLabel("Person name").blur();
  await expect(page.locator(".cm-content")).toContainText("2026-09-23");
  await expectToolbarButtonInViewport(page, "File");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Save", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as Window & { projectBytes?: number[] }).projectBytes?.length ?? 0))
    .toBeGreaterThan(100);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Document: Linked plan" }).click();
  await page.getByRole("menu", { name: "Document" }).getByRole("menuitem", { name: "Diagram connections" }).click();
  const projectNavigator = page.getByRole("complementary", { name: "Document navigator" });
  await expect(projectNavigator.locator(".project-save-status")).toHaveText("Saved");
  await expect(projectNavigator.locator(".project-index-status")).toHaveText("Links current");
  await expect(projectNavigator.locator(".project-save-status")).toHaveText("Saved");
  // Closing the schedule view must not revert its edited source when the whole project is saved again.
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Close Linked plan schedule in Linked plan", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Close Linked plan schedule in Linked plan", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Save", exact: true }).click();
  await expect(projectNavigator.locator(".project-save-status")).toHaveText("Saved");
  const bytes = await page.evaluate(() => (window as Window & { projectBytes?: number[] }).projectBytes!);

  const context = await browser.newContext();
  await context.addInitScript((saved: number[]) => {
    const handle = {
      name: "Linked plan.pumlu",
      getFile: async () => new File([new Uint8Array(saved)], "Linked plan.pumlu"),
    };
    Object.assign(window, { showOpenFilePicker: async () => [handle] });
  }, bytes);
  try {
    const reopened = await context.newPage();
    await reopened.goto("/");
    const welcome = reopened.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });
    const chooser = reopened.getByRole("dialog", { name: "Choose a diagram type" });
    await Promise.race([welcome.waitFor({ state: "visible" }), chooser.waitFor({ state: "visible" })]);
    if (await welcome.isVisible()) {
      await welcome.getByRole("radio", { name: "Diagram + code" }).check();
      await welcome.getByRole("button", { name: "Get started" }).click();
    }
    await chooser.getByRole("button", { name: "Gantt diagram" }).click();
    await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
    await reopened.getByRole("button", { name: "File", exact: true }).click();
    await reopened.getByRole("menuitem", { name: "Open", exact: true }).click();
    await reopened.getByRole("menu", { name: "Open" }).getByRole("menuitem", { name: "Document…" }).click();
    const navigator = reopened.getByRole("complementary", { name: "Document navigator" });
    await expect(navigator).toContainText("Work breakdown");
    await expect(navigator).toContainText("Linked plan schedule");
    await expect(navigator.getByRole("region", { name: "Existing links" }).locator("li")).toHaveCount(2);
    await expect(navigator.getByRole("region", { name: "WBS–Gantt coverage" })).toContainText(
      "Unlinked: 0 WBS nodes · 0 Gantt tasks",
    );
    await navigator.getByRole("button", { name: "Linked plan schedule: Build" }).click();
    await expect(reopened.getByRole("complementary", { name: "Task inspector" })).toBeVisible();
    await openRibbonGroup(reopened, "Plan", "Linked diagrams");
    await reopened.getByRole("button", { name: "Diagram connections", exact: true }).click();
    await navigator.getByRole("button", { name: "Work breakdown: Build" }).click();
    await expect(reopened.getByRole("complementary", { name: "WBS node inspector" })).toBeVisible();
    await openRibbonGroup(reopened, "Plan", "Linked diagrams");
    await reopened.getByRole("button", { name: "Diagram connections", exact: true }).click();
    await navigator.getByRole("button", { name: "Linked plan schedule: Build" }).click();
    await expect(reopened.getByRole("complementary", { name: "Task inspector" })).toBeVisible();
    await reopened.getByRole("button", { name: "Split", exact: true }).click();
    await expect(reopened.locator(".cm-content")).toContainText("2026-09-23");
    await reopened
      .getByRole("navigation", { name: "Open documents" })
      .getByRole("button", { name: /Work breakdown Document/ })
      .click();
    await selectWbsNode(reopened, "Build");
    await expect(reopened.getByRole("button", { name: "Open linked Gantt task" })).toBeVisible();
    await hoverWbsLabel(reopened, "Build");
    const hover = reopened.getByRole("complementary", { name: "Task details for Build" });
    await expect(hover).toBeVisible();
    await expect(hover).toContainText("Dates");
    await expect(hover).toContainText(/20\d{2}-\d{2}-\d{2} → 20\d{2}-\d{2}-\d{2}/);
    await expect(hover).toContainText("Duration");
    await expect(hover).toContainText("5 days");
    await expect(hover).toContainText("Complete");
    await expect(hover).toContainText("60%");
    await expect(hover).toContainText("People");
    await expect(hover).toContainText("Alice 100%");
    const progress = reopened.locator('.wbs-node-progress[aria-label="Build: 60% complete"]');
    await expect(progress).toBeVisible();
    const geometry = await progress.evaluate((element) => {
      const node = (element.previousElementSibling as SVGRectElement).getBBox();
      const track = element.querySelector<SVGRectElement>(".wbs-node-progress-track")!.getBBox();
      const fill = element.querySelector<SVGRectElement>(".wbs-node-progress-fill")!.getBBox();
      return {
        node: { x: node.x, y: node.y, right: node.x + node.width, bottom: node.y + node.height },
        track: { x: track.x, y: track.y, width: track.width, height: track.height },
        fill: { width: fill.width },
      };
    });
    expect(geometry.fill.width / geometry.track.width).toBeCloseTo(0.6);
    expect(geometry.track.x).toBeGreaterThan(geometry.node.x);
    expect(geometry.track.y).toBeGreaterThan(geometry.node.y);
    expect(geometry.track.x + geometry.track.width).toBeLessThan(geometry.node.right);
    expect(geometry.track.y + geometry.track.height).toBeLessThan(geometry.node.bottom);
    await expect(progress.locator(".wbs-node-progress-fill")).toHaveAttribute("fill", "#ffffff");
  } finally {
    await context.close();
  }
});

test("adds a task after an aliased WBS summary without invalidating the Gantt", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  await page.getByRole("button", { name: "Create Gantt chart from WBS" }).click();
  await page
    .getByRole("dialog", { name: "Create document from WBS" })
    .getByRole("button", { name: "Create Gantt chart" })
    .click();
  await page.getByRole("button", { name: "Close document navigator" }).click();
  await expectToolbarButtonInViewport(page, "Add");
  await openRibbonGroup(page, "Insert", "Insert elements");
  await page.getByRole("button", { name: "Task…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add task" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Test");
  await dialog.getByLabel("Starts after").selectOption({ label: "Project" });
  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect(page.locator(".cm-content")).toContainText("[Test] starts at [wbs_project]'s end");
  const preview = page.getByRole("region", { name: "Diagram preview" });
  await expect(preview.locator("svg")).toContainText("Test");
  await expect(preview.locator("svg")).not.toContainText("Syntax Error");
});
