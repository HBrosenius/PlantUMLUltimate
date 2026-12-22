import { prepareEditor, readEditorSource, setSource } from "./editor-helpers";
import { expect, test, type Page } from "./coverage";
import { mockAnthropic } from "./ai-mock";

const KEY = "sk-ant-e2e-secret-key";
const ORIGINAL = ["@startuml", "participant Web", "participant Orders", "Web -> Orders : Create order", "@enduml"].join(
  "\n",
);
const WITH_REPLY = ORIGINAL.replace("@enduml", "Orders --> Web : Order id\n@enduml");
const DRAFT = ["@startuml", "actor Customer", "participant Shop", "Customer -> Shop : Order", "@enduml"].join("\n");
const reply = (revisedSource: string) => JSON.stringify({ revisedSource, summary: "Drafted it.", questions: [] });

const chooser = (page: Page) => page.getByRole("dialog", { name: "Choose a diagram type" });
const editDialog = (page: Page) => page.getByRole("dialog", { name: "Ask AI to change the selection" });
const draftDialog = (page: Page) => page.getByRole("dialog", { name: "Draft a diagram with AI" });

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

async function describeFromChooser(page: Page, description: string) {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await chooser(page).getByRole("button", { name: "Sequence diagram" }).click();
  await chooser(page).getByLabel("Describe it (optional)").fill(description);
  await chooser(page).getByRole("button", { name: "Create and draft with AI" }).click();
}

async function reviewAndApply(dialog: ReturnType<typeof draftDialog>) {
  const review = dialog.getByRole("region", { name: "Proposal review" });
  await expect(review).toBeVisible({ timeout: 45_000 });
  await expect(review.getByText("Drafted it.")).toBeVisible();
  await expect(review.getByRole("figure", { name: "After (proposal)" }).locator("svg")).toBeVisible({
    timeout: 45_000,
  });
  await review.getByRole("button", { name: "Apply all changes" }).click();
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
});

test("without a key: copy the prompt, paste a reply, review and apply a change", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await chooser(page).getByRole("button", { name: "Sequence diagram" }).click();
  await chooser(page).getByRole("button", { name: "Create diagram", exact: true }).click();
  await setSource(page, ORIGINAL);
  const requests = await mockAnthropic(page, []);

  await page.getByRole("button", { name: "Commands", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Ask AI");
  await palette.getByRole("option", { name: /Ask AI to change the selection/ }).click();

  const dialog = editDialog(page);
  await expect(dialog.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await dialog.getByLabel("Instruction", { exact: true }).fill("Add the reply with the order id");
  const prompt = dialog.getByLabel("Prompt to copy");
  await expect(prompt).toHaveValue(/Add the reply with the order id/);
  await expect(prompt).toHaveValue(/Web -> Orders : Create order/);
  await dialog.getByRole("button", { name: "Copy prompt" }).click();
  await expect(dialog.getByRole("status").filter({ hasText: /copied|Could not copy/ })).toBeVisible();

  await dialog.getByLabel("Pasted reply").fill("Here you go:\n```json\n" + reply(WITH_REPLY) + "\n```");
  await dialog.getByRole("button", { name: "Check reply" }).click();
  await reviewAndApply(dialog);
  await expect.poll(() => readEditorSource(page)).toBe(WITH_REPLY);
  expect(requests).toHaveLength(0);
});

test("a reply that fails the checks is refused and nothing changes", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await chooser(page).getByRole("button", { name: "Sequence diagram" }).click();
  await chooser(page).getByRole("button", { name: "Create diagram", exact: true }).click();
  await setSource(page, ORIGINAL);
  await page.getByRole("button", { name: "Commands", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Ask AI");
  await palette.getByRole("option", { name: /Ask AI to change the selection/ }).click();
  const dialog = editDialog(page);
  await dialog.getByLabel("Instruction", { exact: true }).fill("Add a reply");
  await dialog.getByLabel("Pasted reply").fill("I could not do that.");
  await dialog.getByRole("button", { name: "Check reply" }).click();
  await expect(dialog.getByRole("alert")).toContainText("no diagram");
  expect(await readEditorSource(page)).toBe(ORIGINAL);
});

test("Describe it from the chooser without a key: copy the prompt, paste, review, apply to the starter", async ({
  page,
}) => {
  await describeFromChooser(page, "A customer orders from a shop");
  const dialog = draftDialog(page);
  await expect(dialog.getByLabel("Description")).toHaveValue("A customer orders from a shop");
  await expect(dialog.getByLabel("Prompt to copy")).toHaveValue(/Empty starter:/);
  await expect(dialog.getByLabel("Prompt to copy")).toHaveValue(/A customer orders from a shop/);
  // The starter is untouched until the reply has been reviewed.
  expect(await readEditorSource(page)).not.toContain("Customer");
  await dialog.getByLabel("Pasted reply").fill(reply(DRAFT));
  await dialog.getByRole("button", { name: "Check reply" }).click();
  await reviewAndApply(dialog);
  await expect.poll(() => readEditorSource(page)).toBe(DRAFT);
});

test("Describe it from the chooser with a key sends the description and reviews the draft", async ({ page }) => {
  const requests = await mockAnthropic(page, [
    { answer: { revisedSource: DRAFT, summary: "Drafted it.", questions: [] } },
  ]);
  await enableAi(page);
  await describeFromChooser(page, "A customer orders from a shop");
  const dialog = draftDialog(page);
  await dialog.getByText("What will be sent").click();
  await expect(dialog.getByLabel("Document and instruction")).toContainText("A customer orders from a shop");
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await reviewAndApply(dialog);
  await expect.poll(() => readEditorSource(page)).toBe(DRAFT);
  expect(requests).toHaveLength(1);
  expect(requests[0]!.body.messages[0]!.content).toContain("Description:\nA customer orders from a shop");
  expect(JSON.stringify(requests[0]!.body)).not.toContain(KEY);
});

test("Describe it with the Add to document destination drafts into the new member diagram", async ({ page }) => {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "New", exact: true }).click();
  await page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem", { name: "Document…" }).click();
  const create = page.getByRole("dialog", { name: "New document", exact: true });
  await create.getByRole("textbox", { name: "Name", exact: true }).fill("Launch document");
  await create.getByRole("button", { name: "Create document", exact: true }).click();
  await page
    .getByRole("complementary", { name: "Document navigator" })
    .getByRole("button", { name: "Close document navigator" })
    .click();
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await expect(chooser(page).getByRole("combobox", { name: "Create in", exact: true })).toHaveValue("document");
  await chooser(page).getByRole("button", { name: "Sequence diagram" }).click();
  await chooser(page).getByLabel("Describe it (optional)").fill("A customer orders from a shop");
  await chooser(page).getByRole("button", { name: "Create and draft with AI" }).click();
  const dialog = draftDialog(page);
  await expect(dialog.getByLabel("Prompt to copy")).toHaveValue(
    /Empty starter:\s+`+plantuml\s+@startuml\s+@enduml\s+`+/,
  );
  await dialog.getByLabel("Pasted reply").fill(reply(DRAFT));
  await dialog.getByRole("button", { name: "Check reply" }).click();
  await reviewAndApply(dialog);
  await expect.poll(() => readEditorSource(page)).toBe(DRAFT);
  await expect(page.locator(".document-identity")).toContainText("Launch document");
});

test("SQL as material without a key: copy the prompt, paste, review, apply", async ({ page }) => {
  const sql = "CREATE TABLE customers (id int PRIMARY KEY);\nCREATE TABLE orders (id int PRIMARY KEY);";
  const drafted = ["@startuml", "class customers", "class orders", "customers --> orders", "@enduml"].join("\n");
  const requests = await mockAnthropic(page, []);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await chooser(page).getByRole("button", { name: "Class diagram" }).click();
  // No description: the material is added in the next step.
  await chooser(page).getByRole("button", { name: "Create and draft with AI" }).click();
  const dialog = draftDialog(page);
  await expect(dialog.getByRole("button", { name: "Copy prompt" })).toBeDisabled();
  await dialog.getByLabel("Material (optional)").fill(sql);
  const prompt = dialog.getByLabel("Prompt to copy");
  await expect(prompt).toHaveValue(/CREATE TABLE customers \(id int PRIMARY KEY\);/);
  await expect(prompt).toHaveValue(/Draw a diagram of the material/);
  await dialog.getByRole("button", { name: "Copy prompt" }).click();
  await expect(dialog.getByRole("status").filter({ hasText: /copied|Could not copy/ })).toBeVisible();

  // On a narrow screen the field, a long warning and its button stay inside the dialog.
  await page.setViewportSize({ width: 320, height: 640 });
  await dialog.getByLabel("Material (optional)").fill(`${sql}\npostgres://app:s3cr3tvalue@db.internal/shop`);
  await expect(dialog.getByText(/may contain secrets/)).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  await dialog.getByLabel("Material (optional)").scrollIntoViewIfNeeded();
  await page.setViewportSize({ width: 1280, height: 720 });

  await dialog.getByLabel("Pasted reply").fill(reply(drafted));
  await dialog.getByRole("button", { name: "Check reply" }).click();
  await reviewAndApply(dialog);
  await expect.poll(() => readEditorSource(page)).toBe(drafted);
  expect(requests).toHaveLength(0);
});
