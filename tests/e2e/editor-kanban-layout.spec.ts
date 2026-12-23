import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./coverage";
import { prepareEditor, readEditorSource, setSource, waitForDiagramRender, waitForInitialFit } from "./editor-helpers";

const BOARD =
  "@startkanban\n* Release\n** To do\n*** Write notes <<high>>\n**** Outline\n*** A card with a longer text that wraps over more than one line\n** Doing (max 1)\n*** Build <<blocked>>\n*** Test\n** Review\n** Done\n*** Pick a name <<done>>\n@endkanban";

const preview = (page: Page) => page.getByRole("region", { name: "Kanban diagram preview" });
const item = (page: Page, name: RegExp) => preview(page).getByRole("button", { name });

/** Where the lanes, the boxes of the items and their words are, in the picture's own numbers. */
function geometry(root: Element) {
  const number = (element: Element, name: string) => Number(element.getAttribute(name));
  const rect = (element: Element) => [
    number(element, "x"),
    number(element, "y"),
    number(element, "width"),
    number(element, "height"),
  ];
  return {
    viewBox: root.getAttribute("viewBox"),
    lanes: [...root.querySelectorAll("rect.kanban-lane")].map(rect),
    boxes: [...root.querySelectorAll("rect[data-kanban-box]")].map(rect),
    words: [...root.querySelectorAll("text")].map((text) => [
      number(text, "x"),
      number(text, "y"),
      text.textContent ?? "",
    ]),
  };
}
const drawn = (page: Page) => preview(page).locator(".diagram svg").evaluate(geometry);

/** `geometry` of a picture that is not on screen. The page allows no `eval`, so the function is added as a script. */
async function readPicture(page: Page, svg: string) {
  await page.addScriptTag({ content: `window.kanbanGeometry = ${geometry.toString()};` });
  return page.evaluate((text) => {
    const root = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    return (window as unknown as { kanbanGeometry(element: Element): unknown }).kanbanGeometry(root);
  }, svg);
}

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Kanban", exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(preview(page).locator(".diagram svg")).toBeVisible({ timeout: 45_000 });
  await waitForInitialFit(page);
  await setSource(page, BOARD);
  await expect(preview(page).locator(".diagram svg")).toContainText("Pick");
  await waitForDiagramRender(page);
});

test("draws columns as equal lanes with the cards inside, on screen too", async ({ page }) => {
  const { lanes } = await drawn(page);
  expect(lanes).toHaveLength(4);
  const [first] = lanes;
  lanes.forEach(([x, y, width, height], index) => {
    expect([y, width, height]).toEqual([first![1], first![2], first![3]]);
    expect(x).toBe(10 + index * (first![2]! + 12));
  });
  await expect(preview(page).locator(".diagram svg")).not.toContainText("(max");
  await expect(preview(page).locator(".diagram svg")).toContainText("2 / 1 over");
  const boxOf = async (name: RegExp) => (await item(page, name).boundingBox())!;
  const head = await boxOf(/^Column To do,/);
  for (const card of [/^Card Write notes,/, /^Card A card with/]) {
    const box = await boxOf(card);
    expect(box.x).toBeCloseTo(head.x, 0);
    expect(box.width).toBeCloseTo(head.width, 0);
  }
  const headings = await Promise.all(
    ["To do", "Doing", "Review", "Done"].map((n) => boxOf(new RegExp(`^Column ${n},`))),
  );
  for (const heading of headings) expect(heading.y).toBeCloseTo(head.y, 0);
});

test("drops a card far down in an empty lane", async ({ page }) => {
  await page.locator(".cm-content .cm-line").first().click();
  const card = item(page, /^Card Test,/);
  const from = (await card.boundingBox())!;
  const lane = (await preview(page).locator("rect.kanban-lane").nth(2).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(lane.x + 6, lane.y + lane.height - 4, { steps: 8 });
  await expect(page.locator(".kanban-drop-marker")).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => readEditorSource(page)).toContain("** Review\n*** Test\n** Done");
});

test("exports the picture that is on screen", async ({ page }) => {
  const onScreen = await drawn(page);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menu", { name: "Export" }).getByRole("menuitem", { name: "Quick download SVG" }).click();
  const svg = readFileSync((await (await download).path())!, "utf8");
  expect(await readPicture(page, svg)).toEqual(onScreen);
});

test("gives the report's headless renderer the same board", async ({ page }) => {
  const onScreen = await drawn(page);
  const svg = await page.evaluate(async (source) => {
    const path = "/src/headless/session.ts";
    const { HeadlessRenderer } = await import(/* @vite-ignore */ path);
    const result = await new HeadlessRenderer().render({ source, kind: "kanban" });
    return result.svg as string;
  }, BOARD);
  expect(await readPicture(page, svg)).toEqual(onScreen);
});

test("keeps the engine's picture for a hand-drawn board", async ({ page }) => {
  await setSource(page, BOARD.replace("@startkanban\n", "@startkanban\n!option handwritten true\n"));
  await expect(preview(page).locator(".diagram svg polygon").first()).toBeAttached();
  await expect(preview(page).locator("rect.kanban-lane")).toHaveCount(0);
});
