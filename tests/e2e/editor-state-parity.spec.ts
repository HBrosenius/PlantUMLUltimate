import {
  fillSource,
  fitDiagram,
  pointInText,
  prepareEditor,
  readEditorSource,
  setSource,
  waitForDiagramRender,
} from "./editor-helpers";
import { expect, test, type Page } from "./coverage";

const SOURCE = `@startuml
[*] --> Idle
state Idle
state Busy
Idle --> Busy : go
Busy --> Idle : stop
note right of Idle : hello
@enduml`;

async function openState(page: Page, source: string, rendered = true) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
  await dialog.getByRole("button", { name: "State diagram", exact: true }).click();
  await dialog.getByLabel("Start with").selectOption("blank");
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
  if (rendered) {
    await setSource(page, source);
    await expect(page.locator(".state-semantic-hit").first()).toBeAttached({ timeout: 45_000 });
  } else await fillSource(page, source);
}

const hit = (page: Page, key: string) => page.locator(`.state-semantic-hit[data-state-object-id="${key}"]`);
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true }).click();

test("renames a state from the editor so every reference follows, and undo restores the source exactly", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openState(page, SOURCE, false);
  const reference = await pointInText(page, 4, "Idle");
  await page.mouse.click(reference.x, reference.y);
  // The initial transition, the declaration, both transitions and the note.
  await expect(page.locator(".cm-symbol-reference")).toHaveCount(5);

  await page.mouse.click(reference.x, reference.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Find references" }).click();
  const references = page.getByRole("complementary", { name: "References for Idle" });
  await expect(references).toContainText("5 occurrences");
  await references.getByRole("button", { name: "Close references" }).click();

  await page.mouse.click(reference.x, reference.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  const rename = page.getByRole("dialog", { name: "Rename State" });
  await expect(rename).toContainText("5 semantic occurrences");
  await rename.getByLabel("New name").fill("Busy");
  await expect(rename.getByRole("alert")).toHaveText("State name “Busy” is already used");
  await expect(rename.getByRole("button", { name: "Rename" })).toBeDisabled();
  await rename.getByLabel("New name").fill("two words");
  await expect(rename.getByRole("alert")).toContainText("letter or underscore");
  await expect(rename.getByRole("button", { name: "Rename" })).toBeDisabled();
  await rename.getByLabel("New name").fill("Waiting");
  await expect(rename.getByRole("alert")).toHaveCount(0);
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE.replaceAll("Idle", "Waiting"));

  await undo(page);
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE);
});

test("renames and finds references from a shape on the canvas", async ({ page }) => {
  test.setTimeout(180_000);
  await openState(page, SOURCE);
  await fitDiagram(page);
  await hit(page, "state:Busy").click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Symbol actions" });
  await menu.getByRole("menuitem", { name: "Find references" }).click();
  await expect(page.getByRole("complementary", { name: "References for Busy" })).toContainText("3 occurrences");
  await page.getByRole("button", { name: "Close references" }).click();

  await hit(page, "state:Busy").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  const rename = page.getByRole("dialog", { name: "Rename State" });
  await rename.getByLabel("New name").fill("Working");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE.replaceAll("Busy", "Working"));
  await waitForDiagramRender(page);
  await expect(hit(page, "state:Working")).toBeAttached();
  await expect(hit(page, "state:Busy")).toHaveCount(0);
  await undo(page);
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE);
});

test("shows an unclosed quote and a doubled brace as problems and fixes them", async ({ page }) => {
  test.setTimeout(90_000);
  const broken = SOURCE.replace("state Busy", 'state "Busy state as Busy');
  await openState(page, broken, false);
  await page.getByRole("button", { name: /^(?:No issues|\d+ issues??)$/ }).click();
  const problems = page.getByRole("complementary", { name: "Issues" });
  const problem = problems.locator("[data-problem-diagnostic]").filter({ hasText: "unmatched quote" });
  await expect(problem).toBeVisible();
  await problem.click();
  const fixes = page.getByRole("list", { name: "Source fix suggestions", exact: true });
  await fixes.getByRole("button", { name: /Add missing closing quote/ }).click();
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE.replace("state Busy", 'state "Busy state" as Busy'));

  const doubled = "@startuml\nstate Box {{\n  state In\n}\n@enduml";
  await fillSource(page, doubled);
  await page.getByRole("button", { name: /^\d+ issues??$/ }).click();
  await problems.locator("[data-problem-diagnostic]").filter({ hasText: "duplicated opening braces" }).click();
  await fixes.getByRole("button", { name: /Remove duplicated opening brace/ }).click();
  await expect.poll(() => readEditorSource(page)).toBe("@startuml\nstate Box {\n  state In\n}\n@enduml");
  await expect(page.getByRole("button", { name: /^\d+ issues??$/ })).toHaveCount(0);
});

test("selects several shapes, then colours, duplicates and deletes them, each as one undo step", async ({ page }) => {
  test.setTimeout(240_000);
  await openState(page, SOURCE);
  await fitDiagram(page);
  const inspector = page.getByRole("complementary", { name: "Selected elements inspector" });
  const select = async () => {
    await waitForDiagramRender(page);
    await hit(page, "state:Idle").click();
    await hit(page, "state:Busy").click({ modifiers: ["Shift"] });
    await expect(inspector.getByText("2 elements selected")).toBeVisible();
  };

  await select();
  await inspector.getByLabel("Color", { exact: true }).fill("Orange");
  await inspector.getByRole("button", { name: "Set color", exact: true }).click();
  await expect(page.locator(".statusbar")).toContainText("Updated 2 elements");
  await expect
    .poll(() => readEditorSource(page))
    .toBe(SOURCE.replace("state Idle", "state Idle #Orange").replace("state Busy", "state Busy #Orange"));
  await undo(page);
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE);

  await select();
  await inspector.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(page.locator(".statusbar")).toContainText("Duplicated");
  await expect.poll(() => readEditorSource(page)).toContain("Idle_copy --> Busy_copy : go");
  await undo(page);
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE);

  await select();
  page.once("dialog", (dialog) => void dialog.accept());
  await inspector.getByRole("button", { name: "Delete selected", exact: true }).click();
  await expect.poll(() => readEditorSource(page)).not.toContain("state Idle");
  await expect.poll(() => readEditorSource(page)).not.toContain("go");
  await undo(page);
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE);
});

test("opens the State Add dialogs and the diagram settings from the command palette", async ({ page }) => {
  test.setTimeout(90_000);
  await openState(page, SOURCE, false);
  const run = async (label: string) => {
    await page.getByRole("button", { name: "Commands", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox").fill(label);
    await expect(palette.getByRole("option").filter({ hasText: label })).toHaveCount(1);
    await palette.getByRole("combobox").press("Enter");
    await expect(palette).toBeHidden();
  };
  for (const [command, dialog] of [
    ["Add state…", "Add state"],
    ["Add composite state…", "Add state"],
    ["Add choice…", "Add state"],
    ["Add transition…", "Add state transition"],
    ["Add state note…", "Add state note"],
  ] as const) {
    await run(command);
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: dialog })).toBeHidden();
  }
  await run("Diagram settings…");
  await expect(page.getByRole("complementary", { name: "State diagram settings" })).toBeVisible();
});

test("lists the canvas gestures in the State help topic", async ({ page }) => {
  test.setTimeout(90_000);
  await openState(page, SOURCE, false);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const help = page.getByRole("dialog", { name: /Help/ });
  await help.getByRole("searchbox").fill("reconnect");
  await expect(help).toContainText("Reconnect the selected transition");
  await help.getByRole("searchbox").fill("square handle");
  await expect(help).toContainText("Move a state into a composite");
});
