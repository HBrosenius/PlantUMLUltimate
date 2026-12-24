import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage";
import { prepareEditor, readEditorSource, setSource, waitForDiagramRender, waitForInitialFit } from "./editor-helpers";

const EMPTY = "@startkanban\n*\n@endkanban";
const BOARD =
  "@startkanban\n* Release\n** To do\n*** Write notes\n**** Outline\n*** Choose photos <<high>>\n** Doing (max 2)\n*** Build the page\n** Done\n@endkanban";

const preview = (page: Page) => page.getByRole("region", { name: "Kanban diagram preview" });
const item = (page: Page, name: string | RegExp) => preview(page).getByRole("button", { name });
const card = (page: Page, text: string) => item(page, new RegExp(`^Card ${text}[,]`));
const column = (page: Page, name: string) => item(page, new RegExp(`^Column ${name},`));
const source = (page: Page) => expect.poll(() => readEditorSource(page));

/** The columns and their cards, in source order, as `Name: card, card`. */
const outline = (text: string) =>
  text
    .split("\n")
    .filter((line) => /^\*{2,3}(?!\*)/.test(line))
    .reduce<string[]>((rows, line) => {
      const value = line.replace(/^\*+:?\s*/, "").replace(/\s*(<<[^<>]*>>|\(max \d+\))/g, "");
      if (/^\*\*(?!\*)/.test(line)) rows.push(`${value}:`);
      else rows[rows.length - 1] += ` ${value},`;
      return rows;
    }, [])
    .map((row) => row.replace(/,$/, ""));
const rows = (page: Page) => expect.poll(async () => outline(await readEditorSource(page)));

/**
 * Waits until the board has been drawn in one place for 20 frames. Closing the side panel widens the pane, and the
 * board zooms to fit it a few frames later, after the render has already said it is up to date.
 */
const holdsStill = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = "";
        let same = 0;
        const look = () => {
          const box = document.querySelector(".kanban-diagram svg")?.getBoundingClientRect();
          const now = box ? `${box.x},${box.y},${box.width}` : "";
          same = now && now === last ? same + 1 : 0;
          last = now;
          if (same >= 20) resolve();
          else requestAnimationFrame(look);
        };
        look();
      }),
  );

async function open(page: Page, text = BOARD) {
  await setSource(page, text);
  await expect(preview(page).locator(".kanban-hit").first()).toBeAttached();
  // Presses and drags here go to measured places, so the picture must have stopped moving.
  await waitForDiagramRender(page);
  // With the caret on the first line nothing is selected, so no side panel covers the board.
  await page.locator(".cm-content .cm-line").first().click();
  await expect(page.getByRole("button", { name: /^Close (card|column|board) properties$/ })).toHaveCount(0);
  await holdsStill(page);
}

/** A card's middle may be one of its sub-items, which are drawn inside it; its own words are at the top. */
const ownWords = { position: { x: 20, y: 10 } };

async function centre(target: Locator) {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A mouse drag that stops above the target, before the button is let go. */
async function hold(page: Page, from: Locator, x: number, y: number) {
  const start = await centre(from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
}

async function addColumnFromRibbonOrPanel(page: Page, name: string, limit = "") {
  await page.getByRole("button", { name: "Commands", exact: true }).click();
  await page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox").fill("Add column");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Add column" });
  await dialog.getByLabel("Column name").fill(name);
  if (limit) await dialog.getByLabel("Card limit").fill(limit);
  await dialog.getByRole("button", { name: "Add column" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(column(page, name)).toBeAttached();
}

test.beforeEach(async ({ page }) => {
  // These tests read and drag everything on a card; titles only is the default.
  await page.addInitScript(() => localStorage.setItem("plantuml-ultimate.board-titles-only", "all"));
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Kanban", exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(preview(page).locator(".diagram svg")).toBeVisible({ timeout: 45_000 });
  // The first fit zooms the new board a few frames after showing it. Later, a source set by a test could be on
  // screen before that, and a press at a measured place would miss.
  await waitForInitialFit(page);
});

test("builds a board from empty without touching the source", async ({ page }) => {
  await open(page, EMPTY);
  await addColumnFromRibbonOrPanel(page, "Ideas", "3");
  await page.keyboard.press("Alt+n");
  const dialog = page.getByRole("dialog", { name: "Add card" });
  await dialog.getByLabel("Card text").fill("First idea");
  await dialog.getByRole("combobox", { name: "Label" }).selectOption("high");
  await dialog.getByRole("button", { name: "Add card" }).click();
  await expect(card(page, "First idea")).toBeAttached();
  await source(page).toBe("@startkanban\n*\n** Ideas (max 3)\n*** First idea <<high>>\n@endkanban");
});

test("adds a card from the column's menu and renames from the menu and with F2", async ({ page }) => {
  await open(page);
  await column(page, "Done").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add card to this column…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add card" });
  await dialog.getByLabel("Card text").fill("Ship it");
  await dialog.getByRole("button", { name: "Add card" }).click();
  await rows(page).toEqual(["To do: Write notes, Choose photos", "Doing: Build the page", "Done: Ship it"]);
  await waitForDiagramRender(page);
  await card(page, "Ship it").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit text" }).click();
  const editor = page.getByRole("dialog", { name: "Edit diagram label" });
  await editor.getByRole("textbox").fill("Shipped");
  await editor.getByRole("button", { name: "Apply label" }).click();
  await expect(card(page, "Shipped")).toBeAttached();
  await waitForDiagramRender(page);
  await column(page, "Done").focus();
  await page.keyboard.press("F2");
  await editor.getByRole("textbox").fill("Live");
  await page.keyboard.press("Enter");
  await rows(page).toEqual(["To do: Write notes, Choose photos", "Doing: Build the page", "Live: Shipped"]);
});

test("drags a card to another column and to an empty one, with undo and redo", async ({ page }) => {
  await open(page);
  const target = (await card(page, "Build the page").boundingBox())!;
  await hold(page, card(page, "Write notes"), target.x + target.width / 2, target.y + target.height - 3);
  await expect(page.locator(".kanban-drop-marker")).toBeVisible();
  await page.mouse.up();
  await rows(page).toEqual(["To do: Choose photos", "Doing: Build the page, Write notes", "Done:"]);
  expect(await readEditorSource(page)).toContain("*** Write notes\n**** Outline");

  await waitForDiagramRender(page);
  const done = await centre(column(page, "Done"));
  await expect(card(page, "Choose photos")).toBeAttached();
  await hold(page, card(page, "Choose photos"), done.x, done.y + 80);
  await page.mouse.up();
  await rows(page).toEqual(["To do:", "Doing: Build the page, Write notes", "Done: Choose photos"]);

  await page.locator(".cm-content").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await rows(page).toEqual(["To do: Choose photos", "Doing: Build the page, Write notes", "Done:"]);
  await page.keyboard.press("ControlOrMeta+z");
  await source(page).toBe(BOARD);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await rows(page).toEqual(["To do: Choose photos", "Doing: Build the page, Write notes", "Done:"]);
});

test("drags a column and cancels a drag with Escape", async ({ page }) => {
  await open(page);
  const first = (await column(page, "To do").boundingBox())!;
  await hold(page, column(page, "Done"), first.x + 4, first.y + first.height / 2);
  await expect(page.locator(".kanban-drop-marker")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".kanban-drag-ghost")).toHaveCount(0);
  await page.mouse.up();
  expect(await readEditorSource(page)).toBe(BOARD);
  await hold(page, column(page, "Done"), first.x + 4, first.y + first.height / 2);
  await page.mouse.up();
  await rows(page).toEqual(["Done:", "To do: Write notes, Choose photos", "Doing: Build the page"]);
});

test("cancels a card drag with Escape and keeps its panel", async ({ page }) => {
  await open(page);
  await card(page, "Write notes").click(ownWords);
  const panel = page.getByRole("complementary", { name: "Card properties" });
  await expect(panel).toBeVisible();
  await waitForDiagramRender(page);
  const done = await centre(column(page, "Doing"));
  await hold(page, card(page, "Write notes"), done.x, done.y + 100);
  await expect(page.locator(".kanban-drop-marker")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".kanban-drag-ghost")).toHaveCount(0);
  await page.mouse.up();
  await expect(panel).toBeVisible();
  expect(await readEditorSource(page)).toBe(BOARD);
});

test("moves cards and columns with the keyboard and says so", async ({ page }) => {
  await open(page);
  const announced = preview(page).getByRole("status", { name: "Board changes" });
  await card(page, "Write notes").focus();
  await page.keyboard.press("ArrowDown");
  await expect(card(page, "Choose photos")).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(card(page, "Choose photos")).toBeFocused();
  await expect(announced).toHaveText("Moved card Choose photos to To do, position 1 of 2");
  await waitForDiagramRender(page);
  await page.keyboard.press("Alt+ArrowRight");
  await expect(announced).toHaveText("Moved card Choose photos to Doing, position 1 of 2");
  await rows(page).toEqual(["To do: Write notes", "Doing: Choose photos, Build the page", "Done:"]);
  await waitForDiagramRender(page);
  await column(page, "Done").focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(announced).toHaveText("Moved column Done to position 2 of 3");
  await expect(column(page, "Done")).toBeFocused();
  await rows(page).toEqual(["To do: Write notes", "Done:", "Doing: Choose photos, Build the page"]);
});

test("edits a card and a column in the side panel", async ({ page }) => {
  await open(page);
  await card(page, "Build the page").click();
  const panel = page.getByRole("complementary", { name: "Card properties" });
  await panel.getByRole("textbox", { name: "Card text" }).fill("Build the site\nKim");
  await panel.getByRole("textbox", { name: "Card text" }).blur();
  await source(page).toContain("***: Build the site\nKim;\n** Done");
  await panel.getByRole("combobox", { name: "Label" }).selectOption("blocked");
  await source(page).toContain("Build the site\nKim; <<blocked>>");
  await panel.getByRole("combobox", { name: "Label" }).selectOption("done");
  await source(page).toContain("Build the site\nKim; <<done>>");
  await panel.getByRole("combobox", { name: "Colour", exact: true }).fill("pink");
  await panel.getByRole("combobox", { name: "Colour", exact: true }).blur();
  await source(page).toContain("[#pink]");
  await waitForDiagramRender(page);
  await column(page, "Doing").click();
  const columnPanel = page.getByRole("complementary", { name: "Column properties" });
  await columnPanel.getByRole("textbox", { name: "Card limit" }).fill("5");
  await columnPanel.getByRole("textbox", { name: "Column name" }).fill("In progress");
  await columnPanel.getByRole("textbox", { name: "Column name" }).blur();
  await source(page).toContain("** In progress (max 5)");
  await waitForDiagramRender(page);
  await item(page, /^Board title /).focus();
  await page.keyboard.press("Enter");
  const board = page.getByRole("complementary", { name: "Board properties" });
  await board.getByRole("textbox", { name: "Board title" }).fill("Next release");
  await board.getByRole("textbox", { name: "Board title" }).blur();
  await source(page).toContain("* Next release");
});

test("asks before deleting a column with cards", async ({ page }) => {
  await open(page);
  let asked = "";
  page.once("dialog", (dialog) => {
    asked = dialog.message();
    void dialog.dismiss();
  });
  await column(page, "To do").focus();
  await page.keyboard.press("Delete");
  await expect.poll(() => asked).toBe('Delete the column "To do" and its 2 cards?');
  expect(await readEditorSource(page)).toBe(BOARD);
  page.once("dialog", (dialog) => void dialog.accept());
  await column(page, "To do").click();
  await page.getByRole("button", { name: "Delete column" }).click();
  await rows(page).toEqual(["Doing: Build the page", "Done:"]);
});

test("moves a card by holding it with a finger, and leaves a swipe to scrolling", async ({ page }) => {
  await open(page);
  const from = await centre(card(page, "Write notes"));
  const to = await centre(column(page, "Done"));
  const touch = (type: string, x: number, y: number) =>
    page.evaluate(
      ([type, x, y]) => {
        const target = type === "pointerdown" ? document.elementFromPoint(x as number, y as number)! : window;
        target.dispatchEvent(
          new PointerEvent(type as string, {
            bubbles: true,
            cancelable: true,
            pointerId: 7,
            pointerType: "touch",
            clientX: x as number,
            clientY: y as number,
          }),
        );
      },
      [type, x, y] as const,
    );
  // A finger that moves at once is scrolling: nothing is picked up.
  await touch("pointerdown", from.x, from.y);
  await touch("pointermove", from.x + 40, from.y);
  await touch("pointerup", to.x, to.y + 60);
  await expect(page.locator(".kanban-drag-ghost")).toHaveCount(0);
  expect(await readEditorSource(page)).toBe(BOARD);
  await touch("pointerdown", from.x, from.y);
  await expect(page.locator(".kanban-drag-ghost")).toBeVisible();
  await touch("pointermove", to.x, to.y + 60);
  await touch("pointerup", to.x, to.y + 60);
  await rows(page).toEqual(["To do: Choose photos", "Doing: Build the page", "Done: Write notes"]);
});

test("copies the source with the board look, once", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void ((window as unknown as { copied: string }).copied = text) },
    });
  });
  await open(page);
  const copied = () => page.evaluate(() => (window as unknown as { copied?: string }).copied ?? "");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: "Copy with board look" }).click();
  await expect.poll(copied).toContain("@startwbs\n<style>\nwbsDiagram {");
  const text = await copied();
  expect(text).toContain("</style>\n* Release <<kanban>>");
  expect(await readEditorSource(page)).toBe(BOARD);
  // Pasted back, the copy is a WBS that the editor offers to turn into the same board.
  await setSource(page, text);
  await expect(page.getByRole("region", { name: "WBS diagram preview" })).toBeVisible();
  await page
    .locator(".statusbar")
    .getByRole("button", { name: /\d+ issues??/ })
    .click();
  await page.getByRole("complementary", { name: "Issues" }).getByText("Fix issue").click();
  await page
    .getByRole("button", { name: /Turn into a Kanban board/ })
    .first()
    .click();
  await expect(preview(page)).toBeVisible();
  await expect.poll(() => readEditorSource(page)).toBe(BOARD);
});

/** A real double-click: two presses at one place, although the first one opens the panel and moves the picture. */
async function doubleClick(page: Page, target: Locator) {
  // The picture may still be fitting itself to the pane: a press at a measured place would miss it.
  await waitForDiagramRender(page);
  await holdsStill(page);
  const at = await centre(target);
  await page.mouse.click(at.x, at.y);
  await page.mouse.click(at.x, at.y);
}

const renameBox = (page: Page) => page.getByRole("dialog", { name: "Edit diagram label" });

test("renames a card and a column by double-clicking it", async ({ page }) => {
  await open(page);
  await doubleClick(page, card(page, "Build the page"));
  await expect(renameBox(page).getByRole("textbox")).toHaveValue("Build the page");
  await renameBox(page).getByRole("textbox").fill("Build the site");
  await page.keyboard.press("Enter");
  await expect(card(page, "Build the site")).toBeAttached();
  await waitForDiagramRender(page);
  // The panel is now open, so this time the picture does not move under the second press.
  await doubleClick(page, column(page, "To do"));
  await expect(renameBox(page).getByRole("textbox")).toHaveValue("To do");
  await page.keyboard.press("Escape");
  await expect(renameBox(page)).toHaveCount(0);
  expect(await readEditorSource(page)).toBe(BOARD.replace("Build the page", "Build the site"));
  await expect(page.locator(".kanban-drag-ghost")).toHaveCount(0);
});

test("opens the card text for a card of several lines on a double-click", async ({ page }) => {
  await open(page, "@startkanban\n* B\n** To do\n***: First line\nSecond line;\n@endkanban");
  await doubleClick(page, card(page, "First line"));
  await expect(page.getByRole("textbox", { name: "Card text" })).toBeFocused();
  await expect(renameBox(page)).toHaveCount(0);
});

/** Holds up the next click, as a slow computer does while it draws the selection. */
const slowNextClick = (page: Page) =>
  page.evaluate(() => {
    const stall = () => {
      const until = performance.now() + 900;
      while (performance.now() < until);
    };
    // After the board's own handler, so the time it starts waiting is before the stall.
    window.addEventListener("click", stall, { once: true });
  });

test("still renames when the computer is slow to show the first click", async ({ page }) => {
  // Wide enough that the side panel, once open, does not cover the place that was clicked.
  await page.setViewportSize({ width: 1600, height: 720 });
  await open(page);
  await waitForDiagramRender(page);
  const at = await centre(card(page, "Build the page"));
  await slowNextClick(page);
  await page.mouse.click(at.x, at.y);
  // The second press follows when the first click's result is on screen, well over half a second after it.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      ),
  );
  await page.mouse.click(at.x, at.y);
  await expect(renameBox(page).getByRole("textbox")).toHaveValue("Build the page");
});

test("keeps a request made before the board's panels have loaded", async ({ page }) => {
  await setSource(page, "@startkanban\n* B\n** To do\n***: First line\nSecond line;\n@endkanban");
  await expect(card(page, "First line")).toBeAttached();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/KanbanPanels\.tsx/, async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await expect(card(page, "First line")).toBeAttached();
  await waitForDiagramRender(page);
  await card(page, "First line").focus();
  await page.keyboard.press("F2");
  await expect(preview(page).getByRole("status", { name: "Board changes" })).toHaveText(/side panel/);
  release();
  await expect(page.getByRole("textbox", { name: "Card text" })).toBeFocused();
});

test("takes two slow or far apart clicks for single clicks", async ({ page }) => {
  await open(page);
  await card(page, "Build the page").click();
  await page.waitForTimeout(700);
  await card(page, "Build the page").click();
  await card(page, "Write notes").click(ownWords);
  await expect(page.getByRole("complementary", { name: "Card properties" })).toContainText("In To do");
  await expect(renameBox(page)).toHaveCount(0);
  await card(page, "Choose photos").click({ modifiers: ["Shift"] });
  await expect(renameBox(page)).toHaveCount(0);
  expect(await readEditorSource(page)).toBe(BOARD);
});

test("takes five quick presses of a move key as five moves", async ({ page }) => {
  const five = "@startkanban\n* B\n** A\n*** mover\n*** b\n*** c\n*** d\n*** e\n*** f\n** Z\n@endkanban";
  await open(page, five);
  await card(page, "mover").focus();
  for (let press = 0; press < 5; press += 1) await page.keyboard.press("Alt+ArrowDown");
  await rows(page).toEqual(["A: b, c, d, e, f, mover", "Z:"]);
  await expect(card(page, "mover")).toBeFocused();
  await waitForDiagramRender(page);
  await expect(card(page, "mover")).toBeFocused();
  // Each step is one undo step.
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await rows(page).toEqual(["A: b, c, d, e, mover, f", "Z:"]);
  for (let press = 0; press < 4; press += 1) await page.keyboard.press("ControlOrMeta+z");
  await source(page).toBe(five);
});

test("dims what is being dragged", async ({ page }) => {
  await open(page);
  const to = await centre(column(page, "Done"));
  await hold(page, column(page, "To do"), to.x, to.y);
  // The column's name and its two cards with one sub-item: box, words and hit box of each.
  await expect(preview(page).locator("text.kanban-dragged").filter({ hasText: "Outline" })).toHaveCount(1);
  await expect(preview(page).locator("text.kanban-dragged").filter({ hasText: "Build" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(preview(page).locator(".kanban-dragged")).toHaveCount(0);
});

/** A change from outside while the person is busy, as a collaborator makes it. */
const outsideChange = (page: Page, from: string, to: string) =>
  page.evaluate(
    async ([from, to]) => {
      const modulePath = "/node_modules/.vite/deps/@codemirror_view.js";
      const { EditorView } = await import(modulePath);
      const view = EditorView.findFromDOM(document.querySelector(".cm-editor"));
      const at = view.state.doc.toString().indexOf(from);
      view.dispatch({ changes: { from: at, to: at + from!.length, insert: to } });
    },
    [from, to] as const,
  );

test("gives up a drag and a rename when the source changes under them", async ({ page }) => {
  await open(page);
  const done = await centre(column(page, "Done"));
  await hold(page, card(page, "Write notes"), done.x, done.y + 80);
  await outsideChange(page, "Build the page", "Build it");
  await expect(page.locator(".kanban-drag-ghost")).toHaveCount(0);
  await page.mouse.up();
  const changed = BOARD.replace("Build the page", "Build it");
  expect(await readEditorSource(page)).toBe(changed);
  await waitForDiagramRender(page);
  await card(page, "Write notes").focus();
  await page.keyboard.press("F2");
  await renameBox(page).getByRole("textbox").fill("Typed");
  await outsideChange(page, "Build it", "Build all");
  await expect(renameBox(page)).toHaveCount(0);
  expect(await readEditorSource(page)).toBe(changed.replace("Build it", "Build all"));
});

test("works in Stage view", async ({ page }) => {
  await open(page);
  await page.getByRole("navigation", { name: "View mode" }).getByRole("button", { name: "Stage", exact: true }).click();
  await expect(page.getByTestId("stage-topbar")).toBeVisible();
  await expect(card(page, "Write notes")).toBeAttached();
  await waitForDiagramRender(page);
  await card(page, "Write notes").focus();
  await page.keyboard.press("Alt+ArrowRight");
  // Stage view has no source editor, so the card says where it is.
  await expect(card(page, "Write notes")).toHaveAccessibleName("Card Write notes, Doing, 1 of 2");
  await waitForDiagramRender(page);
  const done = await centre(column(page, "Done"));
  await hold(page, card(page, "Write notes"), done.x, done.y + 80);
  await page.mouse.up();
  await expect(card(page, "Write notes")).toHaveAccessibleName("Card Write notes, Done, 1 of 1");
  await waitForDiagramRender(page);
  await doubleClick(page, card(page, "Build the page"));
  await expect(renameBox(page).getByRole("textbox")).toHaveValue("Build the page");
});

test.describe("with a touch screen", () => {
  test.use({ hasTouch: true });

  test("renames on a double tap", async ({ page }) => {
    await open(page);
    const at = await centre(card(page, "Build the page"));
    await page.touchscreen.tap(at.x, at.y);
    await page.touchscreen.tap(at.x, at.y);
    await expect(renameBox(page).getByRole("textbox")).toHaveValue("Build the page");
  });
});
