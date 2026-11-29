import { expect, test, type Page } from "./coverage";
import { fillSource, prepareEditor, readEditorSource } from "./editor-helpers";

/** Include mistakes get a hint on the line that caused them, not a generic error on a later line. */
async function newDiagram(page: Page, kindButton: string) {
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
  await dialog.getByRole("button", { name: kindButton, exact: true }).click();
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("C4 macros with only icon includes are told to add the C4 include", async ({ page }) => {
  await prepareEditor(page);
  await newDiagram(page, "C4 diagram");
  await fillSource(
    page,
    [
      "@startuml",
      "!include <tupadr3/common>",
      "!include <tupadr3/font-awesome-5/user>",
      "",
      'Person(customer, "Customer", "Buys products online")',
      "@enduml",
    ].join("\n"),
  );
  await page.locator(".cm-lintRange-error").first().hover();
  await expect(page.locator(".cm-tooltip-lint")).toContainText(
    "Person is a C4 macro, but the diagram doesn't include the C4 library. Add !include <C4/C4_Context>",
  );
});

test("an include without its ! is marked, and the fix adds the !", async ({ page }) => {
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(page, "@startuml\ninclude <tupadr3/common>\ncomponent Shop\n@enduml");
  await page.locator(".cm-lintRange-warning").first().hover();
  const tooltip = page.locator(".cm-tooltip-lint");
  await expect(tooltip).toContainText("Did you mean !include?");
  await tooltip.getByRole("button", { name: "Change to !include" }).click();
  await expect.poll(() => readEditorSource(page)).toBe("@startuml\n!include <tupadr3/common>\ncomponent Shop\n@enduml");
});

test("a misspelt library name suggests the bundled one", async ({ page }) => {
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(page, "@startuml\n!include <tupard3/common>\ncomponent Shop\n@enduml");
  await page.locator(".cm-lintRange-warning").first().hover();
  await expect(page.locator(".cm-tooltip-lint")).toContainText("Did you mean <tupadr3/common>?");
});
