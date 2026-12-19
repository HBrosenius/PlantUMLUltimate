import { expect, test, type Page } from "./coverage";
import { prepareEditor, readEditorSource, setSource, waitForDiagramRender } from "./editor-helpers";

// WCAG 2.5.7 (audit A11): what dragging does, the inspector does from the keyboard.
async function newDiagram(page: Page, kind: "Sequence" | "Class") {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: new RegExp(`${kind} diagram`) }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
}

test("participant inspector moves a participant left and right from the keyboard", async ({ page }) => {
  await newDiagram(page, "Sequence");
  await setSource(
    page,
    "@startuml\nparticipant API\nparticipant Store\nparticipant Cache\nAPI -> Store: Save\n@enduml",
  );
  await page.locator('[data-sequence-drag-hit][aria-label="Drag participant API"]').first().click();
  const inspector = page.getByRole("complementary", { name: "Participant inspector" });
  await expect(inspector).toBeVisible();
  await expect(inspector.getByRole("button", { name: "Move left" })).toBeDisabled();
  const order = async () => (await readEditorSource(page)).match(/^participant (\w+)/gm)?.join("|");

  const right = inspector.getByRole("button", { name: "Move right" });
  await right.focus();
  await page.keyboard.press("Enter");
  await expect.poll(order).toBe("participant Store|participant API|participant Cache");
  // The source rewrite remounts the inspector; the keyboard user keeps their place and can press it again.
  await expect(right).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(order).toBe("participant Store|participant Cache|participant API");
  await expect(inspector.getByRole("button", { name: "Move right" })).toBeDisabled();

  await inspector.getByRole("button", { name: "Move left" }).click();
  await expect.poll(order).toBe("participant Store|participant API|participant Cache");
  await waitForDiagramRender(page);
});

test("class inspector moves an object into a package and out again without dragging", async ({ page }) => {
  await newDiagram(page, "Class");
  await setSource(page, '@startuml\npackage "Billing" as Billing {\n}\nclass Invoice\n@enduml');
  await page.locator('[data-class-object-type="entity"][data-class-object-id="invoice"]').click({ force: true });
  const inspector = page.getByRole("complementary", { name: "Class object inspector" });
  await expect(inspector).toBeVisible();
  const move = inspector.getByLabel("Move to package");
  await move.selectOption({ label: "Billing" });
  await expect
    .poll(async () => readEditorSource(page))
    .toMatch(/package "Billing" as Billing \{[\s\S]*class Invoice[\s\S]*\}/);
  await move.selectOption("");
  await expect
    .poll(async () => readEditorSource(page))
    .toMatch(/package "Billing" as Billing \{\s*\}[\s\S]*class Invoice/);
});
