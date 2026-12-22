import { expect, test } from "./coverage";
import { prepareEditor, readEditorSource, waitForDiagramRender } from "./editor-helpers";

const SOURCE = [
  "@startuml",
  "hide circle",
  "skinparam linetype ortho",
  'entity "Customer" as customer {',
  "  * id : int <<PK>>",
  "  --",
  "  * email : VARCHAR(255)",
  "}",
  "entity Invoice {",
  "  * number : int",
  "}",
  "customer ||--o{ Invoice : places",
  "@enduml",
  "",
].join("\n");

test("opens an ER file in the Class editor and edits an entity, a field and a relationship", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showOpenFilePicker", { configurable: true, value: undefined });
  });
  await prepareEditor(page);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open", exact: true }).hover();
  await page
    .getByRole("menu", { name: "Open", exact: true })
    .getByRole("menuitem", { name: "Recent files & import…", exact: true })
    .click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("dialog", { name: "Open existing work" }).getByRole("button", { name: "Choose file…" }).click();
  await (await chooser).setFiles({ name: "shop.puml", mimeType: "text/plain", buffer: Buffer.from(SOURCE) });
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE);
  await waitForDiagramRender(page);

  await page.getByRole("button", { name: "Select entity Customer" }).click();
  const inspector = page.getByRole("complementary", { name: "Class object inspector" });
  await expect(inspector.getByRole("heading", { name: "Entity inspector" })).toBeVisible();
  const name = inspector.getByLabel("Name", { exact: true }).first();
  await name.fill("Client");
  await name.blur();
  const renamed = SOURCE.replace('"Customer"', '"Client"');
  await expect.poll(() => readEditorSource(page)).toBe(renamed);

  const member = inspector.getByRole("listitem").first().getByLabel("Member name");
  await expect(member).toHaveValue("id");
  await member.fill("client_id");
  await member.blur();
  const edited = renamed.replace("* id : int", "* client_id : int");
  await expect.poll(() => readEditorSource(page)).toBe(edited);

  await waitForDiagramRender(page);
  await page.getByRole("button", { name: "Select association relationship from Client to Invoice" }).press("Enter");
  const relationship = page.getByRole("complementary", { name: "Class relationship inspector" });
  const label = relationship.getByLabel("Label");
  await expect(label).toHaveValue("places");
  await label.fill("receives");
  await label.blur();
  await expect.poll(() => readEditorSource(page)).toBe(edited.replace(": places", ": receives"));
});
