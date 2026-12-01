import {
  fitDiagram,
  openRibbonGroup,
  prepareEditor,
  readEditorSource,
  setSource,
  waitForDiagramRender,
} from "./editor-helpers";
import { expect, test, type Page } from "./coverage";

const SOURCE = `@startuml
state Review {
  state Draft
}
state Idle
Idle --> Review
@enduml`;

async function openState(page: Page, source: string) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
  await dialog.getByRole("button", { name: "State diagram", exact: true }).click();
  await dialog.getByLabel("Start with").selectOption("blank");
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
  await setSource(page, source);
  await expect(page.locator(".state-semantic-hit").first()).toBeAttached({ timeout: 45_000 });
}

const expectSource = (page: Page, expected: string) =>
  expect.poll(() => readEditorSource(page), { timeout: 20_000 }).toBe(expected);

/** Waits until the picture shows the latest source again, then fits it so every target is in view. */
async function settle(page: Page) {
  await waitForDiagramRender(page);
  await expect(page.locator(".state-semantic-hit").first()).toBeAttached();
  await fitDiagram(page);
}

const hit = (page: Page, key: string) => page.locator(`.state-semantic-hit[data-state-object-id="${key}"]`);
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true }).click();

async function insert(page: Page, name: string) {
  await openRibbonGroup(page, "Insert", "Insert elements");
  await page.getByRole("button", { name, exact: true }).click();
}

test("adds a region, puts a state in region 2, moves it to region 1 and adds a history target", async ({ page }) => {
  test.setTimeout(240_000);
  await openState(page, SOURCE);
  await fitDiagram(page);
  const panel = page.getByRole("complementary", { name: "State inspector" });

  // History and entry points are offered because the diagram has a composite.
  await openRibbonGroup(page, "Insert", "Insert elements");
  for (const name of ["History…", "Deep history…", "Entry point…", "Exit point…"])
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();

  // Add a region to the composite.
  await hit(page, "state:Review").click();
  await expect(panel.getByRole("button", { name: "Remove region" })).toHaveCount(0);
  await panel.getByLabel("Region separator").selectOption("--");
  await panel.getByRole("button", { name: "Add region" }).click();
  const withRegion = SOURCE.replace("  state Draft\n", "  state Draft\n  --\n");
  await expectSource(page, withRegion);
  await settle(page);

  // A state placed in region 2 is written after the separator.
  await insert(page, "State…");
  const dialog = page.getByRole("dialog", { name: "Add state", exact: true });
  await dialog.getByLabel("Name").fill("Check");
  await dialog.getByLabel("Place in").selectOption({ label: "Review, region 2" });
  await dialog.getByRole("button", { name: "Add state", exact: true }).click();
  const inSecond = withRegion.replace("  --\n", "  --\n  state Check\n");
  await expectSource(page, inSecond);
  await settle(page);

  // A region that still has a state is not removed.
  await hit(page, "state:Review").click();
  await panel.getByLabel("Region to remove").selectOption("1");
  await panel.getByRole("button", { name: "Remove region" }).click();
  await expect(panel.getByRole("alert")).toContainText("still has content");
  await expectSource(page, inSecond);

  // Move the state to region 1 from the inspector.
  await hit(page, "state:Check").click();
  await expect(panel.getByLabel("Placed in")).toHaveValue("Review#1");
  await panel.getByLabel("Placed in").selectOption({ label: "Review, region 1" });
  const inFirst = SOURCE.replace("  state Draft\n", "  state Draft\n  state Check\n  --\n");
  await expectSource(page, inFirst);
  await settle(page);

  // A transition into the history of the composite.
  await insert(page, "History…");
  const history = page.getByRole("dialog", { name: "Add state history", exact: true });
  await history.getByLabel("From", { exact: true }).selectOption("Idle");
  await history.getByLabel("Resume into").selectOption("Review");
  await history.getByLabel("Label").fill("resume");
  await history.getByRole("button", { name: "Add history", exact: true }).click();
  const withHistory = inFirst.replace("Idle --> Review\n", "Idle --> Review\nIdle --> Review[H] : resume\n");
  await expectSource(page, withHistory);
  await settle(page);

  // An entry point on the border of the composite, in region 1.
  await insert(page, "Entry point…");
  const entry = page.getByRole("dialog", { name: "Add state", exact: true });
  await entry.getByLabel("Name").fill("In1");
  await expect(entry.getByLabel("Place in")).toHaveValue("Review#0");
  await entry.getByRole("button", { name: "Add entry point", exact: true }).click();
  const withEntry = withHistory.replace("  state Check\n", "  state Check\n  state In1 <<entryPoint>>\n");
  await expectSource(page, withEntry);

  // Each step is one undo.
  await undo(page);
  await expectSource(page, withHistory);
  await undo(page);
  await expectSource(page, inFirst);
  await undo(page);
  await expectSource(page, inSecond);
  await undo(page);
  await expectSource(page, withRegion);
  await undo(page);
  await expectSource(page, SOURCE);
});
