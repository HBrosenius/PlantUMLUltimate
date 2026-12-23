import { expect, test, type Page } from "./coverage";

async function openExamples(page: Page) {
  await page.goto("/");
  const onboarding = page.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await Promise.race([onboarding.waitFor({ state: "visible" }), chooser.waitFor({ state: "visible" })]);
  if (await onboarding.isVisible()) {
    // The Code view is hidden in basic mode, so opt into advanced mode to inspect the source.
    await onboarding.getByRole("radio", { name: "Diagram + code" }).check();
    await onboarding.getByRole("button", { name: "Get started" }).click();
  }
  await expect(chooser).toBeVisible();
  await chooser.getByRole("tab", { name: "Examples", exact: true }).click();
  return chooser;
}

/** The markup of each example card's thumbnail, minus generated ids, in card order. */
async function thumbnailMarkup(chooser: ReturnType<Page["locator"]>) {
  return chooser
    .locator(".starter-example-options button")
    .evaluateAll((buttons) =>
      buttons.map((button) => (button.querySelector("svg")?.innerHTML ?? "").replace(/ id="[^"]*"/g, "")),
    );
}

test("creates a document from a starter example", async ({ page }) => {
  const chooser = await openExamples(page);
  await chooser.getByLabel("Example diagram type").selectOption("sequence");
  await expect(chooser.getByRole("heading", { name: "Try an example" })).toBeVisible();
  await chooser.getByRole("button", { name: /Login with OAuth/ }).click();

  await expect(chooser).toBeVisible();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(chooser).toBeHidden();
  const editor = page.locator(".cm-content");
  await expect(editor).toContainText('participant "Identity provider" as IdP');
  await expect(editor).toContainText("alt consent granted");
  await expect(page.getByRole("navigation", { name: "Open documents" })).toContainText("Login with OAuth");
  await expect(page.locator(".diagram svg")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".diagram svg")).not.toContainText("Syntax Error");
  await expect(page.locator(".diagram svg")).toContainText("Exchange code for tokens");
});

// The second example of each kind that used to have only one: it must have its own thumbnail and render with the
// bundled engine without a syntax error.
const secondExamples = [
  { kind: "sequence", title: "Payment with retry", source: "loop up to 3 attempts", text: "Charge card" },
  { kind: "usecase", title: "Library lending", source: 'usecase "Borrow book" as Borrow', text: "Borrow book" },
  { kind: "class", title: "Payment methods", source: "abstract class BasePayment", text: "CardPayment" },
  { kind: "component", title: "Reporting plugins", source: 'interface "Export API" as ExportApi', text: "PDF export" },
  { kind: "state", title: "Download job", source: "Failed --> Queued : retry", text: "Verifying" },
  { kind: "kanban", title: "Release checklist board", source: "** In progress (max 2)", text: "Sign the installers" },
] as const;

for (const example of secondExamples) {
  test(`creates the ${example.title} example and renders it`, async ({ page }) => {
    const chooser = await openExamples(page);
    await chooser.getByLabel("Example diagram type").selectOption(example.kind);
    await expect(chooser.locator(".starter-example-options button")).toHaveCount(2);
    const thumbnails = await thumbnailMarkup(chooser);
    expect(thumbnails[0]).not.toBe("");
    expect(thumbnails[1]).not.toBe(thumbnails[0]);
    await chooser.getByRole("button", { name: new RegExp(example.title) }).click();
    await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
    await expect(chooser).toBeHidden();
    await expect(page.locator(".cm-content")).toContainText(example.source);
    await expect(page.locator(".diagram svg")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".diagram svg")).not.toContainText("Syntax Error");
    await expect(page.locator(".diagram svg")).toContainText(example.text);
  });
}

// No kind repeats a thumbnail among its own cards (C4 has five, the others two).
for (const [kind, count] of [
  ["c4", 5],
  ["wbs", 2],
  ["kanban", 2],
  ["activity", 2],
  ["mindmap", 2],
] as const) {
  test(`gives every ${kind} example its own thumbnail`, async ({ page }) => {
    const chooser = await openExamples(page);
    await chooser.getByLabel("Example diagram type").selectOption(kind);
    await expect(chooser.locator(".starter-example-options button")).toHaveCount(count);
    const thumbnails = await thumbnailMarkup(chooser);
    expect(thumbnails.every((markup) => markup !== "")).toBe(true);
    expect(new Set(thumbnails).size).toBe(count);
  });
}

test("offers two visibly different Gantt example thumbnails", async ({ page }) => {
  const chooser = await openExamples(page);
  await chooser.getByLabel("Example diagram type").selectOption("gantt");
  const thumbnails = await thumbnailMarkup(chooser);
  expect(thumbnails).toHaveLength(2);
  expect(thumbnails[1]).not.toBe(thumbnails[0]);
});
