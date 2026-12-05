import { expect, test } from "./coverage";
import { fillSource, prepareEditor, readEditorSource, waitForDiagramRender } from "./editor-helpers";

const garbage = "this is not plantuml ???";

for (const [label, chooserName, expected] of [
  ["Sequence", "Sequence diagram", "1 issue"],
  // The Use Case parser keeps the line as preserved source, which already names it; it must not read "No issues".
  ["Use Case", "Use Case diagram", "1 preserved line"],
  ["C4", "C4 diagram", "1 issue"],
] as const) {
  test(`${label}: a line only PlantUML rejects counts as an issue and is listed`, async ({ page }) => {
    await prepareEditor(page);
    await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
    await dialog.getByRole("button", { name: chooserName, exact: true }).click();
    await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
    await expect(dialog).toBeHidden();
    await waitForDiagramRender(page);
    const button = page.locator(".statusbar .problem-count");
    await expect(button).toHaveText("No issues");

    const original = await readEditorSource(page);
    const lines = original.split("\n");
    await fillSource(page, [...lines.slice(0, -1), garbage, lines[lines.length - 1]].join("\n"));
    await expect(page.locator(".statusbar")).toContainText("Syntax Error", { timeout: 45_000 });
    await expect(button).toHaveText(expected);
    if (expected !== "1 issue") {
      await fillSource(page, original);
      await waitForDiagramRender(page);
      await expect(button).toHaveText("No issues");
      return;
    }

    await button.click();
    const problems = page.getByRole("complementary", { name: "Issues" });
    const entry = problems.locator("[data-problem-diagnostic]");
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText(`Line ${lines.length}`);
    await expect(entry).toContainText(garbage);
    await entry.click();
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const modulePath = "/node_modules/.vite/deps/@codemirror_view.js";
          const { EditorView } = await import(modulePath);
          const state = EditorView.findFromDOM(document.querySelector(".cm-editor"))?.state;
          return state?.doc.lineAt(state.selection.main.from).text ?? "";
        }),
      )
      .toBe(garbage);

    await fillSource(page, original);
    await waitForDiagramRender(page);
    await expect(button).toHaveText("No issues");
  });
}
