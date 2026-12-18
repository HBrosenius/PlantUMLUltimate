import { test, expect } from "./coverage";
import { prepareEditor, setSource, source } from "./editor-helpers";

const position = (page: import("@playwright/test").Page) => page.getByLabel("Source cursor position");

test("keeps each document's cursor with that document across tab switches and a reload", async ({ page }) => {
  test.setTimeout(120_000);
  await prepareEditor(page);
  const first = source("[Alpha] lasts 2 days\n[Beta] lasts 3 days\n[Gamma] lasts 4 days");
  await setSource(page, first);
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await expect(position(page)).toHaveText("Ln 3, Col 21");

  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Gantt diagram" }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await setSource(page, source("[One] lasts 1 day\n[Two] lasts 1 day"));
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowDown");
  await expect(position(page)).toHaveText("Ln 2, Col 1");

  const tabs = page.locator(".document-tab > button:first-child");
  await tabs.first().click();
  await expect(position(page)).toHaveText("Ln 3, Col 21");
  await tabs.nth(1).click();
  await expect(position(page)).toHaveText("Ln 2, Col 1");

  // The cursor is saved with the navigation state, not with every cursor move's render.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const key = Object.keys(localStorage).find((key) => key.startsWith("plantuml-studio.workspace.navigation.v1:"));
        const session = JSON.parse(key ? (localStorage.getItem(key) ?? "{}") : "{}");
        return session.documents?.map((doc: { cursor: { line: number; column: number } }) => doc.cursor);
      }),
    )
    .toEqual([
      { line: 3, column: 21 },
      { line: 2, column: 1 },
    ]);

  await page.reload();
  await expect(position(page)).toHaveText("Ln 2, Col 1");
  await tabs.first().click();
  await expect(position(page)).toHaveText("Ln 3, Col 21");
});
