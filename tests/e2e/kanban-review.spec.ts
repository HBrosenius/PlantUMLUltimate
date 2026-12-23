import type { Page } from "@playwright/test";
import { expect, test } from "./coverage";
import { prepareEditor, readEditorSource, setSource, waitForDiagramRender } from "./editor-helpers";

// Two cards "Test it", and a card "1" that reads like the count of its column.
const BOARD =
  "@startkanban\n* Release\n** To do (max 4)\n*** Write notes\n*** Test it\n** Doing (max 3)\n*** Build the page\n** Done\n*** Pick a name\n*** Test it\n*** 1\n@endkanban";
const MOVED = BOARD.replace("*** Build the page\n", "").replace("*** 1\n", "*** 1\n*** Build the page\n");
const AFTER = MOVED.replace("(max 4)", "(max 5)").replace(
  "*** Write notes\n*** Test it",
  "*** Write notes\n*** Test it <<blocked>>",
);

const history = (page: Page) => page.getByRole("dialog", { name: "Version history" });

async function openHistory(page: Page) {
  await page.getByRole("button", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Version history…" }).click();
}

/** Saves `before` as a version, changes the source to `after` and opens the review of the two. */
async function review(page: Page, before: string, after: string) {
  await setSource(page, before);
  await openHistory(page);
  await history(page).getByLabel("New version name").fill("Before");
  await history(page).getByRole("button", { name: "Create version" }).click();
  await history(page).getByRole("button", { name: "Close", exact: true }).click();
  await setSource(page, after);
  await openHistory(page);
  await expect(history(page).getByRole("button", { name: "Review", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
}

/** The marked boxes of a laid-out board, each as "column: words of the item". */
function markedOnBoard(page: Page, side: string) {
  return history(page)
    .getByLabel(`${side} rendered diagram`)
    .evaluate((canvas) => {
      const words = (id: string | null) =>
        [...canvas.querySelectorAll(`text[data-kanban-node="${id}"]:not([class^="kanban-"])`)]
          .map((text) => text.textContent)
          .join("")
          .replace(/\s+/g, " ")
          .trim();
      const lanes = [...canvas.querySelectorAll("rect.kanban-lane")];
      return [...canvas.querySelectorAll("rect.semantic-render-highlight")].map((box) => {
        const x = Number(box.getAttribute("x"));
        const lane = lanes.find((candidate) => {
          const left = Number(candidate.getAttribute("x"));
          return x >= left && x < left + Number(candidate.getAttribute("width"));
        })!;
        return `${words(lane.getAttribute("data-kanban-lane"))}: ${words(box.getAttribute("data-kanban-node"))}`;
      });
    });
}

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Kanban", exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await waitForDiagramRender(page);
});

test("Version history describes a board's changes in board words and marks them on the board", async ({ page }) => {
  await review(page, BOARD, AFTER);
  const dialog = history(page);
  await expect(dialog.getByText('Card "Build the page" moved from Doing to Done').first()).toBeVisible();
  await expect(dialog.getByText('Column "To do": limit changed from 4 to 5').first()).toBeVisible();
  await expect(dialog.getByText('Card "Test it" marked as blocked').first()).toBeVisible();
  await expect(dialog.getByText("Unclassified source change")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Show all in diagram" }).click();
  // The column with a limit, and the one of the two equal cards that changed.
  await expect
    .poll(async () => (await markedOnBoard(page, "Current working copy")).sort(), { timeout: 20_000 })
    .toEqual(["Done: Build the page", "To do: Test it", "To do: To do"]);
  await expect
    .poll(async () => (await markedOnBoard(page, "Before")).sort(), { timeout: 20_000 })
    .toEqual(["Doing: Build the page", "To do: Test it", "To do: To do"]);
  await expect(dialog.getByText("No unambiguous rendered match")).toHaveCount(0);
});

test("applies only the move of a card", async ({ page }) => {
  await review(page, BOARD, AFTER);
  const dialog = history(page);
  await dialog.getByRole("checkbox", { name: /moved from Doing to Done/ }).check();
  await dialog.getByRole("checkbox", { name: /Replace|replace/ }).check();
  await dialog.getByRole("button", { name: "Apply selected (1)" }).click();
  await expect.poll(async () => (await readEditorSource(page)).replace(/\r\n/g, "\n")).toBe(MOVED);
});

test("applies a move apart from a change between its two places", async ({ page }) => {
  const done = (source: string) => source.replace("*** Pick a name", "*** Pick a name <<done>>");
  await review(page, BOARD, done(MOVED));
  const dialog = history(page);
  const move = dialog.getByRole("checkbox", { name: /moved from Doing to Done/ });
  const label = dialog.getByRole("checkbox", { name: /marked as done/ });
  await move.check();
  await expect(label).not.toBeChecked();
  await dialog.getByRole("button", { name: "Show all in diagram" }).click();
  await expect
    .poll(async () => (await markedOnBoard(page, "Current working copy")).sort(), { timeout: 20_000 })
    .toEqual(["Done: Build the page", "Done: Pick a name"]);
  await dialog.getByRole("button", { name: "Review", exact: true }).click();
  await dialog.getByRole("checkbox", { name: /Replace|replace/ }).check();
  await dialog.getByRole("button", { name: "Apply selected (1)" }).click();
  await expect.poll(async () => (await readEditorSource(page)).replace(/\r\n/g, "\n")).toBe(MOVED);
});

test("reads a WBS turned into a board as one change", async ({ page }) => {
  const old = BOARD.replace("@startkanban", "@startwbs").replace("* Release", "* Release <<kanban>>");
  await review(page, old.replace("@endkanban", "@endwbs"), BOARD);
  const dialog = history(page);
  await expect(dialog.getByText("Converted to a Kanban board", { exact: true })).toBeVisible();
  await expect(dialog.getByText("1 group", { exact: true })).toBeVisible();
});

test("marks the words of a board that keeps the engine's tree", async ({ page }) => {
  const hand = (source: string) => source.replace("@startkanban\n", "@startkanban\n!option handwritten true\n");
  await review(page, hand(BOARD), hand(MOVED));
  const dialog = history(page);
  await dialog.getByRole("button", { name: "Show all in diagram" }).click();
  const marked = dialog.getByLabel("Current working copy rendered diagram").locator("text.semantic-render-highlight");
  await expect
    .poll(async () => (await marked.allTextContents()).join("").replace(/\s+/g, ""), { timeout: 20_000 })
    .toBe("Buildthepage");
});
