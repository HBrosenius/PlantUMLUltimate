import { fitDiagram, openPreviewMenu, prepareEditor, readEditorSource, setSource } from "./editor-helpers";
import { expect, test, type Page } from "./coverage";
import { mockAnthropic, type MockReply } from "./ai-mock";

// A fake key for the mocked provider: nothing here reaches a real API.
const KEY = "sk-ant-e2e-secret-key";
const ORIGINAL = `@startuml
[*] --> Idle
state Idle
state Working {
  [*] --> Draft
  Draft --> Review : submit
}
Idle --> Working : start
Working --> [*]
@enduml`;
const WITH_PAUSED = ORIGINAL.replace(
  "Working --> [*]",
  "Working --> Paused : pause\nPaused --> Working : resume\nWorking --> [*]",
);

const answer = (revisedSource: string, summary = "Added a Paused state."): MockReply => ({
  answer: { revisedSource, summary, questions: [] },
});
const aiDialog = (page: Page) => page.getByRole("dialog", { name: "Ask AI to change the selection" });
const hit = (page: Page, key: string) => page.locator(`.state-semantic-hit[data-state-object-id="${key}"]`);

async function openState(page: Page) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "State diagram", exact: true }).click();
  await chooser.getByLabel("Start with").selectOption("blank");
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(chooser).toBeHidden();
  await setSource(page, ORIGINAL);
  await expect(hit(page, "state:Idle")).toBeAttached({ timeout: 45_000 });
  await fitDiagram(page);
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

async function askFromMenu(page: Page, key: string) {
  await hit(page, key).click({ button: "right" });
  await page
    .getByRole("menu", { name: "Symbol actions" })
    .getByRole("menuitem", { name: "Ask AI to change this…" })
    .click();
}

test("changes a state from its right-click menu, reviews State groups, applies and undoes", async ({ page }) => {
  test.setTimeout(150_000);
  await openState(page);
  const requests = await mockAnthropic(page, [answer(WITH_PAUSED)]);
  await enableAi(page);
  await askFromMenu(page, "state:Idle");
  await expect(aiDialog(page).getByText("Selected lines 3–3")).toBeVisible();

  const review = await send(page, "Let the working state be paused and resumed");
  // The State review names transitions, not lines.
  await expect(review.locator(".semantic-review-group").filter({ hasText: "Paused" }).first()).toBeVisible();
  // The new transitions sit outside the selected line, so they must be confirmed first.
  await expect(review.getByText("Outside your selection").first()).toBeVisible();
  await review.getByLabel("I have reviewed the changes outside my selection.").check();
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect(aiDialog(page)).toBeHidden();
  await expect.poll(() => readEditorSource(page)).toBe(WITH_PAUSED);

  expect(requests).toHaveLength(1);
  expect(requests[0]!.body.system[0]!.text).toContain("State diagram rules");
  expect(requests[0]!.body.messages[0]!.content).toContain("Diagram type: state");
  expect(requests[0]!.body.messages[0]!.content).toContain("[[[SELECTION_START]]]");
  expect(JSON.stringify(requests[0]!.body)).not.toContain(KEY);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => readEditorSource(page)).toBe(ORIGINAL);
});

test("sends a whole composite state from the properties panel, and the toolbar has Ask AI", async ({ page }) => {
  test.setTimeout(150_000);
  await openState(page);
  await mockAnthropic(page, [answer(WITH_PAUSED)]);
  await enableAi(page);
  // Ask AI lives in the preview toolbar's More menu.
  await openPreviewMenu(page);
  await expect(page.getByRole("menuitem", { name: "Ask AI…", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await hit(page, "state:Working").click();
  await page.getByRole("button", { name: "Ask AI to change this…", exact: true }).click();
  // The composite's whole block, from its opening line to its closing brace.
  await expect(aiDialog(page).getByText("Selected lines 4–7")).toBeVisible();
  await aiDialog(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(aiDialog(page)).toBeHidden();
});

test("retries once when a proposal adds an unreadable transition, and keeps the document unchanged", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await openState(page);
  const broken = WITH_PAUSED.replace("Working --> Paused : pause", "Working --> Paused-State : pause");
  const requests = await mockAnthropic(page, [answer(broken), answer(WITH_PAUSED)]);
  await enableAi(page);
  await askFromMenu(page, "state:Idle");
  const review = await send(page, "Let the working state be paused and resumed");
  expect(requests).toHaveLength(2);
  // The second request feeds the problem back to the model.
  expect(requests[1]!.body.messages[0]!.content).toMatch(/not a transition/i);
  await aiDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  await expect(review).toBeHidden();
  expect(await readEditorSource(page)).toBe(ORIGINAL);
});
