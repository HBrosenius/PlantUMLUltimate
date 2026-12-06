import { openPreviewMenu, pointInText, prepareEditor, readEditorSource, setSource } from "./editor-helpers";
import { expect, test, type Page } from "./coverage";
import { mockAnthropic, type MockReply } from "./ai-mock";

// A fake key for the mocked provider: nothing here reaches a real API.
const KEY = "sk-ant-e2e-secret-key";

const USECASE = `@startuml
actor Customer
usecase "Place order" as UC1
usecase "Pay" as UC2
Customer --> UC1
UC1 ..> UC2 : include
@enduml`;
const USECASE_REVISED = USECASE.replace("Customer --> UC1", "Customer --> UC1 : starts");
const USECASE_STEREOTYPED = USECASE.replace("actor Customer", "actor Customer <<Human>>");
const USECASE_DROPPED = USECASE.replace('usecase "Pay" as UC2\n', "");

const ACTIVITY = `@startuml
start
:Pick items;
if (In stock?) then (yes)
:Reserve;
else (no)
:Back-order;
endif
:Ship;
stop
@enduml`;
const ACTIVITY_REVISED = ACTIVITY.replace(":Pick items;", ":Pick all items;");
const ACTIVITY_UNCLOSED = ACTIVITY.replace("endif\n", "");

const answer = (revisedSource: string, summary = "Changed the diagram."): MockReply => ({
  answer: { revisedSource, summary, questions: [] },
});
const aiDialog = (page: Page) => page.getByRole("dialog", { name: "Ask AI to change the selection" });

async function openDiagram(page: Page, kind: RegExp, previewName: string, source: string) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: kind }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(chooser).toBeHidden();
  await setSource(page, source);
  await expect(page.getByRole("region", { name: previewName }).locator("svg").first()).toBeVisible({
    timeout: 45_000,
  });
}

async function enableAi(page: Page) {
  await page.getByRole("button", { name: "Settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await dialog.getByRole("button", { name: "AI assistant", exact: true }).click();
  await dialog.getByRole("button", { name: /turn on AI assistant/i }).click();
  await dialog.getByLabel("Anthropic API key").fill(KEY);
  await dialog.getByRole("button", { name: "Save key" }).click();
  await expect(dialog.getByRole("status")).toContainText("Key saved");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
}

async function send(page: Page, instruction: string) {
  const dialog = aiDialog(page);
  await dialog.getByLabel("Instruction", { exact: true }).fill(instruction);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  const review = dialog.getByRole("region", { name: "Proposal review" });
  await expect(review).toBeVisible({ timeout: 45_000 });
  await expect(review.getByRole("figure", { name: "After (proposal)" }).locator("svg")).toBeVisible({
    timeout: 45_000,
  });
  return review;
}

/** Right-clicks `text` on the given source line (index from 0) and asks AI from the menu. */
async function askFromSourceMenu(page: Page, line: number, text: string) {
  const point = await pointInText(page, line, text);
  await page.mouse.click(point.x, point.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Ask AI to change this…" }).click();
}

test.describe("Use Case", () => {
  const open = (page: Page) => openDiagram(page, /Use Case diagram/, "Use Case diagram preview", USECASE);

  test("changes a relationship from the source, reviews, applies and undoes", async ({ page }) => {
    test.setTimeout(150_000);
    await open(page);
    const requests = await mockAnthropic(page, [answer(USECASE_REVISED, "Labelled the relationship.")]);
    await enableAi(page);
    await page.locator('[data-usecase-object-id="uc1"]').first().dispatchEvent("click");
    await page
      .getByRole("complementary", { name: "Use Case object inspector" })
      .getByRole("button", { name: "Ask AI to change this…", exact: true })
      .click();
    await expect(aiDialog(page).getByText("Selected lines 3–3")).toBeVisible();
    await aiDialog(page).getByRole("button", { name: "Close", exact: true }).click();
    await expect(aiDialog(page)).toBeHidden();

    await askFromSourceMenu(page, 3, "Pay");
    await expect(aiDialog(page).getByText("Selected lines 4–4")).toBeVisible();
    const review = await send(page, "Label the order relationship");
    await expect(review.locator(".semantic-review-group").first()).toBeVisible();
    await review.getByLabel("I have reviewed the changes outside my selection.").check();
    await review.getByRole("button", { name: "Apply all changes" }).click();
    await expect(aiDialog(page)).toBeHidden();
    await expect.poll(() => readEditorSource(page)).toBe(USECASE_REVISED);

    expect(requests).toHaveLength(1);
    expect(requests[0]!.body.system[0]!.text).toContain("Use Case diagram rules");
    expect(requests[0]!.body.messages[0]!.content).toContain("Diagram type: usecase");
    expect(requests[0]!.body.messages[0]!.content).toContain("[[[SELECTION_START]]]");
    expect(JSON.stringify(requests[0]!.body)).not.toContain(KEY);

    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => readEditorSource(page)).toBe(USECASE);
  });

  test("offers Ask AI in the preview menu, and retries once when a proposal drops a used element", async ({ page }) => {
    test.setTimeout(150_000);
    await open(page);
    const requests = await mockAnthropic(page, [answer(USECASE_DROPPED), answer(USECASE_STEREOTYPED)]);
    await enableAi(page);
    await openPreviewMenu(page);
    await expect(page.getByRole("menuitem", { name: "Ask AI…", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await askFromSourceMenu(page, 1, "Customer");
    await send(page, "Label the order relationship");
    expect(requests).toHaveLength(2);
    expect(requests[1]!.body.messages[0]!.content).toMatch(/relationship still uses it/i);
    await aiDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
    expect(await readEditorSource(page)).toBe(USECASE);
  });
});

test.describe("Activity", () => {
  const open = (page: Page) => openDiagram(page, /Activity diagram/, "Activity diagram preview", ACTIVITY);

  test("changes an action from its right-click menu, reviews, applies and undoes", async ({ page }) => {
    test.setTimeout(150_000);
    await open(page);
    const requests = await mockAnthropic(page, [answer(ACTIVITY_REVISED, "Renamed the first step.")]);
    await enableAi(page);
    await askFromSourceMenu(page, 2, "Pick items");
    await expect(aiDialog(page).getByText("Selected lines 3–3")).toBeVisible();

    const review = await send(page, "Say that all items are picked");
    await expect(review.locator(".semantic-review-group").first()).toBeVisible();
    await review.getByRole("button", { name: "Apply all changes" }).click();
    await expect(aiDialog(page)).toBeHidden();
    await expect.poll(() => readEditorSource(page)).toBe(ACTIVITY_REVISED);

    expect(requests).toHaveLength(1);
    expect(requests[0]!.body.system[0]!.text).toContain("Activity diagram rules");
    expect(requests[0]!.body.messages[0]!.content).toContain("Diagram type: activity");
    expect(JSON.stringify(requests[0]!.body)).not.toContain(KEY);

    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => readEditorSource(page)).toBe(ACTIVITY);
  });

  test("sends an action from its inspector, and retries once when a proposal leaves an if unclosed", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await open(page);
    const requests = await mockAnthropic(page, [answer(ACTIVITY_UNCLOSED), answer(ACTIVITY_REVISED)]);
    await enableAi(page);
    await page.locator('[data-activity-object-id="action-0"]').first().dispatchEvent("click");
    await page
      .getByRole("complementary", { name: "Activity action inspector" })
      .getByRole("button", { name: "Ask AI to change this…", exact: true })
      .click();
    await expect(aiDialog(page).getByText("Selected lines 3–3")).toBeVisible();
    await send(page, "Say that all items are picked");
    expect(requests).toHaveLength(2);
    expect(requests[1]!.body.messages[0]!.content).toMatch(/not closed|does not match/i);
    await aiDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
    expect(await readEditorSource(page)).toBe(ACTIVITY);
  });
});
