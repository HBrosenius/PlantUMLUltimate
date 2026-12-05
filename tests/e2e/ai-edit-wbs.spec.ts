import { openPreviewMenu, prepareEditor, readEditorSource, setSource, waitForDiagramRender } from "./editor-helpers";
import { expect, test, type Page } from "./coverage";
import { mockAnthropic, type MockReply } from "./ai-mock";

// A fake key for the mocked provider: nothing here reaches a real API.
const KEY = "sk-ant-e2e-secret-key";
const ORIGINAL = `@startwbs
* Product
**(research) Research
*** Interviews
**(build) Build
*** Backend
research -> build #Blue
@endwbs`;
const WITH_FRONTEND = ORIGINAL.replace("*** Backend", "*** Backend\n*** Frontend");
const WITH_LAUNCH = ORIGINAL.replace("@endwbs", "** Launch\n@endwbs");

const answer = (revisedSource: string, summary = "Added a Frontend node."): MockReply => ({
  answer: { revisedSource, summary, questions: [] },
});
const aiDialog = (page: Page) => page.getByRole("dialog", { name: "Ask AI to change the selection" });
const node = (page: Page, label: string) => page.locator("text[data-wbs-node-id]", { hasText: label }).first();

/** Clicks a node at the centre of its on-screen box (WebKit reports SVG boxes in scaled diagrams wrongly). */
async function clickNode(page: Page, label: string, options: { button?: "left" | "right" } = {}) {
  const point = await node(page, label).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
  await page.mouse.click(point.x, point.y, options);
}

async function openWbs(page: Page) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "WBS diagram" }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(chooser).toBeHidden();
  await setSource(page, ORIGINAL);
  await expect(page.locator(".wbs-diagram svg")).toBeVisible({ timeout: 45_000 });
  await waitForDiagramRender(page);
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

async function askFromMenu(page: Page, label: string) {
  await clickNode(page, label, { button: "right" });
  await page.getByRole("menuitem", { name: "Ask AI to change this…" }).click();
}

test("changes a branch from a node's right-click menu, reviews, applies and undoes", async ({ page }) => {
  test.setTimeout(150_000);
  await openWbs(page);
  const requests = await mockAnthropic(page, [answer(WITH_FRONTEND)]);
  await enableAi(page);
  await askFromMenu(page, "Build");
  // The node and its whole subtree: the Build line and the Backend line.
  await expect(aiDialog(page).getByText("Selected lines 5–6")).toBeVisible();

  const review = await send(page, "Add a Frontend node next to Backend");
  await expect(review.locator(".semantic-review-group").first()).toBeVisible();
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect(aiDialog(page)).toBeHidden();
  await expect.poll(() => readEditorSource(page)).toBe(WITH_FRONTEND);

  expect(requests).toHaveLength(1);
  expect(requests[0]!.body.system[0]!.text).toContain("WBS diagram rules");
  expect(requests[0]!.body.messages[0]!.content).toContain("Diagram type: wbs");
  expect(requests[0]!.body.messages[0]!.content).toContain("[[[SELECTION_START]]]");
  expect(JSON.stringify(requests[0]!.body)).not.toContain(KEY);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => readEditorSource(page)).toBe(ORIGINAL);
});

test("sends a whole branch from the node inspector, and the toolbar has Ask AI", async ({ page }) => {
  test.setTimeout(150_000);
  await openWbs(page);
  await mockAnthropic(page, [answer(WITH_FRONTEND)]);
  await enableAi(page);
  // Ask AI lives in the preview toolbar's More menu.
  await openPreviewMenu(page);
  await expect(page.getByRole("menuitem", { name: "Ask AI…", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await clickNode(page, "Research");
  await page
    .getByRole("complementary", { name: "WBS node inspector" })
    .getByRole("button", { name: "Ask AI to change this…", exact: true })
    .click();
  // Research and its child Interviews.
  await expect(aiDialog(page).getByText("Selected lines 3–4")).toBeVisible();
  await aiDialog(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(aiDialog(page)).toBeHidden();
});

test("uses the selected node from the command palette and applies a change outside its branch", async ({ page }) => {
  test.setTimeout(150_000);
  await openWbs(page);
  await mockAnthropic(page, [answer(WITH_LAUNCH, "Added a Launch branch.")]);
  await enableAi(page);
  await clickNode(page, "Research");
  await page.getByRole("button", { name: "Commands", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Ask AI");
  await palette.getByRole("option", { name: /Ask AI to change the selection/ }).click();
  await expect(aiDialog(page).getByText("Selected lines 3–4")).toBeVisible();
  // The WBS tree review names the node that was added.
  const review = await send(page, "Add a launch branch");
  await expect(review.getByText('Add "Launch"', { exact: true })).toBeVisible();
  await review.getByLabel("I have reviewed the changes outside my selection.").check();
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect.poll(() => readEditorSource(page)).toBe(WITH_LAUNCH);
});

test("shows one group per node change and applies just one of them", async ({ page }) => {
  test.setTimeout(150_000);
  await openWbs(page);
  const both = WITH_FRONTEND.replace("**(research) Research", "** Launch\n**(research) Research");
  await mockAnthropic(page, [answer(both, "Added Frontend and Launch.")]);
  await enableAi(page);
  await askFromMenu(page, "Build");
  const review = await send(page, "Add a Frontend node and a Launch branch");
  await expect(review.locator(".semantic-review-group")).toHaveCount(2);
  await expect(review.getByText('Add "Frontend"', { exact: true })).toBeVisible();
  await expect(review.getByText('Add "Launch"', { exact: true })).toBeVisible();
  // Frontend sits inside the selected Build branch, so it is selected; Launch is outside and starts unchecked.
  await expect(review.getByRole("checkbox", { name: 'Select Add "Frontend"' })).toBeChecked();
  await expect(review.getByRole("checkbox", { name: 'Select Add "Launch"' })).not.toBeChecked();
  await review.getByRole("button", { name: "Apply selected (1)" }).click();
  await expect(aiDialog(page)).toBeHidden();
  await expect.poll(() => readEditorSource(page)).toBe(WITH_FRONTEND);
});

test("retries once when a proposal adds a second root, and keeps the document unchanged", async ({ page }) => {
  test.setTimeout(150_000);
  await openWbs(page);
  const twoRoots = WITH_FRONTEND.replace("@endwbs", "* Another root\n@endwbs");
  const requests = await mockAnthropic(page, [answer(twoRoots), answer(WITH_FRONTEND)]);
  await enableAi(page);
  await askFromMenu(page, "Build");
  const review = await send(page, "Add a Frontend node next to Backend");
  expect(requests).toHaveLength(2);
  // The second request feeds the problem back to the model.
  expect(requests[1]!.body.messages[0]!.content).toMatch(/more than one root/i);
  await aiDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  await expect(review).toBeHidden();
  expect(await readEditorSource(page)).toBe(ORIGINAL);
});

test("retries once when a proposal drops an alias an arrow still uses", async ({ page }) => {
  test.setTimeout(150_000);
  await openWbs(page);
  const noAlias = WITH_FRONTEND.replace("**(build) Build", "** Build");
  const requests = await mockAnthropic(page, [answer(noAlias), answer(WITH_FRONTEND)]);
  await enableAi(page);
  await askFromMenu(page, "Build");
  await send(page, "Add a Frontend node next to Backend");
  expect(requests).toHaveLength(2);
  expect(requests[1]!.body.messages[0]!.content).toMatch(/alias/i);
  await aiDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  expect(await readEditorSource(page)).toBe(ORIGINAL);
});
