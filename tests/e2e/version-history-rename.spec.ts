import { expect, test } from "./coverage";
import { prepareEditor, setSource } from "./editor-helpers";

/**
 * The rename policy (docs/semantic-review.md): a bare name change in place is a Probable rename, and a Probable
 * rename can be ticked and applied like a confirmed group. One test per kind, each renaming `Zed` to `Zara`.
 */
const KINDS: { kind: string; chooser: RegExp; before: string; after: string; title: RegExp }[] = [
  {
    kind: "class",
    chooser: /Class diagram/,
    before: "@startuml\nclass Base\nclass Zed\nclass Other\n@enduml",
    after: "@startuml\nclass Base\nclass Zara\nclass Other\n@enduml",
    title: /Possible rename of class `Zed` → `Zara`/,
  },
  {
    kind: "usecase",
    chooser: /Use Case diagram/,
    before: "@startuml\nactor Base\nactor Zed\nusecase Other\n@enduml",
    after: "@startuml\nactor Base\nactor Zara\nusecase Other\n@enduml",
    title: /Possible rename of actor `Zed` → `Zara`/,
  },
  {
    kind: "sequence",
    chooser: /Sequence diagram/,
    before: "@startuml\nparticipant Alice\nparticipant Zed\nparticipant Other\n@enduml",
    after: "@startuml\nparticipant Alice\nparticipant Zara\nparticipant Other\n@enduml",
    title: /Possible participant rename: Zed → Zara/,
  },
  {
    kind: "mindmap",
    chooser: /Mindmap/,
    before: "@startmindmap\n* Root\n** Plan\n** Zed\n@endmindmap",
    after: "@startmindmap\n* Root\n** Plan\n** Zara\n@endmindmap",
    title: /Possible rename: "Zed" → "Zara"/,
  },
];

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
});

for (const { kind, chooser, before, after, title } of KINDS) {
  test(`ticks and applies a Probable ${kind} rename in Version history`, async ({ page }) => {
    await page.getByRole("button", { name: "New diagram tab" }).click();
    const picker = page.getByRole("dialog", { name: "Choose a diagram type" });
    await picker.getByRole("button", { name: chooser }).click();
    await picker.getByRole("button", { name: "Create diagram", exact: true }).click();
    await setSource(page, before);

    const dialog = page.getByRole("dialog", { name: "Version history" });
    await page.getByRole("button", { name: "File" }).click();
    await page.getByRole("menuitem", { name: "Version history…" }).click();
    await dialog.getByLabel("New version name").fill("Before rename");
    await dialog.getByRole("button", { name: "Create version" }).click();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();

    await setSource(page, after);
    await page.getByRole("button", { name: "File" }).click();
    await page.getByRole("menuitem", { name: "Version history…" }).click();
    const group = dialog.locator(".semantic-review-group").filter({ hasText: title });
    await expect(group).toHaveCount(1);
    await expect(group).toContainText("Probable");
    const checkbox = group.getByRole("checkbox");
    await expect(checkbox).toBeEnabled();
    await checkbox.check();
    const replacement = dialog.getByRole("checkbox", { name: /Replace the working copy with this selection/ });
    if (await replacement.isVisible()) await replacement.check();
    await dialog.getByRole("button", { name: "Apply selected (1)" }).click();

    await expect(page.locator(".cm-content")).toContainText("Zara");
    await expect(page.locator(".cm-content")).not.toContainText("Zed");
  });
}
