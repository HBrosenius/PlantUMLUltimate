import { openRibbonGroup, prepareEditor, fillSource, readEditorSource } from "./editor-helpers";
import { expect, test } from "./coverage";

test("Diagram mode exposes source without Settings", async ({ page }, testInfo) => {
  await page.goto("/");
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Sequence diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  const modes = page.getByRole("navigation", { name: "View mode" });
  await expect(modes.getByRole("button")).toHaveText(["Code", "Split", "Diagram", "Stage"]);
  await modes.getByRole("button", { name: "Diagram", exact: true }).click();
  await expect(modes.getByRole("button", { name: "Diagram", exact: true })).toHaveAttribute("aria-pressed", "true");
  await modes.getByRole("button", { name: "Code", exact: true }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  const original = await readEditorSource(page);
  await modes.getByRole("button", { name: "Split", exact: true }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await expect(page.locator(".diagram svg")).toBeVisible();
  expect(await readEditorSource(page)).toBe(original);
  await page.reload();
  await expect(page.locator(".cm-content")).toBeVisible();
  await expect(modes.getByRole("button", { name: "Split", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Settings", exact: true })
    .getByRole("button", { name: "Apply", exact: true })
    .click();
  await expect(modes.getByRole("button", { name: "Split", exact: true })).toHaveAttribute("aria-pressed", "true");
  if (testInfo.project.name === "chromium") {
    await modes.getByRole("button", { name: "Diagram", exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath("default-source-access.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(modes.getByRole("button")).toHaveText(["Code", "Diagram"]);
    await modes.getByRole("button", { name: "Code", exact: true }).click();
    await expect(page.locator(".cm-content")).toBeVisible();
  }
});

test("long Sequence starts readably and manual per-tab zoom survives edits, properties and recovery", async ({
  page,
}, testInfo) => {
  await prepareEditor(page);
  const sequence = `@startuml\nparticipant Alice\nparticipant Bob\n${Array.from({ length: 60 }, (_, i) => `Alice -> Bob: Message ${i + 1}`).join("\n")}\n@enduml`;
  await page.evaluate(() =>
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true }),
  );
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open", exact: true }).click();
  const upload = page.waitForEvent("filechooser");
  await page
    .getByRole("menu", { name: "Open", exact: true })
    .getByRole("menuitem", { name: "Diagram…", exact: true })
    .click();
  await (await upload).setFiles({ name: "long-sequence.puml", mimeType: "text/plain", buffer: Buffer.from(sequence) });
  await expect(page.locator(".diagram svg")).toContainText("Message 60");
  const hint = page.getByRole("button", { name: "Dismiss editing hint" });
  if (await hint.isVisible()) await hint.click();
  await expect(page.locator(".diagram svg")).toBeVisible();
  const reset = page.getByRole("button", { name: /Reset zoom/ });
  const label = page
    .locator(".diagram svg text")
    .filter({ hasText: /^Alice$/ })
    .first();
  const labelBounds = await label.boundingBox();
  expect(labelBounds!.height).toBeGreaterThanOrEqual(12);
  expect(labelBounds!.height).toBeLessThanOrEqual(32);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  const chosenZoom = await reset.textContent();
  if (testInfo.project.name === "chromium")
    await page.screenshot({ path: testInfo.outputPath("long-sequence-readable.png") });
  await fillSource(page, sequence.replace("Message 60", "Final response"));
  await expect(page.locator(".diagram svg")).toContainText("Final response");
  await expect(reset).toHaveText(chosenZoom!);
  await openRibbonGroup(page, "View", "Diagram settings");
  await page.getByRole("button", { name: "Diagram settings", exact: true }).click();
  await page.getByRole("button", { name: /Close.*settings/i }).click();
  await expect(reset).toHaveText(chosenZoom!);
  const tabs = page.locator(".document-tab > button:first-child");
  await tabs.first().click();
  await page.getByRole("button", { name: "Zoom out", exact: true }).click();
  const ganttZoom = await reset.textContent();
  await tabs.nth(1).click();
  await expect(reset).toHaveText(chosenZoom!);
  await page.reload();
  await expect(reset).toHaveText(chosenZoom!);
  await tabs.first().click();
  await expect(reset).toHaveText(ganttZoom!);
  await tabs.nth(1).click();
  await expect(page.locator(".diagram svg")).toContainText("Final response");
  await page.getByRole("button", { name: "Fit diagram", exact: true }).click();
  await expect(reset).not.toHaveText(chosenZoom!);
  await expect(page.locator(".cm-content")).toContainText("Final response");
  if (testInfo.project.name === "chromium") await page.screenshot({ path: testInfo.outputPath("explicit-fit.png") });
});

test("initial fitting completes for every preview family", async ({ page }) => {
  await prepareEditor(page);
  for (const kind of ["Gantt", "WBS", "Sequence", "Use Case", "Class", "Component", "Activity"]) {
    if (kind !== "Gantt") {
      await page.getByRole("button", { name: "New diagram tab" }).click();
      await page
        .getByRole("dialog", { name: "Choose a diagram type" })
        .getByRole("button", { name: `${kind} diagram` })
        .click();
      await page
        .getByRole("dialog", { name: "Choose a diagram type" })
        .getByRole("button", { name: "Create diagram", exact: true })
        .click();
    }
    await expect(page.locator(".diagram svg")).toBeVisible();
    // The automatic fit is stored as the document's zoom but is not the user's choice, so it stays uninitialised
    // (and refits next time) until the user zooms.
    const stored = () =>
      page.evaluate(async () => {
        const modulePath = "/src/workspace-storage.ts";
        const storage = await import(modulePath);
        const workspace = await storage.loadWorkspace();
        const active = workspace.documents.find(
          (document: { id: string }) => document.id === workspace.activeDocumentId,
        );
        return { zoom: Math.round((active?.zoom ?? 0) * 100), initialized: active?.zoomInitialized };
      });
    await expect
      .poll(async () => {
        const shown = parseInt((await page.getByRole("button", { name: /Reset zoom/ }).textContent()) ?? "0", 10);
        const saved = await stored();
        return saved.zoom === shown && saved.initialized !== true;
      })
      .toBe(true);
    await page.getByRole("button", { name: "Fit diagram", exact: true }).click();
    await expect.poll(async () => (await stored()).initialized).toBe(true);
  }
});
