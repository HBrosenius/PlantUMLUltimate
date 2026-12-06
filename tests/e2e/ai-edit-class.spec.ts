import { openPreviewMenu, pointInText, prepareEditor, readEditorSource, setSource } from "./editor-helpers";
import { expect, test, type Page } from "./coverage";
import { mockAnthropic, type MockReply } from "./ai-mock";

// A fake key for the mocked provider: nothing here reaches a real API.
const KEY = "sk-ant-e2e-secret-key";
const ORIGINAL = `@startuml
class Order {
  +id: int
}
class Customer {
  +name: string
}
Customer --> Order : places
@enduml`;
const WITH_STATUS = ORIGINAL.replace("  +id: int", "  +id: int\n  +status: string");
const WITH_PAYMENT = ORIGINAL.replace("@enduml", "class Payment\n@enduml");

const answer = (revisedSource: string, summary = "Added a status field."): MockReply => ({
  answer: { revisedSource, summary, questions: [] },
});
const aiDialog = (page: Page) => page.getByRole("dialog", { name: "Ask AI to change the selection" });

async function openClass(page: Page) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: /Class diagram/ }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(chooser).toBeHidden();
  await setSource(page, ORIGINAL);
  await expect(page.getByRole("region", { name: "Class diagram preview" }).locator("svg")).toBeVisible({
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

/** Right-clicks the class name in the source (line index 1 is `class Order {`) and asks AI from the menu. */
async function askFromSourceMenu(page: Page) {
  const point = await pointInText(page, 1, "Order");
  await page.mouse.click(point.x, point.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Ask AI to change this…" }).click();
}

test("changes a class from its right-click menu, reviews, applies and undoes", async ({ page }) => {
  test.setTimeout(150_000);
  await openClass(page);
  const requests = await mockAnthropic(page, [answer(WITH_STATUS)]);
  await enableAi(page);
  await askFromSourceMenu(page);
  // The class and its members: lines 2 to 4.
  await expect(aiDialog(page).getByText("Selected lines 2–4")).toBeVisible();

  const review = await send(page, "Add a status field to Order");
  await expect(review.locator(".semantic-review-group").first()).toBeVisible();
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect(aiDialog(page)).toBeHidden();
  await expect.poll(() => readEditorSource(page)).toBe(WITH_STATUS);

  expect(requests).toHaveLength(1);
  expect(requests[0]!.body.system[0]!.text).toContain("Class diagram rules");
  expect(requests[0]!.body.messages[0]!.content).toContain("Diagram type: class");
  expect(requests[0]!.body.messages[0]!.content).toContain("[[[SELECTION_START]]]");
  expect(JSON.stringify(requests[0]!.body)).not.toContain(KEY);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => readEditorSource(page)).toBe(ORIGINAL);
});

test("sends a class from its inspector, and the toolbar has Ask AI", async ({ page }) => {
  test.setTimeout(150_000);
  await openClass(page);
  await mockAnthropic(page, [answer(WITH_STATUS)]);
  await enableAi(page);
  await openPreviewMenu(page);
  await expect(page.getByRole("menuitem", { name: "Ask AI…", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator('[data-class-object-id="customer"]').first().click();
  await page
    .getByRole("complementary", { name: "Class object inspector" })
    .getByRole("button", { name: "Ask AI to change this…", exact: true })
    .click();
  // Customer and its member: lines 5 to 7.
  await expect(aiDialog(page).getByText("Selected lines 5–7")).toBeVisible();
  await aiDialog(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(aiDialog(page)).toBeHidden();
});

test("applies a change outside the selected class after confirming it", async ({ page }) => {
  test.setTimeout(150_000);
  await openClass(page);
  await mockAnthropic(page, [answer(WITH_PAYMENT, "Added a Payment class.")]);
  await enableAi(page);
  await page.locator('[data-class-object-id="order"]').first().click();
  await page.getByRole("button", { name: "Commands", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Ask AI");
  await palette.getByRole("option", { name: /Ask AI to change the selection/ }).click();
  await expect(aiDialog(page).getByText("Selected lines 2–4")).toBeVisible();
  const review = await send(page, "Add a Payment class");
  await review.getByLabel("I have reviewed the changes outside my selection.").check();
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect.poll(() => readEditorSource(page)).toBe(WITH_PAYMENT);
});

test("retries once when a proposal drops a class a relationship still uses", async ({ page }) => {
  test.setTimeout(150_000);
  await openClass(page);
  const dropped = ORIGINAL.replace("class Customer {\n  +name: string\n}\n", "");
  const requests = await mockAnthropic(page, [answer(dropped), answer(WITH_STATUS)]);
  await enableAi(page);
  await askFromSourceMenu(page);
  await send(page, "Add a status field to Order");
  expect(requests).toHaveLength(2);
  // The second request feeds the problem back to the model.
  expect(requests[1]!.body.messages[0]!.content).toMatch(/relationship still uses it/i);
  await aiDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  expect(await readEditorSource(page)).toBe(ORIGINAL);
});
