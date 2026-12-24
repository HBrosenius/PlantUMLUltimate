import { expect, test } from "./coverage";
import { fillSource, prepareEditor } from "./editor-helpers";

// What the engine refuses, checked in a WBS and a mind map: blanks before the `:` of a text over several lines.
// The app reports exactly these (`space-before-colon`); the one-line `:text;` with a space is drawn.
const wbs = (line: string) => `@startwbs\n* R\n** C\n${line}\n@endwbs`;
const mind = (line: string) => `@startmindmap\n* R\n${line}\n@endmindmap`;
const cases: Array<[string, string, boolean]> = [
  ["wbs no space", wbs("***:Line one\nLine two;"), true],
  ["wbs space", wbs("*** :Line one\nLine two;"), false],
  ["wbs tab", wbs("***\t:Line one\nLine two;"), false],
  ["wbs space after color", wbs("***[#red] :Line one\nLine two;"), false],
  ["wbs space after _", wbs("***_ :Line one\nLine two;"), false],
  ["wbs one line with space", wbs("*** :One line;"), true],
  ["mindmap no space", mind("**:Line one\nLine two;"), true],
  ["mindmap space", mind("** :Line one\nLine two;"), false],
  ["mindmap one line with space", mind("** :One line;"), true],
];

test("the engine refuses a space before the colon of a text over several lines", async ({ page }) => {
  test.setTimeout(240_000);
  await prepareEditor(page);
  for (const [name, source, drawn] of cases) {
    await fillSource(page, source);
    const statusbar = page.locator(".statusbar");
    if (drawn) await expect(statusbar, name).toContainText("Preview up to date", { timeout: 45_000 });
    else await expect(statusbar, name).toContainText("Syntax Error", { timeout: 45_000 });
  }
});
