import type { Page } from "@playwright/test";
import { expect, test } from "./coverage";
import {
  clickPreviewMenuItem,
  openPreviewMenu,
  prepareEditor,
  readEditorSource,
  setSource,
  waitForDiagramRender,
  waitForInitialFit,
} from "./editor-helpers";

const LONG = "A long line of words that makes the card wide and tall once the engine has wrapped it a few times over";

/** 10 columns and 25 cards of 3 long lines each: the size of a board the engine could not draw in full. */
function bigBoard() {
  const lines = ["@startkanban", "* plantuml-board"];
  let n = 0;
  for (let column = 0; column < 10; column += 1) {
    lines.push(`** Column ${column}`);
    for (let card = 0; card < (column < 5 ? 3 : 2); card += 1, n += 1)
      lines.push(`***:Card ${n}: ${LONG}`, `${LONG} second`, `${LONG} third;${n % 4 === 0 ? " <<blocked>>" : ""}`);
  }
  lines.push("@endkanban");
  return lines.join("\n");
}

const preview = (page: Page) => page.getByRole("region", { name: "Kanban diagram preview" });

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Kanban", exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(preview(page).locator(".diagram svg")).toBeVisible({ timeout: 45_000 });
  await waitForInitialFit(page);
});

test("draws a board of 25 long cards as titles, and keeps the source whole", async ({ page }) => {
  const source = bigBoard();
  await setSource(page, source);
  const svg = preview(page).locator(".diagram svg");
  await expect(svg).toContainText("Card 24");
  await waitForDiagramRender(page);
  await expect(svg).not.toContainText("second");
  expect(await readEditorSource(page)).toContain(`${LONG} third`);
  // Selecting still finds the card.
  const card = preview(page).getByRole("button", { name: /^Card Card 7:/ });
  await card.click();
  await expect(page.getByRole("button", { name: /^Card Card 7:/ })).toBeVisible();
});

test("shows everything with the switch, and remembers the choice", async ({ page }) => {
  await setSource(page, "@startkanban\n* B\n** To do\n***:First line\nsecond line;\n@endkanban");
  const svg = preview(page).locator(".diagram svg");
  await expect(svg).toContainText("First line");
  await waitForDiagramRender(page);
  await expect(svg).not.toContainText("second line");
  const menu = await openPreviewMenu(page);
  await expect(menu.getByRole("menuitemcheckbox", { name: "Show card titles only" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Escape");
  await clickPreviewMenuItem(page, "Show card titles only");
  await expect(svg).toContainText("second line");
  await page.reload();
  await expect(page.evaluate(() => localStorage.getItem("plantuml-ultimate.board-titles-only"))).resolves.toBe("all");
});
