import { openPreviewMenu, pointInText, prepareEditor, readEditorSource, setSource } from "./editor-helpers";
import { expect, test, type Page } from "./coverage";
import { mockAnthropic, type MockReply } from "./ai-mock";

// A fake key for the mocked provider: nothing here reaches a real API.
const KEY = "sk-ant-e2e-secret-key";
const ORIGINAL = `@startuml
node "Platform" {
  component "Order service" as Orders
  database "Orders database" as Db
}
component "Web app" as Web
Web --> Orders : REST
Orders --> Db : reads
@enduml`;
const WITH_STEREOTYPE = ORIGINAL.replace(
  'component "Order service" as Orders',
  'component "Order service" as Orders <<service>>',
);
const WITH_QUEUE = ORIGINAL.replace("@enduml", 'queue "Events" as Events\n@enduml');

const answer = (revisedSource: string, summary = "Marked the Order service as a service."): MockReply => ({
  answer: { revisedSource, summary, questions: [] },
});
const aiDialog = (page: Page) => page.getByRole("dialog", { name: "Ask AI to change the selection" });

async function openComponent(page: Page) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: /Component diagram/ }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(chooser).toBeHidden();
  await setSource(page, ORIGINAL);
  await expect(page.getByRole("region", { name: "Component diagram preview" }).locator("svg")).toBeVisible({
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

/** Right-clicks the component name in the source (line index 2 is the Order service) and asks AI from the menu. */
async function askFromSourceMenu(page: Page) {
  const point = await pointInText(page, 2, "Orders");
  await page.mouse.click(point.x, point.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Ask AI to change this…" }).click();
}

test("changes a component from its right-click menu, reviews, applies and undoes", async ({ page }) => {
  test.setTimeout(150_000);
  await openComponent(page);
  const requests = await mockAnthropic(page, [answer(WITH_STEREOTYPE)]);
  await enableAi(page);
  await askFromSourceMenu(page);
  // The component's own declaration: line 3.
  await expect(aiDialog(page).getByText("Selected lines 3–3")).toBeVisible();

  const review = await send(page, "Mark the Order service as a service");
  await expect(review.locator(".semantic-review-group").first()).toBeVisible();
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect(aiDialog(page)).toBeHidden();
  await expect.poll(() => readEditorSource(page)).toBe(WITH_STEREOTYPE);

  expect(requests).toHaveLength(1);
  expect(requests[0]!.body.system[0]!.text).toContain("Component diagram rules");
  expect(requests[0]!.body.messages[0]!.content).toContain("Diagram type: component");
  expect(requests[0]!.body.messages[0]!.content).toContain("[[[SELECTION_START]]]");
  expect(JSON.stringify(requests[0]!.body)).not.toContain(KEY);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => readEditorSource(page)).toBe(ORIGINAL);
});

test("sends a component from its inspector, and the toolbar has Ask AI", async ({ page }) => {
  test.setTimeout(150_000);
  await openComponent(page);
  await mockAnthropic(page, [answer(WITH_STEREOTYPE)]);
  await enableAi(page);
  await openPreviewMenu(page);
  await expect(page.getByRole("menuitem", { name: "Ask AI…", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator('[data-class-object-id="web"]').first().click();
  await page
    .getByRole("complementary", { name: "Component object inspector" })
    .getByRole("button", { name: "Ask AI to change this…", exact: true })
    .click();
  // The Web app: line 6.
  await expect(aiDialog(page).getByText("Selected lines 6–6")).toBeVisible();
  await aiDialog(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(aiDialog(page)).toBeHidden();
});

test("applies a change outside the selected component after confirming it", async ({ page }) => {
  test.setTimeout(150_000);
  await openComponent(page);
  await mockAnthropic(page, [answer(WITH_QUEUE, "Added an Events queue.")]);
  await enableAi(page);
  await page.locator('[data-class-object-id="web"]').first().click();
  await page.getByRole("button", { name: "Commands", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Ask AI");
  await palette.getByRole("option", { name: /Ask AI to change the selection/ }).click();
  await expect(aiDialog(page).getByText("Selected lines 6–6")).toBeVisible();
  const review = await send(page, "Add an Events queue");
  await review.getByLabel("I have reviewed the changes outside my selection.").check();
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect.poll(() => readEditorSource(page)).toBe(WITH_QUEUE);
});

test("retries once when a proposal drops a component a connection still uses", async ({ page }) => {
  test.setTimeout(150_000);
  await openComponent(page);
  const dropped = ORIGINAL.replace('component "Web app" as Web\n', "");
  const requests = await mockAnthropic(page, [answer(dropped), answer(WITH_STEREOTYPE)]);
  await enableAi(page);
  await askFromSourceMenu(page);
  await send(page, "Mark the Order service as a service");
  expect(requests).toHaveLength(2);
  // The second request feeds the problem back to the model, in Component words.
  expect(requests[1]!.body.messages[0]!.content).toMatch(/connection still uses it/i);
  await aiDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  expect(await readEditorSource(page)).toBe(ORIGINAL);
});
