import { expect, test, type Page } from "./coverage";
import { fillSource, prepareEditor, readEditorSource } from "./editor-helpers";

const SOURCE = `@startuml
title Machine
[*] --> Idle
state "Waiting" as Idle
state Busy : working
Idle --> Busy : go
Busy --> Idle : stop

state Failed
note right of Idle : starts here
@enduml
`;

async function openHistory(page: Page) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Version history…" }).click();
  return page.getByRole("dialog", { name: "Version history" });
}

test("version history reviews state edits as states, transitions and notes, not lines", async ({ page }) => {
  test.setTimeout(120_000);
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "State diagram", exact: true }).click();
  await chooser.getByLabel("Start with").selectOption("blank");
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(chooser).toBeHidden();
  await fillSource(page, SOURCE);

  // The saved version is what each edit below is reviewed against.
  let history = await openHistory(page);
  await history.getByLabel("New version name").fill("Baseline");
  await history.getByRole("button", { name: "Create version" }).click();
  await history.getByRole("button", { name: "Close version history" }).click();

  const edited = SOURCE.replace("Idle --> Busy : go", "Idle --> Busy : begin")
    .replace('"Waiting"', '"Ready"')
    .replace("state Failed\n", "state Failed\nstate Done\n");
  await fillSource(page, edited);
  history = await openHistory(page);
  await history.getByRole("button", { name: "Select version Baseline" }).click();
  // The semantic view is the default for a state diagram.
  await expect(history.getByText("Change state `Idle`: label", { exact: true })).toBeVisible();
  await expect(history.getByText("Change transition `Idle` → `Busy`: label", { exact: true })).toBeVisible();
  await expect(history.getByText("Add state `Done`", { exact: true })).toBeVisible();
  await expect(history.getByRole("checkbox", { name: "Select Add state `Done`" })).toBeEnabled();
  await expect(history).toContainText('label "Waiting" → "Ready"');
  await expect(history).toContainText('label "go" → "begin"');
  await expect(history).not.toContainText("Unclassified source change");
  await history.getByRole("button", { name: "Close version history" }).click();

  // A rename touches the declaration and every reference and is reviewed as one rename.
  await fillSource(page, SOURCE.replace(/\bBusy\b/g, "Working").replace("note right of Idle", "note left of Idle"));
  history = await openHistory(page);
  await history.getByRole("button", { name: "Select version Baseline" }).click();
  await expect(history.getByText("Possible rename of state `Busy` → `Working`", { exact: true })).toBeVisible();
  await expect(history.getByText("Change note on `Idle`", { exact: true })).toBeVisible();
  expect(await readEditorSource(page)).toContain("Working");
});
