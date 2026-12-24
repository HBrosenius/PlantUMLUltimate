import { readFileSync } from "node:fs";
import { expect, test } from "./coverage";
import {
  fillSource,
  prepareEditor,
  readEditorSelection,
  readEditorSource,
  setSource,
  waitForDiagramRender,
} from "./editor-helpers";

const BOARD =
  "@startkanban\n* Release\n** To do\n*** Write notes <<high>>\n** Doing (max 1)\n*** Build <<blocked>>\n*** Test\n** Done\n@endkanban";

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Kanban", exact: true }).click();
  await expect(chooser.getByLabel("Describe it (optional)")).toBeVisible();
  await expect(chooser.getByRole("button", { name: "Create and draft with AI" })).toBeVisible();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
});

test("creates a board, warns about a limit and keeps it after a reload", async ({ page }) => {
  const preview = page.getByRole("region", { name: "Kanban diagram preview" });
  // The limit is said by the count: "0 / 3", never the raw "(max 3)".
  await expect(preview.locator(".diagram svg")).toContainText("1 / 3", { timeout: 20_000 });
  await expect(preview.locator(".diagram svg")).not.toContainText("(max");
  // The board look: columns have no connecting lines and a card is filled with its label's colour.
  await expect(preview.locator('.diagram svg rect[fill="#FEE2E2" i]')).toHaveCount(1);
  await expect(preview.locator(".diagram svg")).not.toContainText("<<");

  await setSource(page, BOARD);
  await expect(preview.locator(".diagram svg")).toContainText("Write notes");
  await page
    .locator(".statusbar")
    .getByRole("button", { name: /\d+ issues??/ })
    .click();
  const issues = page.getByRole("complementary", { name: "Issues" });
  await expect(issues).toContainText("Doing has 2 cards, but the limit is 1");
  await page.getByRole("button", { name: "Close issues" }).click();

  await expect(page.locator(".statusbar")).toContainText("Autosaved in this browser");
  await page.reload();
  await expect(preview.locator(".diagram svg")).toContainText("Write notes", { timeout: 20_000 });
  await expect(preview.locator('.diagram svg rect[fill="#FEF3C7" i]')).toHaveCount(1);
  await expect.poll(() => readEditorSource(page)).toBe(BOARD);
});

test("exports the board look while the source has no style", async ({ page }) => {
  await setSource(page, BOARD);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menu", { name: "Export" }).getByRole("menuitem", { name: "Quick download SVG" }).click();
  const svg = readFileSync((await (await download).path())!, "utf8");
  expect(svg).toMatch(/class="kanban-lane"/);
  expect(svg).toMatch(/fill="#F1F5F9"/i);
  expect(svg).toMatch(/fill="#FEE2E2"/i);
  expect(await readEditorSource(page)).toBe(BOARD);
});

test("draws a board with a very long card comment", async ({ page }) => {
  // The bundled engine overflows its stack on a one-line node of this length unless the renderer rewrites it.
  const board = BOARD.replace("*** Test", `*** Test ${"lorem ipsum dolor sit amet ".repeat(56)}omega <<high>>`);
  await setSource(page, board);
  const preview = page.getByRole("region", { name: "Kanban diagram preview" });
  await expect(preview.locator(".diagram svg")).toContainText("omega", { timeout: 20_000 });
  await expect(preview.locator(".diagram svg")).not.toContainText("call stack");
  await expect(preview.locator('.diagram svg rect[fill="#FEF3C7" i]')).toHaveCount(2);
  expect(await readEditorSource(page)).toBe(board);
});

const WBS = BOARD.replace("@startkanban", "@startwbs").replace("@endkanban", "@endwbs");

test("is a WBS diagram while the start line says so", async ({ page }) => {
  await setSource(page, WBS);
  await expect(page.getByRole("region", { name: "WBS diagram preview" })).toBeVisible();
  await setSource(page, BOARD);
  await waitForDiagramRender(page);
  await expect(page.getByRole("region", { name: "Kanban diagram preview" })).toBeVisible();
});

test("turns a board written the old way into a board when asked", async ({ page }) => {
  const old = WBS.replace("* Release", "* Release <<kanban>>");
  await setSource(page, old);
  await expect(page.getByRole("region", { name: "WBS diagram preview" })).toBeVisible();
  await expect.poll(() => readEditorSource(page)).toBe(old);
  await page
    .locator(".statusbar")
    .getByRole("button", { name: /\d+ issues??/ })
    .click();
  const issues = page.getByRole("complementary", { name: "Issues" });
  await expect(issues).toContainText("A Kanban board starts with @startkanban");
  await issues.getByText("Fix issue").click();
  await page
    .getByRole("button", { name: /Turn into a Kanban board/ })
    .first()
    .click();
  await expect(page.getByRole("region", { name: "Kanban diagram preview" })).toBeVisible();
  await expect.poll(() => readEditorSource(page)).toBe(BOARD);
});

test("reports a card that is never closed and closes it when asked", async ({ page }) => {
  const open = BOARD.replace("*** Write notes <<high>>", "***:Write notes\nmore <<high>>");
  // Not setSource: the engine refuses the diagram, so there is no picture to wait for.
  await fillSource(page, open);
  await page
    .locator(".statusbar")
    .getByRole("button", { name: /\d+ issues??/ })
    .click();
  const issues = page.getByRole("complementary", { name: "Issues" });
  await expect(issues).toContainText('The card "Write notes" is not closed. End its last line with a semicolon (;).');
  await issues.getByText("Fix issue").first().click();
  await page
    .getByRole("button", { name: /Close the text with ;/ })
    .first()
    .click();
  await expect.poll(() => readEditorSource(page)).toBe(open.replace("more <<high>>", "more; <<high>>"));
});

test("points out a space before the colon of a card over several lines and removes it when asked", async ({ page }) => {
  const spaced = BOARD.replace("*** Write notes <<high>>", "*** :Write notes\nmore;");
  await fillSource(page, spaced);
  await page
    .locator(".statusbar")
    .getByRole("button", { name: /\d+ issues??/ })
    .click();
  const issues = page.getByRole("complementary", { name: "Issues" });
  await expect(issues).toContainText("Remove the space before the colon");
  await expect(issues).toContainText("Line 4");
  await issues.getByText("Fix issue").first().click();
  await page
    .getByRole("button", { name: /Remove the space before the colon/ })
    .first()
    .click();
  await expect.poll(() => readEditorSource(page)).toBe(spaced.replace("*** :Write", "***:Write"));
  await waitForDiagramRender(page);
  await expect(page.getByRole("region", { name: "Kanban diagram preview" }).locator(".diagram svg")).toContainText(
    "Write notes",
  );
});

test("keeps focus, caret and undo while the start line is rewritten", async ({ page }) => {
  const wbs = "@startwbs\n* Release\n** To do\n@endwbs";
  const editor = page.locator(".cm-content");
  const preview = (kind: string) => page.getByRole("region", { name: `${kind} diagram preview` });
  const caret = page.locator(".statusbar");
  const selectBack = async (length: number) => {
    for (let step = 0; step < length; step += 1) await page.keyboard.press("Shift+ArrowLeft");
  };

  await setSource(page, wbs);
  await expect(preview("WBS")).toBeVisible();
  await editor.locator(".cm-line").first().click();
  await page.keyboard.press("End");
  await selectBack("wbs".length);
  await page.keyboard.type("kanban", { delay: 20 });
  await expect(preview("Kanban")).toBeVisible();
  await expect(editor).toBeFocused();
  await expect(caret).toContainText("Ln 1, Col 13");
  await expect.poll(() => readEditorSource(page)).toBe(wbs.replace("@startwbs", "@startkanban"));

  await selectBack("kanban".length);
  await expect.poll(() => readEditorSelection(page)).toBe("kanban");
  await page.keyboard.insertText("wbs");
  await expect(preview("WBS")).toBeVisible();
  await expect(editor).toBeFocused();
  await expect(caret).toContainText("Ln 1, Col 10");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(preview("Kanban")).toBeVisible();
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(preview("WBS")).toBeVisible();
  await expect(editor).toBeFocused();
  await expect.poll(() => readEditorSource(page)).toBe(wbs);
});

type DiskWindow = Window & { __disk: { read(): string; write(text: string): void } };

test("opens, saves and follows a board file on disk", async ({ page }) => {
  await page.evaluate((source) => {
    let text = source;
    let modified = 1;
    const handle = {
      name: "plan.puml",
      queryPermission: async () => "granted",
      requestPermission: async () => "granted",
      createWritable: async () => {
        let pending = "";
        return {
          write: async (data: string | Uint8Array) => {
            pending = typeof data === "string" ? data : new TextDecoder().decode(data);
          },
          close: async () => {
            text = pending;
            modified += 1;
          },
          abort: async () => undefined,
        };
      },
      getFile: async () => new File([text], "plan.puml", { type: "text/plain", lastModified: modified }),
    };
    Object.assign(window, {
      showOpenFilePicker: async () => [handle],
      __disk: {
        read: () => text,
        write: (next: string) => {
          text = next;
          modified += 1;
        },
      },
    });
  }, BOARD);
  const disk = () => page.evaluate(() => (window as unknown as DiskWindow).__disk.read());
  const writeOutside = (next: string) =>
    page.evaluate((value) => (window as unknown as DiskWindow).__disk.write(value), next);
  const fileMenu = () => page.getByRole("button", { name: "File", exact: true }).click();
  const preview = (kind: string) => page.getByRole("region", { name: `${kind} diagram preview` });

  await fileMenu();
  await page.getByRole("menuitem", { name: "Open", exact: true }).click();
  await page.getByRole("menu", { name: "Open" }).getByRole("menuitem", { name: "Diagram…" }).click();
  await expect(preview("Kanban").locator(".diagram svg")).toContainText("Write notes");
  await fileMenu();
  await page.getByRole("menuitemcheckbox", { name: "Follow changes on disk" }).click();

  // An edit in the app is written back in the same form.
  await page.locator(".cm-content").getByText("** Done").click();
  await page.keyboard.press("End");
  await page.keyboard.type("\n*** Shipped");
  await expect.poll(disk).toBe(BOARD.replace("** Done", "** Done\n*** Shipped"));

  await writeOutside((await disk()).replace("*** Shipped", "*** Released"));
  await expect(preview("Kanban").locator(".diagram svg")).toContainText("Released");
  await writeOutside((await disk()).replace("@startkanban", "@startwbs").replace("@endkanban", "@endwbs"));
  await expect(preview("WBS")).toBeVisible();
  await writeOutside(BOARD);
  await expect(preview("Kanban").locator(".diagram svg")).toContainText("Write notes");
});
