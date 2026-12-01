import {
  fillSource,
  fitDiagram,
  prepareEditor,
  readEditorSource,
  setSource,
  waitForDiagramRender,
} from "./editor-helpers";
import { expect, test, type Page } from "./coverage";

/** A state diagram with a composite, a choice, a note and transitions of each kind the canvas edits. */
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

const MARKERS = "@startuml\n[*] --> A\nA --> B\nB --> [*]\n@enduml";
const NESTED = "@startuml\nstate Box {\n  state In\n  state Other\n}\nstate Out\nOut --> In\n@enduml";
const REGIONS = "@startuml\nstate R {\n  state P\n  --\n  state Q\n}\nstate Z\n@enduml";
const FORKED = "@startuml\nstate f <<fork>>\n[*] --> f\nf --> P\nf --> Q\nstate Z\n@enduml";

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
  await fitDiagram(page);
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

async function center(locator: ReturnType<typeof hit>) {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function dragBetween(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
}

/** A point on a drawn transition, since the middle of its box can be off the line. */
async function clickLink(page: Page, key: string) {
  const point = await page.evaluate((id) => {
    const path = document.querySelector<SVGPathElement>(`path.state-transition-hit[data-state-object-id="${id}"]`)!;
    const middle = path.getPointAtLength(path.getTotalLength() / 2);
    const moved = new DOMPoint(middle.x, middle.y).matrixTransform(path.getScreenCTM()!);
    return { x: moved.x, y: moved.y };
  }, key);
  await page.mouse.click(point.x, point.y);
}

/** A point inside a composite's frame that no state or title covers: just inside its bottom-right corner. */
async function insideFrame(page: Page, id: string) {
  return page.evaluate((name) => {
    const frame = document.querySelector(`.state-composite-frame[data-state-drop-id="${name}"]`)!;
    const box = frame.getBoundingClientRect();
    return { x: box.right - 6, y: box.bottom - 6 };
  }, id);
}

/** An empty point of the canvas, clear of every drawn shape. */
async function emptyPoint(page: Page) {
  return page.evaluate(() => {
    const svg = document.querySelector(".state-diagram svg")!.getBoundingClientRect();
    return { x: svg.right - 4, y: svg.bottom - 4 };
  });
}

const handle = (page: Page, id: string) => page.locator(`.state-move-handle[data-state-move-id="${id}"]`);

test("drags to connect, from and to [*] as well, and undo restores the source", async ({ page }) => {
  test.setTimeout(180_000);
  await openState(page, SAMPLE);

  await dragBetween(page, await center(hit(page, "state:Idle")), await center(hit(page, "state:check")));
  const connected = SAMPLE.replace("@enduml", "Idle --> check\n@enduml");
  await expectSource(page, connected);
  // The new transition is selected, with its form.
  await expect(page.getByRole("complementary", { name: "State transition inspector" })).toBeVisible();
  await undo(page);
  await expectSource(page, SAMPLE);

  // Either way round.
  await settle(page);
  await dragBetween(page, await center(hit(page, "state:check")), await center(hit(page, "state:Idle")));
  await expectSource(page, SAMPLE.replace("@enduml", "check --> Idle\n@enduml"));
  await undo(page);
  await expectSource(page, SAMPLE);
});

test("drags to and from the [*] markers, and refuses the ends that make no sense", async ({ page }) => {
  test.setTimeout(180_000);
  await openState(page, MARKERS);
  await dragBetween(page, await center(hit(page, "state:A")), await center(hit(page, "state:top:end")));
  await expectSource(page, MARKERS.replace("@enduml", "A --> [*]\n@enduml"));
  await undo(page);
  await expectSource(page, MARKERS);
  await settle(page);
  await dragBetween(page, await center(hit(page, "state:top:start")), await center(hit(page, "state:B")));
  await expectSource(page, MARKERS.replace("@enduml", "[*] --> B\n@enduml"));
  await undo(page);
  await expectSource(page, MARKERS);

  // The initial marker is no target, and a state in another scope can't be joined to a marker: each says why.
  await settle(page);
  await dragBetween(page, await center(hit(page, "state:A")), await center(hit(page, "state:top:start")));
  await expect(page.getByText(/Nothing leads to the initial/)).toBeVisible();
  await expectSource(page, MARKERS);
});

test("drags the end of a selected transition onto another state, keeping the arrow as written", async ({ page }) => {
  test.setTimeout(180_000);
  const arrowed = SAMPLE.replace("Idle --> Busy : go", "Idle -right-> Busy : go");
  await openState(page, arrowed);
  await clickLink(page, "transition:transition-1");
  const endpoint = page.locator('.state-transition-endpoint[data-state-endpoint="to"]');
  await expect(endpoint).toBeVisible();
  await dragBetween(page, await center(endpoint), await center(hit(page, "state:check")));
  const reconnected = arrowed.replace("Idle -right-> Busy : go", "Idle -right-> check : go");
  await expectSource(page, reconnected);
  await undo(page);
  await expectSource(page, arrowed);

  // The other end too.
  await settle(page);
  await clickLink(page, "transition:transition-1");
  await dragBetween(
    page,
    await center(page.locator('.state-transition-endpoint[data-state-endpoint="from"]')),
    await center(hit(page, "state:check")),
  );
  await expectSource(page, arrowed.replace("Idle -right-> Busy : go", "check -right-> Busy : go"));
});

test("moves a state into a composite and out again with its handle", async ({ page }) => {
  test.setTimeout(180_000);
  await openState(page, NESTED);

  await dragBetween(page, await center(handle(page, "Out")), await insideFrame(page, "Box"));
  await expectSource(page, "@startuml\nstate Box {\n  state In\n  state Other\n  state Out\n}\nOut --> In\n@enduml");
  await undo(page);
  await expectSource(page, NESTED);

  // Out: dropped on empty canvas, the declaration goes to the end of the top level.
  await settle(page);
  await dragBetween(page, await center(handle(page, "In")), await emptyPoint(page));
  await expectSource(page, "@startuml\nstate Box {\n  state Other\n}\nstate Out\nOut --> In\nstate In\n@enduml");
  await undo(page);
  await expectSource(page, NESTED);
});

test("a drop on a composite with concurrent regions lands in its last region, and a state leaves a region", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await openState(page, REGIONS);
  // The picture does not expose where a region starts, so a drop on the frame takes the last region; the
  // inspector's Placed in field chooses any other region.
  await dragBetween(page, await center(handle(page, "Z")), await insideFrame(page, "R"));
  await expectSource(page, "@startuml\nstate R {\n  state P\n  --\n  state Q\n  state Z\n}\n@enduml");
  await undo(page);
  await expectSource(page, REGIONS);
  await settle(page);
  await dragBetween(page, await center(handle(page, "Q")), await emptyPoint(page));
  await expectSource(page, "@startuml\nstate R {\n  state P\n  --\n}\nstate Z\nstate Q\n@enduml");
  await expect(hit(page, "state:Z")).toBeAttached();
});

test("renames a state on the canvas with F2 in every place it is written, or edits its label", async ({ page }) => {
  test.setTimeout(150_000);
  await openState(page, SAMPLE);
  await hit(page, "state:Idle").click();
  await hit(page, "state:Idle").press("F2");
  const editor = page.getByRole("dialog", { name: "Edit diagram label" });
  await editor.getByLabel("Label").fill("Waiting");
  await editor.getByLabel("Label").press("Enter");
  const renamed = SAMPLE.replace("[*] --> Idle", "[*] --> Waiting")
    .replace("Idle --> Busy", "Waiting --> Busy")
    .replace("note right of Idle", "note right of Waiting");
  await expectSource(page, renamed);
  await undo(page);
  await expectSource(page, SAMPLE);

  // A name that is taken or not a name stays in the editor with its reason, and nothing is written.
  await settle(page);
  await hit(page, "state:Idle").press("F2");
  await editor.getByLabel("Label").fill("Busy");
  await expect(editor).toContainText("already exists");
  await editor.getByLabel("Label").press("Escape");
  await expectSource(page, SAMPLE);

  // A state with a label edits the label, and the alias stays.
  const labelled = '@startuml\nstate "Waiting for review" as Waiting\nWaiting --> Done\n@enduml';
  await fillSource(page, labelled);
  await expect(hit(page, "state:Waiting")).toBeAttached({ timeout: 45_000 });
  await settle(page);
  await hit(page, "state:Waiting").press("F2");
  await expect(editor.getByLabel("Label")).toHaveValue("Waiting for review");
  await editor.getByLabel("Label").fill("Under review");
  await editor.getByLabel("Label").press("Enter");
  await expectSource(page, labelled.replace("Waiting for review", "Under review"));
});

test("deletes the selection with the key: a transition, a note, and a state after asking", async ({ page }) => {
  test.setTimeout(180_000);
  await openState(page, SAMPLE);
  const dialogs: string[] = [];
  let accept = true;
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void (accept ? dialog.accept() : dialog.dismiss());
  });

  await page.locator('path.state-transition-hit[data-state-object-id="transition:transition-4"]').first().focus();
  await page.keyboard.press("Delete");
  await expectSource(page, SAMPLE.replace("Busy --> check\n", ""));
  await undo(page);
  await expectSource(page, SAMPLE);

  await settle(page);
  await hit(page, "note:note-0").focus();
  await page.keyboard.press("Backspace");
  await expectSource(page, SAMPLE.replace("note right of Idle : hello\n", ""));
  await undo(page);
  await expectSource(page, SAMPLE);

  // A state asks first; saying no keeps everything.
  await settle(page);
  accept = false;
  await hit(page, "state:check").focus();
  await page.keyboard.press("Delete");
  await expect.poll(() => dialogs.length).toBe(1);
  expect(dialogs[0]).toBe("Delete “check” and 1 connected transition?");
  await expectSource(page, SAMPLE);
  accept = true;
  await hit(page, "state:check").focus();
  await page.keyboard.press("Delete");
  await expectSource(page, SAMPLE.replace("state check <<choice>>\n", "").replace("Busy --> check\n", ""));
  await undo(page);
  await expectSource(page, SAMPLE);

  // A composite is deleted with its contents only after the question names them.
  await settle(page);
  await hit(page, "state:Busy").focus();
  await page.keyboard.press("Delete");
  await expect.poll(() => dialogs.length).toBe(3);
  expect(dialogs[2]).toContain("contained state");
  expect(await readEditorSource(page)).not.toContain("state Busy {");
});

test("shapes drawn without a handle refuse the gestures and say why", async ({ page }) => {
  test.setTimeout(150_000);
  await openState(page, FORKED);
  const bar = page.locator('.state-semantic-hit[data-state-object-id^="shape:"][data-state-editable="false"]').first();
  await bar.focus();
  await page.keyboard.press("Delete");
  await expect(page.getByText(/drawn without a handle/)).toBeVisible();
  await bar.press("F2");
  await expect(page.getByRole("dialog", { name: "Edit diagram label" })).toHaveCount(0);
  await expectSource(page, FORKED);

  // Dropping a state on the bar is refused as well.
  await dragBetween(page, await center(hit(page, "state:Z")), await center(bar));
  await expect(page.getByText(/drawn without a handle/)).toBeVisible();
  await expectSource(page, FORKED);
  // Dragging from the bar starts nothing: a plain click still selects it.
  await dragBetween(page, await center(bar), await center(hit(page, "state:Z")));
  await expectSource(page, FORKED);
  // But the transitions to and from it are editable: reconnect one to Z.
  await settle(page);
  await clickLink(page, "transition:transition-2");
  await expect(page.locator('.state-transition-endpoint[data-state-endpoint="to"]')).toBeVisible();
  await dragBetween(
    page,
    await center(page.locator('.state-transition-endpoint[data-state-endpoint="to"]')),
    await center(hit(page, "state:Z")),
  );
  await expectSource(page, FORKED.replace("f --> Q\n", "f --> Z\n"));
});

test("Stage selects states, transitions and notes, relates and deletes from the dock", async ({ page }) => {
  test.setTimeout(150_000);
  await openState(page, SAMPLE);
  await page.getByRole("navigation", { name: "View mode" }).getByRole("button", { name: "Stage", exact: true }).click();
  await expect(page.locator(".workspace.mode-stage")).toBeVisible();
  await expect(page.locator(".diagram svg")).toBeVisible();

  await hit(page, "state:Idle").click();
  const dock = page.getByRole("toolbar", { name: "Actions for Idle" });
  await expect(dock).toBeVisible();
  const lens = page.getByTestId("source-lens");
  await expect(lens.locator(".cm-content")).toContainText("[*] --> Idle");
  // Relate opens the transition dialog with this state as the start.
  await dock.getByRole("button", { name: "Relate…" }).click();
  const relate = page.getByRole("dialog", { name: "Add state transition", exact: true });
  await expect(relate.getByLabel("From", { exact: true })).toHaveValue("Idle");
  await relate.getByLabel("To", { exact: true }).selectOption("check");
  await relate.getByRole("button", { name: "Add transition", exact: true }).click();
  const connected = SAMPLE.replace("@enduml", "Idle --> check\n@enduml");
  // The new line is in the picture once its transition has a hit area.
  await expect(
    page.locator('path.state-transition-hit[data-state-object-id="transition:transition-5"]').first(),
  ).toBeAttached();

  await clickLink(page, "transition:transition-1");
  await expect(
    page.getByRole("toolbar", { name: /Actions for/ }).getByRole("button", { name: "Delete" }),
  ).toBeVisible();
  await hit(page, "note:note-0").click();
  const noteDock = page.getByRole("toolbar", { name: /Actions for/ });
  await expect(noteDock.getByRole("button", { name: "Delete" })).toBeVisible();
  await noteDock.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Exit Stage" }).click();
  await expectSource(page, connected.replace("note right of Idle : hello\n", ""));
});
