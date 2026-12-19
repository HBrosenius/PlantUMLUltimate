import { expect, test, type Page } from "./coverage";
import { prepareEditor, readEditorSource, setSource } from "./editor-helpers";

const TIMING = '@startuml\nrobust "Web" as W\n@0\nW is Idle\n@100\nW is Busy\n@enduml';
const JSON_DOC = '@startjson\n{"fruit": "Apple", "size": "Large"}\n@endjson';

async function openWork(page: Page) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open", exact: true }).hover();
  await page
    .getByRole("menu", { name: "Open", exact: true })
    .getByRole("menuitem", { name: "Recent files & import…", exact: true })
    .click();
  return page.getByRole("dialog", { name: "Open existing work" });
}

async function drop(page: Page, name: string, text: string) {
  await page.getByRole("region", { name: "Drop PlantUML files" }).evaluate(
    (element, file) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([file.text], file.name));
      element.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: transfer }));
    },
    { name, text },
  );
}

async function expectGenericTab(page: Page, source: string) {
  const activeTab = page.locator(".document-tab > button.active");
  await expect(activeTab).toContainText("PlantUML");
  await expect.poll(() => readEditorSource(page)).toBe(source);
  // The engine draws it: the generic preview holds the SVG.
  const preview = page.getByRole("region", { name: "PlantUML diagram preview" });
  await expect(preview.locator("svg").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".statusbar")).toContainText("PlantUML");
  // Nothing from the Sequence editor or another kind's inspector.
  await expect(page.getByRole("region", { name: /Sequence diagram preview/ })).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: /inspector/i })).toHaveCount(0);
  await page.getByRole("tab", { name: "Insert", exact: true }).click();
  await expect(page.getByRole("button", { name: /Participant…|Message…|WBS node…/ })).toHaveCount(0);
  await expect(page.getByText("No insert tools for this diagram")).toBeVisible();
  await page.getByRole("tab", { name: "Edit", exact: true }).click();
}

test("pasted Timing and JSON documents open as generic PlantUML and survive a reload", async ({ page }) => {
  await prepareEditor(page);
  for (const [source, detected] of [
    [TIMING, "Detected plantuml diagram"],
    [JSON_DOC, "Detected plantuml diagram"],
  ] as const) {
    const dialog = await openWork(page);
    await dialog.getByLabel("PlantUML source", { exact: true }).fill(source);
    await expect(dialog.getByRole("status")).toContainText(detected);
    await dialog.getByRole("button", { name: "Import source", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expectGenericTab(page, source);
  }
  await page.reload();
  await expect(page.locator(".document-tab > button", { hasText: "PlantUML" })).toHaveCount(2);
  await expect(page.locator(".document-tab > button.active")).toContainText("PlantUML");
  await expect.poll(() => readEditorSource(page)).toBe(JSON_DOC);
});

test("dropped files open as generic PlantUML and keep line-level version history", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showOpenFilePicker", { configurable: true, value: undefined });
  });
  await prepareEditor(page);
  let dialog = await openWork(page);
  await drop(page, "timing.puml", TIMING);
  await expect(dialog).toBeHidden();
  await expectGenericTab(page, TIMING);
  dialog = await openWork(page);
  await drop(page, "data.puml", JSON_DOC);
  await expect(dialog).toBeHidden();
  await expectGenericTab(page, JSON_DOC);

  const edited = JSON_DOC.replace("Apple", "Pear");
  await setSource(page, edited);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Version history…" }).click();
  const history = page.getByRole("dialog", { name: "Version history" });
  const view = history.getByRole("group", { name: "Comparison view" });
  await expect(view.getByRole("button", { name: "Source", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(view.getByRole("button", { name: "Review", exact: true })).toHaveAttribute("aria-pressed", "false");
});
