import { expect, test } from "./coverage";
import { prepareEditor, readEditorSource, setSource } from "./editor-helpers";

/**
 * One smoke test per diagram kind: start from the chooser's starter, save a version, add one element and open
 * Version history. Every kind has semantic review, so the dialog must open on the Review view with a named group
 * for the new element and never fall back to "Unclassified source change". This is what item 1 of the 6 Dec
 * review (Use Case, Activity, Mindmap, WBS and Component had no e2e at all) was missing.
 */
const KINDS: { kind: string; chooser: RegExp; added: string }[] = [
  { kind: "sequence", chooser: /Sequence diagram/, added: "participant Zed" },
  { kind: "gantt", chooser: /Gantt diagram/, added: "[Zed] lasts 2 days" },
  { kind: "c4", chooser: /C4 diagram/, added: 'Person(zed, "Zed")' },
  { kind: "state", chooser: /State diagram/, added: "state Zed" },
  { kind: "mindmap", chooser: /Mindmap/, added: "** Zed" },
  { kind: "wbs", chooser: /WBS diagram/, added: "** Zed" },
  { kind: "class", chooser: /Class diagram/, added: "class Zed" },
  { kind: "usecase", chooser: /Use Case diagram/, added: "actor Zed" },
  { kind: "activity", chooser: /Activity diagram/, added: ":Zed;" },
  { kind: "component", chooser: /Component diagram/, added: "component Zed" },
];

/** Inserts a line just above the closing `@end…` line. */
const addBeforeEnd = (source: string, line: string) => {
  const lines = source.split("\n");
  const end = lines.findLastIndex((entry) => entry.trim().startsWith("@end"));
  lines.splice(end, 0, line);
  return lines.join("\n");
};

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
});

for (const { kind, chooser, added } of KINDS) {
  test(`opens Version history on named review groups for a ${kind} diagram`, async ({ page }) => {
    await page.getByRole("button", { name: "New diagram tab" }).click();
    const picker = page.getByRole("dialog", { name: "Choose a diagram type" });
    await picker.getByRole("button", { name: chooser }).click();
    await picker.getByRole("button", { name: "Create diagram", exact: true }).click();
    const starter = (await readEditorSource(page)).replace(/\r\n/g, "\n");
    expect(starter).toMatch(/^\s*@start/);

    const dialog = page.getByRole("dialog", { name: "Version history" });
    await page.getByRole("button", { name: "File" }).click();
    await page.getByRole("menuitem", { name: "Version history…" }).click();
    await dialog.getByLabel("New version name").fill("Before Zed");
    await dialog.getByRole("button", { name: "Create version" }).click();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();

    await setSource(page, addBeforeEnd(starter, added));
    await page.getByRole("button", { name: "File" }).click();
    await page.getByRole("menuitem", { name: "Version history…" }).click();
    await expect(dialog.getByRole("button", { name: "Review", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByText(/Zed/).first()).toBeVisible();
    await expect(dialog.getByText("Unclassified source change")).toHaveCount(0);
  });
}
