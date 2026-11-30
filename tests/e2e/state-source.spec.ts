import { readFileSync } from "node:fs";
import { expect, test, type Page } from "./coverage";
import { fillSource, openRibbonGroup, prepareEditor, readEditorSource, waitForDiagramRender } from "./editor-helpers";

const corpus = JSON.parse(readFileSync("tests/fixtures/official-plantuml/state.json", "utf8")) as {
  examples: string[];
};

const chooser = (page: Page) => page.getByRole("dialog", { name: "Choose a diagram type" });
const tabs = (page: Page) => page.locator(".document-tab > button:first-child");

async function openOutline(page: Page) {
  await openRibbonGroup(page, "View", "Navigation and panels");
  await page.getByRole("button", { name: "Outline", exact: true }).click();
  return page.getByRole("dialog", { name: "Diagram outline", exact: true });
}

test("the chooser creates a State diagram that renders, says State and lists its states in the outline", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = chooser(page);
  await dialog.getByRole("button", { name: "State diagram", exact: true }).click();
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
  await waitForDiagramRender(page);
  const source = await readEditorSource(page);
  expect(source).toContain("[*] --> Idle");
  await expect(page.locator(".statusbar")).toContainText("State");
  await expect(page.locator(".diagram svg")).toContainText("Idle", { timeout: 45_000 });
  await expect(page.locator(".diagram svg")).toContainText("Working");
  await expect(page.locator(".render-notice.error")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "State diagram preview" })).toBeVisible();

  const outline = await openOutline(page);
  await expect(outline.getByRole("button", { name: /Idle/ }).first()).toBeVisible();
  await expect(outline.getByRole("button", { name: /Working/ }).first()).toBeVisible();
  await outline
    .getByRole("button", { name: /Working/ })
    .first()
    .click();
  // Selecting an entry reveals its source line and changes nothing.
  expect(await readEditorSource(page)).toBe(source);
});

test("a blank State diagram starts from an initial transition", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = chooser(page);
  await dialog.getByRole("button", { name: "State diagram", exact: true }).click();
  await dialog.getByLabel("Start with").selectOption("blank");
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await readEditorSource(page)).toBe("@startuml\n[*] --> Idle\n@enduml");
  await expect(page.locator(".statusbar")).toContainText("State");
});

test("pasted official state examples open as State and render", async ({ page }) => {
  test.setTimeout(120_000);
  await prepareEditor(page);
  // The first, a composite state with concurrent-free nesting, and one that starts with plain `state` lines.
  const examples = [corpus.examples[0]!, corpus.examples[2]!];
  for (const source of examples) {
    const count = await tabs(page).count();
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Open", exact: true }).hover();
    await page
      .getByRole("menu", { name: "Open", exact: true })
      .getByRole("menuitem", { name: "Recent files & import…", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Open existing work" });
    await dialog.getByLabel("PlantUML source", { exact: true }).fill(source);
    await expect(dialog.getByRole("status")).toContainText("Detected state diagram");
    await dialog.getByRole("button", { name: "Import source", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs(page)).toHaveCount(count + 1);
    await expect.poll(() => readEditorSource(page)).toBe(source);
    await expect(page.locator(".statusbar")).toContainText("State");
    await expect(page.getByRole("region", { name: "State diagram preview" })).toBeVisible();
    await waitForDiagramRender(page);
    await expect(page.locator(".diagram svg")).toBeVisible({ timeout: 45_000 });
    await expect(page.locator(".diagram svg")).not.toContainText("Syntax Error");
    await expect(page.locator(".render-notice.error")).toHaveCount(0);
  }
});

test("an unclosed { in a State diagram is marked and can be closed", async ({ page }) => {
  test.setTimeout(90_000);
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = chooser(page);
  await dialog.getByRole("button", { name: "State diagram", exact: true }).click();
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
  await fillSource(page, "@startuml\n[*] --> Outer\nstate Outer {\n  [*] --> Inner\n@enduml");
  await expect(page.locator(".cm-lintRange-error").first()).toBeVisible();
  const problemCount = page.getByRole("button", { name: "1 issues", exact: true });
  await expect(problemCount).toBeVisible();
  await problemCount.click();
  const problems = page.getByRole("complementary", { name: "Issues" });
  await expect(problems.locator("[data-problem-diagnostic]")).toHaveCount(1);
  await expect(problems.locator("[data-problem-diagnostic]")).toContainText("State Outer is missing }");
  await problems.locator("[data-problem-diagnostic]").click();
  const fixes = page.getByRole("list", { name: "Source fix suggestions", exact: true });
  await fixes.getByRole("button", { name: /Close composite state/ }).click();
  await expect
    .poll(() => readEditorSource(page))
    .toBe("@startuml\n[*] --> Outer\nstate Outer {\n  [*] --> Inner\n}\n@enduml");
  await expect(page.locator(".cm-lintRange-error")).toHaveCount(0);
});
