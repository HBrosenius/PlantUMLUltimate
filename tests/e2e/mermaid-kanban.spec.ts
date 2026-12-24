import type { Page } from "@playwright/test";
import { expect, test } from "./coverage";
import { prepareEditor, readEditorSource, waitForDiagramRender } from "./editor-helpers";

test.beforeEach(async ({ page }) => {
  // These tests look for the people and links on the cards; titles only is the default.
  await page.addInitScript(() => localStorage.setItem("plantuml-ultimate.board-titles-only", "all"));
});

const BOARD = `---
title: Website relaunch
config:
  kanban:
    ticketBaseUrl: 'https://example.atlassian.net/browse/#TICKET#'
---
kanban
  todo[To do]
    [Write the start page]@{ assigned: 'Kim', ticket: WEB-12, priority: 'High' }
    photos[Choose photos]@{ priority: 'Low' }
  doing[Doing]
    build[Build the page]@{
      assigned: Kim
      ticket: WEB-14
      priority: 'Very High'
    }
    host[Set up hosting]@{ assigned: 'Lee' }
  Review
  done[Done]
    name[Pick a name]`;

const tabs = (page: Page) => page.locator(".document-tab > button:first-child");
const preview = (page: Page) => page.getByRole("region", { name: "Kanban diagram preview" });
const card = (page: Page, text: string) => preview(page).getByRole("button", { name: new RegExp(`^Card ${text}`) });

async function expectBoard(page: Page) {
  await expect(page.locator(".statusbar")).toContainText("Kanban");
  const picture = preview(page).locator(".diagram svg");
  await expect(preview(page).locator("rect.kanban-lane")).toHaveCount(4, { timeout: 45_000 });
  for (const text of ["Website", "Kim", "Lee", "WEB-12", "WEB-14", "High", "Very High priority", "Low priority"])
    await expect(picture).toContainText(text.replaceAll(" ", "\u00a0"), { useInnerText: false });
  await expect(picture.locator('a[href="https://example.atlassian.net/browse/WEB-14"]')).not.toHaveCount(0);
  // Both High and Very High have the board's colour for high.
  await expect(picture.locator('rect[fill="#FEF3C7" i]')).toHaveCount(2);
}

test("imports a pasted Mermaid board, with people and priorities, and undoes a move", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  const editor = page.locator(".cm-content").first();
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await editor.evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    // Firefox ignores clipboardData in the constructor.
    Object.defineProperty(event, "clipboardData", { value: data });
    element.dispatchEvent(event);
  }, BOARD);
  const offer = page.getByTestId("mermaid-offer");
  await expect(offer).toContainText("Mermaid Kanban board");
  await offer.getByRole("button", { name: "Convert from Mermaid" }).click();
  await expect(tabs(page)).toHaveCount(count + 1);
  await expectBoard(page);
  const report = page.getByTestId("mermaid-report");
  await expect(report).toContainText("PlantUML Kanban board");
  await expect(report).toContainText('"Very High priority" is written on the card');
  await report.getByRole("button", { name: "Dismiss" }).click();

  const converted = await readEditorSource(page);
  expect(converted).toContain("@startkanban\n* Website relaunch\n** To do\n");
  expect(converted.trimEnd().endsWith("@endkanban")).toBe(true);
  expect(converted).toContain("***:Build the page\nKim\n[[https://example.atlassian.net/browse/WEB-14 WEB-14]]");
  await waitForDiagramRender(page);
  await card(page, "Pick a name").focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(() => readEditorSource(page)).toContain("** Review\n*** Pick a name\n** Done");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(page)).toBe(converted);
});

test("keeps the ticket link and the person when an imported card is edited in the side panel", async ({ page }) => {
  await prepareEditor(page);
  await page
    .locator(".cm-content")
    .first()
    .evaluate((element, text) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text], "board.mmd"));
      element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }, BOARD);
  await expectBoard(page);
  await page.getByTestId("mermaid-report").getByRole("button", { name: "Dismiss" }).click();
  const converted = await readEditorSource(page);
  await waitForDiagramRender(page);

  await card(page, "Build the page").click();
  const text = page.getByRole("complementary", { name: "Card properties" }).getByRole("textbox", { name: "Card text" });
  const link = "[[https://example.atlassian.net/browse/WEB-14 WEB-14]]";
  const rest = `Kim\n${link}\nVery High priority`;
  await expect(text).toHaveValue(`Build the page\n${rest}`);
  await text.fill(`Build the new page\n${rest}`);
  await text.blur();
  // Only that card changes (the app writes a space after the marker); the person, link and High label stay.
  await expect
    .poll(() => readEditorSource(page))
    .toBe(converted.replace("***:Build the page\n", "***: Build the new page\n"));
  expect(await readEditorSource(page)).toContain(`***: Build the new page\n${rest}; <<high>>\n`);
  const picture = preview(page).locator(".diagram svg");
  await expect(picture).toContainText("new", { timeout: 45_000 });
  await expect(picture.locator('a[href="https://example.atlassian.net/browse/WEB-14"]')).not.toHaveCount(0);
});

test("imports a dropped .mmd board as a new document", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  await page
    .locator(".cm-content")
    .first()
    .evaluate((element, text) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text], "board.mmd"));
      for (const type of ["dragenter", "dragover", "drop"])
        element.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }, BOARD);
  await expect(tabs(page)).toHaveCount(count + 1);
  await expect(page.locator(".document-tab > button.active")).toContainText("board");
  await expect(page.getByTestId("mermaid-report")).toContainText("board.puml");
  await expectBoard(page);
});

test("draws texts that look like markup as a board", async ({ page }) => {
  await prepareEditor(page);
  const texts = [
    "a <<high>>",
    "[[x y]]",
    "ends;",
    "**a** --b--",
    "@enduml",
    "@endkanban",
    "<<kanban>>",
    "(x) alias",
    "a /' b '/ c",
    "<U+0041>",
  ];
  await page
    .locator(".cm-content")
    .first()
    .evaluate(
      (element, text) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([text], "odd.mmd"));
        element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
      },
      ["kanban", "  Odd (max 1)", ...texts.map((text) => `    k["${text}"]`), "  Other", "    x[x]"].join("\n"),
    );
  await expect(preview(page).locator("rect.kanban-lane")).toHaveCount(2, { timeout: 45_000 });
  const picture = preview(page).locator(".diagram svg");
  const drawn = async () => ((await picture.textContent()) ?? "").replace(/[\s\u00a0\u200b]/g, "");
  for (const text of ["Odd(max1)", ...texts.map((text) => text.replace(/\s/g, ""))])
    await expect.poll(drawn).toContain(text);
  // No limit came out of the column's name.
  await expect(picture).not.toContainText("8 / 1");
});
