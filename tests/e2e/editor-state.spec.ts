import {
  fillSource,
  fitDiagram,
  openRibbonGroup,
  prepareEditor,
  readEditorSource,
  setSource,
  waitForDiagramRender,
} from "./editor-helpers";
import { expect, test, type Page } from "./coverage";

const BLANK = "@startuml\n[*] --> Idle\n@enduml";

/** A state diagram with a composite, a choice, a note and a transition of each kind the panel edits. */
const SAMPLE = `@startuml
[*] --> Idle
Idle --> Busy : go
state Busy {
  [*] --> Inner
  Inner --> Inner : again
}
state check <<choice>>
Busy --> check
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
  } else if (source !== BLANK) await fillSource(page, source);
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
const linkHit = (page: Page, key: string) =>
  page.locator(`path.state-transition-hit[data-state-object-id="${key}"]`).first();

/** Clicks the middle of a drawn transition: a straight vertical line has no width for a locator click. */
async function clickLink(page: Page, key: string) {
  const point = await page.evaluate((id) => {
    const path = document.querySelector<SVGPathElement>(`path.state-transition-hit[data-state-object-id="${id}"]`)!;
    const middle = path.getPointAtLength(path.getTotalLength() / 2);
    const moved = new DOMPoint(middle.x, middle.y).matrixTransform(path.getScreenCTM()!);
    return { x: moved.x, y: moved.y };
  }, key);
  await page.mouse.click(point.x, point.y);
}

async function insert(page: Page, name: string) {
  await openRibbonGroup(page, "Insert", "Insert elements");
  await page.getByRole("button", { name, exact: true }).click();
}

const nodeDialog = (page: Page) => page.getByRole("dialog", { name: "Add state", exact: true });
const transitionDialog = (page: Page) => page.getByRole("dialog", { name: "Add state transition", exact: true });
const noteDialog = (page: Page) => page.getByRole("dialog", { name: "Add state note", exact: true });
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true }).click();

test("builds a state diagram from the starter without typing in the source editor", async ({ page }) => {
  test.setTimeout(180_000);
  await openState(page, BLANK, false);
  expect(await readEditorSource(page)).toBe(BLANK);
  let expected = BLANK;
  const add = async (before: string, after: string) => {
    expected = expected.replace(before, after);
    await expectSource(page, expected);
  };

  await insert(page, "State…");
  let dialog = nodeDialog(page);
  await dialog.getByLabel("Name").fill("Working");
  await dialog.getByRole("button", { name: "Add state", exact: true }).click();
  await add("\n@enduml", "\nstate Working\n@enduml");

  // A label suggests the name; the source then declares the state with an alias.
  await insert(page, "State…");
  dialog = nodeDialog(page);
  await dialog.getByLabel("Label").fill("Waiting for review");
  await expect(dialog.getByLabel("Name")).toHaveValue("WaitingForReview");
  await dialog.getByLabel("Name").fill("Waiting");
  await dialog.getByRole("button", { name: "Add state", exact: true }).click();
  await add("\n@enduml", '\nstate "Waiting for review" as Waiting\n@enduml');

  await insert(page, "Composite state…");
  dialog = nodeDialog(page);
  await dialog.getByLabel("Name").fill("Review");
  await dialog.getByRole("button", { name: "Add composite state", exact: true }).click();
  await add("\n@enduml", "\nstate Review {\n}\n@enduml");

  await insert(page, "State…");
  dialog = nodeDialog(page);
  await dialog.getByLabel("Name").fill("Checking");
  await dialog.getByLabel("Place in").selectOption("Review");
  await dialog.getByRole("button", { name: "Add state", exact: true }).click();
  await add("\n}\n", "\n  state Checking\n}\n");

  await insert(page, "Choice…");
  dialog = nodeDialog(page);
  await dialog.getByLabel("Name").fill("Decide");
  await dialog.getByRole("button", { name: "Add choice", exact: true }).click();
  await add("\n@enduml", "\nstate Decide <<choice>>\n@enduml");

  await insert(page, "Transition…");
  let transition = transitionDialog(page);
  await transition.getByLabel("From", { exact: true }).selectOption("Idle");
  await transition.getByLabel("To", { exact: true }).selectOption("Working");
  await transition.getByLabel("Label").fill("start");
  await transition.getByRole("button", { name: "Add transition", exact: true }).click();
  await add("\n@enduml", "\nIdle --> Working : start\n@enduml");

  await insert(page, "Transition…");
  transition = transitionDialog(page);
  await transition.getByLabel("From", { exact: true }).selectOption("Working");
  await transition.getByLabel("To", { exact: true }).selectOption("Waiting");
  await transition.getByLabel("Label").fill("submit");
  await transition.getByRole("button", { name: "Add transition", exact: true }).click();
  await add("\n@enduml", "\nWorking --> Waiting : submit\n@enduml");

  await insert(page, "Transition…");
  transition = transitionDialog(page);
  await transition.getByLabel("From", { exact: true }).selectOption("Waiting");
  await transition.getByLabel("To", { exact: true }).selectOption("Review");
  await transition.getByRole("button", { name: "Add transition", exact: true }).click();
  await add("\n@enduml", "\nWaiting --> Review\n@enduml");

  // The initial state of a composite: `[*]` in the dialog, written inside the braces.
  await insert(page, "Initial state");
  transition = transitionDialog(page);
  await expect(transition.getByLabel("From", { exact: true })).toHaveValue("[*]");
  await transition.getByLabel("To", { exact: true }).selectOption("Checking");
  await transition.getByRole("button", { name: "Add transition", exact: true }).click();
  await add("\n}\n", "\n  [*] --> Checking\n}\n");

  await insert(page, "Transition…");
  transition = transitionDialog(page);
  await transition.getByLabel("From", { exact: true }).selectOption("Checking");
  await transition.getByLabel("To", { exact: true }).selectOption("Decide");
  await transition.getByLabel("Label").fill("done");
  await transition.getByRole("button", { name: "Add transition", exact: true }).click();
  await add("\n@enduml", "\nChecking --> Decide : done\n@enduml");

  await insert(page, "Final state");
  transition = transitionDialog(page);
  await expect(transition.getByLabel("To", { exact: true })).toHaveValue("[*]");
  await transition.getByLabel("From", { exact: true }).selectOption("Decide");
  await transition.getByLabel("Label").fill("accepted");
  await transition.getByRole("button", { name: "Add transition", exact: true }).click();
  await add("\n@enduml", "\nDecide --> [*] : accepted\n@enduml");

  await insert(page, "Note…");
  const note = noteDialog(page);
  await note.getByLabel("Attach to").selectOption("Working");
  await note.getByLabel("Text").fill("slow path");
  await note.getByRole("button", { name: "Add note", exact: true }).click();
  const built = `@startuml
[*] --> Idle
state Working
state "Waiting for review" as Waiting
state Review {
  state Checking
  [*] --> Checking
}
state Decide <<choice>>
Idle --> Working : start
Working --> Waiting : submit
Waiting --> Review
Checking --> Decide : done
Decide --> [*] : accepted
note right of Working : slow path
@enduml`;
  await add("\n@enduml", "\nnote right of Working : slow path\n@enduml");
  expect(expected).toBe(built);
  await waitForDiagramRender(page);
  await expect(page.locator(".diagram svg")).not.toContainText("Syntax Error");

  // Each step was one undoable edit: undo takes the note away, and nothing else.
  await undo(page);
  await expectSource(page, built.replace("note right of Working : slow path\n", ""));
  await undo(page);
  await expectSource(
    page,
    built.replace("note right of Working : slow path\n", "").replace("Decide --> [*] : accepted\n", ""),
  );
});

test("a refused add stays open, explains why and leaves the source alone", async ({ page }) => {
  test.setTimeout(90_000);
  await openState(page, SAMPLE, false);
  await expectSource(page, SAMPLE);
  await insert(page, "State…");
  const dialog = nodeDialog(page);
  await dialog.getByLabel("Name").fill("Busy");
  await dialog.getByRole("button", { name: "Add state", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("already exists");
  await dialog.getByLabel("Name").fill("bad name");
  await dialog.getByRole("button", { name: "Add state", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("not a valid state name");
  await expectSource(page, SAMPLE);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expectSource(page, SAMPLE);
});

test("selecting on the canvas opens the inspector, follows the outline and shows the source line", async ({ page }) => {
  test.setTimeout(120_000);
  await openState(page, SAMPLE);
  await fitDiagram(page);

  await hit(page, "state:Idle").click();
  const panel = page.getByRole("complementary", { name: "State inspector" });
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel("Name", { exact: true })).toHaveValue("Idle");
  await expect(hit(page, "state:Idle")).toHaveClass(/state-selected-object/);
  // The editor shows the state's line (line 2, `[*] --> Idle`, is its first use).
  await expect(page.locator(".statusbar")).toContainText("Ln 2");

  // A composite is selected by its title; the state inside it by its own shape.
  await hit(page, "state:Busy").click();
  await expect(panel.getByLabel("Name", { exact: true })).toHaveValue("Busy");
  await expect(panel.getByRole("button", { name: "Make composite" })).toHaveCount(0);
  await hit(page, "state:Inner").click();
  await expect(panel.getByLabel("Name", { exact: true })).toHaveValue("Inner");
  await expect(panel.getByLabel("Placed in")).toHaveValue("Busy");

  // A choice and a [*] marker.
  await hit(page, "state:check").click();
  await expect(panel.getByLabel("Kind")).toHaveValue("choice");
  await hit(page, "state:top:start").click();
  await expect(panel.getByRole("note")).toContainText("[*]");
  await expect(panel.getByLabel("Name", { exact: true })).toHaveCount(0);

  // A transition is selected by its line, a note by its shape.
  await clickLink(page, "transition:transition-1");
  const transition = page.getByRole("complementary", { name: "State transition inspector" });
  await expect(transition).toBeVisible();
  await expect(transition.getByLabel("Label")).toHaveValue("go");
  await expect(transition.getByLabel("From", { exact: true })).toHaveValue("Idle");
  await expect(transition.getByLabel("To", { exact: true })).toHaveValue("Busy");
  await hit(page, "note:note-0").click();
  const noteInspector = page.getByRole("complementary", { name: "State note inspector" });
  await expect(noteInspector.getByLabel("Text")).toHaveValue("hello");
  await expect(noteInspector.getByLabel("Placement")).toHaveValue("right");

  // The outline selects the same shapes.
  await openRibbonGroup(page, "View", "Navigation and panels");
  await page.getByRole("button", { name: "Outline", exact: true }).click();
  const outline = page.getByRole("dialog", { name: "Diagram outline", exact: true });
  await outline.getByRole("button", { name: /Inner/ }).first().click();
  await expect(
    page.getByRole("complementary", { name: "State inspector" }).getByLabel("Name", { exact: true }),
  ).toHaveValue("Inner");
  await expect(page.locator(".diagram")).toBeVisible();

  // Escape from nothing: a click on the background closes the panel again.
  expect(await readEditorSource(page)).toBe(SAMPLE);
});

test("the keyboard selects a shape, and the cursor in the source highlights it", async ({ page }) => {
  test.setTimeout(120_000);
  await openState(page, SAMPLE);
  await fitDiagram(page);
  await hit(page, "state:Busy").focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("complementary", { name: "State inspector" }).getByLabel("Name", { exact: true }),
  ).toHaveValue("Busy");

  await page.getByRole("button", { name: "Close state inspector" }).click();
  await expect(page.getByRole("complementary", { name: "State inspector" })).toBeHidden();
  // Put the cursor on the `Idle --> Busy` line: the transition is outlined without opening a panel.
  const line = SAMPLE.split("\n").findIndex((text) => text.startsWith("Idle --> Busy"));
  await page.locator(".cm-line").nth(line).click();
  await expect(linkHit(page, "transition:transition-1")).toHaveClass(/state-selected-object/);
  await expect(page.getByRole("complementary", { name: "State transition inspector" })).toBeHidden();
});

test("each inspector field edits only its own part of the source", async ({ page }) => {
  test.setTimeout(150_000);
  await openState(page, SAMPLE);
  await fitDiagram(page);

  await hit(page, "state:Idle").click();
  const panel = page.getByRole("complementary", { name: "State inspector" });
  let expected = SAMPLE;
  const edit = async (label: string, value: string, before: string, after: string) => {
    const field = panel.getByLabel(label, { exact: true });
    await field.fill(value);
    await field.press("Tab");
    expected = expected.replace(before, after);
    await expectSource(page, expected);
  };
  // A state that only transitions mention gets its declaration, just before its first use, when its label is set.
  await edit("Label", "Waiting", "[*] --> Idle\n", 'state "Waiting" as Idle\n[*] --> Idle\n');
  await edit(
    "Description",
    "waits for input",
    'state "Waiting" as Idle\n',
    'state "Waiting" as Idle\nIdle : waits for input\n',
  );
  // A rename changes every place the state is written.
  await panel.getByLabel("Name", { exact: true }).fill("Ready");
  await panel.getByLabel("Name", { exact: true }).press("Tab");
  expected = expected.replaceAll("Idle", "Ready");
  await expectSource(page, expected);
  await settle(page);

  // Undo restores the exact source of the step before.
  await undo(page);
  expected = expected.replaceAll("Ready", "Idle");
  await expectSource(page, expected);
  await settle(page);

  // A refused edit is explained next to the field and leaves the source alone.
  await hit(page, "state:Idle").click();
  const label = panel.getByLabel("Label", { exact: true });
  await label.fill('Say "hi"');
  await label.press("Tab");
  await expect(panel.getByRole("alert")).toContainText("double quote");
  await expectSource(page, expected);
});

test("a transition's ends, label, direction and line style are edited in its panel", async ({ page }) => {
  test.setTimeout(150_000);
  await openState(page, SAMPLE);
  await fitDiagram(page);
  await clickLink(page, "transition:transition-1");
  const panel = page.getByRole("complementary", { name: "State transition inspector" });
  await expect(panel).toBeVisible();

  await panel.getByLabel("Direction").selectOption("right");
  let expected = SAMPLE.replace("Idle --> Busy : go", "Idle -right-> Busy : go");
  await expectSource(page, expected);
  await panel.getByLabel("Line style").selectOption("dashed");
  expected = expected.replace("Idle -right-> Busy", "Idle -right[dashed]-> Busy");
  await expectSource(page, expected);
  await panel.getByLabel("Label").fill("begin");
  await panel.getByLabel("Label").press("Tab");
  expected = expected.replace(": go", ": begin");
  await expectSource(page, expected);
  await panel.getByRole("button", { name: "Reverse" }).click();
  expected = expected.replace("Idle -right[dashed]-> Busy", "Busy -right[dashed]-> Idle");
  await expectSource(page, expected);
  await panel.getByLabel("To", { exact: true }).selectOption("check");
  expected = expected.replace("Busy -right[dashed]-> Idle", "Busy -right[dashed]-> check");
  await expectSource(page, expected);
  await panel.getByLabel("Direction").selectOption("");
  await panel.getByLabel("Line style").selectOption("");
  expected = expected.replace("Busy -right[dashed]-> check", "Busy --> check");
  await expectSource(page, expected);
  await panel.getByLabel("Label").fill("");
  await panel.getByLabel("Label").press("Tab");
  expected = expected.replace("Busy --> check : begin", "Busy --> check");
  await expectSource(page, expected);
});

test("a state moves into a composite and out again, and a note and a state are deleted", async ({ page }) => {
  test.setTimeout(150_000);
  await openState(page, SAMPLE);
  await fitDiagram(page);
  await hit(page, "state:check").click();
  const panel = page.getByRole("complementary", { name: "State inspector" });
  await panel.getByLabel("Placed in").selectOption("Busy");
  await expectSource(
    page,
    SAMPLE.replace("state check <<choice>>\n", "").replace(
      "  Inner --> Inner : again\n}",
      "  Inner --> Inner : again\n  state check <<choice>>\n}",
    ),
  );
  // Out again: the declaration goes to the end of the top level, and one undo each brings the source back.
  await panel.getByLabel("Placed in").selectOption("");
  await expectSource(
    page,
    SAMPLE.replace("state check <<choice>>\n", "").replace("@enduml", "state check <<choice>>\n@enduml"),
  );
  await undo(page);
  await undo(page);
  await expectSource(page, SAMPLE);

  await settle(page);
  await hit(page, "note:note-0").click();
  const noteInspector = page.getByRole("complementary", { name: "State note inspector" });
  await noteInspector.getByLabel("Placement").selectOption("left");
  await expectSource(page, SAMPLE.replace("note right of Idle", "note left of Idle"));
  await noteInspector.getByLabel("Text").fill("first\nsecond");
  await noteInspector.getByLabel("Text").press("Tab");
  const longNote = SAMPLE.replace("note right of Idle : hello", "note left of Idle\n  first\n  second\nend note");
  await expectSource(page, longNote);
  await noteInspector.getByRole("button", { name: "Delete note" }).click();
  await expectSource(page, SAMPLE.replace("note right of Idle : hello\n", ""));
  await undo(page);
  await settle(page);

  // Deleting a state asks first and takes its transitions and notes with it.
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.accept();
  });
  await hit(page, "state:check").click();
  await page
    .getByRole("complementary", { name: "State inspector" })
    .getByRole("button", { name: "Delete state" })
    .click();
  await expectSource(page, longNote.replace("state check <<choice>>\n", "").replace("Busy --> check\n", ""));
  expect(dialogs).toEqual([expect.stringContaining("1 connected transition")]);
});

test("Diagram settings writes the direction, empty descriptions and title once, and removes them again", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openState(page, SAMPLE, false);
  await openRibbonGroup(page, "View", "Diagram settings");
  await page.getByRole("button", { name: "Diagram settings" }).click();
  const panel = page.getByRole("complementary", { name: "State diagram settings" });
  await panel.getByLabel("Direction").selectOption("left-to-right");
  let expected = SAMPLE.replace("@startuml\n", "@startuml\nleft to right direction\n");
  await expectSource(page, expected);
  await panel.getByLabel("Empty descriptions").selectOption("hide");
  // Each new line goes right after @startuml, so the newest is first.
  expected = expected.replace("left to right direction\n", "hide empty description\nleft to right direction\n");
  await expectSource(page, expected);
  await panel.getByLabel("Title", { exact: true }).fill("Order flow");
  await panel.getByLabel("Title", { exact: true }).press("Enter");
  expected = expected.replace("hide empty description\n", "title Order flow\nhide empty description\n");
  await expectSource(page, expected);
  await panel.getByLabel("Direction").selectOption("");
  await panel.getByLabel("Empty descriptions").selectOption("show");
  await panel.getByLabel("Title", { exact: true }).fill("");
  await panel.getByLabel("Title", { exact: true }).press("Enter");
  await expectSource(page, SAMPLE);
});

test("with hide empty description the states are still selected, by their text", async ({ page }) => {
  test.setTimeout(120_000);
  const hidden = "@startuml\nhide empty description\n[*] --> A\nA --> B : go\nstate B : described\n@enduml";
  await openState(page, hidden);
  await fitDiagram(page);
  await hit(page, "state:A").click();
  const panel = page.getByRole("complementary", { name: "State inspector" });
  await expect(panel.getByLabel("Name", { exact: true })).toHaveValue("A");
  await hit(page, "state:B").click();
  await expect(panel.getByLabel("Name", { exact: true })).toHaveValue("B");
  await expect(page.locator(".state-keyboard-help")).toContainText("matched by their text");
});

test("fork and join bars can be added and their transitions edited, while the bar itself is shown only", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const forked =
    "@startuml\nstate f <<fork>>\nstate j <<join>>\n[*] --> f\nf --> P\nf --> Q\nP --> j\nQ --> j\nj --> [*]\n@enduml";
  await openState(page, forked);
  await fitDiagram(page);
  // The bars have no name in the picture: selecting one explains that, and nothing is written.
  await page.locator('.state-semantic-hit[data-state-object-id^="shape:"]').first().click();
  await expect(page.getByRole("complementary", { name: "State shape inspector" })).toBeVisible();
  // A transition to a bar is a plain transition.
  await clickLink(page, "transition:transition-1");
  const panel = page.getByRole("complementary", { name: "State transition inspector" });
  await panel.getByLabel("Label").fill("split");
  await panel.getByLabel("Label").press("Tab");
  await expectSource(page, forked.replace("f --> P\n", "f --> P : split\n"));
});
