import type { Page } from "@playwright/test";
import { expect, test } from "./coverage";
import { prepareEditor, readEditorSource, setSource, waitForDiagramRender, waitForInitialFit } from "./editor-helpers";
import { mockAnthropic, type MockReply } from "./ai-mock";

// A fake key for the mocked provider: nothing here reaches a real API.
const KEY = "sk-ant-e2e-secret-key";
/** A board in today's form; the only place in this file that writes its first and last lines. */
const board = (title: string, ...lines: string[]) =>
  ["@startkanban", title ? `* ${title}` : "*", ...lines, "@endkanban"].join("\n");
const BOARD = board(
  "Release",
  "** To do",
  "*** Write notes",
  "*** Choose photos <<high>>",
  "** Doing (max 2)",
  "***:Build the page",
  "Kim; <<blocked>>",
  "*** Set up hosting",
  "** Done",
  "*** Pick a name",
);
const EDITED = BOARD.replace("*** Write notes", "*** Write the notes <<high>>");
const HOSTED = BOARD.replace("*** Set up hosting\n", "").replace(
  "*** Pick a name",
  "*** Pick a name\n*** Set up hosting",
);
const MOVED = HOSTED.replace("*** Write notes\n", "").replace("** Doing (max 2)", "** Doing (max 2)\n*** Write notes");

const asWbsSource = (source: string) => source.replace("@startkanban", "@startwbs").replace("@endkanban", "@endwbs");

const answer = (revisedSource: string, summary = "Changed the board."): MockReply => ({
  answer: { revisedSource, summary, questions: [] },
});
const preview = (page: Page) => page.getByRole("region", { name: "Kanban diagram preview" });
const card = (page: Page, text: string) => preview(page).getByRole("button", { name: new RegExp(`^Card ${text}[,]`) });
const column = (page: Page, name: string) =>
  preview(page).getByRole("button", { name: new RegExp(`^Column ${name},`) });
const aiDialog = (page: Page) => page.getByRole("dialog", { name: "Ask AI to change the selection" });
const draftDialog = (page: Page) => page.getByRole("dialog", { name: "Draft a diagram with AI" });
const chooser = (page: Page) => page.getByRole("dialog", { name: "Choose a diagram type" });

async function openBoard(page: Page) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  await chooser(page).getByRole("button", { name: "Kanban" }).first().click();
  await chooser(page).getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(chooser(page)).toBeHidden();
  await waitForInitialFit(page);
  await setSource(page, BOARD);
  await expect(card(page, "Write notes")).toBeAttached({ timeout: 45_000 });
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

async function reviewOf(dialog: ReturnType<typeof aiDialog>) {
  const review = dialog.getByRole("region", { name: "Proposal review" });
  await expect(review).toBeVisible({ timeout: 45_000 });
  // The proposal is drawn as a board, with its lanes.
  await expect(
    review.getByRole("figure", { name: "After (proposal)" }).locator("svg [data-kanban-lane]").first(),
  ).toBeAttached({ timeout: 45_000 });
  return review;
}

async function send(page: Page, instruction: string) {
  const dialog = aiDialog(page);
  await dialog.getByLabel("Instruction", { exact: true }).fill(instruction);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  return reviewOf(dialog);
}

/** Right-clicks a card near its own words, once the picture has come to rest, and asks about it. */
async function askAboutCard(page: Page, text: string) {
  await card(page, text).click({ button: "right", position: { x: 20, y: 10 } });
  await page.getByRole("menuitem", { name: "Ask AI to change this…" }).click();
}

test("edits a card from its menu, reviews it in board words, applies and undoes", async ({ page }) => {
  test.setTimeout(150_000);
  await openBoard(page);
  const requests = await mockAnthropic(page, [answer(EDITED)]);
  await enableAi(page);
  await askAboutCard(page, "Write notes");
  await expect(aiDialog(page).getByText("Selected lines 4–4")).toBeVisible();

  const review = await send(page, "Call it the notes and mark it high");
  await expect(
    review.getByText('Card "Write notes" changed to "Write the notes" and marked as high', { exact: true }),
  ).toBeVisible();
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect(aiDialog(page)).toBeHidden();
  await expect.poll(() => readEditorSource(page)).toBe(EDITED);

  expect(requests).toHaveLength(1);
  expect(requests[0]!.body.system[0]!.text).toContain("Kanban board rules");
  expect(requests[0]!.body.messages[0]!.content).toContain("Diagram type: kanban");
  expect(requests[0]!.body.messages[0]!.content).toContain("[[[SELECTION_START]]]");

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => readEditorSource(page)).toBe(BOARD);
});

test("moves cards between columns for the whole board and applies only one of the moves", async ({ page }) => {
  test.setTimeout(150_000);
  await openBoard(page);
  await mockAnthropic(page, [answer(MOVED)]);
  await enableAi(page);
  await page.getByRole("button", { name: "Commands", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Ask AI");
  await palette.getByRole("option", { name: /Ask AI to change the selection/ }).click();

  const review = await send(page, "Start the notes and finish the hosting");
  await expect(review.locator(".semantic-review-group")).toHaveCount(2);
  const notes = 'Card "Write notes" moved from To do to Doing';
  const hosting = 'Card "Set up hosting" moved from Doing to Done';
  await review.getByRole("checkbox", { name: `Select ${notes}` }).uncheck();
  await expect(review.getByRole("checkbox", { name: `Select ${hosting}` })).toBeChecked();
  await review.getByRole("button", { name: "Apply selected (1)" }).click();
  await expect(aiDialog(page)).toBeHidden();
  await expect.poll(() => readEditorSource(page)).toBe(HOSTED);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => readEditorSource(page)).toBe(BOARD);
});

test("ticks a move and a change between its two places each on its own", async ({ page }) => {
  test.setTimeout(150_000);
  const marked = (source: string) => source.replace("*** Set up hosting", "*** Set up hosting <<done>>");
  const moved = BOARD.replace("*** Write notes\n", "").replace("*** Pick a name", "*** Pick a name\n*** Write notes");
  await openBoard(page);
  await mockAnthropic(page, [answer(marked(moved)), answer(marked(moved))]);
  await enableAi(page);
  const move = 'Card "Write notes" moved from To do to Done';
  const between = 'Card "Set up hosting" marked as done';
  for (const [kept, dropped, result] of [
    [move, between, moved],
    [between, move, marked(BOARD)],
  ] as const) {
    await page.getByRole("button", { name: "Commands", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox").fill("Ask AI");
    await palette.getByRole("option", { name: /Ask AI to change the selection/ }).click();

    const review = await send(page, "Finish the notes and mark the hosting done");
    await expect(review.locator(".semantic-review-group")).toHaveCount(2);
    await review.getByRole("checkbox", { name: `Select ${dropped}` }).uncheck();
    await expect(review.getByRole("checkbox", { name: `Select ${kept}` })).toBeChecked();
    await review.getByRole("button", { name: "Apply selected (1)" }).click();
    await expect(aiDialog(page)).toBeHidden();
    await expect.poll(() => readEditorSource(page)).toBe(result);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => readEditorSource(page)).toBe(BOARD);
  }
});

test("asks about a column from its panel and names a card the proposal would remove", async ({ page }) => {
  test.setTimeout(150_000);
  await openBoard(page);
  await mockAnthropic(page, [answer(BOARD.replace("*** Choose photos <<high>>\n", ""))]);
  await enableAi(page);
  await column(page, "To do").focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("complementary", { name: "Column properties" })
    .getByRole("button", { name: "Ask AI to change this…" })
    .click();
  await expect(aiDialog(page).getByText("Selected lines 3–5")).toBeVisible();
  const review = await send(page, "Tidy this column");
  await expect(review.getByText(/Removes or replaces 1 card: "Choose photos"/)).toBeVisible();
  await aiDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  expect(await readEditorSource(page)).toBe(BOARD);
});

test("refuses an answer that turns the board into a WBS and keeps the document", async ({ page }) => {
  test.setTimeout(150_000);
  await openBoard(page);
  const asWbs = asWbsSource(EDITED);
  const requests = await mockAnthropic(page, [answer(asWbs), answer(asWbs)]);
  await enableAi(page);
  await askAboutCard(page, "Write notes");
  const dialog = aiDialog(page);
  await dialog.getByLabel("Instruction", { exact: true }).fill("Rename it");
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog.getByText(/does not start with @startkanban/).first()).toBeVisible({ timeout: 45_000 });
  await expect(dialog.getByRole("region", { name: "Proposal review" })).toHaveCount(0);
  expect(requests).toHaveLength(2);
  expect(await readEditorSource(page)).toBe(BOARD);
});

test("drafts a new board from a description", async ({ page }) => {
  test.setTimeout(150_000);
  await prepareEditor(page);
  const requests = await mockAnthropic(page, [answer(BOARD, "Drafted it.")]);
  await enableAi(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  await chooser(page).getByRole("button", { name: "Kanban" }).first().click();
  await chooser(page).getByLabel("Describe it (optional)").fill("The work left before the release");
  await chooser(page).getByRole("button", { name: "Create and draft with AI" }).click();
  const dialog = draftDialog(page);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  const review = await reviewOf(dialog);
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => readEditorSource(page)).toBe(BOARD);
  await expect(card(page, "Write notes")).toBeAttached({ timeout: 45_000 });
  expect(requests[0]!.body.system[0]!.text).toContain("Kanban board rules");
  expect(requests[0]!.body.messages[0]!.content).toContain("@startkanban\n* Board\n** To do\n@endkanban");
});

test("without a key, copies the prompt and checks the pasted reply", async ({ page }) => {
  test.setTimeout(150_000);
  await openBoard(page);
  const requests = await mockAnthropic(page, []);
  await askAboutCard(page, "Write notes");
  const dialog = aiDialog(page);
  await expect(dialog.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await dialog.getByLabel("Instruction", { exact: true }).fill("Mark it high");
  await expect(dialog.getByLabel("Prompt to copy")).toHaveValue(/Kanban board rules/);
  await dialog
    .getByLabel("Pasted reply")
    .fill(JSON.stringify({ revisedSource: EDITED, summary: "Done.", questions: [] }));
  await dialog.getByRole("button", { name: "Check reply" }).click();
  const review = await reviewOf(dialog);
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect.poll(() => readEditorSource(page)).toBe(EDITED);
  expect(requests).toHaveLength(0);
});

test("asks about a card from its panel", async ({ page }) => {
  test.setTimeout(150_000);
  await openBoard(page);
  await mockAnthropic(page, []);
  await enableAi(page);
  await card(page, "Set up hosting").focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("complementary", { name: "Card properties" })
    .getByRole("button", { name: "Ask AI to change this…" })
    .click();
  await expect(aiDialog(page).getByText("Selected lines 9–9")).toBeVisible();
});

test("asks about the whole board from its panel", async ({ page }) => {
  test.setTimeout(150_000);
  await openBoard(page);
  await mockAnthropic(page, []);
  await enableAi(page);
  await preview(page)
    .getByRole("button", { name: /^Board title Release/ })
    .focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("complementary", { name: "Board properties" })
    .getByRole("button", { name: "Ask AI to change the board…" })
    .click();
  await expect(aiDialog(page).getByText("Selected lines 1–12")).toBeVisible();
});

test("asks about the whole board from the menu of the title and of the background", async ({ page }) => {
  test.setTimeout(150_000);
  await openBoard(page);
  await mockAnthropic(page, []);
  await enableAi(page);
  const ask = page.getByRole("menuitem", { name: "Ask AI to change the board…" });
  const close = async () => {
    await expect(aiDialog(page).getByText("Selected lines 1–12")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(aiDialog(page)).toBeHidden();
  };
  await preview(page)
    .getByRole("button", { name: /^Board title Release/ })
    .click({ button: "right" });
  await ask.click();
  await close();
  // The bottom corner of the preview is bare background on a board this small.
  const box = (await preview(page).locator(".diagram").first().boundingBox())!;
  const viewport = page.viewportSize()!;
  await page.mouse.click(box.x + 4, Math.min(box.y + box.height, viewport.height) - 40, { button: "right" });
  await ask.click();
  await close();
});

test("drafts a board from pasted material", async ({ page }) => {
  test.setTimeout(150_000);
  const material = "Release meeting: write the notes, choose the photos, set up hosting.";
  await prepareEditor(page);
  const requests = await mockAnthropic(page, [answer(BOARD, "Drafted it.")]);
  await enableAi(page);
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  await chooser(page).getByRole("button", { name: "Kanban" }).first().click();
  await chooser(page).getByRole("button", { name: "Create and draft with AI" }).click();
  const dialog = draftDialog(page);
  await dialog.getByLabel("Material (optional)").fill(material);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  const review = await reviewOf(dialog);
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => readEditorSource(page)).toBe(BOARD);
  await expect(card(page, "Write notes")).toBeAttached({ timeout: 45_000 });
  expect(requests).toHaveLength(1);
  expect(requests[0]!.body.messages[0]!.content).toContain(material);
  expect(requests[0]!.body.system[0]!.text).toContain("Kanban board rules");
});
