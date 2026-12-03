import { expect, test } from "./coverage";
import { fillSource, prepareEditor, readEditorSource, source } from "./editor-helpers";

test("an inspector edit made right after typing keeps the typed source, and Undo steps back in order", async ({
  page,
}) => {
  await prepareEditor(page);
  const typed = source("[A] lasts 2 days\n[B] lasts 3 days");
  // No wait for the diagram render: the inspector is used while the typed change is still settling.
  await fillSource(page, typed);
  await page.getByRole("tab", { name: "Plan", exact: true }).click();
  const planning = page.locator(".ribbon-group > summary").filter({ hasText: "Planning tools" });
  if (await planning.isVisible()) {
    if (!(await planning.evaluate((node) => (node.parentElement as HTMLDetailsElement).open))) await planning.click();
  }
  await page.getByRole("button", { name: "Calendar & schedule", exact: true }).click();
  await page.getByRole("checkbox", { name: "Saturday" }).click();
  // Calendar edits apply as they are made; older builds still need the explicit Apply.
  const apply = page.getByRole("button", { name: "Apply changes" });
  if (await apply.isVisible()) await apply.click();
  await expect.poll(() => readEditorSource(page)).toMatch(/Saturday are closed/i);
  const edited = await readEditorSource(page);
  expect(edited).toContain("[A] lasts 2 days");
  expect(edited).toContain("[B] lasts 3 days");

  // The inspector edit is one step and the typed text is the step before it.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => readEditorSource(page)).toBe(typed);
});
