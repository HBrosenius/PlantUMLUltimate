import { expect, test, type Locator, type Page } from "./coverage";
import { fillSource, prepareEditor, readEditorSource } from "./editor-helpers";

const SEQUENCE = `sequenceDiagram
    participant A as Alice
    participant B as Bob
    A->>+B: Hello
    B-->>-A: Hi back
    Note over A,B: Done`;
const GANTT = `gantt
    title Release plan
    dateFormat YYYY-MM-DD
    axisFormat %m/%d
    section Build
    Design :done, d1, 2026-03-02, 5d
    Build  :after d1, 10d`;
const CLASS = `classDiagram
    class Shape~T~ {
        <<interface>>
        +area() double
        start
    }
    Shape <|.. Node
    Shape : -List~T~ parts$
    style Node fill:#f9f`;
const STATE = `stateDiagram-v2
    [*] --> Still
    Still --> Moving : push
    Moving : On the move
    state Moving {
        slow --> fast
    }
    classDef hot fill:#f00
    Moving --> [*]`;
const FLOWCHART = `flowchart TD
    A([Start]) --> B{Ok?}
    B -->|yes| C[Done]
    B -->|no| D[Retry]`;
const GRAPH = `flowchart LR
    web[Web app] -->|HTTPS| api[API]
    api --> db[(Store)]
    worker[Worker] --> db`;
const MINDMAP = `mindmap
  root((Project))
    Plan
    ::icon(fa fa-book)
      Scope
    Build`;
const PIE = 'pie title Pets\n    "Dogs" : 3';

const tabs = (page: Page) => page.locator(".document-tab > button:first-child");

async function openWork(page: Page) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open", exact: true }).hover();
  await page
    .getByRole("menu", { name: "Open", exact: true })
    .getByRole("menuitem", { name: "Recent files & import…", exact: true })
    .click();
  return page.getByRole("dialog", { name: "Open existing work" });
}

async function pasteIntoEmptyEditor(page: Page, text: string) {
  const editor = page.locator(".cm-content").first();
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await editor.evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    // Firefox ignores clipboardData in the constructor.
    Object.defineProperty(event, "clipboardData", { value: data });
    element.dispatchEvent(event);
  }, text);
}

test("offers to convert a Mermaid sequence pasted into an empty editor", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  await pasteIntoEmptyEditor(page, SEQUENCE);
  const offer = page.getByTestId("mermaid-offer");
  await expect(offer).toContainText("Mermaid sequence diagram");
  await expect(offer).toContainText("not exact");
  // The paste is untouched and nothing converted until the user asks.
  await expect.poll(() => readEditorSource(page)).toContain("sequenceDiagram");
  await expect(tabs(page)).toHaveCount(count);
  await offer.getByRole("button", { name: "Convert from Mermaid" }).click();
  await expect(tabs(page)).toHaveCount(count + 1);
  await expect.poll(() => readEditorSource(page)).toContain('participant A as "Alice"');
  await expect.poll(() => readEditorSource(page)).toContain("A -> B : Hello");
  await expect(page.locator(".statusbar")).toContainText("Sequence");
  await expect(
    page
      .getByRole("region", { name: /Sequence diagram preview/ })
      .locator("svg, .sequence-lifeline")
      .first(),
  ).toBeVisible({
    timeout: 30_000,
  });
  const report = page.getByTestId("mermaid-report");
  await expect(report).toContainText("Sequence diagram");
  await expect(report).toContainText("not exact");
  await expect(report).toContainText("Nothing was reported as left out");
  await report.getByRole("button", { name: "Dismiss" }).click();
  await expect(report).toBeHidden();
});

test("converts a dropped .mmd Gantt from the Open dialog and lists what was left out", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  const dialog = await openWork(page);
  await dialog.getByRole("region", { name: "Drop PlantUML files" }).evaluate((element, text) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], "plan.mmd"));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: transfer }));
  }, GANTT);
  await expect(dialog.locator("textarea")).toHaveValue(GANTT);
  await expect(dialog).toContainText("This is a Mermaid Gantt chart, not PlantUML");
  await dialog.getByRole("button", { name: "Convert from Mermaid" }).click();
  await expect(dialog).toBeHidden();
  await expect(tabs(page)).toHaveCount(count + 1);
  await expect(page.locator(".document-tab > button.active")).toContainText("plan");
  await expect.poll(() => readEditorSource(page)).toContain("@startgantt");
  await expect.poll(() => readEditorSource(page)).toContain("[Design] is 100% completed");
  await expect(page.locator(".statusbar")).toContainText("Gantt");
  const report = page.getByTestId("mermaid-report");
  await expect(report).toContainText("Gantt chart");
  await expect(report).toContainText("Line 4");
  await expect(report).toContainText("axisFormat");
  await expect(report).toContainText("not exact");
});

test("converts a pasted Mermaid class diagram into a Class document", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  await pasteIntoEmptyEditor(page, CLASS);
  const offer = page.getByTestId("mermaid-offer");
  await expect(offer).toContainText("Mermaid class diagram");
  await offer.getByRole("button", { name: "Convert from Mermaid" }).click();
  await expect(tabs(page)).toHaveCount(count + 1);
  await expect.poll(() => readEditorSource(page)).toContain("interface Shape<T> {");
  await expect.poll(() => readEditorSource(page)).toContain("{static} -List<T> parts");
  await expect(page.locator(".statusbar")).toContainText("Class");
  await expect(page.getByRole("group", { name: "Class diagram, 2 elements, 1 relationship" })).toBeVisible({
    timeout: 30_000,
  });
  const report = page.getByTestId("mermaid-report");
  await expect(report).toContainText("Class diagram");
  await expect(report).toContainText("Line 9: styles and colours were left out");
});

test("converts a pasted Mermaid state diagram into a State document", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  await pasteIntoEmptyEditor(page, STATE);
  const offer = page.getByTestId("mermaid-offer");
  await expect(offer).toContainText("Mermaid state diagram");
  await offer.getByRole("button", { name: "Convert from Mermaid" }).click();
  await expect(tabs(page)).toHaveCount(count + 1);
  await expect.poll(() => readEditorSource(page)).toContain('state "On the move" as Moving {');
  await expect.poll(() => readEditorSource(page)).toContain("Still --> Moving : push");
  await expect(page.locator(".statusbar")).toContainText("State");
  const preview = page.getByRole("region", { name: /State diagram preview/ });
  await expect(preview.locator("svg").getByText("On the move")).toBeVisible({ timeout: 30_000 });
  const report = page.getByTestId("mermaid-report");
  await expect(report).toContainText("State diagram");
  await expect(report).toContainText("Line 8: styles and colours were left out");
});

test("converts a pasted Mermaid flowchart into an Activity document", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  await pasteIntoEmptyEditor(page, FLOWCHART);
  const offer = page.getByTestId("mermaid-offer");
  await expect(offer).toContainText("Mermaid flowchart");
  await offer.getByRole("button", { name: "Convert from Mermaid" }).click();
  await expect(tabs(page)).toHaveCount(count + 1);
  await expect.poll(() => readEditorSource(page)).toContain("if (Ok?) then (yes)");
  await expect.poll(() => readEditorSource(page)).toContain(":Retry;");
  await expect(page.locator(".statusbar")).toContainText("Activity");
  const preview = page.getByRole("region", { name: /Activity diagram preview/ });
  await expect(preview.locator("svg").getByText("Retry")).toBeVisible({ timeout: 30_000 });
  const report = page.getByTestId("mermaid-report");
  await expect(report).toContainText("Activity diagram");
  await expect(report).toContainText("Nothing was reported as left out");
});

test("converts a Mermaid flowchart that cannot be nested into a Component document", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  await pasteIntoEmptyEditor(page, GRAPH);
  await page.getByTestId("mermaid-offer").getByRole("button", { name: "Convert from Mermaid" }).click();
  await expect(tabs(page)).toHaveCount(count + 1);
  await expect.poll(() => readEditorSource(page)).toContain('database "Store" as db');
  await expect.poll(() => readEditorSource(page)).toContain("web --> api : HTTPS");
  await expect(page.locator(".statusbar")).toContainText("Component");
  const preview = page.getByRole("region", { name: /Component diagram preview/ });
  await expect(preview.locator("svg").getByText("Web app")).toBeVisible({ timeout: 30_000 });
  const report = page.getByTestId("mermaid-report");
  await expect(report).toContainText("Component diagram");
  await expect(report).toContainText("not an Activity diagram, because");
});

test("converts a pasted Mermaid mindmap into a Mindmap document", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  await pasteIntoEmptyEditor(page, MINDMAP);
  const offer = page.getByTestId("mermaid-offer");
  await expect(offer).toContainText("Mermaid mindmap");
  await offer.getByRole("button", { name: "Convert from Mermaid" }).click();
  await expect(tabs(page)).toHaveCount(count + 1);
  await expect.poll(() => readEditorSource(page)).toContain("@startmindmap");
  await expect.poll(() => readEditorSource(page)).toContain("*** Scope");
  await expect(page.locator(".statusbar")).toContainText("Mindmap");
  const preview = page.getByRole("region", { name: /Mindmap diagram preview/ });
  await expect(preview.locator("svg").getByText("Scope")).toBeVisible({ timeout: 30_000 });
  const report = page.getByTestId("mermaid-report");
  await expect(report).toContainText("PlantUML Mindmap");
  await expect(report).toContainText("Line 4: icons were left out");
  await expect(report).toContainText("shapes are drawn as boxes");
});

test("names an unsupported Mermaid kind and says which kinds convert", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  const dialog = await openWork(page);
  await dialog.getByLabel("PlantUML source", { exact: true }).fill(PIE);
  await expect(dialog).toContainText("This is a Mermaid pie diagram");
  await expect(dialog).toContainText(
    "Only Sequence diagrams, Class diagrams, State diagrams, Gantt charts, flowcharts, mindmaps and Kanban boards convert from Mermaid today.",
  );
  await expect(dialog.getByRole("button", { name: "Convert from Mermaid" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await pasteIntoEmptyEditor(page, PIE);
  const offer = page.getByTestId("mermaid-offer");
  await expect(offer).toContainText("Mermaid pie diagram");
  await expect(offer).toContainText(
    "Only Sequence diagrams, Class diagrams, State diagrams, Gantt charts, flowcharts, mindmaps and Kanban boards convert from Mermaid today.",
  );
  await expect(offer.getByRole("button", { name: "Convert from Mermaid" })).toHaveCount(0);
  await expect(tabs(page)).toHaveCount(count);
});

/** Drops a file on an element as the browser would: a cancelable drop carrying the file. */
async function dropFile(target: Locator, name: string, text: string) {
  await target.evaluate(
    (element, file) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([file.text], file.name));
      const box = element.getBoundingClientRect();
      const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
      for (const type of ["dragenter", "dragover", "drop"])
        element.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer, ...at }));
    },
    { name, text },
  );
}

for (const target of ["source editor", "preview"]) {
  test(`converts a .mmd file dropped on the ${target} into a new document`, async ({ page }) => {
    await prepareEditor(page);
    const count = await tabs(page).count();
    const original = await readEditorSource(page);
    await dropFile(
      target === "preview"
        ? page.getByRole("region", { name: "Diagram preview", exact: true })
        : page.locator(".cm-content").first(),
      "talk.mmd",
      SEQUENCE,
    );
    await expect(tabs(page)).toHaveCount(count + 1);
    await expect(page.locator(".document-tab > button.active")).toContainText("talk");
    await expect.poll(() => readEditorSource(page)).toContain('participant A as "Alice"');
    await expect(page.getByTestId("mermaid-report")).toContainText("talk.puml");
    await expect(page.locator(".cm-dropCursor")).toHaveCount(0);
    await tabs(page)
      .nth(count - 1)
      .click();
    await expect.poll(() => readEditorSource(page)).toBe(original);
  });
}

test("explains a refused Mermaid file even when the current document has a problem", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  await fillSource(page, "@startgantt\n[Task] lasts\nthis is not gantt\n@endgantt");
  await expect(page.locator(".statusbar")).toContainText(/Source has problems|⚠/);
  const original = await readEditorSource(page);
  await dropFile(page.locator(".cm-content").first(), "pets.mmd", PIE);
  const failure = page.getByTestId("mermaid-failure");
  await expect(failure).toContainText("pets.mmd: This is a Mermaid pie diagram");
  await expect(failure).toHaveRole("alert");
  await expect(tabs(page)).toHaveCount(count);
  await expect.poll(() => readEditorSource(page)).toBe(original);
  await failure.getByRole("button", { name: "Dismiss" }).click();
  await expect(failure).toBeHidden();
});

test("converts a .mmd file dropped on the start screen and closes it, but keeps it open for a refused file", async ({
  page,
}) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await expect(chooser).toBeVisible();
  await dropFile(chooser, "pets.mmd", PIE);
  const failure = page.getByTestId("mermaid-failure");
  await expect(failure).toContainText("pets.mmd");
  await expect(chooser).toBeVisible();
  // The keyboard reaches it despite the dialog's focus trap, and Tab still returns to the dialog.
  const dismiss = failure.getByRole("button", { name: "Dismiss" });
  await expect(dismiss).toBeFocused();
  // A real click as well: the message must be in front of the start screen, not behind it.
  await dismiss.click();
  await expect(failure).toBeHidden();
  await expect(chooser).toBeVisible();
  await dropFile(chooser, "talk.mmd", SEQUENCE);
  await expect(chooser).toBeHidden();
  await expect(page.locator(".document-tab > button.active")).toContainText("talk");
  await expect(page.getByTestId("mermaid-report")).toContainText("talk.puml");
});
